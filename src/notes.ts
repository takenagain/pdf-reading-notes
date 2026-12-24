// The notes of the PDFs: which note belongs to a PDF, reading and writing its blocks, undo, renames, and the
// signal that a PDF's annotations changed. Every write reads the note's text inside vault.process, so a change
// made meanwhile by Obsidian or by sync is kept and only the own block changes.
import { type Annotation, type Colour, type Place, type Written, placeToSub, samePlace, sortAnnotations } from "./annotation";
import { type Change, type Edit, History, textAfterStep } from "./history";
import {
  type Block,
  eolOf,
  findBlock,
  firstLink,
  insertBlock,
  linkParts,
  neighbours,
  newBlockId,
  normaliseComment,
  readBlocks,
  removeBlock,
  renderBlock,
  rewriteBlock,
} from "./note-text";
import { Signal } from "./signal";

// What the notes need from Obsidian. The plugin's main file implements it with the vault, the metadata cache and
// the file manager. Only process writes a note; read and the metadata may lag behind the file.
export interface NotesHost {
  notePaths(): string[]; // every Markdown file
  annotatesOf(note: string): string[] | undefined; // raw values of the property "annotates"; undefined: no entry yet
  resolve(target: string, from: string): string | undefined; // the file a link points to, seen from a note
  linkTo(file: string, from: string, subpath: string, alias: string): string; // the link Obsidian makes
  exists(path: string): boolean;
  read(path: string): Promise<string | undefined>;
  process(path: string, change: (text: string) => string): Promise<string | undefined>; // undefined: the file is gone
  create(path: string, text: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
}

export type NewAnnotation = Omit<Annotation, "id">;

interface NoteState {
  text: string;
  blocks: Block[];
  annotates: string[]; // PDF paths the property names, resolved when the note was read
}

interface Plan {
  after: string;
  undo: Edit;
  redo: Edit;
}

// done: the note changed; same: it already was so; absent: the annotation or its note is not there.
type Status = "done" | "same" | "absent" | "missing";

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

// Work in one go is kept under this many milliseconds, then the window gets a turn.
const YIELD_MS = 20;

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

export class PdfNotes {
  readonly changed = new Signal<string>();
  private readonly notes = new Map<string, NoteState>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly histories = new Map<string, History>();
  private readonly oldPaths = new Map<string, string[]>(); // names a PDF had; links are rewritten after a rename
  private readonly moves = new Map<string, string>(); // where a note went, for changes that were made before the move
  private readonly pdfMoves = new Map<string, string>(); // where a PDF went, for calls that still name its old path
  private readonly loads = new Map<string, Promise<void>>(); // the reading of a PDF's notes, once started

  constructor(
    private readonly host: NotesHost,
    private readonly random: () => number = Math.random,
  ) {}

  // The annotations of a PDF in reading order, from what is known now. Empty before load.
  of(pdf: string): Written[] {
    const now = this.currentPdf(pdf);
    const out: Written[] = [];
    const ids = new Set<string>();
    for (const { path, state } of this.notesOf(now)) {
      for (const block of state.blocks) {
        if (!this.pointsTo(block, path, now)) continue;
        if (block.id !== "") {
          if (ids.has(block.id)) continue;
          ids.add(block.id);
        }
        out.push(block);
      }
    }
    return sortAnnotations(out);
  }

  noteOf(pdf: string): string | undefined {
    return this.notesOf(this.currentPdf(pdf))[0]?.path;
  }

  // The PDF as it is now. A path the PDF had before a rename or move leads to it, unless a file is there now.
  currentPdf(pdf: string): string {
    let now = pdf;
    while (!this.host.exists(now) && this.pdfMoves.has(now)) now = this.pdfMoves.get(now) ?? now;
    return now;
  }

  // Reads the notes of the PDF. Every other call waits for this, so that nothing is added to a note not yet read.
  async load(pdf: string): Promise<Written[]> {
    const now = this.currentPdf(pdf);
    await this.read(now);
    this.changed.emit(now);
    return this.of(now);
  }

