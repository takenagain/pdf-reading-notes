import type { FileView, TFile, View } from "obsidian";
import type { Box } from "./boxes";
import { textLines } from "./text-lines";

// The parts of Obsidian's PDF view that this file reads. Obsidian publishes none of them, so each
// one is looked for before it is used, and a missing one leaves the page plain instead of throwing.
interface PdfJsViewport {
  convertToViewportRectangle(rect: number[]): number[];
  convertToPdfPoint(x: number, y: number): number[];
}

interface PdfJsPageView {
  id: number;
  div: HTMLElement;
  viewport: PdfJsViewport;
}

interface PdfJsEvent {
  source?: unknown;
}

interface PdfJsEventBus {
  on(name: string, listener: (event: PdfJsEvent) => void): void;
  off(name: string, listener: (event: PdfJsEvent) => void): void;
}

interface PdfJsViewer {
  readonly pagesCount: number;
  readonly currentPageNumber: number;
  readonly eventBus: PdfJsEventBus;
  getPageView(index: number): PdfJsPageView | undefined;
}

// The PDF component of the view: its element, and the pdf.js viewer inside a wrapper.
interface ObsidianPdfChild {
  containerEl: HTMLElement;
  pdfViewer?: { pdfViewer?: PdfJsViewer };
}

// The view keeps its PDF component in `viewer`; `then` runs a function once it is loaded.
interface ObsidianViewerHolder {
  then(listener: (child: unknown) => void): void;
}

// A text item of a page: its index (the selection numbers point at it) and its element.
export interface PageItem {
  readonly index: number;
  readonly el: HTMLElement;
  readonly vertical: boolean; // the text runs top to bottom (a stamp in the margin, a table heading turned)
}

export interface PdfPage {
  readonly number: number; // from 1
  readonly el: HTMLElement; // position: relative
  readonly hasText: boolean;
  items(): PageItem[]; // text items, by their index
  toView(rect: [left: number, bottom: number, right: number, top: number]): Box; // PDF units to CSS pixels of the page
  toPdf(box: Box): [left: number, bottom: number, right: number, top: number]; // the other way round
  frame(): Box; // the page inside its border, on the screen: where the marks of the page are put
}

// The text selected on one page, with Obsidian's own numbers for it, and the lines of its text.
export interface SelectedPart {
  page: PdfPage;
  selection: [firstItem: number, firstOffset: number, lastItem: number, lastOffset: number];
  lines: string[];
}

export interface PdfViewer {
  readonly file: TFile | null;
  readonly el: HTMLElement; // the view's content; its document and window are the pane's
  readonly currentPage: number;
  // The part of the view where the pages scroll, on the screen: below the toolbar, so a card placed in it covers neither.
  area(): Box;
  page(number: number): PdfPage | undefined; // rendered pages only
  pages(): PdfPage[];
  onPage(listener: (page: PdfPage) => void): () => void; // a page, or its text, was rendered
  // The selection, when it is in this view. Undefined when it is empty or somewhere else.
  selection(): Range | undefined;
  selected(): SelectedPart[];
}

// Resolves with the viewer of a PDF view, or undefined when the view is not a PDF or its parts differ.
export function viewerOf(view: View): Promise<PdfViewer | undefined> {
  if (view.getViewType() !== "pdf") return Promise.resolve(undefined);
  const holder = (view as unknown as { viewer?: unknown }).viewer;
  if (!isHolder(holder)) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    holder.then((child) => resolve(viewerFor(view as FileView, child)));
  });
}

const viewers = new WeakMap<ObsidianPdfChild, PdfViewer>();
const pages = new WeakMap<PdfJsPageView, PdfPage>();

function viewerFor(view: FileView, child: unknown): PdfViewer | undefined {
  if (!isPdfChild(child)) return undefined;
  const known = viewers.get(child);
  if (known) return known;
  const made = new Viewer(view, child);
  viewers.set(child, made);
  return made;
}

