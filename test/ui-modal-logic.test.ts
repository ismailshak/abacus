import { describe, expect, test } from "bun:test";
import { indexGraph } from "../src/shared/graph.ts";
import type { ApiError, Bead } from "../src/shared/types.ts";
import { deleteMutation, deletePlan, impactLines } from "../src/ui/lib/delete-plan.ts";
import { renderMarkdown, safeUrl } from "../src/ui/lib/markdown.ts";
import { addDependency, groupDependencies, removeDependency, searchBeads } from "../src/ui/lib/relations.ts";
import {
  classifyFailure,
  conflictFrom,
  isChange,
  isSaveKey,
  normalizeDraft,
  reapply,
  textMutation,
} from "../src/ui/lib/text-edit.ts";
import { LINE_PX, scrollDelta, scrollJump } from "../src/ui/lib/modal-scroll.ts";
import { UndoWindow, type Clock } from "../src/ui/lib/undo-window.ts";

function bead(id: string, extra: Partial<Bead> = {}): Bead {
  return {
    id,
    title: `Title ${id}`,
    description: "",
    design: "",
    acceptance_criteria: "",
    notes: "",
    status: "open",
    priority: 2,
    issue_type: "task",
    assignee: null,
    owner: null,
    labels: [],
    parent: null,
    dependencies: [],
    external_ref: null,
    metadata: {},
    due_at: null,
    defer_until: null,
    created_at: "2026-01-01T00:00:00Z",
    created_by: null,
    updated_at: "2026-01-01T00:00:00Z",
    started_at: null,
    closed_at: null,
    close_reason: null,
    comment_count: 0,
    ...extra,
  };
}

describe("markdown", () => {
  test("only http, https and mailto links are links", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,x")).toBeNull();
    expect(safeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    const html = renderMarkdown("[x](javascript:alert(1)) and [ok](https://a.example/p)");
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('<a href="https://a.example/p" target="_blank" rel="noopener noreferrer">ok</a>');
  });

  test("an injected quote cannot break out of an href", () => {
    const html = renderMarkdown('[x](https://a.example/"onmouseover=alert(1))');
    expect(html).not.toContain('"onmouseover');
  });

  test("bare urls drop trailing punctuation", () => {
    expect(renderMarkdown("see https://a.example/x.")).toContain('href="https://a.example/x"');
  });

  test("bead references become buttons only for beads that exist", () => {
    const isBead = (id: string) => id === "proj-1.2";
    const html = renderMarkdown("after proj-1.2, not proj-9", { isBead });
    expect(html).toContain('<button type="button" class="bref" data-open="proj-1.2">proj-1.2</button>');
    expect(html).not.toContain('data-open="proj-9"');
  });
});

describe("delete plan", () => {
  const beads = [
    bead("e"),
    bead("e.1", { parent: "e" }),
    bead("e.1.1", { parent: "e.1" }),
    bead("x", { dependencies: [{ depends_on_id: "e.1", type: "blocks" }] }),
    bead("y", { dependencies: [] }),
    bead("e.2", { parent: "e", dependencies: [{ depends_on_id: "y", type: "related" }] }),
  ];
  const index = indexGraph(beads);

  test("counts descendants and the outside beads that lose a link", () => {
    const plan = deletePlan("e", index);
    expect(plan.ids).toEqual(["e", ...plan.ids.slice(1)]);
    expect(plan.ids.sort()).toEqual(["e", "e.1", "e.1.1", "e.2"]);
    expect(plan.children).toBe(3);
    expect(plan.unlinked).toEqual(["x", "y"]);
    expect(impactLines(plan)).toEqual(["Also deletes 3 child beads.", "Unlinks 2 other beads."]);
    expect(deleteMutation("e", plan)).toEqual({ op: "delete", id: "e", withChildren: true });
  });

  test("a leaf has no impact lines and no withChildren", () => {
    const plan = deletePlan("e.1.1", index);
    expect(plan.children).toBe(0);
    expect(impactLines(plan)).toEqual([]);
    expect(deleteMutation("e.1.1", plan)).toEqual({ op: "delete", id: "e.1.1" });
  });

  test("singular wording", () => {
    expect(impactLines(deletePlan("y", index))).toEqual(["Unlinks 1 other bead."]);
  });
});

