import { Platform } from "obsidian";
import { COLOURS, type Colour } from "./annotation";
import type { Box } from "./boxes";
import type { PdfPage, PdfViewer, SelectedPart } from "./viewer";

export type Pick = Colour | "comment" | "copy";

export interface BarHandlers {
  pick(pick: Pick, parts: SelectedPart[]): void;
  // A drag over a page without a text layer selected nothing: the page is a scan.
  dragOnScan(page: PdfPage): void;
}

const GAP = 8; // between the bar and the text, and from the edge of the window
const TOUCH_WAIT_MS = 250; // a finger still moving the handles does not show the bar yet
const DRAG_PX = 4; // less than this is a click, not a drag
const TOUCH_EDGE_PX = 64; // above Obsidian's own bar at the bottom of a phone or tablet
const scanNoticed = new Set<string>(); // PDFs whose notice was shown in this session

// The bar that shows above a selection in a PDF with the colours and the actions. On a touch screen
// it sits at the lower edge of the view instead, because the system menu comes up above the text.
export class SelectionBar {
  private readonly doc: Document;
  private readonly el: HTMLElement;
  private readonly touch: boolean;
  private pressing = false;
  private pressedAt: { x: number; y: number; page: PdfPage | undefined } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly onChange = (): void => this.schedule();
  private readonly onDown = (event: PointerEvent): void => this.pointerDown(event);
  private readonly onUp = (event: PointerEvent): void => this.pointerUp(event);
  private readonly onMove = (): void => this.schedule();

  constructor(
    private readonly viewer: PdfViewer,
    private readonly handlers: BarHandlers,
  ) {
    this.doc = viewer.el.doc;
    this.touch = Platform.isMobile || (this.doc.defaultView?.matchMedia("(pointer: coarse)").matches ?? false);
    this.el = this.doc.body.createDiv({ cls: this.touch ? "prn-bar prn-bar-touch" : "prn-bar" });
    this.buildButtons();
    this.el.addEventListener("pointerdown", (event) => event.preventDefault());
    this.el.addEventListener("mousedown", (event) => event.preventDefault());

    this.doc.addEventListener("selectionchange", this.onChange);
    this.doc.addEventListener("pointerdown", this.onDown, true);
    this.doc.addEventListener("pointerup", this.onUp, true);
    this.doc.addEventListener("pointercancel", this.onUp, true);
    this.viewer.el.addEventListener("scroll", this.onMove, { capture: true, passive: true });
    this.doc.defaultView?.addEventListener("resize", this.onMove);
  }

  destroy(): void {
    clearTimeout(this.timer);
    this.doc.removeEventListener("selectionchange", this.onChange);
    this.doc.removeEventListener("pointerdown", this.onDown, true);
    this.doc.removeEventListener("pointerup", this.onUp, true);
    this.doc.removeEventListener("pointercancel", this.onUp, true);
    this.viewer.el.removeEventListener("scroll", this.onMove, { capture: true });
    this.doc.defaultView?.removeEventListener("resize", this.onMove);
    this.el.remove();
  }

  private buildButtons(): void {
    for (const colour of COLOURS) {
      this.button(`prn-swatch prn-${colour}`, colour, () => this.act(colour));
    }
    this.button("prn-text", "Comment", () => this.act("comment"));
    this.button("prn-text", "Copy link", () => this.act("copy"));
  }

  private button(cls: string, label: string, onClick: () => void): void {
    const el = this.el.createEl("button", { cls, attr: { "aria-label": label, title: label } });
    if (cls.startsWith("prn-text")) el.setText(label);
    el.addEventListener("click", onClick);
  }

  // The selection is read again at the click: the bar has not taken it away, so it still is there.
  private act(pick: Pick): void {
    const parts = this.viewer.selected();
    if (parts.length === 0) {
      this.hide();
      return;
    }
    this.handlers.pick(pick, parts);
    if (pick !== "copy") this.doc.getSelection()?.removeAllRanges();
    this.hide();
  }

  // A mouse is still down: the selection is still changing, so the bar waits for the release.
  private pointerDown(event: PointerEvent): void {
    if (event.pointerType !== "mouse" || this.isOwnTarget(event)) return;
    this.pressing = true;
    this.pressedAt = { x: event.clientX, y: event.clientY, page: this.pageAt(event.clientX, event.clientY) };
    this.hide();
  }

  private pointerUp(event: PointerEvent): void {
    if (!this.pressing) return;
    this.pressing = false;
    const start = this.pressedAt;
    this.pressedAt = undefined;
    const file = this.viewer.file?.path ?? "";
    if (start?.page && !start.page.hasText && event.type === "pointerup" && !scanNoticed.has(file)) {
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (moved >= DRAG_PX && !this.viewer.selection()) {
        scanNoticed.add(file);
        this.handlers.dragOnScan(start.page);
      }
    }
    this.schedule();
  }

  // The bar's own buttons, and the cover of the area tool, are not the reader's text.
  private isOwnTarget(event: PointerEvent): boolean {
    const el = event.target as Element | null;
    if (typeof el?.closest !== "function") return false;
    return this.el.contains(el) || el.closest(".prn-area-cover") !== null;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (this.pressing && !this.touch) return;
    this.timer = setTimeout(() => this.update(), this.touch ? TOUCH_WAIT_MS : 0);
  }

  private update(): void {
    const range = this.viewer.selection();
    if (!range || (this.pressing && !this.touch) || this.viewer.selected().length === 0) {
      this.hide();
      return;
    }
    this.show(this.anchorOf(range));
  }

  // The bar goes beside the last line of the selection that is on the screen. The box of a selection over several
  // pages reaches off the screen, and a bar placed beside that box would be out of reach.
  private anchorOf(range: Range): Box {
    const win = this.doc.defaultView;
    const visible = [...range.getClientRects()].filter((r) => r.width > 0 && r.bottom > 0 && (!win || r.top < win.innerHeight));
    const last = visible.at(-1);
    return last ?? range.getBoundingClientRect();
  }

  private show(text: Box): void {
    this.el.addClass("is-shown");
    const bar = this.el.getBoundingClientRect();
    const win = this.doc.defaultView;
    if (!win) return;
    if (this.touch) {
      const view = this.viewer.el.getBoundingClientRect();
      const bottom = Math.min(view.bottom, win.innerHeight) - TOUCH_EDGE_PX;
      this.place(Math.max(GAP, win.innerWidth / 2 - bar.width / 2), bottom - bar.height);
      return;
    }
    let top = text.top - bar.height - GAP;
    if (top < GAP) top = text.bottom + GAP; // no room above: below the text
    top = Math.min(top, win.innerHeight - bar.height - GAP);
    const left = text.left + (text.right - text.left) / 2 - bar.width / 2;
    this.place(Math.min(Math.max(GAP, left), win.innerWidth - bar.width - GAP), Math.max(GAP, top));
  }

  private place(left: number, top: number): void {
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
  }

  private hide(): void {
    this.el.removeClass("is-shown");
  }

  private pageAt(x: number, y: number): PdfPage | undefined {
    return this.viewer.pages().find((page) => {
      const r = page.el.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  }
}