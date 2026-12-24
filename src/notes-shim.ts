// Temporary: the calls the page side needs from src/notes.ts in its fixed interface (remove gives the way back,
// loadAll reads every PDF in one pass). Until that interface is merged, these wrap the current methods.
// At the merge, the two functions are deleted and their callers call the methods of PdfNotes.
import type { Written } from "./annotation";
import type { PdfNotes } from "./notes";

export async function removeWithUndo(notes: PdfNotes, pdf: string, target: Written): Promise<(() => Promise<boolean>) | undefined> {
  if (!(await notes.remove(pdf, target))) return undefined;
  return () => notes.undo(pdf);
}

export async function loadEvery(notes: PdfNotes, pdfs: readonly string[]): Promise<void> {
  for (const pdf of pdfs) await notes.load(pdf);
}
