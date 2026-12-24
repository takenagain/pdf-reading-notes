import { FileView, Menu, Notice, Plugin, TFile, type TAbstractFile, type WorkspaceLeaf } from "obsidian";
import { type Annotation, type Colour, type Place, type Written, placeToSub, sameAnnotation, samePlace } from "./annotation";
import { markAreas } from "./area";
import { SelectionBar, type Pick } from "./bar";
import { Card } from "./card";
import type { Box } from "./boxes";
import { VaultHost } from "./host";
import { type NewAnnotation, PdfNotes } from "./notes";
import { PANEL_VIEW, PanelView, type PanelHost } from "./panel";
import { Painter, type Tap } from "./paint";
import { pageWords, quoteFromLines } from "./quote";
import { jointOf, textLines } from "./text-lines";
import { isTouchScreen } from "./touch";
import { type PdfPage, type PdfViewer, type SelectedPart, viewerOf } from "./viewer";
import { widenPart } from "./widen";

const HEADER_ACTION = "prn-header-action"; // the class of the buttons in the header of a PDF tab

// The highlights of one open PDF tab: what paints them, and the bar of its selection. The PDF's path is read
// from the view each time, so a rename of the open PDF is followed at once.
interface Session {
  view: FileView;
  viewer: PdfViewer;
  loaded: string; // the path the notes were last loaded for
  painter: Painter;
  bar: SelectionBar;
  stopArea?: () => void;
}

// The annotation is no longer in its note. The text the reader typed for it is given back in the notice.
class Gone extends Error {
  constructor(
    readonly typed = "",
    readonly target?: Written,
  ) {
    super("The annotation is gone from its note.");
  }
}

// The vault refused to write the comment. The text the reader typed is given back in the notice.
class Unsaved extends Error {
  constructor(
    readonly typed: string,
    readonly target: Written,
  ) {
    super("The comment could not be written.");
  }
}

// A deletion and its notice: the notice goes away when the deletion is taken back in some other way (Cmd+Z).
interface Deletion {
  pdf: string;
  target: Written;
  notice: Notice;
}

const DELETE_UNDO_MS = 8000;

export default class PdfReadingNotes extends Plugin {
  notes!: PdfNotes;
  private card!: Card;
  private cardView: FileView | undefined;
  private readonly sessions = new Map<FileView, Session>();
  private readonly headed = new WeakSet<FileView>();
  private lastColour: Colour = "yellow";
  private activePdf: string | undefined; // the PDF of the active tab, or of the last PDF tab
  private flashWanted: { pdf: string; target: Written } | undefined;
  private warnedNoViewer = false;
  private failure: Notice | undefined; // the notice of the last failed change: a new one replaces it
  // The comments the vault refused, by annotation: they stay in the notice of the next failure too.
  private readonly unsaved = new Map<string, string>();
  private deletion: Deletion | undefined;

  async onload(): Promise<void> {
    this.notes = new PdfNotes(new VaultHost(this.app));
    this.card = new Card({
      comment: (pdf, target, text) => this.commentOf(pdf, target, text),
      colour: (pdf, target, colour) => this.recolourOf(pdf, target, colour),
      copy: (pdf, target) => this.copyLinkOf(pdf, target),
      openNote: (_pdf, target) => this.openBlock(target),
      remove: (pdf, target) => this.removeOf(pdf, target),
      failed: (error) => this.failed(error),
    });
    this.register(this.notes.changed.on((pdf) => this.repaint(pdf)));
    this.registerView(PANEL_VIEW, (leaf) => new PanelView(leaf, this.panelHost()));
    this.addCommands();

    const workspace = this.app.workspace;
    this.registerEvent(workspace.on("active-leaf-change", () => this.sync()));
    this.registerEvent(workspace.on("file-open", () => this.sync()));
    this.registerEvent(workspace.on("layout-change", () => this.sync()));
    this.registerEvent(workspace.on("file-menu", (menu, file, source, leaf) => this.fileMenu(menu, file, source, leaf)));
    // A note that appears (sync, or a copy made outside) is read at once; its properties follow from the cache.
    this.registerEvent(this.app.vault.on("create", (file) => this.created(file)));
    this.registerEvent(this.app.vault.on("delete", (file) => this.deleted(file)));
    this.registerEvent(this.app.vault.on("rename", (file, from) => this.renamed(file, from)));
    // The metadata cache, not the file event: a note's properties are read from the cache, which is updated after the file.
    this.registerEvent(this.app.metadataCache.on("changed", (file) => this.edited(file)));
    this.app.workspace.onLayoutReady(() => {
      this.run(() => this.loadAll());
      this.sync();
    });
  }