  // The notes of many PDFs, read in one pass over the notes: each note is read once, however many PDFs it names.
  // It gives the window time between notes, so that a vault of many PDFs does not stop it.
  async loadAll(pdfs: readonly string[]): Promise<void> {
    const wanted = unique(pdfs.map((pdf) => this.currentPdf(pdf)));
    const named = new Map<string, Set<string>>(); // note path -> PDFs it belongs to
    const want = (note: string, pdf: string) => named.set(note, (named.get(note) ?? new Set<string>()).add(pdf));
    const known = new Set(wanted);
    for (const path of this.host.notePaths()) {
      for (const pdf of this.annotatesOf(path)) if (known.has(pdf)) want(path, pdf);
    }
    for (const pdf of wanted) {
      const note = this.defaultNote(pdf);
      if (this.host.exists(note)) want(note, pdf);
    }
    const job = (async () => {
      let since = Date.now();
      for (const path of named.keys()) {
        await this.queued(path, async () => {
          const { note, text } = await this.readNote(path);
          if (text === undefined) this.notes.delete(note);
          else this.remember(note, text);
        });
        if (Date.now() - since > YIELD_MS) {
          await new Promise((done) => setTimeout(done, 0));
          since = Date.now();
        }
      }
    })();
    for (const pdf of wanted) this.loads.set(pdf, job);
    await job;
    for (const pdf of wanted) this.changed.emit(pdf);
  }

  private read(pdf: string): Promise<void> {
    const job = this.readNotesOf(pdf);
    this.loads.set(pdf, job);
    return job;
  }

  private async readNotesOf(pdf: string): Promise<void> {
    for (const path of this.candidates(pdf)) {
      await this.queued(path, async () => {
        let found: { note: string; text: string | undefined };
        try {
          found = await this.readNote(path);
        } catch (error) {
          // The index can still list a note at the path it had before the plugin moved it: its state went along
          // with the move, so the path is not read.
          if (this.moves.has(path)) return;
          throw error;
        }
        if (found.text === undefined) this.notes.delete(found.note);
        else this.remember(found.note, found.text);
      });
    }
  }

  // The text of a note, with the path it has when the reading is done: it may be renamed meanwhile, and its text
  // must not be kept under the path it left.
  private async readNote(path: string): Promise<{ note: string; text: string | undefined }> {
    const before = this.moves.get(path);
    const text = await this.host.read(path);
    return { note: this.moves.get(path) === before ? path : this.currentPath(path), text };
  }

  private ready(pdf: string): Promise<void> {
    return this.loads.get(pdf) ?? this.read(pdf);
  }

  // Every change of a PDF and every undo or redo of it runs one after the other, in the order they were asked for,
  // with the history step of the change in the same entry. The step taken by an undo is then the one that was
  // there when the undo was asked for, and a step that finds nothing to do is dropped before the next change pushes.
  private onPdf<T>(pdf: string, job: (now: string) => Promise<T>): Promise<T> {
    return this.queued(this.currentPdf(pdf), () => {
      const now = this.currentPdf(pdf);
      return job(now);
    });
  }

  async add(pdf: string, items: NewAnnotation[], height?: (a: Annotation) => number | undefined): Promise<Written[]> {
    return this.onPdf(pdf, async (now) => {
      await this.ready(now);
      return this.addNow(now, items, height);
    });
  }

  private async addNow(pdf: string, items: NewAnnotation[], height?: (a: Annotation) => number | undefined): Promise<Written[]> {
    const written: Written[] = [];
    const fresh: NewAnnotation[] = [];
    let changed = false;
    for (const item of items) {
      // A note on the page has no place of its own on the page, so a second one is a second note.
      const onPage = item.place.selection !== undefined || item.place.rect !== undefined;
      const existing = onPage ? this.of(pdf).find((w) => samePlace(w.place, item.place)) : undefined;
      if (!existing) {
        fresh.push(item);
        continue;
      }
      const status = await this.recolourWith(pdf, existing, item.colour);
      changed ||= status === "done";
      // The block as it is now: it may have got its id just now, and a block without one is found by its place.
      written.push(this.of(pdf).find((w) => (existing.id !== "" ? w.id === existing.id : samePlace(w.place, existing.place))) ?? existing);
    }
    if (fresh.length > 0) {
      const added = await this.insertNew(pdf, fresh, height);
      changed ||= added.length > 0;
      written.push(...added);
    }
    if (changed) this.changed.emit(this.currentPdf(pdf));
    return written;
  }