class Viewer implements PdfViewer {
  constructor(
    private readonly view: FileView,
    private readonly child: ObsidianPdfChild,
  ) {}

  get file(): TFile | null {
    return this.view.file;
  }

  get el(): HTMLElement {
    return this.child.containerEl;
  }

  get currentPage(): number {
    return this.parts()?.currentPageNumber ?? 1;
  }

  area(): Box {
    const scroller = this.child.containerEl.querySelector<HTMLElement>(".pdf-container") ?? this.child.containerEl;
    const r = scroller.getBoundingClientRect();
    // The pages keep their width in a narrow pane and are cut off by it: the visible part is the pane.
    const pane = this.child.containerEl.getBoundingClientRect();
    return { left: Math.max(r.left, pane.left), top: r.top, right: Math.min(r.right, pane.right), bottom: r.bottom };
  }

  page(number: number): PdfPage | undefined {
    const view = this.parts()?.getPageView(number - 1);
    if (!view?.div || !view.viewport || !view.div.dataset.loaded) return undefined;
    return pageOf(view);
  }

  pages(): PdfPage[] {
    const count = this.parts()?.pagesCount ?? 0;
    const out: PdfPage[] = [];
    for (let number = 1; number <= count; number++) {
      const page = this.page(number);
      if (page) out.push(page);
    }
    return out;
  }

  onPage(listener: (page: PdfPage) => void): () => void {
    const bus = this.parts()?.eventBus;
    if (!bus) return () => undefined;
    const handle = (event: PdfJsEvent): void => {
      // A page that pdf.js is tearing down has no viewport any more: it is not painted.
      if (isPageView(event.source) && event.source.viewport) listener(pageOf(event.source));
    };
    // The text layer comes after the page, so a page is painted again when its text arrives.
    const names = ["pagerendered", "textlayerrendered"];
    for (const name of names) bus.on(name, handle);
    return () => {
      for (const name of names) bus.off(name, handle);
    };
  }

  selection(): Range | undefined {
    const selection = this.el.doc.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return undefined;
    const range = selection.getRangeAt(0);
    return this.el.contains(range.commonAncestorContainer) ? range : undefined;
  }

  selected(): SelectedPart[] {
    const range = this.selection();
    if (!range) return [];
    const parts: SelectedPart[] = [];
    for (const page of this.pages()) {
      const part = partOf(page, range);
      if (part) parts.push(part);
    }
    return parts;
  }

  private parts(): PdfJsViewer | undefined {
    const pdf = this.child.pdfViewer?.pdfViewer;
    return isPdfJsViewer(pdf) ? pdf : undefined;
  }
}

class Page implements PdfPage {
  // The items of the last reading, with the elements they were read from. The direction of an item is a computed
  // style, which is costly to read, so it is read again only when the page's text layer was rendered again.
  private read: { nodes: HTMLElement[]; items: PageItem[] } | undefined;

  constructor(private readonly view: PdfJsPageView) {}

  get number(): number {
    return this.view.id;
  }

  get el(): HTMLElement {
    return this.view.div;
  }

  get hasText(): boolean {
    return this.items().length > 0;
  }

  items(): PageItem[] {
    const nodes = [...this.view.div.querySelectorAll<HTMLElement>(".textLayerNode")];
    if (this.read && sameNodes(this.read.nodes, nodes)) return this.read.items;
    const items = nodes
      .map((el) => ({ index: Number(el.dataset.idx), el, vertical: isVertical(el) }))
      .sort((a, b) => a.index - b.index);
    this.read = { nodes, items };
    return items;
  }

  toView([left, bottom, right, top]: [number, number, number, number]): Box {
    const [x1, y1, x2, y2] = this.view.viewport.convertToViewportRectangle([left, bottom, right, top]);
    return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
  }

