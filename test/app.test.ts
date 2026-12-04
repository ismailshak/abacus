import { describe, expect, test } from "bun:test";
import { buildLabel } from "../src/server/build-info.ts";
import { createApp } from "../src/server/app.ts";
import { loadConfig } from "../src/server/config.ts";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import { BeadStore } from "../src/server/beads/store.ts";
import { HookRunner } from "../src/server/hooks.ts";
import type {
  BeadsResponse,
  HookEvent,
  HookRetryResponse,
  MutationResponse,
  ServerEvent,
} from "../src/shared/types.ts";
import { bead, deferred, FakeBackend, fakeRuntime, OK, recordingSpawn, LABEL_BUCKETS } from "./support/fakes.ts";

const assets: Record<string, string> = { "/index.html": "<html>ui</html>", "/assets/a.js": "console.log(1)" };
const runtime = fakeRuntime({ staticAsset: async (p) => (assets[p] ? new Response(assets[p]) : null) });

async function app(backend = new FakeBackend([bead("t-1"), bead("t-2")])) {
  const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "" });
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
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      version: expect.any(String),
      commit: "dev",
      build: expect.stringMatching(/^\d+\.\d+\.\d+ - dev$/),
    });
  });

  test("buildLabel joins the version and commit", () => {
    expect(buildLabel("0.1.0", "1096463")).toBe("0.1.0 - 1096463");
    expect(buildLabel("0.1.0", "1096463-dirty")).toBe("0.1.0 - 1096463-dirty");
  });

  test("config names the selected theme", async () => {
    const body = (await (await (await app()).request("/api/config")).json()) as { config: { theme: string } };
    expect(body.config.theme).toBe(DEFAULT_CONFIG.theme);
  });

  test("/theme.css serves the theme as custom properties on :root", async () => {
    const res = await (await app()).request("/theme.css");
    expect(res.headers.get("content-type")).toContain("text/css");
    const css = await res.text();
    expect(css).toContain(":root {");
    expect(css).toMatch(/--surface: #[0-9a-fA-F]{3,8};/);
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
    const store = new BeadStore({
      backend: new FakeBackend([]),
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
    });
    const a = createApp({ runtime: rt, loaded: await loadConfig(rt), store });
    const ok = await a.request("/theme-fonts/mine/F.woff2");
    expect(ok.headers.get("content-type")).toBe("font/woff2");
    expect([...new Uint8Array(await ok.arrayBuffer())]).toEqual([1, 2, 3]);
    expect((await a.request("/theme-fonts/mine/secret.woff2")).status).toBe(404);
    expect((await a.request("/theme-fonts/mine/..%2Fmine.json")).status).toBe(404);
    expect(await (await a.request("/theme.css")).text()).toContain('url("/theme-fonts/mine/F.woff2") format("woff2")');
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

  test("GET /api/beads/:id/comments serves that bead's comments", async () => {
    const backend = new FakeBackend([bead("t-1", { comment_count: 1 }), bead("t-2")]);
    const comment = { id: "c1", author: "Ann", text: "**hi**", created_at: "2026-02-02T00:00:00Z" };
    backend.comments.set("t-1", [comment]);
    const a = await app(backend);
    expect(await (await a.request("/api/beads/t-1/comments")).json()).toEqual({ comments: [comment] });
    expect(await (await a.request("/api/beads/t-2/comments")).json()).toEqual({ comments: [] });
    expect((await a.request("/api/beads/t-9/comments")).status).toBe(404);
    backend.failComments = new Error("bd comments: boom");
    const failed = await a.request("/api/beads/t-1/comments");
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: { code: "bd_failed", message: "bd comments: boom" } });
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

describe("hooks over the API", () => {
  const hookConfig = { hooks: [{ name: "Sync", event: "status-change", command: ["tracker", "{id}", "{laneName}"] }] };
  const files: Record<string, string> = { "/h/.config/abacus/config.json": JSON.stringify(hookConfig) };

  /** The wiring main.ts does: the store tells the runner what bd confirmed, the runner reports through the store. */
  async function hooked(reply?: Parameters<typeof recordingSpawn>[0]) {
    const rec = recordingSpawn(reply);
    const rt = fakeRuntime({ readTextFile: async (p) => files[p] ?? null, spawn: rec.spawn });
    const loaded = await loadConfig(rt);
    const backend = new FakeBackend([bead("t-1"), bead("t-2")]);
    const store: BeadStore = new BeadStore({
      backend,
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
      onConfirmed: (m, b, a) => hooks.onConfirmed(m, b, a),
    });
    const hooks = new HookRunner({
      runtime: rt,
      hooks: loaded.config.hooks,
      lanes: loaded.config.board.lanes,
      cwd: loaded.configDir,
      emit: (e) => store.broadcast(e),
    });
    const events: ServerEvent[] = [];
    await store.start();
    store.subscribe((e) => events.push(e));
    const hookEvents = () => events.filter((e): e is HookEvent => e.type === "hook");
    return { app: createApp({ runtime: rt, loaded, store, hooks }), store, hooks, backend, hookEvents, ...rec };
  }

  const move = (id: string, status: string) => post({ op: "status", id, status });

  test("a status change runs the hook and a hook event is broadcast to subscribers", async () => {
    const h = await hooked();
    expect((await h.app.request("/api/mutations", move("t-1", "closed"))).status).toBe(200);
    await h.hooks.idle();
    expect(h.calls[0]?.cmd).toEqual(["tracker", "t-1", "Done"]);
    expect(h.calls[0]?.opts.cwd).toBe("/h/.config/abacus");
    expect(h.hookEvents()).toMatchObject([{ hook: "Sync", beadId: "t-1", ok: true }]);
  });

  test("a failing hook leaves the bead alone and the mutation succeeded", async () => {
    const h = await hooked(() => ({ code: 2, stdout: "", stderr: "bad" }));
    const res = await h.app.request("/api/mutations", move("t-1", "closed"));
    expect(((await res.json()) as MutationResponse).ok).toBe(true);
    await h.hooks.idle();
    expect(h.hookEvents()[0]).toMatchObject({ ok: false, code: 2, stderr: "bad" });
    expect(h.store.bead("t-1")?.status).toBe("closed");
  });

  test("a slow hook does not delay the next bd write", async () => {
    const gate = deferred<void>();
    const h = await hooked(async () => {
      await gate.promise;
      return OK;
    });
    await h.app.request("/api/mutations", move("t-1", "closed")); // answers although its hook is still running
    const next = await h.app.request("/api/mutations", post({ op: "priority", id: "t-2", priority: 0 }));
    expect(next.status).toBe(200);
    expect(h.backend.beads.get("t-2")?.priority).toBe(0);
    expect(h.calls).toHaveLength(1);
    expect(h.hookEvents()).toEqual([]);
    gate.resolve();
    await h.hooks.idle();
    expect(h.hookEvents()).toHaveLength(1);
  });

  test("POST /api/hooks/:runId/retry re-runs it and the result names the original", async () => {
    const results = [{ code: 1, stdout: "", stderr: "no" }, OK];
    const h = await hooked(() => results.shift() ?? OK);
    await h.app.request("/api/mutations", move("t-1", "closed"));
    await h.hooks.idle();
    const failed = h.hookEvents()[0]!;
    const res = await h.app.request(`/api/hooks/${failed.runId}/retry`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as HookRetryResponse;
    expect(body).toEqual({ ok: true, runId: expect.any(String) });
    await h.hooks.idle();
    expect(h.calls[1]).toEqual(h.calls[0]!);
    expect(h.hookEvents()[1]).toMatchObject({ ok: true, runId: body.runId, retryOf: failed.runId });
  });

  test("retrying an unknown run is a 404 with the usual error shape", async () => {
    const h = await hooked();
    const res = await h.app.request("/api/hooks/nope/retry", { method: "POST" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "no hook run nope" } });
    // Without a runner at all the route still answers 404.
    expect((await (await app()).request("/api/hooks/x/retry", { method: "POST" })).status).toBe(404);
  });
});

describe("themes", () => {
  const CFG = "/h/.config/abacus/config.json";
  const DIR = "/h/.config/abacus/themes";
  const theme = (name: string, surface: string) => JSON.stringify({ name, palette: {}, tokens: { surface } });

  /** A runtime with local themes `a` (light #aaa) and `b` (#bbb), a broken one, and the given config. */
  function themed(config: object = {}) {
    const files: Record<string, string> = {
      [CFG]: JSON.stringify(config),
      [`${DIR}/a.json`]: theme("A", "#aaaaaa"),
      [`${DIR}/b.json`]: theme("B", "#bbbbbb"),
      [`${DIR}/broken.json`]: "{nope",
    };
    return fakeRuntime({
      readTextFile: async (p) => files[p] ?? null,
      listDir: async (p) => (p === DIR ? ["b.json", "a.json", "broken.json", "notes.txt"] : []),
    });
  }
  async function themedApp(config?: object) {
    const rt = themed(config);
    const loaded = await loadConfig(rt);
    const store = new BeadStore({
      backend: new FakeBackend([]),
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
    });
    return { app: createApp({ runtime: rt, loaded, store }), loaded };
  }
  const css = async (a: Awaited<ReturnType<typeof themedApp>>["app"], url: string, cookie?: string) =>
    (await a.request(url, cookie ? { headers: { cookie } } : undefined)).text();

  /** The stylesheet the built-in default theme produces, whatever its colours are. */
  const builtinCss = async () => (await loadConfig(fakeRuntime())).themeBundle.css;
  const BUILTIN = DEFAULT_CONFIG.theme;

  test("discovery: built-ins and local themes, sorted; broken local theme skipped with a warning", async () => {
    const { loaded } = await themedApp();
    const list = loaded.themes.list();
    const names = list.map((t) => t.name);
    expect(names).toEqual([...names].sort());
    expect(list.filter((t) => t.source === "local")).toEqual([
      { name: "a", label: "A", source: "local" },
      { name: "b", label: "B", source: "local" },
    ]);
    expect(list.find((t) => t.name === BUILTIN)?.source).toBe("builtin");
    expect(names).not.toContain("broken");
    expect(loaded.themes.warnings.join("\n")).toContain('skipping theme "broken"');
  });

  test("a local theme overrides a built-in of the same name", async () => {
    const files: Record<string, string> = { [`${DIR}/${BUILTIN}.json`]: theme("Mine", "#123456") };
    const rt = fakeRuntime({
      readTextFile: async (p) => files[p] ?? null,
      listDir: async (p) => (p === DIR ? [`${BUILTIN}.json`] : []),
    });
    const loaded = await loadConfig(rt);
    expect(loaded.themes.list().filter((t) => t.name === BUILTIN)).toEqual([
      { name: BUILTIN, label: "Mine", source: "local" },
    ]);
    expect(loaded.themeBundle.css).toContain("--surface: #123456;");
  });

  test("a partial override of a built-in that is not the configured theme loads", async () => {
    const files: Record<string, string> = { [`${DIR}/iceberg.json`]: '{"tokens":{"accent":"#ff0000"}}' };
    const rt = fakeRuntime({
      readTextFile: async (p) => files[p] ?? null,
      listDir: async (p) => (p === DIR ? ["iceberg.json"] : []),
    });
    const { themes } = await loadConfig(rt);
    expect(themes.warnings).toEqual([]);
    expect(themes.list()).toContainEqual({ name: "iceberg", label: "Iceberg", source: "local" });
  });

  test("a broken configured theme still fails startup", async () => {
    const files: Record<string, string> = {
      [CFG]: JSON.stringify({ theme: "broken" }),
      [`${DIR}/broken.json`]: "{nope",
    };
    const rt = fakeRuntime({
      readTextFile: async (p) => files[p] ?? null,
      listDir: async (p) => (p === DIR ? ["broken.json"] : []),
    });
    await expect(loadConfig(rt)).rejects.toThrow("invalid JSON");
  });

  test("GET /api/themes", async () => {
    const { app: a } = await themedApp({ theme: "b", colorScheme: "dark" });
    const body = (await (await a.request("/api/themes")).json()) as {
      themes: { name: string; source: string }[];
      defaultTheme: string;
      defaultScheme: string;
    };
    expect(body.themes.filter((t) => t.source === "local").map((t) => t.name)).toEqual(["a", "b"]);
    expect(body.themes.some((t) => t.source === "builtin")).toBe(true);
    expect(body.defaultTheme).toBe("b");
    expect(body.defaultScheme).toBe("dark");
  });

  test("/theme.css: config default, then cookie, then query", async () => {
    const { app: a } = await themedApp({ theme: "b" });
    expect(await css(a, "/theme.css")).toContain("--surface: #bbbbbb;");
    expect(await css(a, "/theme.css", "abacus-theme=a")).toContain("--surface: #aaaaaa;");
    const builtin = await builtinCss();
    expect(await css(a, `/theme.css?theme=${BUILTIN}`, "abacus-theme=a")).toBe(builtin);
  });

  test('a local theme named "default" can be chosen by config, cookie and query', async () => {
    const served = async (config: object, url: string, cookie?: string) => {
      const files: Record<string, string> = {
        [CFG]: JSON.stringify(config),
        [`${DIR}/default.json`]: theme("My default", "#abcdef"),
      };
      const rt = fakeRuntime({
        readTextFile: async (p) => files[p] ?? null,
        listDir: async (p) => (p === DIR ? ["default.json"] : []),
      });
      const store = new BeadStore({
        backend: new FakeBackend([]),
        buckets: LABEL_BUCKETS,
        waitingPrefix: "waiting:",
        me: "",
      });
      return css(createApp({ runtime: rt, loaded: await loadConfig(rt), store }), url, cookie);
    };
    expect(await served({ theme: "default" }, "/theme.css")).toContain("--surface: #abcdef;");
    expect(await served({}, "/theme.css", "abacus-theme=default")).toContain("--surface: #abcdef;");
    expect(await served({}, "/theme.css?theme=default")).toContain("--surface: #abcdef;");
  });

  test("/theme.css: scheme resolves query > cookie > config", async () => {
    const { app: a } = await themedApp({ theme: BUILTIN, colorScheme: "light" });
    expect(await css(a, "/theme.css")).not.toContain("prefers-color-scheme");
    expect(await css(a, "/theme.css", "abacus-scheme=system")).toContain("prefers-color-scheme");
    expect(await css(a, "/theme.css?scheme=light", "abacus-scheme=system")).not.toContain("prefers-color-scheme");
    const dark = await css(a, "/theme.css?scheme=dark");
    expect(dark).not.toContain("@media");
    expect(dark).not.toBe(await css(a, "/theme.css?scheme=light"));
  });

  test("/theme.css: bad values fall back to the next source and never fail", async () => {
    const { app: a } = await themedApp({ theme: "b" });
    // unknown query theme -> cookie
    expect(await css(a, "/theme.css?theme=nope", "abacus-theme=a")).toContain("--surface: #aaaaaa;");
    // unknown query and cookie -> config
    expect(await css(a, "/theme.css?theme=nope", "abacus-theme=zzz")).toContain("--surface: #bbbbbb;");
    // the broken theme and path-like names are not themes
    expect((await a.request("/theme.css?theme=broken")).status).toBe(200);
    expect(await css(a, "/theme.css?theme=../x")).toContain("--surface: #bbbbbb;");
    // bad scheme -> next source
    const res = await a.request("/theme.css?scheme=purple", { headers: { cookie: "abacus-scheme=dark; x=%E0" } });
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain("@media");
  });

  test("/theme.css keeps no-cache and varies on cookie", async () => {
    const { app: a } = await themedApp();
    const res = await a.request("/theme.css");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("vary")).toBe("cookie");
  });

  test("fonts are served per theme, so equal file names do not collide", async () => {
    const font = (file: string) =>
      JSON.stringify({ name: file, fonts: [{ family: "F", file: "F.woff2" }], palette: {}, tokens: {} });
    const files: Record<string, string> = { [`${DIR}/a.json`]: font("A"), [`${DIR}/b.json`]: font("B") };
    const rt = fakeRuntime({
      readTextFile: async (p) => files[p] ?? null,
      readFile: async (p) => (p === `${DIR}/a.json`.replace("a.json", "F.woff2") ? new Uint8Array([1]) : null),
      listDir: async (p) => (p === DIR ? ["a.json", "b.json"] : []),
    });
    const store = new BeadStore({
      backend: new FakeBackend([]),
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
    });
    const a = createApp({ runtime: rt, loaded: await loadConfig(rt), store });
    expect((await a.request("/theme-fonts/a/F.woff2")).status).toBe(200);
    expect((await a.request("/theme-fonts/b/F.woff2")).status).toBe(200);
    expect((await a.request("/theme-fonts/nope/F.woff2")).status).toBe(404);
    expect((await a.request("/theme-fonts/F.woff2")).status).toBe(404);
    expect(await css(a, "/theme.css?theme=b")).toContain('url("/theme-fonts/b/F.woff2")');
  });
});