  async recolour(pdf: string, target: Written, colour: Colour): Promise<boolean> {
    return this.onPdf(pdf, async (now) => {
      await this.ready(now);
      return this.finish(now, await this.recolourWith(now, target, colour));
    });
  }

  async comment(pdf: string, target: Written, text: string): Promise<boolean> {
    return this.onPdf(pdf, async (now) => {
      await this.ready(now);
      const value = normaliseComment(text);
      const status = await this.change(now, this.holder(now, target), (current, note) => {
        const block = findBlock(readBlocks(current, note), target);
        if (!block) return undefined;
        if (block.comment === value) return "same";
        const id = block.id !== "" ? block.id : this.freshId(current, note);
        const after = rewriteBlock(current, block, { comment: value, id });
        return {
          after,
          undo: (t) => this.editById(t, note, id, { comment: block.comment }, block.place),
          redo: (t) => this.editById(t, note, id, { comment: value }, block.place),
        };
      });
      return this.finish(now, status);
    });
  }

  // Deletes the annotation. Undefined when it is gone; else a function that takes this deletion back, whatever was
  // changed after it. Once that ran, the deletion is no longer a step that undo takes back a second time.
  async remove(pdf: string, target: Written): Promise<(() => Promise<boolean>) | undefined> {
    return this.onPdf(pdf, async (now) => {
      await this.ready(now);
      const keep: { step?: Change } = {};
      const status = await this.change(now, this.holder(now, target), (current, note) => {
        const block = findBlock(readBlocks(current, note), target);
        if (!block) return undefined;
        const raw = current.slice(block.from, block.to);
        const annotation: Annotation = { id: block.id, colour: block.colour, place: block.place, quote: block.quote, comment: block.comment };
        return {
          after: removeBlock(current, block),
          // The steps look up the names when they run: the PDF and the note may have been renamed since.
          undo: (t) => this.reinsert(t, this.currentPath(note), this.currentPdf(now), raw, annotation),
          redo: (t) => this.removeFound(t, note, target),
        };
      }, keep);
      if (status !== "done" || !keep.step) return undefined;
      this.finish(now, status);
      const step = keep.step;
      return () => this.takeBack(now, step);
    });
  }

  // Takes back one change that the caller undid itself, with its own edit on the note as it is now.
  private takeBack(pdf: string, step: Change): Promise<boolean> {
    return this.onPdf(pdf, async (now) => {
      if (!this.historyOf(now).undone(step)) return false;
      const status = await this.apply(step, true);
      if (status === "done") this.changed.emit(now);
      return status === "done";
    });
  }

  async undo(pdf: string): Promise<boolean> {
    return this.replay(pdf, true);
  }

  async redo(pdf: string): Promise<boolean> {
    return this.replay(pdf, false);
  }

  // A note was changed from outside (by sync, by hand, or by Obsidian), or its property was read again by the
  // metadata cache. Emits once per PDF that it affects.
  refresh(changed: string): Promise<void> {
    return this.queued(changed, async () => {
      const { note: path, text } = await this.readNote(changed);
      if (text === undefined) {
        this.forget(path);
        return;
      }
      const old = this.notes.get(path);
      if (!old && readBlocks(text, path).length === 0 && (this.host.annotatesOf(path) ?? []).length === 0) return;
      const before = old ? this.pdfsOf(old.blocks, path, old.annotates) : [];
      this.remember(path, text);
      const now = this.notes.get(path);
      const after = now ? this.pdfsOf(now.blocks, path, now.annotates) : [];
      if (old?.text === text && [...before].sort().join("\n") === [...after].sort().join("\n")) return;
      for (const pdf of unique([...before, ...after])) this.changed.emit(pdf);
    });
  }

  // A note is gone: its annotations are no longer known.
  forget(path: string): void {
    const old = this.notes.get(path);
    if (!old) return;
    this.notes.delete(path);
    for (const pdf of this.pdfsOf(old.blocks, path, old.annotates)) this.changed.emit(pdf);
  }

  // A note was renamed or moved: its state and its undo steps follow it.
  noteMoved(from: string, to: string): void {
    this.moves.set(from, to);
    const state = this.notes.get(from);
    if (state) {
      this.notes.delete(from);
      // The blocks name the note they are in, so they name the new path too.
      this.notes.set(to, { ...state, blocks: state.blocks.map((b) => ({ ...b, note: to })) });
    }
    for (const history of this.histories.values()) history.moveNote(from, to);
  }

