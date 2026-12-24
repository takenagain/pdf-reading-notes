import { ItemView, Menu, type WorkspaceLeaf } from "obsidian";
import { COLOURS, type Colour, type Written, sameAnnotation } from "./annotation";
import type { PdfNotes } from "./notes";

export const PANEL_VIEW = "pdf-notes-panel";

// What the panel shows and does. The PDF is the one of the active tab, or of the last PDF tab.
export interface PanelHost {
  notes: PdfNotes;
  pdf(): string | undefined;
  jump(pdf: string, target: Written): void;
  recolour(pdf: string, target: Written, colour: Colour): void;
  comment(pdf: string, target: Written, text: string): void;
  copy(pdf: string, target: Written): void;
  openNote(pdf: string, target: Written): void;
  openPdfNote(pdf: string): void;
  remove(pdf: string, target: Written): void;
}

// The panel "PDF notes": the annotations of the PDF by page, with the colour, the quote and the comment.
export class PanelView extends ItemView {
  private selected: Written | undefined;
  private unlisten: (() => void) | undefined;
  private editing = false;
  private waiting = false; // a change came while a comment was being edited, or while the pointer was down
  private pressing = false; // the pointer is down: a click is on its way, and the button it lands on must stay

  constructor(
    leaf: WorkspaceLeaf,
    private readonly host: PanelHost,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return PANEL_VIEW;
  }

  getDisplayText(): string {
    return "PDF notes";
  }

  getIcon(): string {
    return "highlighter";
  }

  async onOpen(): Promise<void> {
    this.unlisten = this.host.notes.changed.on((pdf) => {
      if (pdf === this.host.pdf()) this.refresh();
    });
    // A comment that is saved on the press of another button rebuilds the rows while the pointer is down. The button
    // under the pointer is then replaced before its click, and the first click does nothing. So the rows wait for the release.
    const doc = this.contentEl.ownerDocument;
    this.registerDomEvent(this.contentEl, "pointerdown", () => (this.pressing = true));
    this.registerDomEvent(doc, "pointerup", () => this.released());
    this.registerDomEvent(doc, "pointercancel", () => this.released());
    this.refresh();
  }

  async onClose(): Promise<void> {
    this.unlisten?.();
    this.unlisten = undefined;
  }

  // Rebuilds the list. A comment being edited is not taken away: the list is rebuilt when the edit ends.
  refresh(): void {
    if (this.editing || this.pressing) {
      this.waiting = true;
      return;
    }
    this.render();
  }

  // The pointer is up: the click has been handled, so the rows can be rebuilt. A little later, so the click is over.
  private released(): void {
    this.pressing = false;
    if (!this.waiting || this.editing) return;
    this.waiting = false;
    setTimeout(() => this.refresh(), 200);
  }

  // Marks the row of an annotation that was clicked in the PDF, and shows it.
  reveal(target: Written): void {
    this.selected = target;
    this.refresh();
    this.contentEl.querySelector(".prn-row.is-selected")?.scrollIntoView({ block: "nearest" });
  }

  private render(): void {
    this.waiting = false; // this build shows the latest state, so the changes that waited are in it
    const root = this.contentEl;
    root.empty();
    root.addClass("prn-panel");
    const pdf = this.host.pdf();
    if (!pdf) {
      root.createDiv({ cls: "prn-panel-empty", text: "Open a PDF to see its notes." });
      return;
    }
    const annotations = this.host.notes.of(pdf);
    const head = root.createDiv({ cls: "prn-panel-head" });
    const name = head.createDiv({ cls: "prn-panel-name" });
    name.setText(pdf.slice(pdf.lastIndexOf("/") + 1).replace(/\.pdf$/i, ""));
    name.setAttr("title", pdf);
    head.createDiv({ cls: "prn-panel-count", text: `${annotations.length} ${annotations.length === 1 ? "annotation" : "annotations"}` });
    if (this.host.notes.noteOf(pdf) !== undefined) {
      head.createEl("button", { cls: "prn-text", text: "Open note", attr: { type: "button" } }).addEventListener("click", () => this.host.openPdfNote(pdf));
    }
    if (annotations.length === 0) {
      root.createDiv({ cls: "prn-panel-empty", text: "No annotations yet. Select text in the PDF and click a colour." });
      return;
    }
    let page = 0;
    for (const written of annotations) {
      if (written.place.page !== page) {
        page = written.place.page;
        root.createDiv({ cls: "prn-panel-page", text: `Page ${page}` });
      }
      this.row(root, pdf, written);
    }
  }

  private row(root: HTMLElement, pdf: string, written: Written): void {
    const isSelected = this.selected !== undefined && sameAnnotation(this.selected, written);
    const row = root.createDiv({ cls: `prn-row prn-${written.colour}${isSelected ? " is-selected" : ""}` });
    const menu = row.createEl("button", { cls: "prn-row-menu clickable-icon", attr: { "aria-label": "Actions", type: "button" } });
    menu.setText("⋯");
    menu.addEventListener("click", (event) => this.showMenu(event, pdf, written));

    const quote = row.createDiv({ cls: "prn-row-quote", text: quoteText(written) });
    quote.addEventListener("click", () => this.host.jump(pdf, written));
    this.commentRow(row, pdf, written);
  }

  private commentRow(row: HTMLElement, pdf: string, written: Written): void {
    const comment = row.createDiv({ cls: written.comment ? "prn-row-comment" : "prn-row-comment is-empty" });
    comment.setText(written.comment || "Add a comment");
    comment.addEventListener("click", () => this.edit(comment, pdf, written));
  }

  // The comment becomes a text field. Leaving it saves; Escape leaves it as it was.
  private edit(comment: HTMLElement, pdf: string, written: Written): void {
    const input = comment.ownerDocument.createElement("textarea");
    input.className = "prn-row-input";
    input.value = written.comment;
    comment.replaceWith(input);
    this.editing = true;
    input.focus();
    let cancelled = false;
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancelled = true;
      input.blur();
    });
    input.addEventListener("blur", () => {
      this.editing = false;
      if (!cancelled && input.value !== written.comment) this.host.comment(pdf, written, input.value);
      // A cancelled or unchanged edit saves nothing, so nothing else would replace the field with the comment again.
      // refresh waits while the pointer is down: the click that blurred the field is still on its way.
      this.refresh();
    });
  }

  private showMenu(event: MouseEvent, pdf: string, written: Written): void {
    const menu = new Menu();
    for (const colour of COLOURS) {
      menu.addItem((item) => item.setTitle(colour[0].toUpperCase() + colour.slice(1)).setChecked(colour === written.colour).onClick(() => this.host.recolour(pdf, written, colour)));
    }
    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Copy link").setIcon("link").onClick(() => this.host.copy(pdf, written)));
    menu.addItem((item) => item.setTitle("Open in note").setIcon("file-text").onClick(() => this.host.openNote(pdf, written)));
    menu.addItem((item) => item.setTitle("Delete").setIcon("trash").onClick(() => this.host.remove(pdf, written)));
    menu.showAtMouseEvent(event);
  }
}

// The quote of the row. An area or a note on the page has none, so the row names its place instead.
function quoteText(written: Written): string {
  if (written.quote !== "") return written.quote;
  if (written.place.rect) return "Area";
  return "Note on the page";
}
