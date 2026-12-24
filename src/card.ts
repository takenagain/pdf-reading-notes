import { COLOURS, type Colour, type Written } from "./annotation";
import type { Box } from "./boxes";
import { isTouchScreen } from "./touch";

// What the card does with the annotation it shows. comment gives back the annotation as the note holds it
// after the change, so the card can go on with the same block (a block may get its id on the first change).
export interface CardActions {
  comment(pdf: string, target: Written, text: string): Promise<Written | undefined>;
  colour(pdf: string, target: Written, colour: Colour): Promise<void>;
  copy(pdf: string, target: Written): Promise<void>;
  openNote(pdf: string, target: Written): Promise<void>;
  remove(pdf: string, target: Written): Promise<void>;
}

export interface CardOpen {
  pdf: string;
  target: Written;
  anchor: Box; // the highlight, on the screen
  focus: boolean; // the cursor goes into the comment
  scroll: HTMLElement; // scrolling this away closes the card
}

const GAP = 8; // from the highlight and from the edge of the window
const SAVE_MS = 500; // a pause this long after the last key saves the comment

// A small card beside a highlight: the comment, the colours and the actions. One at a time. On a phone it
// is a sheet at the lower edge, above the keyboard.
export class Card {
  private el: HTMLElement | undefined;
  private input: HTMLTextAreaElement | undefined;
  private open: CardOpen | undefined;
  private saved = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly swatches = new Map<Colour, HTMLElement>();
  private doc: Document | undefined; // the document of the PDF pane, which may be a window of its own

  constructor(private readonly actions: CardActions) {}

  show(open: CardOpen): void {
    this.close();
    this.open = open;
    this.doc = open.scroll.ownerDocument;
    this.saved = open.target.comment;
    const doc = this.doc;
    const sheet = isTouchScreen(doc);
    const el = doc.body.createDiv({ cls: sheet ? "prn-card prn-card-sheet" : "prn-card" });
    this.el = el;
    this.buildText(el, open.target.comment);
    this.buildColours(el, open.target.colour);
    this.buildActions(el);
    doc.addEventListener("pointerdown", this.onOutside, true);
    doc.addEventListener("keydown", this.onKey, true);
    open.scroll.addEventListener("scroll", this.onScroll, { capture: true, passive: true });
    doc.defaultView?.visualViewport?.addEventListener("resize", this.onViewport);
    if (sheet) this.lift();
    else this.placeBeside(open.anchor);
    if (open.focus) this.input?.focus();
  }

  close(): void {
    if (!this.el || !this.open) return;
    clearTimeout(this.timer);
    this.saveNow();
    this.doc?.removeEventListener("pointerdown", this.onOutside, true);
    this.doc?.removeEventListener("keydown", this.onKey, true);
    this.open.scroll.removeEventListener("scroll", this.onScroll, { capture: true });
    this.doc?.defaultView?.visualViewport?.removeEventListener("resize", this.onViewport);
    this.el.remove();
    this.el = undefined;
    this.input = undefined;
    this.open = undefined;
    this.swatches.clear();
  }

  // The card's comment field is saved after a pause, when the card closes, and before anything else it does.
  private buildText(el: HTMLElement, comment: string): void {
    const input = el.createEl("textarea", { cls: "prn-card-text", attr: { placeholder: "Comment", rows: "3" } });
    input.value = comment;
    input.addEventListener("input", () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.saveNow(), SAVE_MS);
    });
    this.input = input;
  }

  private buildColours(el: HTMLElement, current: Colour): void {
    const row = el.createDiv({ cls: "prn-card-colours" });
    for (const colour of COLOURS) {
      const swatch = row.createEl("button", { cls: `prn-swatch prn-${colour}`, attr: { "aria-label": colour, title: colour } });
      if (colour === current) swatch.addClass("is-current");
      swatch.addEventListener("click", () => this.pickColour(colour));
      this.swatches.set(colour, swatch);
    }
  }

  private buildActions(el: HTMLElement): void {
    const row = el.createDiv({ cls: "prn-card-actions" });
    const button = (label: string, run: () => void) => {
      row.createEl("button", { text: label, cls: "prn-text", attr: { type: "button" } }).addEventListener("click", run);
    };
    button("Copy link", () => this.queued((pdf, target) => this.actions.copy(pdf, target)));
    button("Open in note", () => this.queued((pdf, target) => this.actions.openNote(pdf, target)));
    button("Delete", () => {
      this.saveNow(); // the comment goes first, so the removal finds the block it has to remove
      this.queued((pdf, target) => this.actions.remove(pdf, target));
      this.close();
    });
  }

  private pickColour(colour: Colour): void {
    const open = this.open;
    if (!open) return;
    for (const [name, swatch] of this.swatches) swatch.toggleClass("is-current", name === colour);
    open.target = { ...open.target, colour };
    this.queued((pdf, target) => this.actions.colour(pdf, target, colour));
  }

  // Every action runs after the comment saves before it, and sees the annotation as the last change left it.
  private queued(job: (pdf: string, target: Written) => Promise<unknown>): void {
    const open = this.open;
    if (!open) return;
    this.queue = this.queue.then(() => job(open.pdf, open.target));
  }

  private saveNow(): void {
    const open = this.open;
    const text = this.input?.value ?? "";
    if (!open || text === this.saved) return;
    this.saved = text;
    this.queue = this.queue.then(async () => {
      const written = await this.actions.comment(open.pdf, open.target, text);
      if (written) open.target = written;
    });
  }

  private placeBeside(anchor: Box): void {
    const el = this.el;
    const win = this.doc?.defaultView;
    if (!el || !win) return;
    const size = el.getBoundingClientRect();
    let left = anchor.right + GAP;
    if (left + size.width > win.innerWidth - GAP) left = anchor.left - size.width - GAP;
    left = Math.max(GAP, Math.min(left, win.innerWidth - size.width - GAP));
    const top = Math.max(GAP, Math.min(anchor.top, win.innerHeight - size.height - GAP));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  // On a phone the sheet sits on the visible part of the screen, so the keyboard does not cover it.
  private lift(): void {
    const vv = this.doc?.defaultView?.visualViewport;
    if (!this.el || !this.doc || !vv) return;
    this.el.style.bottom = `${Math.max(0, this.doc.documentElement.clientHeight - vv.offsetTop - vv.height)}px`;
  }

  private readonly onViewport = (): void => this.lift();

  // A click or a tap outside the card closes it. Inside it, the card's own buttons work as usual.
  private readonly onOutside = (event: PointerEvent): void => {
    if (this.el && !this.el.contains(event.target as Node)) this.close();
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };

  private readonly onScroll = (): void => this.close();
}
