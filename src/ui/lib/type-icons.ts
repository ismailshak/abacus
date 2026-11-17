/**
 * One icon per bd issue type, shared by the card title and the detail modal. Pure data: each
 * icon is the stroke paths of a 16x16 outline glyph, drawn by TypeIcon.svelte in the same style
 * as the other inline icons. Unknown (custom) types get a neutral fallback.
 */

export interface TypeIcon {
  /** SVG path data (viewBox 0 0 16 16, stroked, not filled). */
  paths: readonly string[];
}

export const TYPE_ICONS: Readonly<Record<string, TypeIcon>> = {
  bug: {
    paths: [
      "M5.5 6.5a2.5 2.5 0 0 1 5 0v3.5a2.5 2.5 0 0 1-5 0z",
      "M8 7.5v6",
      "M5.5 8.5H3M10.5 8.5H13M5.7 11.5 3.5 13M10.3 11.5 12.5 13",
      "M6.5 4.2 5.5 2.5M9.5 4.2l1-1.7",
    ],
  },
  feature: { paths: ["M8 2l1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5z"] },
  task: { paths: ["M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z", "M5.6 8.2l1.7 1.7 3.3-3.6"] },
  epic: { paths: ["M8 2 2 5.3l6 3.3 6-3.3z", "M2 8.2l6 3.3 6-3.3", "M2 11l6 3.3 6-3.3"] },
  chore: { paths: ["M3 5h10M3 11h10", "M6 3v4M10 9v4"] },
  decision: { paths: ["M8 2l6 6-6 6-6-6z"] },
  spike: { paths: ["M9 2 4 9h4l-1 5 5-7H8z"] },
  story: { paths: ["M4.5 2.5h7v11L8 11l-3.5 2.5z"] },
  milestone: { paths: ["M4 14V2.5", "M4 3h8l-1.5 2.5L12 8H4"] },
};

/** Shown for a custom or unknown issue type. */
export const FALLBACK_TYPE_ICON: TypeIcon = { paths: ["M8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"] };

/** The icon for an issue type; the neutral fallback when the type is not built in. */
export function typeIcon(type: string): TypeIcon {
  return Object.hasOwn(TYPE_ICONS, type) ? (TYPE_ICONS[type] as TypeIcon) : FALLBACK_TYPE_ICON;
}

/** Cards leave `task` (the default, most beads) without an icon to keep the board quiet. */
export function showTypeOnCard(type: string): boolean {
  return type !== "task";
}
