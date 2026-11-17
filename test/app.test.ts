import { describe, expect, test } from "bun:test";
import { createApp } from "../src/server/app.ts";
import { loadConfig } from "../src/server/config.ts";
import { BeadStore } from "../src/server/beads/store.ts";
import type { BeadsResponse, MutationResponse } from "../src/shared/types.ts";
import { bead, FakeBackend, fakeRuntime } from "./support/fakes.ts";

const assets: Record<string, string> = { "/index.html": "<html>ui</html>", "/assets/a.js": "console.log(1)" };
const runtime = fakeRuntime({ staticAsset: async (p) => (assets[p] ? new Response(assets[p]) : null) });

async function app(backend = new FakeBackend([bead("t-1"), bead("t-2")])) {
  const store = new BeadStore({ backend, bucketPrefix: "b-", me: "" });
  return createApp({ runtime, loaded: await loadConfig(runtime), store });
}

const post = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

describe("createApp", () => {
  test("health", async () => {
    const res = await (await app()).request("/api/health");
    expect(await res.json()).toMatchObject({ ok: true, version: expect.any(String) });
  });

  test("config names the selected theme", async () => {
    const body = (await (await (await app()).request("/api/config")).json()) as { config: { theme: string } };
    expect(body.config.theme).toBe("default");
  });

  test("/theme.css serves the theme as custom properties on :root", async () => {
    const res = await (await app()).request("/theme.css");
    expect(res.headers.get("content-type")).toContain("text/css");
    const css = await res.text();
    expect(css).toContain(":root {");
    expect(css).toContain("--surface: #F6F6F7;");
    expect(css).toContain("@media (prefers-color-scheme: dark)");
  });

  test("local theme fonts are served by declared name only", async () => {
    const dir = "/h/.config/abacus/themes";
    const rt = fakeRuntime({
      readTextFile: async (p) =>
        p === "/h/.config/abacus/config.json"
          ? JSON.stringify({ theme: "mine" })
          : p === `${dir}/mine.json`
            ? JSON.stringify({
                name: "Mine",
                fonts: [{ family: "F", file: "F.woff2" }],
                palette: {},
                tokens: {},
              })
            : null,
      readFile: async (p) => (p === `${dir}/F.woff2` || p === `${dir}/secret.woff2` ? new Uint8Array([1, 2, 3]) : null),
    });
    const store = new BeadStore({ backend: new FakeBackend([]), bucketPrefix: "b-", me: "" });
    const a = createApp({ runtime: rt, loaded: await loadConfig(rt), store });
    const ok = await a.request("/theme-fonts/F.woff2");
    expect(ok.headers.get("content-type")).toBe("font/woff2");
    expect([...new Uint8Array(await ok.arrayBuffer())]).toEqual([1, 2, 3]);
    expect((await a.request("/theme-fonts/secret.woff2")).status).toBe(404);
    expect((await a.request("/theme-fonts/..%2Fmine.json")).status).toBe(404);
    expect(await (await a.request("/theme.css")).text()).toContain('url("/theme-fonts/F.woff2") format("woff2")');
  });

  test("unknown api path is a JSON 404", async () => {
    expect((await (await app()).request("/api/nope")).status).toBe(404);
  });

  test("serves assets, falls back to index.html for SPA routes, 404s missing files", async () => {
    const a = await app();
    expect(await (await a.request("/assets/a.js")).text()).toBe("console.log(1)");
    expect(await (await a.request("/some/route")).text()).toBe("<html>ui</html>");
    expect((await a.request("/assets/missing.js")).status).toBe(404);
  });

  test("GET /api/beads and /api/beads/:id serve the loaded graph", async () => {
    const a = await app();
    const body = (await (await a.request("/api/beads")).json()) as BeadsResponse;
    expect(body.version).toBe(1);
    expect(body.beads.map((b) => b.id).sort()).toEqual(["t-1", "t-2"]);
    expect(((await (await a.request("/api/beads/t-2")).json()) as { id: string }).id).toBe("t-2");
    expect((await a.request("/api/beads/t-9")).status).toBe(404);
    expect(((await (await a.request("/api/statuses")).json()) as { statuses: unknown[] }).statuses.length).toBe(6);
  });

  test("beads are 503 unavailable when loading fails", async () => {
    const backend = new FakeBackend([]);
    backend.failLoad = new Error("bd not found");
    const res = await (await app(backend)).request("/api/beads");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "unavailable", message: "bd not found" } });
  });

  test("POST /api/mutations applies a change and reports the outcome", async () => {
    const backend = new FakeBackend([bead("t-1")]);
    const a = await app(backend);
    const res = await a.request("/api/mutations", post({ op: "priority", id: "t-1", priority: 0, mutationId: "m1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, mutationId: "m1" } satisfies MutationResponse);
    expect(backend.beads.get("t-1")?.priority).toBe(0);
    const after = (await (await a.request("/api/beads/t-1")).json()) as { priority: number; updated_at: string };
    expect(after).toMatchObject({ priority: 0, updated_at: "2026-02-02T00:00:00Z" });
  });

  test("POST /api/mutations maps errors to HTTP status codes", async () => {
    const a = await app();
    const bad = await a.request("/api/mutations", post("{nope"));
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as MutationResponse & { ok: false }).error.code).toBe("invalid");
    expect((await a.request("/api/mutations", post({ op: "priority", id: "t-1", priority: 9 }))).status).toBe(400);
    expect((await a.request("/api/mutations", post({ op: "priority", id: "t-9", priority: 1 }))).status).toBe(404);
    const conflict = await a.request(
      "/api/mutations",
      post({ op: "text", id: "t-1", field: "notes", value: "new", base: "stale" }),
    );
    // The fake backend does not check bases; the store's up-front check does.
    expect(conflict.status).toBe(409);
  });

  test("the events endpoint needs a WebSocket upgrade", async () => {
    expect((await (await app()).request("/api/events")).status).toBe(426);
  });
});