  // A PDF was renamed or moved. Its note at the default place moves along.
  async pdfMoved(from: string, to: string): Promise<void> {
    const note = this.noteOf(from);
    this.pdfMoves.delete(to);
    this.pdfMoves.set(from, to);
    const job = this.loads.get(from);
    if (job) {
      this.loads.delete(from);
      this.loads.set(to, job);
    }
    // A change asked for under the old name comes before one asked for under the new name.
    const waiting = this.queues.get(from);
    if (waiting) this.queues.set(to, Promise.allSettled([waiting, this.queues.get(to)]));
    this.oldPaths.set(to, [...(this.oldPaths.get(from) ?? []), from]);
    this.oldPaths.delete(from);
    const history = this.histories.get(from);
    if (history) {
      this.histories.delete(from);
      this.histories.set(to, history);
    }
    for (const state of this.notes.values()) state.annotates = unique(state.annotates.map((p) => (p === from ? to : p)));
    if (note !== undefined && note === this.defaultNote(from) && !this.host.exists(this.defaultNote(to))) {
      const target = this.freePath(this.defaultNote(to));
      await this.queued(note, () => this.host.move(note, target));
      // A note that is gone (its deletion not yet seen) did not move: its state goes, not the state at the new path.
      if (this.host.exists(target)) this.noteMoved(note, target);
      else this.forget(note);
    }
    this.changed.emit(to);
  }

  // The note of a PDF at the default place: the PDF's folder, or its parent when it is called "attachments".
  defaultNote(pdf: string): string {
    const slash = pdf.lastIndexOf("/");
    const parts = slash < 0 ? [] : pdf.slice(0, slash).split("/");
    if (parts[parts.length - 1] === "attachments") parts.pop();
    const name = `${basename(pdf).replace(/\.pdf$/i, "")} notes.md`;
    return [...parts, name].join("/");
  }

  // The notes that may belong to the PDF: the ones whose property names it, the one at the default place, and the
  // ones read so far that name it.
  private candidates(pdf: string): string[] {
    const found = new Set<string>();
    for (const path of this.host.notePaths()) {
      if (this.annotatesOf(path).includes(pdf)) found.add(path);
    }
    const defaultPath = this.defaultNote(pdf);
    if (this.host.exists(defaultPath)) found.add(defaultPath);
    for (const [path, state] of this.notes) {
      if (state.annotates.includes(pdf)) found.add(path);
    }
    return [...found];
  }

  // The PDFs the property names. No entry in the metadata cache yet is not the same as an entry without the
  // property: the PDFs the note had stay (while they exist). An entry without the property names none. A name
  // that no longer resolves right after a rename of the PDF also keeps the PDFs the note had.
  private annotatesOf(note: string, previous: readonly string[] = []): string[] {
    const raws = this.host.annotatesOf(note);
    if (raws === undefined) return previous.filter((p) => this.host.exists(p));
    const found = raws.map((raw) => this.host.resolve(linkParts(raw)?.target ?? raw.trim(), note));
    const known = found.filter((p): p is string => p !== undefined);
    const lagging = known.length < raws.length;
    return unique([...known, ...(lagging ? previous.filter((p) => this.host.exists(p)) : [])]);
  }

  // After an own write the PDFs the note names are kept: the metadata cache may not have caught up yet.
  private remember(path: string, text: string, own = false): void {
    this.moves.delete(path); // a file at a path that was left is a new file
    const previous = this.notes.get(path)?.annotates ?? [];
    const annotates = own && this.notes.has(path) ? previous : this.annotatesOf(path, previous);
    this.notes.set(path, { text, blocks: readBlocks(text, path), annotates });
  }

  // A block points to a PDF when its link resolves to it. A link to a name that the PDF had before a rename, which
  // Obsidian has not yet rewritten, points to it too.
  private pointsTo(block: Block, note: string, pdf: string): boolean {
    const file = this.host.resolve(block.target, note);
    if (file !== undefined) return file === pdf;
    return (this.oldPaths.get(pdf) ?? []).some((old) => block.target === old || block.target === basename(old));
  }

