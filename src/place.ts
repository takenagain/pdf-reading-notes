import type { Box } from "./boxes";

export const GAP = 8; // from the highlight and from the edges of the box it must stay in

// Where a card of the given size goes beside a highlight: to its right, else to its left, and never out of
// the bounds (the pane of the PDF, so that the toolbar and the tab header stay uncovered).
export function beside(anchor: Box, size: { width: number; height: number }, bounds: Box): { left: number; top: number } {
  let left = anchor.right + GAP;
  if (left + size.width > bounds.right - GAP) left = anchor.left - size.width - GAP;
  left = clampStart(left, size.width, bounds.left, bounds.right);
  const top = clampStart(anchor.top, size.height, bounds.top, bounds.bottom);
  return { left, top };
}

// A start that keeps the whole size inside [from, to]; when the size does not fit, the start is at `from`.
function clampStart(start: number, size: number, from: number, to: number): number {
  const low = from + GAP;
  const high = to - GAP - size;
  return Math.max(low, Math.min(start, high));
}
