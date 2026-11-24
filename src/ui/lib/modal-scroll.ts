/** How far the modal's scroll keys move its main column. Pure; BeadModal applies it. */

export const LINE_PX = 48;

/** Pixels to scroll for a modal scroll command in a column `height` px tall, or null if it is not one. Paging keeps a little overlap. */
export function scrollDelta(command: string, height: number): number | null {
  const page = Math.max(LINE_PX, height - LINE_PX);
  switch (command) {
    case "modal.scrollDown":
      return LINE_PX;
    case "modal.scrollUp":
      return -LINE_PX;
    case "modal.pageDown":
      return page;
    case "modal.pageUp":
      return -page;
    case "modal.halfDown":
      return Math.round(height / 2);
    case "modal.halfUp":
      return -Math.round(height / 2);
    default:
      return null;
  }
}

/** The scrollTop a modal jump command goes to in a column whose content is `scrollHeight` px tall, or null if it is not one. */
export function scrollJump(command: string, scrollHeight: number): number | null {
  switch (command) {
    case "modal.top":
      return 0;
    case "modal.bottom":
      return scrollHeight;
    default:
      return null;
  }
}
