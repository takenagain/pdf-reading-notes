import { describe, expect, it } from "vitest";
import { type Change, History, textAfterStep } from "../src/history";

const change = (before: string, after: string): Change => ({
  note: "n.md",
  pdf: "a.pdf",
  before,
  after,
  undo: (text) => `${text}<undo>`,
  redo: (text) => `${text}<redo>`,
});

describe("undo and redo order", () => {
  it("undoes the last change first and redoes it again", () => {
    const h = new History();
    h.push(change("a", "b"));
    h.push(change("b", "c"));
    expect(h.takeUndo()?.after).toBe("c");
    expect(h.takeUndo()?.after).toBe("b");
    expect(h.takeUndo()).toBeUndefined();
    expect(h.takeRedo()?.after).toBe("b");
    expect(h.takeRedo()?.after).toBe("c");
    expect(h.takeRedo()).toBeUndefined();
  });

  it("drops the redo steps when a new change is made", () => {
    const h = new History();
    h.push(change("a", "b"));
    h.takeUndo();
    h.push(change("a", "x"));
    expect(h.takeRedo()).toBeUndefined();
  });

  it("keeps at most 100 steps", () => {
    const h = new History();
    for (let i = 0; i < 150; i++) h.push(change(`${i}`, `${i + 1}`));
    let steps = 0;
    while (h.takeUndo()) steps++;
    expect(steps).toBe(100);
  });
});

describe("textAfterStep", () => {
  const c = change("old text\n", "old text\n\n> new block\n");
  const same = (text: string) => text;

  it("writes the stored text back byte for byte when the note is as the change left it", () => {
    expect(textAfterStep(c, "old text\n\n> new block\n", true, same)).toBe("old text\n");
    expect(textAfterStep(c, "old text\n", false, same)).toBe("old text\n\n> new block\n");
  });

  it("applies only the change's own edit when the note has changed since", () => {
    expect(textAfterStep(c, "changed by sync\n\n> new block\n", true, same)).toBe("changed by sync\n\n> new block\n<undo>");
    expect(textAfterStep(c, "changed by sync\n", false, same)).toBe("changed by sync\n<redo>");
  });

  it("writes the stored text through relink, in both directions", () => {
    const names = (text: string) => text.replace(/OLD/g, "NEW");
    const named = change("a OLD\n", "a OLD\n> new OLD\n");
    expect(textAfterStep(named, "a OLD\n> new OLD\n", true, names)).toBe("a NEW\n");
    expect(textAfterStep(named, "a OLD\n", false, names)).toBe("a NEW\n> new NEW\n");
  });
});

describe("a moved note", () => {
  it("keeps its steps under the new path", () => {
    const h = new History();
    h.push(change("a", "b"));
    h.moveNote("n.md", "moved/n.md");
    expect(h.takeUndo()?.note).toBe("moved/n.md");
  });
});
