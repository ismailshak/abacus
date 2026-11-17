import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import type { Bead, ServerEvent } from "../src/shared/types.ts";
import { dueInfo } from "../src/ui/lib/dates.ts";
import { BeadMirror, mutationContext } from "../src/ui/lib/sync.ts";
import { themeCss } from "../src/ui/lib/theme.ts";
import { bead, STATUSES } from "./support/fakes.ts";

const ctx = mutationContext(
  STATUSES.map((s) => s.name),
  DEFAULT_CONFIG,
);
type Diff = Extract<ServerEvent, { type: "diff" }>;
const diff = (version: number, upserted: Bead[], cause: Diff["cause"] = { kind: "refresh" }): Diff => ({
  type: "diff",
  version,
  upserted,
  removed: [],
  cause,
});

describe("BeadMirror", () => {
  test("applies diffs in order; flags stale and gaps", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")], STATUSES);
    expect(m.diff(diff(2, [bead("a", { title: "A" })]))).toBe("ok");
    expect(m.view(ctx).get("a")?.title).toBe("A");
    expect(m.diff(diff(2, [bead("a", { title: "old" })]))).toBe("stale");
    expect(m.diff(diff(4, [bead("b")]))).toBe("gap");
    expect(m.view(ctx).has("b")).toBe(false);
  });

  test("pending mutations show at once and drop when the server names them", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")], STATUSES);
    const server = m.view(ctx);
    m.add("m1", { op: "priority", id: "a", priority: 0 });
    expect(m.view(ctx).get("a")?.priority).toBe(0);
    expect(server.get("a")?.priority).toBe(2); // the server copy is untouched

    // An unrelated refresh keeps the pending change on top.
    m.diff(diff(2, [bead("a", { title: "renamed" })]));
    expect(m.view(ctx).get("a")).toMatchObject({ title: "renamed", priority: 0 });

    // The optimistic diff for m1 carries it; pending is dropped.
    m.diff(diff(3, [bead("a", { title: "renamed", priority: 0 })], { kind: "optimistic", mutationId: "m1" }));
    expect(m.pendingCount).toBe(0);
    expect(m.view(ctx).get("a")?.priority).toBe(0);
  });

  test("rollback restores the server value", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")], STATUSES);
    m.add("m1", { op: "status", id: "a", status: "in_progress" });
    expect(m.view(ctx).get("a")?.status).toBe("in_progress");
    m.drop("m1");
    expect(m.view(ctx).get("a")?.status).toBe("open");
  });

  test("view is the server map itself when nothing is pending", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")]);
    expect(m.view(ctx)).toBe(m.view(ctx));
  });
});

describe("dueInfo", () => {
  // Local-time dates, built the way bd stores them (local midnight).
  const now = new Date(2026, 10, 17, 15, 0).getTime();
  const at = (y: number, mo: number, d: number) => new Date(y, mo, d).toISOString();
  const plain = { now, deferred: false, done: false };

  test("relative when close, overdue in the past", () => {
    expect(dueInfo({ due_at: at(2026, 10, 17), defer_until: null }, plain)).toMatchObject({
      text: "Today",
      tone: "soon",
    });
    expect(dueInfo({ due_at: at(2026, 10, 18), defer_until: null }, plain)).toMatchObject({
      text: "Tomorrow",
      tone: "soon",
    });
    expect(dueInfo({ due_at: at(2026, 10, 15), defer_until: null }, plain)).toMatchObject({
      tone: "overdue",
      title: "Overdue by 2 days",
    });
    expect(dueInfo({ due_at: null, defer_until: null }, plain)).toBeNull();
  });

  test("deferred shows the defer date; done is plain", () => {
    expect(dueInfo({ due_at: null, defer_until: at(2026, 11, 1) }, { ...plain, deferred: true })?.text).toStartWith(
      "until ",
    );
    expect(dueInfo({ due_at: at(2026, 10, 1), defer_until: null }, { ...plain, done: true })?.tone).toBe("plain");
  });
});

describe("themeCss", () => {
  const theme = {
    name: "t",
    fonts: [{ "font-family": "X", src: "url(x.woff2)" }],
    palette: { ink: "#111", white: "#fff" },
    tokens: { text: "$ink", "color-scheme": "light", radius: "4px" },
    dark: { text: "$white", "color-scheme": "dark" },
  };

  test("resolves palette references and writes font faces", () => {
    const css = themeCss(theme, "light");
    expect(css).toContain("--text: #111;");
    expect(css).toContain("--radius: 4px;");
    expect(css).toContain("color-scheme: light;");
    expect(css).toContain("@font-face {\n  font-family: X;");
    expect(css).not.toContain("#fff");
  });

  test("system adds a dark media block; dark merges tokens", () => {
    expect(themeCss(theme, "system")).toContain("@media (prefers-color-scheme: dark)");
    const dark = themeCss(theme, "dark");
    expect(dark).toContain("--text: #fff;");
    expect(dark).toContain("--radius: 4px;");
    expect(dark).not.toContain("@media");
  });
});
