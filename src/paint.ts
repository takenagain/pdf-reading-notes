import { setIcon, setTooltip } from "obsidian";
import { sameAnnotation, type Annotation } from "./annotation";
import { area, contains, inPercent, joinLines, relativeTo, type Box } from "./boxes";
import { bubbleSpots, EDGE_PX, sideOf, type Bubble } from "./bubble";
import { Signal } from "./signal";
import { isTouchScreen } from "./touch";
import type { PageItem, PdfPage, PdfViewer } from "./viewer";

const FLASH_MS = 1600; // how long a jump shows the highlight it went to
const BUBBLE_PX = 14; // the speech bubble of a comment, on a desktop
const BUBBLE_TOUCH_PX = 20; // on a touch screen, where a finger needs a bigger mark
const HIT_PX = 24; // a click on a bubble counts within this square at least
const HIT_TOUCH_PX = 44; // on a touch screen
const UNDERLINE_PX = 2; // the thin line under a highlight that has a comment
const PREVIEW_CHARS = 80; // the start of a comment, in the tooltip of its bubble

// A click on a highlight or a bubble: the annotation, and where its mark is on the screen.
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
  private readonly owner = new WeakMap<HTMLElement, Annotation>(); // the highlights and the bubbles, by element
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
    for (const el of this.viewer.el.querySelectorAll<HTMLElement>(".prn-hit, .prn-dot")) {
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

  // Every annotation of the page: its highlight in one group, its underline and its bubble. The measuring is done
  // first and the writing after it, so the page is laid out once.
  private paint(page: PdfPage): void {
    const layer = layerOf(page);
    layer.replaceChildren();
    const frame = page.frame();
    const size = { width: frame.right - frame.left, height: frame.bottom - frame.top };
    if (size.width === 0 || size.height === 0) return;
    const doc = layer.ownerDocument;
    const bubbleSize = isTouchScreen(doc) ? BUBBLE_TOUCH_PX : BUBBLE_PX;

    const items = new Map(page.items().map((item) => [item.index, item]));
    const fragment = doc.createDocumentFragment();
    const bubbles: { annotation: Annotation; bubble: Bubble }[] = [];
    for (const annotation of this.annotations) {
      if (annotation.place.page !== page.number) continue;
      const { selection, rect } = annotation.place;
      const hasComment = annotation.comment !== "";
      if (selection) {
        const boxes = selectionBoxes(items, selection).map((box) => relativeTo(box, frame));
        const lines = joinLines(boxes);
        if (lines.length === 0) continue;
        fragment.append(this.groupOf(annotation, lines, size));
        if (!hasComment) continue;
        for (const line of lines) fragment.append(this.underlineOf(annotation, line, size));
        // The bubble is at the end of the selection: the last piece of text, not the last line on the page.
        const end = boxes.at(-1);
        const horizontal = { left: Math.min(...lines.map((l) => l.left)), right: Math.max(...lines.map((l) => l.right)) };
        if (end) bubbles.push({ annotation, bubble: { side: sideOf(horizontal, size.width), y: (end.top + end.bottom) / 2 } });
      } else if (rect) {
        const local = page.toView(rect);
        fragment.append(this.pieceOf(annotation, "prn-area", inPercent(local, size)));
        if (hasComment) bubbles.push({ annotation, bubble: { side: sideOf(local, size.width), y: local.bottom } });
      } else {
        // A note on the page has no place in the text: its bubble is at the top of the left margin.
        bubbles.push({ annotation, bubble: { side: "left", y: EDGE_PX + bubbleSize / 2 } });
      }
    }
    const spots = bubbleSpots(
      bubbles.map((b) => b.bubble),
      size.width,
      bubbleSize,
    );
    bubbles.forEach(({ annotation }, i) => fragment.append(this.bubbleOf(annotation, spots[i], bubbleSize)));
    layer.append(fragment);
  }

  // One annotation's highlight on this page is one group: its boxes are solid inside it, and the group is blended with
  // the page at the strength of the highlight. So boxes that overlap inside one annotation do not paint darker.
  private groupOf(annotation: Annotation, lines: Box[], size: { width: number; height: number }): HTMLElement {
    const group = this.viewer.el.ownerDocument.createElement("div");
    group.className = `prn-group prn-${annotation.colour}`;
    for (const line of lines) group.append(this.pieceOf(annotation, "prn-hl", inPercent(line, size)));
    return group;
  }

  // The thin line under a highlight that has a comment, so that the highlight and its bubble are seen together.
  private underlineOf(annotation: Annotation, line: Box, size: { width: number; height: number }): HTMLElement {
    const el = this.viewer.el.ownerDocument.createElement("div");
    el.className = `prn-under prn-${annotation.colour}`;
    const box = inPercent(line, size);
    el.style.left = `${box.left}%`;
    el.style.width = `${box.right - box.left}%`;
    el.style.top = `calc(${box.bottom}% - ${UNDERLINE_PX}px)`;
    return el;
  }

  private pieceOf(annotation: Annotation, kind: "prn-hl" | "prn-area", box: Box): HTMLElement {
    const el = this.viewer.el.ownerDocument.createElement("div");
    el.className = `prn-hit ${kind} prn-${annotation.colour}`;
    this.owner.set(el, annotation);
    this.markFlash(el, annotation);
    el.style.left = `${box.left}%`;
    el.style.top = `${box.top}%`;
    el.style.width = `${box.right - box.left}%`;
    el.style.height = `${box.bottom - box.top}%`;
    return el;
  }

  // The speech bubble: Obsidian's own icon, in the colour of the annotation, in the margin of the page.
  private bubbleOf(annotation: Annotation, spot: { left: number; top: number }, size: number): HTMLElement {
    const el = this.viewer.el.ownerDocument.createElement("div");
    el.className = `prn-dot prn-${annotation.colour}`;
    this.owner.set(el, annotation);
    this.markFlash(el, annotation);
    setIcon(el, "message-square");
    setTooltip(el, previewOf(annotation.comment));
    el.style.left = `${spot.left}px`;
    el.style.top = `${spot.top}px`;
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
    return el;
  }

  private markFlash(el: HTMLElement, annotation: Annotation): void {
    if (this.flashing && sameAnnotation(this.flashing, annotation)) el.classList.add("prn-flash");
  }

  // The highlight or the bubble under the pointer with the smallest area, so the inner one of two is the one taken.
  // A bubble counts within a square around it, which is larger than the bubble itself.
  private tapAt(event: MouseEvent): void {
    if (this.viewer.selection()) return;
    const hit = isTouchScreen(this.viewer.el.ownerDocument) ? HIT_TOUCH_PX : HIT_PX;
    let best: Tap | undefined;
    for (const el of this.viewer.el.querySelectorAll<HTMLElement>(".prn-hit, .prn-dot")) {
      const annotation = this.owner.get(el);
      if (!annotation) continue;
      const r = el.getBoundingClientRect();
      const box = el.classList.contains("prn-dot") ? aroundCentre(r, hit) : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      if (!contains(box, event.clientX, event.clientY)) continue;
      if (!best || area(box) < area(best.box)) best = { annotation, box };
    }
    if (best) this.taps.emit(best);
  }
}

// The square of a bubble's hit area: its centre, and at least `min` on each side.
function aroundCentre(r: DOMRect, min: number): Box {
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  const half = Math.max(min, r.width) / 2;
  return { left: cx - half, top: cy - half, right: cx + half, bottom: cy + half };
}

// The start of a comment for the tooltip of its bubble. A note without a comment says what it is.
function previewOf(comment: string): string {
  const first = comment.split("\n")[0].trim();
  if (first === "") return "Note on the page";
  return first.length > PREVIEW_CHARS ? `${first.slice(0, PREVIEW_CHARS - 1)}…` : first;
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