  private pdfsOf(blocks: readonly Block[], note: string, annotates: readonly string[]): string[] {
    const fromBlocks = blocks.map((b) => this.host.resolve(b.target, note)).filter((p): p is string => p !== undefined);
    return unique([...fromBlocks, ...annotates]);
  }

  // A note belongs to a PDF when its property names it, or when it is the note at the default place and holds callouts
  // that link to the PDF (a note whose property was damaged by hand). A note elsewhere with such callouts does not.
  private notesOf(pdf: string): { path: string; state: NoteState }[] {
    const defaultPath = this.defaultNote(pdf);
    const belonging = [...this.notes]
      .filter(
        ([path, state]) =>
          state.annotates.includes(pdf) || (path === defaultPath && state.blocks.some((b) => this.pointsTo(b, path, pdf))),
      )
      .map(([path, state]) => ({ path, state }));
    return belonging.sort((a, b) => {
      const byDefault = Number(a.path !== defaultPath) - Number(b.path !== defaultPath);
      return byDefault || a.path.length - b.path.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    });
  }

  private historyOf(pdf: string): History {
    const now = this.currentPdf(pdf);
    let history = this.histories.get(now);
    if (!history) {
      history = new History();
      this.histories.set(now, history);
    }
    return history;
  }

  private queued<T>(note: string, job: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(note) ?? Promise.resolve()).catch(() => undefined).then(job);
    this.queues.set(note, next);
    return next;
  }

  // The path a note has now: it follows the renames that were seen since it was read.
  currentPath(note: string): string {
    let path = note;
    for (let next = this.moves.get(path); next !== undefined; next = this.moves.get(path)) path = next;
    return path;
  }

  private freshId(text: string, note: string): string {
    return newBlockId(new Set(readBlocks(text, note).map((b) => b.id)), this.random);
  }

  private freePath(base: string): string {
    if (!this.host.exists(base)) return base;
    const stem = base.slice(0, -".md".length);
    for (let n = 2; ; n++) {
      const candidate = `${stem} ${n}.md`;
      if (!this.host.exists(candidate)) return candidate;
    }
  }

  private finish(pdf: string, status: Status): boolean {
    if (status === "done") this.changed.emit(this.currentPdf(pdf));
    return status === "done" || status === "same";
  }

  // The note that holds the annotation, by its block id: the first of the notes of the PDF in the order they are
  // shown in, so that a change goes where the annotation is shown (a copy of the note from a sync conflict may hold
  // the same id). Else the note the caller named, if it belongs to the PDF; undefined when it does not.
  private holder(pdf: string, target: Written): string | undefined {
    const shown = this.notesOf(pdf);
    if (target.id !== "") {
      const found = shown.find(({ state }) => state.blocks.some((b) => b.id === target.id));
      if (found) return found.path;
    }
    const note = this.currentPath(target.note);
    return shown.some(({ path }) => path === note) ? note : undefined;
  }

  private recolourWith(pdf: string, target: Written, colour: Colour): Promise<Status> {
    return this.change(pdf, this.holder(pdf, target), (current, note) => {
      const block = findBlock(readBlocks(current, note), target);
      if (!block) return undefined;
      if (block.colour === colour) return "same";
      const id = block.id !== "" ? block.id : this.freshId(current, note);
      const old = block.colour;
      return {
        after: rewriteBlock(current, block, { colour, id }),
        undo: (t) => this.editById(t, note, id, { colour: old }, block.place),
        redo: (t) => this.editById(t, note, id, { colour }, block.place),
      };
    });
  }