  onunload(): void {
    for (const session of this.sessions.values()) this.dispose(session);
    this.sessions.clear();
    this.card.close();
    // The header buttons belong to the PDF tabs, which stay open: they are taken away here too, or every reload
    // of the plugin (an update, a disable) would leave one more set on each tab.
    for (const el of Array.from(document.querySelectorAll(`.${HEADER_ACTION}`))) el.remove();
  }

  // Attaches to every PDF tab, and sees which PDF is the active one.
  private sync(): void {
    const views = new Set<FileView>();
    for (const leaf of this.app.workspace.getLeavesOfType("pdf")) {
      const view = leaf.view as FileView;
      // A tab that Obsidian has not loaded yet is a placeholder without the view's methods.
      if (typeof view.addAction !== "function") continue;
      views.add(view);
      this.addHeaderButtons(view);
      this.run(() => this.attach(view));
    }
    for (const [view, session] of this.sessions) {
      if (views.has(view)) continue;
      this.dispose(session);
      this.sessions.delete(view);
    }
    const active = this.app.workspace.getActiveViewOfType(FileView);
    if (active?.getViewType() === "pdf" && active.file && active.file.path !== this.activePdf) {
      this.activePdf = active.file.path;
      this.refreshPanels();
    }
  }

  // A PDF tab gets its highlights and bar once its viewer is ready. A file opened in the same tab keeps the viewer.
  // The tab may have been closed while its viewer was looked for: then it gets no session. The checks and the store
  // after the await have no await between them, so two attaches of one tab do not both make a session.
  private async attach(view: FileView): Promise<void> {
    if (!view.file) return;
    const viewer = await viewerOf(view);
    if (!viewer) {
      this.noticeNoViewer();
      return;
    }
    if (!this.isOpen(view)) return;
    const pdf = view.file?.path;
    if (!pdf) return;
    const known = this.sessions.get(view);
    if (known?.viewer === viewer) {
      if (known.loaded === pdf) return;
    } else {
      if (known) this.dispose(known);
      this.sessions.set(view, this.makeSession(view, viewer));
    }
    const session = this.sessions.get(view);
    if (session) session.loaded = pdf;
    await this.notes.load(pdf);
    this.repaint(pdf);
    this.flushFlash();
  }

  private isOpen(view: FileView): boolean {
    return this.app.workspace.getLeavesOfType("pdf").some((leaf) => leaf.view === view);
  }

  private makeSession(view: FileView, viewer: PdfViewer): Session {
    const painter = new Painter(viewer);
    const bar = new SelectionBar(viewer, {
      pick: (pick, parts) => this.run(() => this.pick(view, pick, parts)),
      dragOnScan: () => this.noticeScan(),
    });
    painter.taps.on((tap) => this.tapped(view, tap));
    return { view, viewer, loaded: "", painter, bar };
  }

  private dispose(session: Session): void {
    session.painter.destroy();
    session.bar.destroy();
    session.stopArea?.();
    if (this.cardView !== session.view) return;
    this.card.close();
    this.cardView = undefined;
  }

  private repaint(pdf: string): void {
    for (const session of this.sessions.values()) {
      if (pathOf(session) === pdf) session.painter.set(this.notes.of(pdf));
    }
    this.flushFlash();
  }

