import { describe, expect, test } from "bun:test";
import { createApp } from "../src/server/app.ts";
import { loadConfig } from "../src/server/config.ts";
import type { Runtime } from "../src/server/runtime.ts";

const assets: Record<string, string> = { "/index.html": "<html>ui</html>", "/assets/a.js": "console.log(1)" };
const runtime: Runtime = {
  env: () => undefined,
  homeDir: () => "/h",
  readTextFile: async () => null,
  staticAsset: async (p) => (assets[p] ? new Response(assets[p]) : null),
};

async function app() {
  return createApp({ runtime, loaded: await loadConfig(runtime) });
}

describe("createApp", () => {
  test("health", async () => {
    const res = await (await app()).request("/api/health");
    expect(await res.json()).toMatchObject({ ok: true, version: expect.any(String) });
  });

  test("config includes the resolved theme", async () => {
    const body = (await (await (await app()).request("/api/config")).json()) as {
      config: { theme: string };
      theme: { name: string };
    };
    expect(body.config.theme).toBe("default");
    expect(body.theme.name).toBe("Default");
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
});
