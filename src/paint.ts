import { setIcon } from "obsidian";
import { sameAnnotation, type Annotation } from "./annotation";
import { area, contains, inPercent, joinLines, relativeTo, type Box } from "./boxes";
import { Signal } from "./signal";
import type { PageItem, PdfPage, PdfViewer } from "./viewer";

const FLASH_MS = 1600; // how long a jump shows the highlight it went to
const MARK_SLOP_PX = 14; // a note on the page is a small square: a finger is wider than a mouse, so the tap has room

// One element on a page: a line of a selection, an area, the note on the page, or the dot of a comment.
// Boxes are in percent of the page.
interface Mark {
  annotation: Annotation;
  kind: "prn-hl" | "prn-area" | "prn-mark" | "prn-dot";
  box?: Box;
}

// A click on a highlight: the annotation, and where its mark is on the screen.
export interface Tap {
  annotation: Annotation;
  box: Box;
}

// Paints the annotations of one PDF on its pages. Marks are in percent of the page, so they stay on
// the text while the page is zoomed, until Obsidian paints the page again.
export class Painter {
  readonly taps = new Signal<Tap>();
  private annotations: readonly Annotation[] = [];
  private flashing: Annotation | undefined; // the highlight a jump went to, shown for a moment
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly owner = new WeakMap<HTMLElement, Annotation>();
  private readonly stopPages: () => void;
  private readonly onClick = (event: MouseEvent): void => this.tapAt(event);

  constructor(private readonly viewer: PdfViewer) {
    this.stopPages = viewer.onPage((page) => this.paint(page));
    viewer.el.addEventListener("click", this.onClick);
  }

  // Replaces what is painted, and paints every rendered page again.
  set(annotations: readonly Annotation[]): void {
    this.annotations = annotations;
    for (const page of this.viewer.pages()) this.paint(page);
  }

  // Shows the highlight of one annotation for a moment, so the reader sees where a jump went.
  flash(target: Annotation): void {
    clearTimeout(this.flashTimer);
    this.flashing = target;
    this.repaint();
    this.flashTimer = setTimeout(() => {
      this.flashing = undefined;
      this.repaint();
    }, FLASH_MS);
  }

