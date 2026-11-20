import { describe, expect, test } from "bun:test";
import {
  domFocusTarget,
  followsAfterFocusOut,
  modalFocusStep,
  shouldRestore,
  type DomFocusState,
  type ModalState,
} from "../src/ui/lib/modal-focus.ts";

/**
 * Board's wiring, without the DOM: the effect feeds each state change through modalFocusStep and queues
 * the restore it returns; `flush` runs the queued restores as the setTimeout would, after the dialog's own.
 */
function board(onBoard: (id: string) => boolean = () => true) {
  let remembered: string | null = null;
  const queued: string[] = [];
  const state: ModalState = { openId: null, focusId: null };
  const apply = (next: Partial<ModalState>): void => {
    Object.assign(state, next);
    const step = modalFocusStep(remembered, state);
    remembered = step.remembered;
    if (step.restore !== null) queued.push(step.restore);
  };
  const flush = (): void => {
    for (const id of queued.splice(0)) {
      if (shouldRestore({ modalOpen: state.openId !== null, onBoard: onBoard(id) })) state.focusId = id;
    }
  };
  return { state, apply, flush, queued };
}

describe("focus restore after the modal closes", () => {
  // 243b463: the card navigated to in the modal, not the one that opened it, gets focus back.
  test("returns focus to the card navigated to with j/k, not the one that opened the modal", () => {
    const b = board();
    b.apply({ focusId: "a" });
    b.apply({ openId: "a" });
    b.apply({ focusId: "c", openId: "c" }); // j in the modal: focus and the modal move together
    b.apply({ openId: null });
    b.flush();
    expect(b.state.focusId).toBe("c");
  });

  // 8f045d2 and 0596c21: the dialog hands DOM focus back to its opener, and focusin takes it as the
  // logical focus; the restore runs after that and still wins.
  test("the dialog's own restore to the opener does not stop the navigated card getting focus", () => {
    const b = board();
    b.apply({ focusId: "a", openId: "a" });
    b.apply({ focusId: "c", openId: "c" });
    b.apply({ openId: null });
    b.apply({ focusId: "a" }); // focusin on the opener, from the dialog's restore
    expect(b.state.focusId).toBe("a");
    expect(b.queued).toEqual(["c"]);
    b.flush();
    expect(b.state.focusId).toBe("c");
  });

  test("the opener's focusin after close is not remembered as a new modal focus", () => {
    const step = modalFocusStep(null, { openId: null, focusId: "a" });
    expect(step).toEqual({ remembered: null, restore: null });
  });

  // 0596c21: the restore is deferred, so it re-checks the state it lands in.
  test("does nothing when the modal reopened before the deferred restore ran", () => {
    const b = board();
    b.apply({ focusId: "a", openId: "a" });
    b.apply({ focusId: "c", openId: "c" });
    b.apply({ openId: null });
    b.apply({ focusId: "d", openId: "d" });
    b.flush();
    expect(b.state.focusId).toBe("d");
  });

  test("does nothing when the navigated card is no longer on the board", () => {
    const b = board((id) => id !== "c");
    b.apply({ focusId: "a", openId: "a" });
    b.apply({ focusId: "c", openId: "c" });
    b.apply({ openId: null });
    b.apply({ focusId: "a" });
    b.flush();
    expect(b.state.focusId).toBe("a");
  });

  test("restores the last focus seen while open, once", () => {
    const b = board();
    b.apply({ focusId: "a", openId: "a" });
    b.apply({ focusId: "b", openId: "b" });
    b.apply({ focusId: "c", openId: "c" });
    b.apply({ openId: null });
    expect(b.queued).toEqual(["c"]);
    b.apply({ focusId: "x" });
    b.apply({ focusId: "y" });
    expect(b.queued).toEqual(["c"]);
  });

  test("a group header's key is restored as it was", () => {
    const b = board();
    b.apply({ focusId: "hdr:p:ready", openId: "p" });
    b.apply({ openId: null });
    b.flush();
    expect(b.state.focusId).toBe("hdr:p:ready");
  });

  test("a modal opened with no focus restores nothing", () => {
    const b = board();
    b.apply({ openId: "a" });
    b.apply({ openId: null });
    expect(b.queued).toEqual([]);
  });

  test("with the modal never opened, focus changes queue nothing", () => {
    const b = board();
    b.apply({ focusId: "a" });
    b.apply({ focusId: "b" });
    expect(b.queued).toEqual([]);
  });
});

describe("shouldRestore", () => {
  test("only with the modal closed and the stop on the board", () => {
    expect(shouldRestore({ modalOpen: false, onBoard: true })).toBe(true);
    expect(shouldRestore({ modalOpen: true, onBoard: true })).toBe(false);
    expect(shouldRestore({ modalOpen: false, onBoard: false })).toBe(false);
    expect(shouldRestore({ modalOpen: true, onBoard: false })).toBe(false);
  });
});

describe("domFocusTarget", () => {
  const free: DomFocusState = { want: true, dragging: false, openId: null, helpOpen: false, focusId: "a" };

  test("is the logical focus while the user works on the board", () => {
    expect(domFocusTarget(free)).toBe("a");
  });

  test("leaves DOM focus alone when not following, during a drag, under the modal or help, or with no focus", () => {
    expect(domFocusTarget({ ...free, want: false })).toBeNull();
    expect(domFocusTarget({ ...free, dragging: true })).toBeNull();
    expect(domFocusTarget({ ...free, openId: "a" })).toBeNull();
    expect(domFocusTarget({ ...free, helpOpen: true })).toBeNull();
    expect(domFocusTarget({ ...free, focusId: null })).toBeNull();
  });
});

describe("followsAfterFocusOut", () => {
  test("focus leaving for somewhere outside the board stops DOM focus following", () => {
    expect(followsAfterFocusOut(true, "outside")).toBe(false);
    expect(followsAfterFocusOut(false, "outside")).toBe(false);
  });

  test("focus moving within the board, or to nowhere, keeps what it was", () => {
    for (const want of [true, false]) {
      expect(followsAfterFocusOut(want, "board")).toBe(want);
      expect(followsAfterFocusOut(want, null)).toBe(want);
    }
  });
});
