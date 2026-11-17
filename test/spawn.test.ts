import { describe, expect, test } from "bun:test";
import { bunRuntime } from "../src/server/main.ts";

// The real Runtime.spawn that runs hooks and bd: stdin, no shell, and how a killed process is reported.
const rt = bunRuntime();

describe("bunRuntime.spawn", () => {
  test("feeds stdin to the program", async () => {
    const res = await rt.spawn(["cat"], { cwd: ".", stdin: '{"a":1}' });
    expect(res).toMatchObject({ code: 0, stdout: '{"a":1}', timedOut: false });
  });

  test("without stdin the program sees it closed", async () => {
    expect((await rt.spawn(["cat"], { cwd: "." })).stdout).toBe("");
  });

  test("an argument is passed verbatim, not through a shell", async () => {
    const arg = "$(echo x); rm";
    expect((await rt.spawn(["printf", "%s", arg], { cwd: "." })).stdout).toBe(arg);
  });

  test("a non-zero exit is not a timeout", async () => {
    expect(await rt.spawn(["sh", "-c", "echo oops >&2; exit 3"], { cwd: "." })).toMatchObject({
      code: 3,
      stderr: "oops\n",
      timedOut: false,
    });
  });

  test("a process past its timeout is killed and reported as timed out", async () => {
    const res = await rt.spawn(["sleep", "5"], { cwd: ".", timeoutMs: 50 });
    expect(res).toMatchObject({ code: -1, timedOut: true });
  });

  test("a program that cannot start rejects", async () => {
    await expect(rt.spawn(["definitely-not-a-program-abacus"], { cwd: "." })).rejects.toThrow();
  });
});
