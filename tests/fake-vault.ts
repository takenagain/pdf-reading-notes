import type { NotesHost } from "../src/notes";

// A vault in memory with the parts of Obsidian that the notes use. The metadata cache only knows what
// sync() was told, so it can lag behind the files, as it does in Obsidian.
export class FakeVault implements NotesHost {
  readonly files = new Map<string, string>();
  private cache = new Map<string, string[]>();
  readonly writes: string[] = [];

  add(path: string, text = ""): void {
    this.files.set(path, text);
  }

  sync(): void {
    this.cache = new Map();
    for (const path of this.notePaths()) {
      const text = this.files.get(path) ?? "";
      const values = [...text.matchAll(/^annotates:(?: "?(.*?)"?$|\n((?:  - .*\n?)+))/gm)].flatMap((m) =>
        m[1] !== undefined ? [m[1]] : [...m[2].matchAll(/^  - "?(.*?)"?$/gm)].map((x) => x[1]),
      );
      if (values.length > 0) this.cache.set(path, values);
    }
  }

  notePaths(): string[] {
    return [...this.files.keys()].filter((p) => p.endsWith(".md"));
  }

  annotatesOf(note: string): string[] {
    return this.cache.get(note) ?? [];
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

  async read(path: string): Promise<string | undefined> {
    return this.files.get(path);
  }

  async process(path: string, change: (text: string) => string): Promise<string | undefined> {
    const current = this.files.get(path);
    if (current === undefined) return undefined;
    const next = change(current);
    this.files.set(path, next);
    this.writes.push(path);
    return next;
  }

  async create(path: string, text: string): Promise<void> {
    if (this.files.has(path)) throw new Error(`exists: ${path}`);
    this.files.set(path, text);
  }

  async move(from: string, to: string): Promise<void> {
    this.files.set(to, this.files.get(from) ?? "");
    this.files.delete(from);
  }

  // What Obsidian does on a rename of a file: the file moves first, the links follow later.
  renamePdf(from: string, to: string): void {
    this.files.set(to, this.files.get(from) ?? "");
    this.files.delete(from);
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
