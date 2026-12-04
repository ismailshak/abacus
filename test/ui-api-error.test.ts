import { describe, expect, test } from "bun:test";
import { errorMessage } from "../src/ui/lib/api-error.ts";

describe("errorMessage", () => {
  test("returns the server's error.message when it is a string", async () => {
    const res = new Response(JSON.stringify({ error: { message: "Bad theme" } }), { status: 400 });
    expect(await errorMessage(res)).toBe("Bad theme");
  });

  test("falls back to HTTP <status> when error.message is not a string", async () => {
    const res = new Response(JSON.stringify({ error: { message: 42 } }), { status: 500 });
    expect(await errorMessage(res)).toBe("HTTP 500");
  });

  test("falls back to HTTP <status> when the body is not JSON", async () => {
    const res = new Response("<html>oops</html>", { status: 502 });
    expect(await errorMessage(res)).toBe("HTTP 502");
  });
});
