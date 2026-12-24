// A rectangle: its edges in one unit, CSS pixels of a page or percent of it.
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Two boxes are on one text line when they share at least half of the shorter one's height. A piece of another
// size on the line (small capitals, a superscript) can share exactly half, which "more than half" split apart.
export function onOneLine(a: Box, b: Box): boolean {
  const shared = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const shorter = Math.min(a.bottom - a.top, b.bottom - b.top);
  return shorter > 0 && shared >= shorter / 2;
}

export function union(a: Box, b: Box): Box {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

// Boxes of one text line become one band. Overlapping pieces would paint darker otherwise. A piece is joined only
// when the gap to the band is small: the two columns of a page share their heights, and a band over the gap between
// them would paint the blank between the columns.
export function joinLines(boxes: readonly Box[]): Box[] {
  const lines: Box[] = [];
  for (const box of boxes) {
    if (box.right <= box.left || box.bottom <= box.top) continue;
    const i = lines.findIndex((line) => onOneLine(line, box) && gapOf(line, box) < JOIN_GAP_LINES * Math.max(line.bottom - line.top, box.bottom - box.top));
    if (i < 0) lines.push({ ...box });
    else lines[i] = union(lines[i], box);
  }
  return lines.sort((a, b) => a.top - b.top || a.left - b.left);
}

const JOIN_GAP_LINES = 1.5; // the largest gap between two pieces of one line, in line heights

// The blank between two boxes side by side; zero when they touch or overlap.
export function gapOf(a: Box, b: Box): number {
  return Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
}

export function inPercent(box: Box, page: { width: number; height: number }): Box {
  return {
    left: (box.left / page.width) * 100,
    top: (box.top / page.height) * 100,
    right: (box.right / page.width) * 100,
    bottom: (box.bottom / page.height) * 100,
  };
}

// The same box, counted from the top left corner of the origin (a page, for instance).
export function relativeTo(box: Box, origin: { left: number; top: number }): Box {
  return {
    left: box.left - origin.left,
    top: box.top - origin.top,
    right: box.right - origin.left,
    bottom: box.bottom - origin.top,
  };
}

export function area(box: Box): number {
  return (box.right - box.left) * (box.bottom - box.top);
}

export function contains(box: Box, x: number, y: number): boolean {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}
