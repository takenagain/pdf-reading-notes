import type { Annotation } from "./annotation";
import { area, contains, inPercent, joinLines, relativeTo, type Box } from "./boxes";
import { Signal } from "./signal";
import type { PdfPage, PdfViewer } from "./viewer";

// One mark on a page: a line of a selection, an area, or the note on the page. Boxes are in percent.
interface Mark {
  annotation: Annotation;
  kind: string;
  box?: Box;
  dot: boolean; // a small dot at the end, for a comment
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

  destroy(): void {
    this.stopPages();
    this.viewer.el.removeEventListener("click", this.onClick);
    for (const layer of this.viewer.el.querySelectorAll(".prn-layer")) layer.remove();
  }

  private paint(page: PdfPage): void {
    const layer = layerOf(page);
    layer.replaceChildren();
    const frame = page.frame();
    const size = { width: frame.right - frame.left, height: frame.bottom - frame.top };
    if (size.width === 0 || size.height === 0) return;

    // All the measuring first, then all the writing: a write between two reads makes the browser lay out again.
    const items = new Map(page.items().map((item) => [Number(item.dataset.idx), item]));
    const marks: Mark[] = [];
    for (const annotation of this.annotations) {
      if (annotation.place.page !== page.number) continue;
      const { selection, rect } = annotation.place;
      const hasComment = annotation.comment !== "";
      if (selection) {
        const lines = joinLines(selectionBoxes(items, selection).map((box) => relativeTo(box, frame)));
        lines.forEach((line, i) => {
          const dot = i === lines.length - 1 && hasComment;
          marks.push({ annotation, kind: "prn-hl", box: inPercent(line, size), dot });
        });
      } else if (rect) {
        marks.push({ annotation, kind: "prn-area", box: inPercent(page.toView(rect), size), dot: hasComment });
      } else {
        marks.push({ annotation, kind: "prn-mark", dot: false });
      }
    }

    const fragment = layer.ownerDocument.createDocumentFragment();
    for (const mark of marks) fragment.append(...this.elementsOf(mark));
    layer.append(fragment);
  }

  private elementsOf({ annotation, kind, box, dot }: Mark): HTMLElement[] {
    const doc = this.viewer.el.ownerDocument;
    const el = doc.createElement("div");
    el.className = `prn-hit ${kind} prn-${annotation.colour}`;
    this.owner.set(el, annotation);
    const out = [el];
    if (box) {
      el.style.left = `${box.left}%`;
      el.style.top = `${box.top}%`;
      el.style.width = `${box.right - box.left}%`;
      el.style.height = `${box.bottom - box.top}%`;
    }
    if (box && dot) {
      const mark = doc.createElement("div");
      mark.className = `prn-dot prn-${annotation.colour}`;
      mark.style.left = `${box.right}%`;
      mark.style.top = `${(box.top + box.bottom) / 2}%`;
      out.push(mark);
    }
    return out;
  }

  // The highlight under the pointer with the smallest area, so the inner one of two is the one taken.
  private tapAt(event: MouseEvent): void {
    if (this.viewer.selection()) return;
    let best: Tap | undefined;
    for (const el of this.viewer.el.querySelectorAll<HTMLElement>(".prn-hit")) {
      const annotation = this.owner.get(el);
      const r = el.getBoundingClientRect();
      const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      if (!annotation || !contains(box, event.clientX, event.clientY)) continue;
      if (!best || area(box) < area(best.box)) best = { annotation, box };
    }
    if (best) this.taps.emit(best);
  }
}

function layerOf(page: PdfPage): HTMLElement {
  const found = page.el.querySelector<HTMLElement>(":scope > .prn-layer");
  if (found) return found;
  const layer = page.el.ownerDocument.createElement("div");
  layer.className = "prn-layer";
  page.el.append(layer);
  return layer;
}

// Client rectangles of the selected text, from the first item and offset to the last one.
function selectionBoxes(
  items: Map<number, HTMLElement>,
  [first, firstOffset, last, lastOffset]: [number, number, number, number],
): Box[] {
  const from = items.get(first);
  const to = items.get(last);
  if (!from || !to) return [];
  const range = from.ownerDocument.createRange();
  const start = pointIn(from, firstOffset);
  const end = pointIn(to, lastOffset);
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return Array.from(range.getClientRects(), (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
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

