import { describe, expect, test } from "bun:test";
import { isContextPress, isPlainPress, startsGraphPan } from "../src/ui/lib/pointer.ts";

const PRIMARY = 0;
const MIDDLE = 1;
const SECONDARY = 2;

describe("isContextPress", () => {
  test("a right-click opens the context menu, with or without Ctrl", () => {
    expect(isContextPress({ button: SECONDARY, ctrlKey: false })).toBe(true);
    expect(isContextPress({ button: SECONDARY, ctrlKey: true })).toBe(true);
  });

  // be57f88: macOS sends a Ctrl-click as button 0 with ctrlKey.
  test("a Ctrl-click is a right-click", () => {
    expect(isContextPress({ button: PRIMARY, ctrlKey: true })).toBe(true);
  });

  test("a plain click and any middle press are not", () => {
    expect(isContextPress({ button: PRIMARY, ctrlKey: false })).toBe(false);
    expect(isContextPress({ button: MIDDLE, ctrlKey: false })).toBe(false);
    expect(isContextPress({ button: MIDDLE, ctrlKey: true })).toBe(false);
  });
});

describe("isPlainPress (what can start a card drag)", () => {
  test("only a primary press without Ctrl", () => {
    expect(isPlainPress({ button: PRIMARY, ctrlKey: false })).toBe(true);
  });

  // be57f88: a Ctrl-click on a card opens its menu instead of picking the card up.
  test("a Ctrl-click does not start a drag", () => {
    expect(isPlainPress({ button: PRIMARY, ctrlKey: true })).toBe(false);
  });

  test("other buttons do not", () => {
    expect(isPlainPress({ button: MIDDLE, ctrlKey: false })).toBe(false);
    expect(isPlainPress({ button: SECONDARY, ctrlKey: false })).toBe(false);
  });

  test("no press is both a context press and a plain one", () => {
    for (const button of [PRIMARY, MIDDLE, SECONDARY])
      for (const ctrlKey of [false, true])
        expect(isContextPress({ button, ctrlKey }) && isPlainPress({ button, ctrlKey })).toBe(false);
  });
});

describe("startsGraphPan", () => {
  const canvas = { onLegend: false, onNode: false };

  test("a primary press pans from the empty canvas but not from a node, so nodes stay clickable", () => {
    expect(startsGraphPan({ button: PRIMARY, ctrlKey: false, ...canvas })).toBe(true);
    expect(startsGraphPan({ button: PRIMARY, ctrlKey: false, ...canvas, onNode: true })).toBe(false);
  });

  test("a middle press pans from anywhere, a node included", () => {
    expect(startsGraphPan({ button: MIDDLE, ctrlKey: false, ...canvas })).toBe(true);
    expect(startsGraphPan({ button: MIDDLE, ctrlKey: false, ...canvas, onNode: true })).toBe(true);
  });

  test("a right press never pans", () => {
    expect(startsGraphPan({ button: SECONDARY, ctrlKey: false, ...canvas })).toBe(false);
  });

  // be57f88: a pan would preventDefault the press, and WebKit then shows its own menu instead of ours.
  test("a Ctrl-click never pans, on the canvas or with the middle button", () => {
    expect(startsGraphPan({ button: PRIMARY, ctrlKey: true, ...canvas })).toBe(false);
    expect(startsGraphPan({ button: MIDDLE, ctrlKey: true, ...canvas })).toBe(false);
  });

  test("nothing pans from the legend", () => {
    expect(startsGraphPan({ button: PRIMARY, ctrlKey: false, onLegend: true, onNode: false })).toBe(false);
    expect(startsGraphPan({ button: MIDDLE, ctrlKey: false, onLegend: true, onNode: false })).toBe(false);
  });
});