  frame(): Box {
    const div = this.view.div;
    const box = div.getBoundingClientRect();
    const style = div.ownerDocument.defaultView?.getComputedStyle(div);
    // The marks are placed inside the border, so the border must not count.
    const side = (name: string): number => parseFloat(style?.getPropertyValue(`border-${name}-width`) ?? "") || 0;
    return {
      left: box.left + side("left"),
      top: box.top + side("top"),
      right: box.right - side("right"),
      bottom: box.bottom - side("bottom"),
    };
  }

  toPdf(box: Box): [number, number, number, number] {
    const [x1, y1] = this.view.viewport.convertToPdfPoint(box.left, box.top);
    const [x2, y2] = this.view.viewport.convertToPdfPoint(box.right, box.bottom);
    return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  }
}

function pageOf(view: PdfJsPageView): PdfPage {
  let page = pages.get(view);
  if (!page) {
    page = new Page(view);
    pages.set(view, page);
  }
  return page;
}

// Obsidian's numbers, as its "Copy link to selection" makes them: the index of the text item and the
// offset of the selection in it, for the first and the last item. The part is cut at the page's edges.
// Pieces that run in another direction than the first one (a vertical stamp in the margin) are not in the quote.
function partOf(page: PdfPage, range: Range): SelectedPart | undefined {
  if (!range.intersectsNode(page.el)) return undefined;
  const items = page.items().filter((item) => range.intersectsNode(item.el));
  if (items.length === 0) return undefined;
  const first = items[0];
  const last = items[items.length - 1];
  const from = first.el.contains(range.startContainer) ? offsetIn(first.el, range.startContainer, range.startOffset) : 0;
  const to = last.el.contains(range.endContainer)
    ? offsetIn(last.el, range.endContainer, range.endOffset)
    : (last.el.textContent ?? "").length;

  const pieces = items
    .filter((item) => item.vertical === first.vertical)
    .map((item) => {
      const text = item.el.textContent ?? "";
      const start = item === first ? from : 0;
      const end = item === last ? to : text.length;
      return { text: text.slice(start, end), box: item.el.getBoundingClientRect() };
    });
  const lines = textLines(pieces);
  if (lines.length === 0) return undefined;
  return {
    page,
    selection: [first.index, from, last.index, to],
    lines,
  };
}

function sameNodes(a: readonly HTMLElement[], b: readonly HTMLElement[]): boolean {
  return a.length === b.length && a.every((el, i) => el === b[i]);
}

// A text item turned by the page (a rotated stamp, a vertical heading). Obsidian turns it with a transform.
function isVertical(el: HTMLElement): boolean {
  if (getComputedStyle(el).writingMode.startsWith("vertical")) return true;
  const transform = getComputedStyle(el).transform;
  if (!transform || transform === "none") return false;
  const matrix = new DOMMatrixReadOnly(transform);
  return Math.abs(matrix.b) > Math.abs(matrix.a);
}

// Characters from the start of the item to the point. Counts the text itself, so a point in an
// element (a range can end between two spans) gives the same number as one in a text node.
function offsetIn(item: HTMLElement, node: Node, offset: number): number {
  const range = item.ownerDocument.createRange();
  range.selectNodeContents(item);
  range.setEnd(node, offset);
  return range.toString().length;
}

function isHolder(value: unknown): value is ObsidianViewerHolder {
  return typeof (value as ObsidianViewerHolder | null)?.then === "function";
}

// Duck typing: a pane in another window has its own constructors, so instanceof would fail there.
function isPdfChild(value: unknown): value is ObsidianPdfChild {
  const child = value as Partial<ObsidianPdfChild> | null;
  return typeof child?.containerEl?.querySelector === "function" && isPdfJsViewer(child.pdfViewer?.pdfViewer);
}

function isPdfJsViewer(value: unknown): value is PdfJsViewer {
  const pdf = value as Partial<PdfJsViewer> | null | undefined;
  return typeof pdf?.getPageView === "function" && typeof pdf.eventBus?.on === "function";
}

function isPageView(value: unknown): value is PdfJsPageView {
  const view = value as Partial<PdfJsPageView> | null | undefined;
  return typeof view?.id === "number" && typeof view.div?.querySelector === "function";
}