describe("undo window", () => {
  function fake() {
    let t = 0;
    let fn: (() => void) | null = null;
    const clock: Clock = {
      now: () => t,
      every: (f) => {
        fn = f;
        return () => (fn = null);
      },
    };
    return {
      clock,
      advance(ms: number) {
        t += ms;
        fn?.();
      },
      get ticking() {
        return fn !== null;
      },
    };
  }

  test("counts down, then commits once", () => {
    const f = fake();
    const ticks: number[] = [];
    let commits = 0;
    const w = new UndoWindow(6000, { onCommit: () => commits++, onTick: (s) => ticks.push(s) }, f.clock);
    expect(w.secondsLeft).toBe(6);
    f.advance(1000);
    f.advance(1000);
    expect(ticks).toEqual([6, 5, 4]);
    f.advance(4000);
    expect(w.state).toBe("committed");
    expect(commits).toBe(1);
    expect(f.ticking).toBe(false);
    expect(w.commitNow()).toBe(false);
    expect(w.undo()).toBe(false);
    expect(commits).toBe(1);
  });

  test("undo cancels the commit for good", () => {
    const f = fake();
    let commits = 0;
    const w = new UndoWindow(6000, { onCommit: () => commits++ }, f.clock);
    f.advance(3000);
    expect(w.undo()).toBe(true);
    f.advance(10_000);
    expect(commits).toBe(0);
    expect(w.state).toBe("undone");
    expect(w.msLeft).toBe(0);
    expect(w.undo()).toBe(false);
  });

  test("commitNow sends early, once", () => {
    const f = fake();
    let commits = 0;
    const w = new UndoWindow(6000, { onCommit: () => commits++ }, f.clock);
    expect(w.commitNow()).toBe(true);
    expect(w.commitNow()).toBe(false);
    f.advance(10_000);
    expect(commits).toBe(1);
  });
});

describe("text edits and conflicts", () => {
  test("drafts are normalized per field", () => {
    expect(normalizeDraft("title", "  a \n b  ")).toBe("a b");
    expect(normalizeDraft("description", "line  \n\n")).toBe("line");
    expect(normalizeDraft("description", "  keep indent")).toBe("  keep indent");
  });

  test("unchanged text and empty titles are not changes", () => {
    expect(isChange("description", "a", "a")).toBe(false);
    expect(isChange("description", "", "a")).toBe(true);
    expect(isChange("title", "", "a")).toBe(false);
    expect(isChange("title", "b", "a")).toBe(true);
  });

  test("the mutation carries the value the edit started from as base", () => {
    expect(textMutation("proj-1", "notes", "new", "old")).toEqual({
      op: "text",
      id: "proj-1",
      field: "notes",
      value: "new",
      base: "old",
    });
  });

  const conflictError = (current: Bead): ApiError => ({ code: "conflict", message: "changed", current });

  test("a conflict keeps both versions and re-applies on the latest base", () => {
    const m = textMutation("proj-1", "notes", "mine", "old");
    const c = conflictFrom(m, conflictError(bead("proj-1", { notes: "theirs" })));
    expect(c).toEqual({ id: "proj-1", field: "notes", mine: "mine", theirs: "theirs" });
    if (!c) throw new Error("no conflict");
    expect(reapply(c, bead("proj-1", { notes: "newest" }))).toMatchObject({ value: "mine", base: "newest" });
    expect(reapply(c, undefined)).toMatchObject({ value: "mine", base: "theirs" });
  });

  test("only text mutations with a current bead are conflicts", () => {
    expect(conflictFrom({ op: "priority", id: "proj-1", priority: 1 }, conflictError(bead("proj-1")))).toBeNull();
    expect(conflictFrom(textMutation("proj-1", "notes", "a", "b"), { code: "conflict", message: "x" })).toBeNull();
  });

  test("failures are presented where the user is looking", () => {
    const claim = { op: "status", id: "proj-1", status: "in_progress" } as const;
    expect(classifyFailure(claim, { code: "claimed", message: "held" })).toMatchObject({
      kind: "force",
      label: "Take over",
      retry: { ...claim, force: true },
    });
    const close = { op: "status", id: "proj-1", status: "closed" } as const;
    expect(classifyFailure(close, { code: "blocked", message: "open children" })).toMatchObject({
      kind: "force",
      label: "Close anyway",
      retry: { ...close, force: true },
    });
    expect(
      classifyFailure({ op: "priority", id: "proj-1", priority: 1 }, { code: "bd_failed", message: "boom" }),
    ).toEqual({ kind: "toast", message: "proj-1: boom" });
    expect(classifyFailure(textMutation("proj-1", "notes", "a", "b"), conflictError(bead("proj-1"))).kind).toBe(
      "conflict",
    );
  });
});

describe("save keys", () => {
  const k = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey", boolean>> = {}) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    ...mods,
  });
  test("Shift+Enter, Cmd+Enter and Ctrl+Enter save any field", () => {
    for (const f of ["title", "description", "design", "acceptance_criteria", "notes"] as const) {
      expect(isSaveKey(f, k("Enter", { shiftKey: true }))).toBe(true);
      expect(isSaveKey(f, k("Enter", { metaKey: true }))).toBe(true);
      expect(isSaveKey(f, k("Enter", { ctrlKey: true }))).toBe(true);
    }
  });
  test("plain Enter saves a title but inserts a newline in a section", () => {
    expect(isSaveKey("title", k("Enter"))).toBe(true);
    expect(isSaveKey("description", k("Enter"))).toBe(false);
    expect(isSaveKey("notes", k("a", { shiftKey: true }))).toBe(false);
  });
});

