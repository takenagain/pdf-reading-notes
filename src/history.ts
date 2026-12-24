// Undo and redo for the changes to the notes of one PDF. Each change keeps the note's text before and after,
// and its own edit for the case that the note was changed from outside in the meantime.

export type Edit = (text: string) => string;

export interface Change {
  note: string; // path of the note; follows a rename
  pdf: string; // path of the PDF as it was named when the change was made; its path is looked up when a step runs
  before: string; // the note's text before the change, byte for byte
  after: string;
  undo: Edit; // takes the change's own annotation back, from whatever the note holds now
  redo: Edit;
}

const LIMIT = 100;

export class History {
  private back: Change[] = [];
  private forward: Change[] = [];

  push(change: Change): void {
    this.back.push(change);
    this.forward = [];
    if (this.back.length > LIMIT) this.back.shift();
  }

  // The step to undo. It moves to the redo steps when it is taken, so the caller must write its text.
  takeUndo(): Change | undefined {
    const change = this.back.pop();
    if (change) this.forward.push(change);
    return change;
  }

  takeRedo(): Change | undefined {
    const change = this.forward.pop();
    if (change) this.back.push(change);
    return change;
  }

  // Drops the step that was just taken when it did nothing, so that it is neither undone nor redone.
  discardTaken(undo: boolean): void {
    if (undo) this.forward.pop();
    else this.back.pop();
  }

  // The caller took the step back itself: it is no longer one that undo takes back, and redo can take it again.
  undone(change: Change): boolean {
    const at = this.back.lastIndexOf(change);
    if (at < 0) return false;
    this.back.splice(at, 1);
    this.forward.push(change);
    return true;
  }

  // A note that was renamed or moved keeps its steps.
  moveNote(from: string, to: string): void {
    for (const change of [...this.back, ...this.forward]) if (change.note === from) change.note = to;
  }
}

// The text to write for an undo or redo: the stored text when the note still is as the change left it,
// else the change's own edit applied to the note as it is now. A stored text is written through relink, because
// the PDF may have a new name since it was stored (Obsidian does not always rewrite its links in time).
export function textAfterStep(change: Change, current: string, undo: boolean, relink: Edit): string {
  if (undo) return current === change.after ? relink(change.before) : change.undo(current);
  return current === change.before ? relink(change.after) : change.redo(current);
}
