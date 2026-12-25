import type { NotesHost } from "../src/notes";

// A vault in memory with the parts of Obsidian that the notes use. The metadata cache only knows what
// sync() was told, so it can lag behind the files, as it does in Obsidian.
// One turn of the event loop. Obsidian's file operations finish later than the call, so every read and write waits.
const tick = (): Promise<void> => new Promise((done) => setImmediate(done));

export class FakeVault implements NotesHost {
  readonly files = new Map<string, string>();
  private cache = new Map<string, string[]>();
  readonly writes: string[] = [];
  // Where a file went: an operation that began on the old path writes to the file where it is now, as Obsidian's
  // file objects do.
  private readonly moved = new Map<string, string>();
  // Paths the index still lists after their file moved (Obsidian's index is behind its file operations for a moment):
  // a read there fails until catchUp().
  private readonly stale = new Map<string, string>();
  // While set, move() leaves the old path listed in the index.
  lagMoves = false;

  add(path: string, text = ""): void {
    this.files.set(path, text);
  }

  // Every note gets an entry, with no values when it has no property: an entry without the property is not the
  // same as no entry yet (uncache), which Obsidian has right after a file was made.
  sync(): void {
    this.cache = new Map();
    for (const path of this.notePaths()) {
      const text = this.files.get(path) ?? this.stale.get(path) ?? "";
      const values = [...text.matchAll(/^annotates:(?: "?(.*?)"?$|\n((?: {2}- .*\n?)+))/gm)].flatMap((m) =>
        m[1] !== undefined ? [m[1]] : [...m[2].matchAll(/^ {2}- "?(.*?)"?$/gm)].map((x) => x[1]),
      );
      this.cache.set(path, values);
    }
  }

  uncache(path: string): void {
    this.cache.delete(path);
  }

  notePaths(): string[] {
    return [...new Set([...this.files.keys(), ...this.stale.keys()])].filter((p) => p.endsWith(".md"));
  }

  catchUp(): void {
    this.stale.clear();
  }

  annotatesOf(note: string): string[] | undefined {
    return this.cache.get(note);
  }

  resolve(target: string, _from: string): string | undefined {
    const wanted = target.includes("/") ? target : `/${target}`;
    return [...this.files.keys()].find((p) => (target.includes("/") ? p === wanted : p.endsWith(wanted)));
  }

  linkTo(file: string, _from: string, subpath: string, alias: string): string {
    const name = file.slice(file.lastIndexOf("/") + 1);
    return `[[${name}${subpath}${alias ? `|${alias}` : ""}]]`;
  }

  exists(path: string): boolean {
    return this.files.has(path);
  }

  // The text is taken when the read starts, as a slow read does; it arrives some ticks later, after writes that
  // began in the meantime.
  async read(path: string): Promise<string | undefined> {
    if (this.stale.has(path)) throw new Error(`ENOENT: no such file or directory, open '${path}'`);
    const text = this.files.get(path);
    await tick();
    await tick();
    await tick();
    return text;
  }

  async process(path: string, change: (text: string) => string): Promise<string | undefined> {
    // Like Obsidian's getFileByPath: the file is looked up when the call is made, then it may be renamed.
    if (!this.files.has(path)) return undefined;
    await tick();
    const current = this.files.get(this.followed(path));
    if (current === undefined) return undefined;
    const next = change(current);
    await tick();
    const target = this.followed(path);
    this.files.set(target, next);
    this.writes.push(target);
    return next;
  }

  private followed(path: string): string {
    let now = path;
    for (let next = this.moved.get(now); next !== undefined; next = this.moved.get(now)) now = next;
    return now;
  }

  async create(path: string, text: string): Promise<void> {
    if (this.files.has(path)) throw new Error(`exists: ${path}`);
    this.files.set(path, text);
  }

  async move(from: string, to: string): Promise<void> {
    if (this.lagMoves) this.stale.set(from, this.files.get(from) ?? "");
    this.files.set(to, this.files.get(from) ?? "");
    this.files.delete(from);
    this.moved.set(from, to);
  }

  // What Obsidian does on a rename of a file: the file moves first, the links follow later.
  renamePdf(from: string, to: string): void {
    this.files.set(to, this.files.get(from) ?? "");
    this.files.delete(from);
    this.moved.set(from, to);
  }

  rewriteLinks(from: string, to: string): void {
    const fromName = from.slice(from.lastIndexOf("/") + 1);
    const toName = to.slice(to.lastIndexOf("/") + 1);
    for (const path of this.notePaths()) {
      const text = this.files.get(path) ?? "";
      this.files.set(path, text.split(`[[${fromName}`).join(`[[${toName}`));
    }
  }
}
