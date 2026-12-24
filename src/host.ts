import { type App, TFile } from "obsidian";
import type { NotesHost } from "./notes";

// The notes' view of the vault. Reads the text of a file, and writes it only through vault.process.
export class VaultHost implements NotesHost {
  constructor(private readonly app: App) {}

  notePaths(): string[] {
    return this.app.vault.getMarkdownFiles().map((file) => file.path);
  }

  // Undefined while the metadata cache has no entry for the note yet; an entry without the property gives [].
  annotatesOf(note: string): string[] | undefined {
    const cache = this.app.metadataCache.getCache(note);
    if (!cache) return undefined;
    const raw: unknown = cache.frontmatter?.annotates;
    if (typeof raw === "string") return [raw];
    if (Array.isArray(raw)) return raw.filter((value): value is string => typeof value === "string");
    return [];
  }

  resolve(target: string, from: string): string | undefined {
    return this.app.metadataCache.getFirstLinkpathDest(target, from)?.path;
  }

  linkTo(file: string, from: string, subpath: string, alias: string): string {
    const target = this.app.vault.getFileByPath(file);
    if (!target) return `[[${file}${subpath}${alias ? `|${alias}` : ""}]]`;
    return this.app.fileManager.generateMarkdownLink(target, from, subpath, alias);
  }

  exists(path: string): boolean {
    return this.app.vault.getAbstractFileByPath(path) !== null;
  }

  async read(path: string): Promise<string | undefined> {
    const file = this.app.vault.getFileByPath(path);
    return file ? this.app.vault.read(file) : undefined;
  }

  async process(path: string, change: (text: string) => string): Promise<string | undefined> {
    const file = this.app.vault.getFileByPath(path);
    return file ? this.app.vault.process(file, change) : undefined;
  }

  async create(path: string, text: string): Promise<void> {
    await this.app.vault.create(path, text);
  }

  async move(from: string, to: string): Promise<void> {
    const file = this.app.vault.getFileByPath(from);
    if (file instanceof TFile) await this.app.fileManager.renameFile(file, to);
  }
}
