import { describe, expect, test } from "bun:test";
import { BackendError } from "../src/server/beads/backend.ts";
import { BdCliBackend } from "../src/server/beads/bd-cli.ts";
import type { SpawnResult } from "../src/server/runtime.ts";
import type { Bead, Mutation } from "../src/shared/types.ts";
import { bead, fakeRuntime, LABEL_BUCKETS } from "./support/fakes.ts";

/** A backend whose spawn answers by the bd arguments; records every call. */
function backendWhere(answer: (args: string[]) => Partial<SpawnResult> | Error) {
  const calls: string[][] = [];
  const runtime = fakeRuntime({
    spawn: async (cmd) => {
      const args = cmd.slice(1);
      calls.push(args);
      const res = answer(args);
      if (res instanceof Error) throw res;
      return { code: 0, stdout: "[]", stderr: "", ...res };
    },
  });
  return { backend: new BdCliBackend({ runtime, beadsDir: "/db", buckets: LABEL_BUCKETS }), calls };
}

const fail = (message: string): Partial<SpawnResult> => ({ code: 1, stdout: "", stderr: `Error: ${message}` });
const write = (b: BdCliBackend, m: Mutation, view: Bead[]): Promise<BackendError> =>
  b.write(m, new Map(view.map((x) => [x.id, x]))).then(
    () => {
      throw new Error("expected the write to fail");
    },
    (e: unknown) => e as BackendError,
  );

// A claim from "review" is two steps: leave the status, then claim.
const claimFromReview: Mutation = { op: "status", id: "r-1", status: "in_progress" };
const review = [bead("r-1", { status: "review" })];

describe("BdCliBackend.write failures", () => {
  test("when the first step fails nothing else runs, and there is nothing to undo", async () => {
    const { backend, calls } = backendWhere(() => fail("database is locked"));
    const err = await write(backend, claimFromReview, review);
    expect(err).toBeInstanceOf(BackendError);
    expect(err.toApiError()).toEqual({ code: "bd_failed", message: "database is locked" });
    expect(calls).toHaveLength(1);
  });

  test("when a later step fails the earlier undoable step is reversed", async () => {
    const { backend, calls } = backendWhere((a) => (a.includes("--claim") ? fail("claim refused") : {}));
    const err = await write(backend, claimFromReview, review);
    expect(err.toApiError().message).toBe("claim refused");
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain("--status=review");
  });

  test("an undo that throws is reported instead of masking the original failure", async () => {
    const { backend } = backendWhere((a) => {
      if (a.includes("--claim")) return fail("claim refused");
      if (a.includes("--status=review")) return new Error("spawn died");
      return {};
    });
    const err = await write(backend, claimFromReview, review);
    expect(err.message).toStartWith("claim refused (and undoing the earlier steps failed:");
    expect(err.message).toContain("spawn died");
  });

  test("a successful undo leaves the original message alone", async () => {
    const { backend } = backendWhere((a) => (a.includes("--claim") ? fail("claim refused") : {}));
    const err = await write(backend, claimFromReview, review);
    expect(err.message).not.toContain("undoing");
  });

  test("a spawn that throws on the first step propagates", async () => {
    const { backend } = backendWhere(() => new Error("bd gone"));
    const err = await write(backend, { op: "priority", id: "t-1", priority: 0 }, [bead("t-1")]);
    expect(err.message).toContain("bd gone");
  });
});

describe("BdCliBackend.write refusals", () => {
  test("a close that bd refuses as blocked reports code blocked and runs nothing further", async () => {
    const { backend, calls } = backendWhere(() => fail("cannot close blocked issue t-1 (use --force to override)"));
    const err = await write(backend, { op: "status", id: "t-1", status: "closed" }, [bead("t-1")]);
    expect(err.toApiError().code).toBe("blocked");
    expect(calls).toHaveLength(1);
  });

  test("the same close with force is sent with --force", async () => {
    const { backend, calls } = backendWhere(() => ({}));
    await backend.write({ op: "status", id: "t-1", status: "closed", force: true }, new Map([["t-1", bead("t-1")]]));
    expect(calls[0]).toContain("--force");
  });

  test("the refusal's own wording is kept as the message", async () => {
    const { backend } = backendWhere(() => fail("cannot close t-1: blocked by t-2 (use --force to override)"));
    const err = await write(backend, { op: "status", id: "t-1", status: "closed" }, [bead("t-1")]);
    expect(err.toApiError().message).toBe("cannot close t-1: blocked by t-2 (use --force to override)");
  });

  test("a text edit on a bead bd no longer has is not_found and writes nothing", async () => {
    const { backend, calls } = backendWhere(() => ({ stdout: "[]" }));
    const err = await write(backend, { op: "text", id: "t-1", field: "notes", value: "n", base: "" }, [bead("t-1")]);
    expect(err.toApiError().code).toBe("not_found");
    expect(calls.every((c) => c[0] === "list")).toBe(true);
  });
});
