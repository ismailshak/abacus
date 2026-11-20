/**
 * Whether a card or group header draws the focus ring from logical focus rather than DOM focus.
 * While the modal is open, DOM focus sits in the dialog, so the board behind it cannot show
 * `:focus-visible`; the stop whose id (a bead id or a header key) is the logical focus gets the ring instead. With no modal
 * open the ring stays pure `:focus-visible`.
 */
export function showsLogicalRing(cardId: string, state: { openId: string | null; focusId: string | null }): boolean {
  return state.openId !== null && state.focusId === cardId;
}