describe("modal scrolling", () => {
  test("lines, pages and half pages scroll in the right direction and size", () => {
    expect(scrollDelta("modal.scrollDown", 600)).toBe(LINE_PX);
    expect(scrollDelta("modal.scrollUp", 600)).toBe(-LINE_PX);
    expect(scrollDelta("modal.pageDown", 600)).toBe(600 - LINE_PX);
    expect(scrollDelta("modal.pageUp", 600)).toBe(-(600 - LINE_PX));
    expect(scrollDelta("modal.halfDown", 600)).toBe(300);
    expect(scrollDelta("modal.halfUp", 600)).toBe(-300);
  });
  test("a page is at least a line in a tiny column, and other commands do not scroll", () => {
    expect(scrollDelta("modal.pageDown", 10)).toBe(LINE_PX);
    expect(scrollDelta("focus.down", 600)).toBeNull();
  });
  test("top and bottom jump to the ends of the content, and other commands do not jump", () => {
    expect(scrollJump("modal.top", 2000)).toBe(0);
    expect(scrollJump("modal.bottom", 2000)).toBe(2000);
    expect(scrollJump("modal.halfDown", 2000)).toBeNull();
  });
});

describe("relations", () => {
  const a = bead("a", { dependencies: [{ depends_on_id: "b", type: "blocks" }] });
  const b = bead("b");
  const c = bead("c", {
    dependencies: [
      { depends_on_id: "a", type: "blocks" },
      { depends_on_id: "a", type: "related" },
    ],
  });
  const index = indexGraph([a, b, c]);

  test("groups both directions under their headings in a stable order", () => {
    const groups = groupDependencies(a, index);
    expect(groups.map((g) => g.label)).toEqual(["Blocked by", "Blocks", "Related"]);
    expect(groups[0]?.refs).toEqual([{ id: "b", type: "blocks", incoming: false }]);
    expect(groups[1]?.refs).toEqual([{ id: "c", type: "blocks", incoming: true }]);
  });

  test("remove and add send the mutation for the right direction", () => {
    expect(removeDependency(a, { id: "b", type: "blocks", incoming: false })).toEqual({
      op: "dep-remove",
      id: "a",
      dependsOn: "b",
    });
    expect(removeDependency(a, { id: "c", type: "blocks", incoming: true })).toEqual({
      op: "dep-remove",
      id: "c",
      dependsOn: "a",
    });
    expect(addDependency("blocked-by", a, "z")).toEqual({ op: "dep-add", id: "a", dependsOn: "z", type: "blocks" });
    expect(addDependency("blocks", a, "z")).toEqual({ op: "dep-add", id: "z", dependsOn: "a", type: "blocks" });
    expect(addDependency("related", a, "z")).toMatchObject({ type: "related" });
  });

  test("search ranks id matches first, open before closed, and honours exclusions", () => {
    const pool = [
      bead("proj-12", { title: "other" }),
      bead("proj-1", { title: "exact" }),
      bead("proj-1x", { title: "closed one", status: "closed" }),
      bead("proj-2", { title: "mentions proj-1 words" }),
      bead("q-5", { title: "no match" }),
    ];
    expect(searchBeads("proj-1", pool, new Set()).map((x) => x.id)).toEqual(["proj-1", "proj-12", "proj-1x", "proj-2"]); // title match last
    expect(searchBeads("proj-1", pool, new Set(["proj-1"])).map((x) => x.id)).toEqual(["proj-12", "proj-1x", "proj-2"]);
    expect(searchBeads("  ", pool, new Set())).toEqual([]);
    expect(searchBeads("words", pool, new Set()).map((x) => x.id)).toEqual(["proj-2"]);
    expect(searchBeads("proj", pool, new Set(), 2)).toHaveLength(2);
  });

  test("an id prefix lists the exact bead, then its children in numeric order, then the rest", () => {
    const pool = [
      bead("proj-ao8.10", { title: "ten" }),
      bead("proj-ao81", { title: "not a child" }),
      bead("proj-ao8.2", { title: "two", status: "closed" }),
      bead("proj-zz", { title: "mentions proj-ao8 in its title" }),
      bead("proj-ao8.3", { title: "three" }),
      bead("proj-ao8", { title: "the epic" }),
    ];
    expect(searchBeads("proj-ao8", pool, new Set(), 20).map((x) => x.id)).toEqual([
      "proj-ao8",
      "proj-ao8.3",
      "proj-ao8.10",
      "proj-ao8.2",
      "proj-ao81",
      "proj-zz",
    ]);
  });

  test("a full id puts that bead first, closed or not, and ids match in any case", () => {
    const pool = [bead("proj-1.5", { title: "child" }), bead("proj-1", { title: "done", status: "closed" })];
    expect(searchBeads("PROJ-1", pool, new Set()).map((x) => x.id)).toEqual(["proj-1", "proj-1.5"]);
  });
});
