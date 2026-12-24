// Random sequences with fixed seeds: changes, undo and redo, renames of PDFs, and outside edits. After each step,
// a fresh reader must see what the live notes show, and every line the user typed must still be there, once, in order.
import { describe, expect, it } from "vitest";
import { type Annotation, type Colour, COLOURS, placeToSub } from "../src/annotation";
import { PdfNotes } from "../src/notes";
import { rng } from "./random";
import { FakeVault } from "./fake-vault";

const PDFS = ["library/papers/A.pdf", "library/papers/B.pdf"];

function summary(list: readonly Annotation[]): string[] {
  return list.map((a) => JSON.stringify([a.id, a.colour, placeToSub(a.place), a.quote, a.comment])).sort();
}

async function run(seed: number, steps: number): Promise<string[]> {
  const random = rng(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const vault = new FakeVault();
  for (const pdf of PDFS) vault.add(pdf, "%PDF");
  vault.add("library/papers/A notes.md", '---\nannotates: "[[A.pdf]]"\n---\n\nmy text\n');
  vault.sync();
  const notes = new PdfNotes(vault, rng(seed + 1));
  let pdfs = [...PDFS];
  // Obsidian rewrites the links to a renamed PDF a little later: until then they name the old file.
  const owedRewrites: [string, string][] = [];
  await notes.loadAll(pdfs);
  const typed: string[] = [];
  const problems: string[] = [];

  for (let step = 0; step < steps; step++) {
    // Obsidian's rewrite of the links usually lands before the next change: writes after it must hold the new name.
    if (owedRewrites.length > 0 && random() < 0.8) {
      for (const [from, to] of owedRewrites.splice(0)) vault.rewriteLinks(from, to);
    }
    const pdf = pick(pdfs);
    const r = random();
    if (r < 0.3) {
      const from = Math.floor(random() * 6);
      await notes.add(pdf, [{ colour: pick(COLOURS) as Colour, place: { page: 1 + Math.floor(random() * 3), selection: [from, 0, from, 4] }, quote: `q${step}`, comment: "" }]);
    } else if (r < 0.4) {
      const list = notes.of(pdf);
      if (list.length > 0) await notes.recolour(pdf, pick(list), pick(COLOURS) as Colour);
    } else if (r < 0.5) {
      const list = notes.of(pdf);
      if (list.length > 0) await notes.comment(pdf, pick(list), `c${step}`);
    } else if (r < 0.6) {
      const list = notes.of(pdf);
      if (list.length > 0) await notes.remove(pdf, pick(list));
    } else if (r < 0.75) {
      if (random() < 0.5) await notes.undo(pdf);
      else await notes.redo(pdf);
    } else if (r < 0.8) {
      const from = pdf;
      const to = `library/books/${pdf.slice(pdf.lastIndexOf("/") + 1).replace(/\.pdf$/, "")} ${step}.pdf`;
      vault.renamePdf(from, to);
      await notes.pdfMoved(from, to);
      owedRewrites.push([from.slice(from.lastIndexOf("/") + 1), to.slice(to.lastIndexOf("/") + 1)]);
      pdfs = pdfs.map((p) => (p === from ? to : p));
    } else {
      // An outside edit: the user types a line at the end of a note.
      const notesHere = [...vault.files.keys()].filter((p) => p.endsWith(".md"));
      const note = pick(notesHere);
      const line = `typed ${step}`;
      vault.add(note, `${vault.files.get(note) ?? ""}\n${line}\n`);
      typed.push(line);
    }
    // The metadata cache and the events have caught up with the files at the end of each step.
    vault.sync();
    // A restart can only see the notes once their links name the PDFs: the comparison waits for the rewrite.
    const reader = new PdfNotes(vault, rng(seed + 100 + step));
    await reader.loadAll(pdfs);
    for (const p of owedRewrites.length > 0 ? [] : pdfs) {
      const live = summary(notes.of(p));
      const fresh = summary(reader.of(p));
      if (JSON.stringify(live) !== JSON.stringify(fresh)) problems.push(`step ${step} ${p}: live ${live.join(" ")} fresh ${fresh.join(" ")}`);
    }
    for (const line of typed) {
      const count = [...vault.files.values()].reduce((n, t) => n + t.split("\n").filter((l) => l === line).length, 0);
      if (count !== 1) problems.push(`step ${step}: typed line "${line}" found ${count} times`);
    }
    if (problems.length > 0) break;
  }
  return problems;
}

describe("random sequences with fixed seeds", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`seed ${seed}: the live notes and a fresh reader agree, and the user's lines survive`, async () => {
      expect(await run(seed, 150)).toEqual([]);
    });
  }
});