  // The first box of an annotation on the screen, or undefined when it is not painted.
  boxOf(target: Annotation): Box | undefined {
    for (const el of this.viewer.el.querySelectorAll<HTMLElement>(".prn-hit")) {
      const annotation = this.owner.get(el);
      if (!annotation || !sameAnnotation(annotation, target)) continue;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return undefined;
  }

  destroy(): void {
    clearTimeout(this.flashTimer);
    this.stopPages();
    this.viewer.el.removeEventListener("click", this.onClick);
    for (const layer of this.viewer.el.querySelectorAll(".prn-layer")) layer.remove();
  }

  private repaint(): void {
    for (const page of this.viewer.pages()) this.paint(page);
  }

  private paint(page: PdfPage): void {
    const layer = layerOf(page);
    layer.replaceChildren();
    const frame = page.frame();
    const size = { width: frame.right - frame.left, height: frame.bottom - frame.top };
    if (size.width === 0 || size.height === 0) return;

    // All the measuring first, then all the writing: a write between two reads makes the browser lay out again.
    const items = new Map(page.items().map((item) => [item.index, item]));
    const marks: Mark[] = [];
    for (const annotation of this.annotations) {
      if (annotation.place.page !== page.number) continue;
      const { selection, rect } = annotation.place;
      const hasComment = annotation.comment !== "";
      if (selection) {
        const boxes = selectionBoxes(items, selection).map((box) => relativeTo(box, frame));
        for (const line of joinLines(boxes)) marks.push({ annotation, kind: "prn-hl", box: inPercent(line, size) });
        // The dot marks where the selection ends, which is the last piece of text, not the last line on the page.
        const end = boxes.at(-1);
        if (end && hasComment) marks.push({ annotation, kind: "prn-dot", box: inPercent(dotAt(end), size) });
      } else if (rect) {
        const local = page.toView(rect);
        marks.push({ annotation, kind: "prn-area", box: inPercent(local, size) });
        if (hasComment) marks.push({ annotation, kind: "prn-dot", box: inPercent(dotAt(local), size) });
      } else {
        marks.push({ annotation, kind: "prn-mark" });
      }
    }

    const fragment = layer.ownerDocument.createDocumentFragment();
    for (const mark of marks) fragment.append(this.elementOf(mark));
    layer.append(fragment);
  }

  private elementOf({ annotation, kind, box }: Mark): HTMLElement {
    const el = this.viewer.el.ownerDocument.createElement("div");
    el.className = kind === "prn-dot" ? `prn-dot prn-${annotation.colour}` : `prn-hit ${kind} prn-${annotation.colour}`;
    // The mark of a comment is a speech bubble: Obsidian's own icon, in the colour of the annotation.
    if (kind === "prn-dot") setIcon(el, "message-square");
    if (kind !== "prn-dot") this.owner.set(el, annotation);
    if (kind !== "prn-dot" && this.flashing && sameAnnotation(this.flashing, annotation)) el.classList.add("prn-flash");
    if (box) {
      el.style.left = `${box.left}%`;
      el.style.top = `${box.top}%`;
      if (kind !== "prn-dot") {
        el.style.width = `${box.right - box.left}%`;
        el.style.height = `${box.bottom - box.top}%`;
      }
    }
    return el;
  }

  // The highlight under the pointer with the smallest area, so the inner one of two is the one taken.
  private tapAt(event: MouseEvent): void {
    if (this.viewer.selection()) return;
    let best: Tap | undefined;
    for (const el of this.viewer.el.querySelectorAll<HTMLElement>(".prn-hit")) {
      const annotation = this.owner.get(el);
      const r = el.getBoundingClientRect();
      const slop = el.classList.contains("prn-mark") ? MARK_SLOP_PX : 0;
      const box = { left: r.left - slop, top: r.top - slop, right: r.right + slop, bottom: r.bottom + slop };
      if (!annotation || !contains(box, event.clientX, event.clientY)) continue;
      if (!best || area(box) < area(best.box)) best = { annotation, box };
    }
    if (best) this.taps.emit(best);
  }
}

// The speech bubble of a comment: at the right end of a box, in the middle of its height.
function dotAt(box: Box): Box {
  const mid = (box.top + box.bottom) / 2;
  return { left: box.right, top: mid, right: box.right, bottom: mid };
}

function layerOf(page: PdfPage): HTMLElement {
  const found = page.el.querySelector<HTMLElement>(":scope > .prn-layer");
  if (found) return found;
  const layer = page.el.ownerDocument.createElement("div");
  layer.className = "prn-layer";
  page.el.append(layer);
  return layer;
}

// Client rectangles of the selected text, from the first item and offset to the last one. Items that run in
// another direction than the first one are not painted, as they are not in the quote.
function selectionBoxes(
  items: Map<number, PageItem>,
  [first, firstOffset, last, lastOffset]: [number, number, number, number],
): Box[] {
  const from = items.get(first);
  const to = items.get(last);
  if (!from || !to) return [];
  const boxes: Box[] = [];
  const indexes = [...items.keys()].filter((index) => index >= first && index <= last).sort((a, b) => a - b);
  for (const index of indexes) {
    const item = items.get(index);
    if (!item || item.vertical !== from.vertical) continue;
    const range = item.el.ownerDocument.createRange();
    if (index === first) {
      const start = pointIn(item.el, firstOffset);
      range.setStart(start.node, start.offset);
    } else {
      range.setStart(item.el, 0);
    }
    if (index === last) {
      const end = pointIn(item.el, lastOffset);
      range.setEnd(end.node, end.offset);
    } else {
      range.setEnd(item.el, item.el.childNodes.length);
    }
    for (const r of range.getClientRects()) boxes.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return boxes;
}

// The text node and the offset inside it for a character offset in one text item.
function pointIn(item: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  let consumed = 0;
  let last: Text | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (offset <= consumed + node.data.length) return { node, offset: offset - consumed };
    consumed += node.data.length;
    last = node;
  }
  return last ? { node: last, offset: last.data.length } : { node: item, offset: 0 };
}