  // The panels as they are drawn. A panel in the background (a collapsed sidebar) can be deferred: Obsidian gives it a
  // placeholder view until it is shown, and the panel draws itself then.
  private livePanels(): PanelView[] {
    const panels: PanelView[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType(PANEL_VIEW)) if (leaf.view instanceof PanelView) panels.push(leaf.view);
    return panels;
  }

  private refreshPanels(): void {
    for (const panel of this.livePanels()) panel.refresh();
  }

  // The buttons go away with the view: a removal registered on the plugin would keep the closed view in memory.
  private addHeaderButtons(view: FileView): void {
    if (this.headed.has(view)) return;
    this.headed.add(view);
    const add = (icon: string, title: string, onClick: () => void): void => {
      const el = view.addAction(icon, title, onClick);
      el.addClass(HEADER_ACTION);
      view.register(() => el.remove());
    };
    add("list", "Notes of this PDF", () => this.run(() => this.openPanel()));
    add("scan", "Mark an area", () => this.startArea(view));
    add("sticky-note", "Note on this page", () => this.notePage(view));
  }

  private addCommands(): void {
    const activePdf = (): FileView | undefined => {
      const view = this.app.workspace.getActiveViewOfType(FileView);
      return view?.getViewType() === "pdf" && view.file ? view : undefined;
    };
    const withSelection = (checking: boolean, pick: Pick): boolean => {
      const view = activePdf();
      const session = view ? this.sessions.get(view) : undefined;
      if (!view || !session?.viewer.selection()) return false;
      if (!checking) this.run(() => this.pick(view, pick, session.viewer.selected()));
      return true;
    };
    this.addCommand({
      id: "highlight-selection",
      name: "Highlight the selected text",
      checkCallback: (checking) => withSelection(checking, this.lastColour),
    });
    this.addCommand({
      id: "comment-selection",
      name: "Comment on the selected text",
      checkCallback: (checking) => withSelection(checking, "comment"),
    });
    this.addCommand({
      id: "mark-area",
      name: "Mark an area",
      checkCallback: (checking) => {
        const view = activePdf();
        if (!view || !this.sessions.has(view)) return false;
        if (!checking) this.startArea(view);
        return true;
      },
    });
    this.addCommand({
      id: "note-on-page",
      name: "Note on this page",
      checkCallback: (checking) => {
        const view = activePdf();
        if (!view || !this.sessions.has(view)) return false;
        if (!checking) this.notePage(view);
        return true;
      },
    });
    this.addCommand({
      id: "open-notes",
      name: "Open the notes of this PDF",
      checkCallback: (checking) => {
        const pdf = activePdf()?.file?.path;
        if (!pdf || this.notes.noteOf(pdf) === undefined) return false;
        if (!checking) this.run(() => this.openPdfNote(pdf));
        return true;
      },
    });
    this.addCommand({
      id: "open-panel",
      name: "Open the panel of PDF notes",
      callback: () => this.run(() => this.openPanel()),
    });
    this.addCommand({
      id: "undo",
      name: "Undo",
      hotkeys: [{ modifiers: ["Mod"], key: "z" }],
      checkCallback: (checking) => this.stepCommand(checking, true, activePdf),
    });
    this.addCommand({
      id: "redo",
      name: "Redo",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "z" }],
      checkCallback: (checking) => this.stepCommand(checking, false, activePdf),
    });
  }

  // Undo and redo while the PDF tab is active and no text field has the focus, so typing keeps its own undo.
  private stepCommand(checking: boolean, undo: boolean, activePdf: () => FileView | undefined): boolean {
    const view = activePdf();
    if (!view || typingNow()) return false;
    if (!checking) this.run(() => this.step(view, undo));
    return true;
  }

  private async step(view: FileView, undo: boolean): Promise<void> {
    const pdf = view.file?.path;
    if (!pdf) return;
    const done = undo ? await this.notes.undo(pdf) : await this.notes.redo(pdf);
    if (!done) new Notice(undo ? "Nothing to undo." : "Nothing to redo.");
    this.hideTakenBack(pdf);
  }

  // A selection over a PDF: the colour, or the comment in the last colour. The copy is a link to the place.
  private async pick(view: FileView, pick: Pick, parts: SelectedPart[]): Promise<void> {
    const pdf = view.file?.path;
    if (!pdf || parts.length === 0) return;
    if (pick === "copy") {
      const links = itemsOf(parts, this.lastColour).map((item) => {
        const block = this.notes.of(pdf).find((w) => samePlace(w.place, item.place));
        return this.linkFor(pdf, item.place, block);
      });
      await this.copy(links.join("\n"));
      return;
    }
    const colour = pick === "comment" ? this.lastColour : pick;
    this.lastColour = colour;
    const written = await this.add(view, itemsOf(parts, colour));
    if (pick === "comment" && written[0]) this.openCard(view, pdf, written[0], true);
  }

  // The area is one rectangle, and its card opens at once. On a phone the keyboard stays shut for an area.
  private startArea(view: FileView): void {
    const session = this.sessions.get(view);
    const pdf = view.file?.path;
    if (!session || !pdf) return;
    session.stopArea?.();
    session.stopArea = markAreas(session.viewer, (page, rect) => {
      this.run(async () => {
        const written = await this.add(view, [{ colour: this.lastColour, place: { page: page.number, rect }, quote: "", comment: "" }]);
        if (written[0]) this.openCard(view, pdf, written[0], !isTouchScreen(session.viewer.el.doc));
      });
    });
  }

  // A note on the page opens its card at once, with the cursor in the comment (on a phone the keyboard opens too).
  private notePage(view: FileView): void {
    const session = this.sessions.get(view);
    const pdf = view.file?.path;
    if (!session || !pdf) return;
    const place: Place = { page: session.viewer.currentPage };
    this.run(async () => {
      const written = await this.add(view, [{ colour: this.lastColour, place, quote: "", comment: "" }]);
      if (written[0]) this.openCard(view, pdf, written[0], true);
    });
  }

  private async add(view: FileView, items: NewAnnotation[]): Promise<Written[]> {
    const pdf = view.file?.path;
    if (!pdf || items.length === 0) return [];
    this.lastColour = items[0].colour;
    const session = this.sessions.get(view);
    return this.notes.add(pdf, items, session ? heightOn(session.viewer) : undefined);
  }

  private tapped(view: FileView, tap: Tap): void {
    if (!isWritten(tap.annotation)) return;
    const pdf = view.file?.path;
    if (!pdf) return;
    // With a mouse the cursor goes into the comment; on a touch screen the keyboard stays shut until the comment is tapped.
    this.openCard(view, pdf, tap.annotation, !isTouchScreen(view.containerEl.ownerDocument), tap.box);
    for (const panel of this.livePanels()) panel.reveal(tap.annotation);
  }

  private openCard(view: FileView, pdf: string, target: Written, focus: boolean, anchor?: Box): void {
    const session = this.sessions.get(view);
    if (!session) return;
    const box = anchor ?? session.painter.boxOf(target) ?? edgeBox(view);
    this.cardView = view;
    this.card.show({ pdf, target, anchor: box, bounds: session.viewer.area(), focus, scroll: session.viewer.el });
  }

  // A deletion that undo took back: its notice has no undo to offer any more.
  private hideTakenBack(pdf: string): void {
    const deletion = this.deletion;
    if (!deletion || deletion.pdf !== pdf) return;
    if (!this.notes.of(pdf).some((w) => sameAnnotation(w, deletion.target))) return;
    deletion.notice.hide();
    this.deletion = undefined;
  }

  // The annotation as the note holds it now: a change may have given it an id, or moved it.
  private fresh(pdf: string, target: Written): Written {
    return (
      this.notes.of(pdf).find((w) => (target.id !== "" ? w.id === target.id : w.note === target.note && samePlace(w.place, target.place) && w.quote === target.quote)) ??
      target
    );
  }

  private async commentOf(pdf: string, target: Written, text: string): Promise<Written | undefined> {
    let saved: boolean;
    try {
      saved = await this.notes.comment(pdf, this.fresh(pdf, target), text);
    } catch {
      throw new Unsaved(text, target);
    }
    if (!saved) throw new Gone(text, target);
    this.unsaved.delete(keyOf(target));
    return this.fresh(pdf, target);
  }

  private async recolourOf(pdf: string, target: Written, colour: Colour): Promise<void> {
    this.lastColour = colour;
    if (!(await this.notes.recolour(pdf, this.fresh(pdf, target), colour))) throw new Gone();
  }

  // The notice takes back exactly this deletion, through the function that the removal gives.
  private async removeOf(pdf: string, target: Written): Promise<void> {
    const fresh = this.fresh(pdf, target);
    const takeBack = await this.notes.remove(pdf, fresh);
    if (!takeBack) throw new Gone();
    this.deletion?.notice.hide();
    const notice = notify("Annotation deleted.", "Undo", () =>
      this.run(async () => {
        if (!(await takeBack())) new Notice("Nothing to undo.");
        this.deletion = undefined;
        notice.hide();
      }),
    );
    this.deletion = { pdf, target: fresh, notice };
  }

  private async copyLinkOf(pdf: string, target: Written): Promise<void> {
    await this.copy(this.linkFor(pdf, target.place, this.fresh(pdf, target)));
  }

  private async copy(text: string): Promise<void> {
    if (text === "") return;
    try {
      await navigator.clipboard.writeText(text);
      new Notice("Link copied.");
    } catch {
      new Notice("The link could not be copied.");
    }
  }

  // The link to the block of an annotation, else to its place in the PDF, in the user's link style.
  private linkFor(pdf: string, place: Place, block?: Written): string {
    const note = block && block.id !== "" ? this.app.vault.getFileByPath(this.notes.currentPath(block.note)) : null;
    if (block && note) return this.app.fileManager.generateMarkdownLink(note, "", `#^${block.id}`);
    const file = this.app.vault.getFileByPath(pdf);
    if (!file) return "";
    return this.app.fileManager.generateMarkdownLink(file, "", `#${placeToSub(place)}`, `Page ${place.page}`);
  }

  private async openBlock(target: Written): Promise<void> {
    const path = this.notes.currentPath(target.note);
    await this.showNote(path, target.id !== "" ? `${path}#^${target.id}` : path);
  }

  private async openPdfNote(pdf: string): Promise<void> {
    const note = this.notes.noteOf(pdf);
    if (note === undefined) {
      new Notice("This PDF has no notes yet.");
      return;
    }
    await this.showNote(this.notes.currentPath(note), note);
  }

  // A note opens in the tab where it is shown already, else in a new tab. Its PDF's tab is never taken.
  private async showNote(path: string, link: string): Promise<void> {
    const open = this.app.workspace.getLeavesOfType("markdown").find((leaf) => (leaf.view as FileView).file?.path === path);
    if (!open) {
      await this.app.workspace.openLinkText(link, "", "tab");
      return;
    }
    await this.app.workspace.revealLeaf(open);
    this.app.workspace.setActiveLeaf(open, { focus: true });
    await this.app.workspace.openLinkText(link, "", false);
  }

  // Goes to the place of an annotation in its PDF, and shows the highlight there for a moment.
  private jump(pdf: string, target: Written): void {
    this.flashWanted = { pdf, target };
    this.run(async () => {
      await this.app.workspace.openLinkText(`${pdf}#${placeToSub(target.place)}`, "", false);
      this.flushFlash();
    });
  }

  private flushFlash(): void {
    const wanted = this.flashWanted;
    if (!wanted) return;
    for (const session of this.sessions.values()) {
      if (pathOf(session) !== wanted.pdf) continue;
      session.painter.flash(wanted.target);
      this.flashWanted = undefined;
    }
  }

  private async openPanel(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(PANEL_VIEW)[0];
    let leaf: WorkspaceLeaf | null = existing ?? this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    if (!existing) await leaf.setViewState({ type: PANEL_VIEW, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  private panelHost(): PanelHost {
    return {
      notes: this.notes,
      pdf: () => this.activePdf,
      jump: (pdf, target) => this.jump(pdf, target),
      recolour: (pdf, target, colour) => this.run(() => this.recolourOf(pdf, target, colour)),
      comment: (pdf, target, text) => this.run(() => this.commentOf(pdf, target, text)),
      copy: (pdf, target) => this.run(() => this.copyLinkOf(pdf, target)),
      openNote: (_pdf, target) => this.run(() => this.openBlock(target)),
      openPdfNote: (pdf) => this.run(() => this.openPdfNote(pdf)),
      remove: (pdf, target) => this.run(() => this.removeOf(pdf, target)),
    };
  }

  // The menu of a PDF tab ("More options") has the three actions too: the header buttons are hidden in a narrow pane.
  private fileMenu(menu: Menu, file: TAbstractFile, source: string, leaf: WorkspaceLeaf | null | undefined): void {
    if (!(file instanceof TFile) || file.extension !== "pdf") return;
    if (source === "more-options" && leaf?.view.getViewType() === "pdf") {
      const view = leaf.view as FileView;
      menu.addItem((item) => item.setTitle("Notes of this PDF").setIcon("list").onClick(() => this.run(() => this.openPanel())));
      menu.addItem((item) => item.setTitle("Mark an area").setIcon("scan").onClick(() => this.startArea(view)));
      menu.addItem((item) => item.setTitle("Note on this page").setIcon("sticky-note").onClick(() => this.notePage(view)));
    }
    if (this.notes.noteOf(file.path) === undefined) return;
    menu.addItem((item) => item.setTitle("Open its notes").setIcon("file-text").onClick(() => this.run(() => this.openPdfNote(file.path))));
  }

  private created(file: TAbstractFile): void {
    if (file instanceof TFile && file.extension === "md") this.run(() => this.notes.refresh(file.path));
  }

  private deleted(file: TAbstractFile): void {
    if (file instanceof TFile && file.extension === "md") this.notes.forget(file.path);
  }

  private renamed(file: TAbstractFile, from: string): void {
    if (!(file instanceof TFile)) return;
    if (file.extension === "md") {
      this.notes.noteMoved(from, file.path);
    } else if (file.extension === "pdf") {
      if (this.activePdf === from) this.activePdf = file.path;
      this.run(async () => {
        await this.notes.pdfMoved(from, file.path);
        this.refreshPanels();
      });
    }
  }

  private edited(file: TFile): void {
    if (file.extension === "md") this.run(() => this.notes.refresh(file.path));
  }

  // Every PDF's notes are read at start, so the menu and the panel know them before the PDF is opened.
  private async loadAll(): Promise<void> {
    await this.notes.loadAll(this.app.vault.getFiles().filter((file) => file.extension === "pdf").map((file) => file.path));
  }

  // Starts a job that a click, a key or an event began. A job that fails shows a notice; it is never silent.
  private run(job: () => Promise<unknown>): void {
    let pending: Promise<unknown>;
    try {
      pending = job();
    } catch (error) {
      this.failed(error);
      return;
    }
    pending.catch((error: unknown) => this.failed(error));
  }

  // What a change that did not happen shows. A comment that was typed is given back in the notice. A new failure
  // replaces the notice of the last one, so a card whose jobs all fail shows one notice, not three.
  private failed(error: unknown): void {
    if (error instanceof Gone || error instanceof Unsaved) {
      if (error.target && error.typed.trim() !== "") this.unsaved.set(keyOf(error.target), error.typed);
      const head = error instanceof Gone ? "This annotation is gone from its note." : "The change could not be saved.";
      this.showFailure(`${head}${this.givenBack()}`, 20000);
      return;
    }
    console.error("PDF Reading Notes:", error);
    // A later change that fails (a colour, say) keeps the comment the vault refused, so the notice does not lose it.
    this.showFailure(`The change could not be saved. The note may be read-only, or another program may have changed it.${this.givenBack()}`, 12000);
  }

  private showFailure(message: string, ms: number): void {
    this.failure?.hide();
    this.failure = new Notice(message, ms);
  }

  // The comments the vault refused, in the words of the notice.
  private givenBack(): string {
    const texts = [...this.unsaved.values()].map((text) => `"${text.slice(0, 400)}"`);
    if (texts.length === 0) return "";
    return texts.length === 1 ? ` The comment was not saved. Your text: ${texts[0]}` : ` These comments were not saved. Your texts: ${texts.join(" and ")}`;
  }

  private noticeNoViewer(): void {
    if (this.warnedNoViewer) return;
    this.warnedNoViewer = true;
    new Notice("This Obsidian cannot show highlights in PDFs. The notes are safe and can still be read.", 12000);
  }

  private noticeScan(): void {
    new Notice('This page has no text to select. Use "Mark an area" to mark a figure or a scan.', 10000);
  }
}

function pathOf(session: Session): string | undefined {
  return session.view.file?.path;
}

// What tells one annotation from another while its comment waits to be saved.
function keyOf(target: Written): string {
  return target.id !== "" ? target.id : `${target.note}:${target.line}`;
}

function isWritten(annotation: Annotation): annotation is Written {
  return "note" in annotation;
}

// Items for the notes from the selection, each widened to whole words and quoted from its lines.
function itemsOf(parts: SelectedPart[], colour: Colour): NewAnnotation[] {
  return parts.map((part) => {
    const { texts, breaks } = itemTexts(part.page);
    const widened = widenPart(texts, part.selection, part.lines, breaks);
    const pageLines = textLines(part.page.items().map((item) => ({ text: item.el.textContent ?? "", box: item.el.getBoundingClientRect() })));
    return {
      colour,
      place: { page: part.page.number, selection: widened.selection },
      quote: quoteFromLines(widened.lines, pageWords(pageLines)),
      comment: "",
    };
  });
}

// The text of each item of a page, by item index (the selection numbers point into it), and whether an item
// starts a new word: a word does not run on across a line break or from one cell of a table to the next.
function itemTexts(page: PdfPage): { texts: string[]; breaks: boolean[] } {
  const texts: string[] = [];
  const breaks: boolean[] = [];
  let previous: Box | undefined;
  for (const item of page.items()) {
    const box = item.el.getBoundingClientRect();
    texts[item.index] = item.el.textContent ?? "";
    breaks[item.index] = previous !== undefined && jointOf(previous, box) !== "word";
    previous = box;
  }
  return { texts: Array.from(texts, (text) => text ?? ""), breaks: Array.from(breaks, (b) => b === true) };
}

// The height of an annotation on its page, for the reading order of the notes. Undefined when its page is not shown.
function heightOn(viewer: PdfViewer): (a: Annotation) => number | undefined {
  return (a) => {
    const page = viewer.page(a.place.page);
    if (!page) return undefined;
    const top = page.el.getBoundingClientRect().top;
    if (a.place.rect) return page.toView(a.place.rect).top;
    const first = a.place.selection?.[0];
    const item = page.items().find((found) => found.index === first);
    return item ? item.el.getBoundingClientRect().top - top : undefined;
  };
}

function edgeBox(view: FileView): Box {
  const r = view.containerEl.getBoundingClientRect();
  return { left: r.left + 40, top: r.top + 40, right: r.left + 40, bottom: r.top + 40 };
}

// A notice with one button, for the undo after a deletion.
function notify(message: string, label: string, onClick: () => void): Notice {
  const fragment = document.createDocumentFragment();
  fragment.append(`${message} `);
  const button = document.createElement("button");
  button.className = "prn-notice-action";
  button.textContent = label;
  button.addEventListener("click", onClick);
  fragment.append(button);
  return new Notice(fragment, DELETE_UNDO_MS);
}

function typingNow(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}
