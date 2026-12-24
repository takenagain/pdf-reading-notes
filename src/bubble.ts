// The speech bubble of a comment stands in the margin of the page, beside the end of its highlight, so it never
// covers the text. Positions are in CSS pixels from the top left corner of the page.

export const EDGE_PX = 4; // from the nearer edge of the page
const SPACE_PX = 2; // between two bubbles that stand side by side

export interface Bubble {
  side: "left" | "right";
  y: number; // the middle of the bubble, from the top of the page
}

export interface Spot {
  left: number;
  top: number;
}

// The margin nearer to the highlight: left when its middle is in the left half of the page.
export function sideOf(horizontal: { left: number; right: number }, pageWidth: number): "left" | "right" {
  return (horizontal.left + horizontal.right) / 2 < pageWidth / 2 ? "left" : "right";
}

// Where each bubble stands, in the order given. A bubble whose middle is at the same height as an earlier one on
// the same side goes next to it, inwards, so that two comments at one line do not cover each other.
export function bubbleSpots(bubbles: readonly Bubble[], pageWidth: number, size: number): Spot[] {
  return bubbles.map((bubble, i) => {
    const beside = bubbles.slice(0, i).filter((other) => other.side === bubble.side && Math.abs(other.y - bubble.y) < size).length;
    const shift = beside * (size + SPACE_PX);
    const left = bubble.side === "left" ? EDGE_PX + shift : pageWidth - EDGE_PX - size - shift;
    return { left, top: bubble.y - size / 2 };
  });
}