  // Runs one change on the note, serialised with the other changes of the note. The plan is made from the text
  // that vault.process hands over, so nothing written meanwhile is lost. The note's path is looked up when the
  // change runs, because a rename of the PDF may have moved the note meanwhile.
  private change(
    pdf: string,
    note: string | undefined,
    plan: (text: string, path: string) => Plan | "same" | undefined,
    keep?: { step?: Change },
  ): Promise<Status> {
    // No note of the PDF holds the annotation: nothing to change.
    if (note === undefined) return Promise.resolve("absent");
    return this.queued(note, async (): Promise<Status> => {
      const path = this.currentPath(note);
      let outcome: Plan | "same" | undefined;
      let before = "";
      const after = await this.host.process(path, (current) => {
        before = current;
        outcome = plan(current, path);
        return outcome !== undefined && outcome !== "same" ? outcome.after : current;
      });
      if (after === undefined) {
        this.forget(path);
        return "missing";
      }
      if (outcome === undefined) return "absent";
      if (outcome === "same") return "same";
      // The note may have been renamed while the write ran: its state and its step are kept under the new path.
      const now = this.currentPath(path);
      this.remember(now, after, true);
      const step: Change = { note: now, pdf, before, after, undo: outcome.undo, redo: outcome.redo };
      if (keep) keep.step = step;
      this.historyOf(pdf).push(step);
      return "done";
    });
  }

  // Takes the next step and writes it. A step that finds nothing to change is dropped, and the one before it is
  // tried, so that one key press does something visible while there is a step that can.
  private replay(pdf: string, undo: boolean): Promise<boolean> {
    return this.onPdf(pdf, async (now) => {
      const history = this.historyOf(now);
      for (;;) {
        const change = undo ? history.takeUndo() : history.takeRedo();
        if (!change) return false;
        const status = await this.apply(change, undo);
        if (status === "done") {
          this.changed.emit(now);
          return true;
        }
        history.discardTaken(undo);
      }
    });
  }

  // Writes one step of the history, or its undo, on the note as it is now.
  private apply(change: Change, undo: boolean): Promise<Status> {
    return this.queued(change.note, async (): Promise<Status> => {
      const path = this.currentPath(change.note);
      let changed = false;
      const relink = (text: string) => this.relinkOldNames(text, path, this.currentPdf(change.pdf));
      const after = await this.host.process(path, (current) => {
        const next = textAfterStep(change, current, undo, relink);
        changed = next !== current;
        return next;
      });
      if (after === undefined) {
        this.forget(path);
        return "missing";
      }
      if (!changed) return "same";
      this.remember(this.currentPath(path), after, true);
      return "done";
    });
  }

  // Adds the annotations to the note of the PDF, or to a new one when there is none or it was deleted meanwhile.
  private async insertNew(pdf: string, items: NewAnnotation[], height?: (a: Annotation) => number | undefined): Promise<Written[]> {
    // A note at the default place that came after the start (by sync, or made by hand) may not be read yet.
    if (this.noteOf(pdf) === undefined && this.host.exists(this.defaultNote(pdf))) await this.readNotesOf(pdf);
    let path = this.noteOf(pdf) ?? (await this.createNote(pdf));
    for (let attempt = 0; attempt < 2; attempt++) {
      // The note may be renamed while the change waits for its turn.
      const written = await this.queued(path, () => this.insertInto(pdf, this.currentPath(path), items, height));
      if (written) return written;
      this.forget(path);
      path = await this.createNote(pdf);
    }
    return [];
  }

  // Undefined when the note is gone. One change for all the items, so that one undo takes them all back.
  private async insertInto(pdf: string, path: string, items: NewAnnotation[], height?: (a: Annotation) => number | undefined): Promise<Written[] | undefined> {
    const heights = new Map<string, number | undefined>(); // by place, as they were on the page
    const measure = (a: Annotation): number | undefined => {
      const place = placeToSub(a.place);
      if (!heights.has(place)) heights.set(place, height?.(a));
      return heights.get(place);
    };
    let added: Annotation[] = [];
    let before = "";
    const after = await this.host.process(path, (current) => {
      before = current;
      const taken = new Set(readBlocks(current, path).map((b) => b.id));
      added = items.map((item) => {
        const id = newBlockId(taken, this.random);
        taken.add(id);
        return { ...item, id };
      });
      return this.insertAll(current, path, pdf, added, measure);
    });
    if (after === undefined) return undefined;
    this.remember(path, after, true);
    this.historyOf(pdf).push({ note: path, pdf, before, after, ...this.insertion(pdf, path, added, heights) });
    const ids = added.map((a) => a.id);
    return readBlocks(after, path).filter((b) => ids.includes(b.id));
  }

  // The edits of an insertion's undo step. They get the heights that were measured, not the function that measures
  // them: that one holds the PDF's viewer, which would then stay in memory as long as the step, long after the PDF
  // was closed. It is a method of its own because functions made in one place share all that any of them uses.
  private insertion(pdf: string, path: string, added: readonly Annotation[], heights: ReadonlyMap<string, number | undefined>): Pick<Plan, "undo" | "redo"> {
    const ids = added.map((a) => a.id);
    return {
      undo: (t) => this.removeAll(t, path, ids),
      // The steps look up the names when they run: the PDF and the note may have been renamed since.
      redo: (t) => this.insertAll(t, this.currentPath(path), this.currentPdf(pdf), added, (a) => heights.get(placeToSub(a.place))),
    };
  }

  private insertAll(text: string, note: string, pdf: string, list: readonly Annotation[], height: (a: Annotation) => number | undefined): string {
    let out = text;
    for (const a of list) {
      const blocks = readBlocks(out, note);
      if (a.id !== "" && blocks.some((b) => b.id === a.id)) continue;
      const link = this.host.linkTo(pdf, note, `#${placeToSub(a.place)}`, `Page ${a.place.page}`);
      const own = blocks.filter((b) => this.pointsTo(b, note, pdf));
      const { before, after } = neighbours(own, a, height);
      out = insertBlock(out, renderBlock(a, link, eolOf(out)), before, after);
    }
    return out;
  }

  private removeAll(text: string, note: string, ids: readonly string[]): string {
    let out = text;
    for (const id of ids) out = this.removeById(out, note, id);
    return out;
  }

  private removeById(text: string, note: string, id: string): string {
    const block = readBlocks(text, note).find((b) => b.id === id);
    return block ? removeBlock(text, block) : text;
  }

  private removeFound(text: string, note: string, target: Written): string {
    const block = findBlock(readBlocks(text, note), target);
    return block ? removeBlock(text, block) : text;
  }

  // The block with the id; a block that has no id in the text (its id was not written) is the one at the place.
  private editById(text: string, note: string, id: string, change: { colour?: Colour; comment?: string }, place: Place): string {
    const blocks = readBlocks(text, note);
    const block = (id !== "" ? blocks.find((b) => b.id === id) : undefined) ?? blocks.find((b) => b.id === "" && samePlace(b.place, place));
    return block ? rewriteBlock(text, block, change) : text;
  }

  private reinsert(text: string, note: string, pdf: string, raw: string, a: Annotation): string {
    if (a.id !== "" && readBlocks(text, note).some((b) => b.id === a.id)) return text;
    const blocks = readBlocks(text, note).filter((b) => this.pointsTo(b, note, pdf));
    const { before, after } = neighbours(blocks, a);
    // The block was written with the line endings the note had then; it takes those of the note as it is now.
    const block = this.relinkTitle(raw, 0, note, pdf).split(/\r?\n/).join(eolOf(text));
    return insertBlock(text, block, before, after);
  }

  // The link in the title line of a callout that starts at an offset, made to the PDF as it is called now. Only the
  // link changes; a link that already points to the PDF stays as it is.
  private relinkTitle(text: string, at: number, note: string, pdf: string): string {
    const end = text.indexOf("\n", at);
    const link = firstLink(text.slice(at, end < 0 ? text.length : end));
    if (!link || this.host.resolve(link.target, note) === pdf) return text;
    const made = this.host.linkTo(pdf, note, link.sub === "" ? "" : `#${link.sub}`, link.alias);
    return text.slice(0, at + link.from) + made + text.slice(at + link.to);
  }

  // The text with the links of its callouts that name the PDF by an old name written to the name it has now.
  private relinkOldNames(text: string, note: string, pdf: string): string {
    let out = text;
    // From the last callout to the first: a change to one does not move the offsets of the ones before it.
    for (const block of readBlocks(text, note).reverse()) {
      if (this.pointsTo(block, note, pdf)) out = this.relinkTitle(out, block.from, note, pdf);
    }
    return out;
  }

  private async createNote(pdf: string): Promise<string> {
    const path = this.freePath(this.defaultNote(pdf));
    const link = this.host.linkTo(pdf, path, "", "");
    const frontmatter = `---\nannotates: "${link.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"\n---\n`;
    await this.host.create(path, frontmatter);
    this.moves.delete(path);
    this.notes.set(path, { text: frontmatter, blocks: [], annotates: [pdf] });
    return path;
  }
}
