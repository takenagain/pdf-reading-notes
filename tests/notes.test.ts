import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { type Annotation, type Written } from "../src/annotation";
import { PdfNotes } from "../src/notes";
import { rng, randomText } from "./random";
import { FakeVault } from "./fake-vault";

const PDF = "texts/papers/Kettle.pdf";
const NOTE = "texts/papers/Kettle notes.md";

function setup(files: Record<string, string> = {}, seed = 1) {
  const vault = new FakeVault();
  vault.add(PDF);
  for (const [path, text] of Object.entries(files)) vault.add(path, text);
  vault.sync();
  const notes = new PdfNotes(vault, rng(seed));
  return { vault, notes };
}

const item = (page: number, from = 0, colour: Annotation["colour"] = "yellow", quote = "a quote"): Omit<Annotation, "id"> => ({
  colour,
  place: { page, selection: [from, 0, from, 5] },
  quote,
  comment: "",
});

describe("which note belongs to a PDF", () => {
  const link = `[[Kettle.pdf#page=1&selection=1,0,1,5|Page 1]]`;
  const block = `> [!pdf|green] ${link}\n> > text\n\n^b1\n`;

  it("finds a note by one property value, several values, a wiki link, a Markdown link or a plain path", async () => {
    const cases: [string, string][] = [
      ["one", '---\nannotates: "[[Kettle.pdf]]"\n---\n'],
      ["several", '---\nannotates:\n  - "[[Other.pdf]]"\n  - "[[Kettle.pdf]]"\n---\n'],
      ["markdown", '---\nannotates: "[Kettle](texts/papers/Kettle.pdf)"\n---\n'],
      ["plain", "---\nannotates: texts/papers/Kettle.pdf\n---\n"],
    ];
    for (const [name, text] of cases) {
      const { notes } = setup({ [`x/${name}.md`]: text + block });
      const found = await notes.load(PDF);
      expect(found.map((w) => w.note), name).toEqual([`x/${name}.md`]);
    }
  });

  it("finds the note at the default place when its properties were damaged, if it holds callouts to the PDF", async () => {
    const { notes } = setup({ [NOTE]: `> [!pdf|green] ${link}\n> > text\n\n^b1\n` });
    expect((await notes.load(PDF)).map((w) => w.id)).toEqual(["b1"]);
    expect(notes.noteOf(PDF)).toBe(NOTE);
  });

  it("leaves a note at the default place that has no sign of the PDF alone and takes the next free name", async () => {
    const { notes, vault } = setup({ [NOTE]: "my own notes\n" });
    await notes.load(PDF);
    await notes.add(PDF, [item(1)]);
    expect(vault.files.get(NOTE)).toBe("my own notes\n");
    expect(vault.files.has("texts/papers/Kettle notes 2.md")).toBe(true);
  });

  it("does not take a note elsewhere for the PDF because it holds callouts to it, also after it was edited", async () => {
    const { notes, vault } = setup({ "x/summary.md": "# Summary\n\n" + block });
    expect(await notes.load(PDF)).toEqual([]);
    vault.add("x/summary.md", vault.files.get("x/summary.md") + "\nedited\n");
    vault.sync();
    await notes.refresh("x/summary.md");
    expect(notes.of(PDF)).toEqual([]);
    expect(notes.noteOf(PDF)).toBeUndefined();
    await notes.add(PDF, [item(1)]);
    expect(vault.files.get("x/summary.md")).not.toContain("a quote");
    expect(vault.files.get(NOTE)).toContain("a quote");
  });

  it("stops belonging to the PDF when the property is taken out by hand, but a missing metadata entry is not that", async () => {
    const { notes, vault } = setup({ "x/list.md": '---\nannotates: "[[Kettle.pdf]]"\n---\n' + block });
    expect((await notes.load(PDF)).map((w) => w.id)).toEqual(["b1"]);
    vault.add("x/list.md", vault.files.get("x/list.md")?.replace(/annotates:.*\n/, "") ?? "");
    vault.uncache("x/list.md");
    await notes.refresh("x/list.md");
    expect(notes.of(PDF).map((w) => w.id), "no entry yet").toEqual(["b1"]);
    vault.sync();
    await notes.refresh("x/list.md");
    expect(notes.of(PDF), "entry without the property").toEqual([]);
    expect(notes.noteOf(PDF)).toBeUndefined();
  });

  it("only counts callouts that link to this PDF", async () => {
    const { notes } = setup({
      "x/mixed.md": '---\nannotates: "[[Kettle.pdf]]"\n---\n' + "> [!pdf|red] [[Other.pdf#page=1]]\n",
    });
    expect(await notes.load(PDF)).toEqual([]);
  });

  it("puts the note of a PDF in an attachments folder one folder up", async () => {
    const { vault, notes } = setup();
    vault.add("texts/attachments/Paper.pdf");
    await notes.add("texts/attachments/Paper.pdf", [item(1)]);
    expect(vault.files.has("texts/Paper notes.md")).toBe(true);
  });

  it("gives the annotations of sync copies together, one per id, and the default note first", async () => {
    const copy = (id: string) => `> [!pdf|green] ${link}\n> > text\n\n^${id}\n`;
    const { notes } = setup({
      [NOTE]: '---\nannotates: "[[Kettle.pdf]]"\n---\n' + copy("same"),
      "texts/papers/Kettle notes (conflicted copy).md": '---\nannotates: "[[Kettle.pdf]]"\n---\n' + copy("same") + copy("other"),
    });
    const found = await notes.load(PDF);
    expect(found.map((w) => w.id).sort()).toEqual(["other", "same"]);
    expect(found.find((w) => w.id === "same")?.note).toBe(NOTE);
  });
});

describe("adding annotations", () => {
  it("creates the note at the default place with the property, at the first annotation", async () => {
    const { vault, notes } = setup();
    expect(await notes.load(PDF)).toEqual([]);
    expect(vault.files.has(NOTE)).toBe(false);
    const [written] = await notes.add(PDF, [item(1, 67)]);
    const text = vault.files.get(NOTE) ?? "";
    expect(text.startsWith('---\nannotates: "[[Kettle.pdf]]"\n---\n\n> [!pdf|yellow] [[Kettle.pdf#page=1&selection=67,0,67,5|Page 1]]\n> > a quote\n\n^')).toBe(true);
    expect(written).toMatchObject({ colour: "yellow", quote: "a quote", note: NOTE, place: { page: 1, selection: [67, 0, 67, 5] } });
    expect(notes.of(PDF)).toHaveLength(1);
  });

  it("is seen at once by of, although the metadata cache has not caught up", async () => {
    const { notes } = setup();
    await notes.add(PDF, [item(2)]);
    expect(notes.of(PDF).map((w) => w.place.page)).toEqual([2]);
  });

  it("puts a new annotation after its predecessor and the user's text below it, before the next heading", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 10, "yellow", "first")]);
    await notes.add(PDF, [item(3, 5, "green", "third")]);
    vault.files.set(NOTE, (vault.files.get(NOTE) ?? "") + "My thoughts below the third.\n\n## Next\n");
    await notes.add(PDF, [item(3, 40, "blue", "fourth")]);
    const text = vault.files.get(NOTE) ?? "";
    expect(text.indexOf("fourth")).toBeGreaterThan(text.indexOf("My thoughts"));
    expect(text.indexOf("fourth")).toBeLessThan(text.indexOf("## Next"));
    expect(notes.of(PDF).map((w) => w.quote)).toEqual(["first", "third", "fourth"]);
  });

  it("recolours the existing annotation for the same selection again", async () => {
    const { notes } = setup();
    await notes.add(PDF, [item(1, 3)]);
    const [again] = await notes.add(PDF, [item(1, 3, "red")]);
    expect(notes.of(PDF)).toHaveLength(1);
    expect(again.colour).toBe("red");
  });

  it("keeps two notes on the same page apart: only a selection or an area is recoloured, not a note on the page", async () => {
    const { notes } = setup({ [NOTE]: "---\nannotates: \"[[Kettle.pdf]]\"\n---\n" });
    await notes.load(PDF);
    const page = (colour: Annotation["colour"]): Omit<Annotation, "id"> => ({ colour, place: { page: 2 }, quote: "", comment: "" });
    await notes.add(PDF, [page("yellow")]);
    const second = await notes.add(PDF, [page("green")]);
    expect(second).toHaveLength(1);
    expect(notes.of(PDF).filter((w) => w.place.page === 2 && !w.place.selection)).toHaveLength(2);
  });

  it("writes a whole selection over several pages as one change, undone at once", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1), item(2, 1)]);
    expect(notes.of(PDF)).toHaveLength(2);
    expect(await notes.undo(PDF)).toBe(true);
    expect(notes.of(PDF)).toHaveLength(0);
    expect(vault.files.get(NOTE)).toBe('---\nannotates: "[[Kettle.pdf]]"\n---\n');
  });
});

describe("changing annotations", () => {
  it("recolours, comments and removes, and the notes show it at once", async () => {
    const { notes, vault } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    expect(await notes.recolour(PDF, a, "purple")).toBe(true);
    expect(await notes.comment(PDF, a, "  my comment\n\nsecond  ")).toBe(true);
    expect(notes.of(PDF)[0]).toMatchObject({ colour: "purple", comment: "  my comment\n\nsecond" });
    expect(await notes.remove(PDF, notes.of(PDF)[0])).toEqual(expect.any(Function));
    expect(notes.of(PDF)).toEqual([]);
    expect(vault.files.get(NOTE)).toBe('---\nannotates: "[[Kettle.pdf]]"\n---\n');
  });

  it("serialises two quick changes to one note, so both are kept", async () => {
    const { notes } = setup();
    const [a, b] = await notes.add(PDF, [item(1, 1), item(2, 1)]);
    await Promise.all([notes.recolour(PDF, a, "blue"), notes.comment(PDF, b, "typed while coloured")]);
    const found = notes.of(PDF);
    expect(found.find((w) => w.id === a.id)?.colour).toBe("blue");
    expect(found.find((w) => w.id === b.id)?.comment).toBe("typed while coloured");
  });

  it("undoes byte for byte while the note is as the change left it, and redoes", async () => {
    const { vault, notes } = setup({ [NOTE]: '---\nannotates: "[[Kettle.pdf]]"\n---\n\nmine\r\n\r\n' });
    await notes.load(PDF);
    const original = vault.files.get(NOTE);
    const [a] = await notes.add(PDF, [item(1, 1)]);
    await notes.comment(PDF, a, "later");
    expect(await notes.undo(PDF)).toBe(true);
    expect(await notes.undo(PDF)).toBe(true);
    expect(vault.files.get(NOTE)).toBe(original);
    expect(await notes.redo(PDF)).toBe(true);
    expect(notes.of(PDF)).toHaveLength(1);
  });

  it("after a foreign change, undo takes back only its own annotation and keeps the user's text", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    vault.files.set(NOTE, (vault.files.get(NOTE) ?? "") + "\nWritten on the iPad.\n");
    expect(await notes.undo(PDF)).toBe(true);
    const text = vault.files.get(NOTE) ?? "";
    expect(text).toContain("Written on the iPad.");
    expect(text).not.toContain(a.id);
  });

  it("puts a removed annotation back where it was when its removal is undone", async () => {
    const { notes, vault } = setup();
    await notes.add(PDF, [item(1, 1, "yellow", "one")]);
    const [two] = await notes.add(PDF, [item(2, 1, "green", "two")]);
    const before = vault.files.get(NOTE);
    await notes.remove(PDF, two);
    expect(await notes.undo(PDF)).toBe(true);
    expect(vault.files.get(NOTE)).toBe(before);
  });

  it("does not change a comment's block when the sync replaced the note without it", async () => {
    const { notes, vault } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    vault.files.set(NOTE, "replaced by sync\n");
    expect(await notes.comment(PDF, a, "typed")).toBe(false);
    expect(vault.files.get(NOTE)).toBe("replaced by sync\n");
  });

  it("creates a new note when the note was deleted while the PDF was open", async () => {
    const { notes, vault } = setup();
    await notes.add(PDF, [item(1, 1)]);
    vault.files.delete(NOTE);
    notes.forget(NOTE);
    const [again] = await notes.add(PDF, [item(2, 1)]);
    expect(again.place.page).toBe(2);
    expect(vault.files.has(NOTE)).toBe(true);
    expect(notes.of(PDF).map((w) => w.place.page)).toEqual([2]);
  });
});

describe("renames", () => {
  it("keeps the annotations while Obsidian has renamed the PDF but not yet its links", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    const moved = "texts/books/Kettle.pdf";
    vault.renamePdf(PDF, moved);
    await notes.pdfMoved(PDF, moved);
    expect(notes.of(moved)).toHaveLength(1);
    vault.rewriteLinks(PDF, moved);
    expect(notes.of(moved)).toHaveLength(1);
  });

  it("the annotations of a moved note name the note at its new path", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    const moved = "texts/books/Kettle.pdf";
    vault.renamePdf(PDF, moved);
    await notes.pdfMoved(PDF, moved);
    expect(notes.of(moved).map((w) => w.note)).toEqual(["texts/books/Kettle notes.md"]);
  });

  it("moves the note at the default place along with the PDF", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    const moved = "texts/books/Kettle.pdf";
    vault.renamePdf(PDF, moved);
    await notes.pdfMoved(PDF, moved);
    expect(vault.files.has("texts/books/Kettle notes.md")).toBe(true);
    expect(vault.files.has(NOTE)).toBe(false);
  });

  it("does not lose a comment typed while Obsidian rewrites the links of the note", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    const moved = "texts/books/Kettle.pdf";
    vault.renamePdf(PDF, moved);
    const pending = notes.pdfMoved(PDF, moved);
    const typed = notes.comment(moved, a, "typed in the race");
    await pending;
    expect(await typed).toBe(true);
    vault.rewriteLinks(PDF, moved);
    expect(notes.of(moved)[0].comment).toBe("typed in the race");
  });

  it("does not send changes to a new note that took the path of a moved one", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    const moved = "texts/elsewhere/Notes.md";
    vault.files.set(moved, vault.files.get(NOTE) ?? "");
    vault.files.delete(NOTE);
    notes.noteMoved(NOTE, moved);
    vault.files.set(NOTE, '---\nannotates: "[[Kettle.pdf]]"\n---\n' + "> [!pdf|red] [[Kettle.pdf#page=2]]\n> new\n\n^zz9\n");
    await notes.refresh(NOTE);
    expect(await notes.comment(PDF, { ...a, note: NOTE, id: "zz9" }, "for the new note")).toBe(true);
    expect(vault.files.get(NOTE)).toContain("for the new note");
    expect(vault.files.get(moved)).not.toContain("for the new note");
  });

  it("follows a note that was moved, with its undo steps", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    const moved = "texts/elsewhere/Notes.md";
    vault.files.set(moved, vault.files.get(NOTE) ?? "");
    vault.files.delete(NOTE);
    notes.noteMoved(NOTE, moved);
    expect(await notes.comment(PDF, { ...a, note: moved }, "after move")).toBe(true);
    expect(await notes.undo(PDF)).toBe(true);
    expect(vault.files.get(moved)).not.toContain("after move");
  });
});

describe("steps write the PDF's name as it is now", () => {
  const moved = "texts/books/Renamed.pdf";
  const renamed = async (vault: FakeVault, notes: PdfNotes, rewrite: boolean) => {
    vault.renamePdf(PDF, moved);
    await notes.pdfMoved(PDF, moved);
    if (rewrite) vault.rewriteLinks(PDF, moved);
  };
  // What a restart shows: a fresh reader of the same files.
  const restarted = async (vault: FakeVault) => {
    const reader = new PdfNotes(vault, rng(77));
    await reader.loadAll([moved]);
    return reader.of(moved);
  };

  it("a redo of an add after the rename writes the link to the new name", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    expect(await notes.undo(PDF)).toBe(true);
    await renamed(vault, notes, true);
    expect(await notes.redo(moved)).toBe(true);
    expect(vault.files.get("texts/books/Renamed notes.md")).toContain("[[Renamed.pdf#page=1&selection=1,0,1,5|Page 1]]");
    expect(await restarted(vault)).toHaveLength(1);
  });

  it("a removal taken back after the rename is shown after a restart", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    const takeBack = await notes.remove(PDF, notes.of(PDF)[0]);
    await renamed(vault, notes, true);
    expect(await takeBack?.()).toBe(true);
    expect(vault.files.get("texts/books/Renamed notes.md")).toContain("[[Renamed.pdf#page=1&selection=1,0,1,5|Page 1]]");
    expect(await restarted(vault)).toHaveLength(1);
  });

  it("a plain undo of a removal after the rename writes the new name and leaves the rest of the block as it was", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1, "yellow", "quoted words")]);
    await notes.comment(PDF, notes.of(PDF)[0], "a comment");
    const before = vault.files.get(NOTE) ?? "";
    await notes.remove(PDF, notes.of(PDF)[0]);
    await renamed(vault, notes, true);
    expect(await notes.undo(moved)).toBe(true);
    const text = vault.files.get("texts/books/Renamed notes.md") ?? "";
    expect(text).toBe(before.replace(/\[\[Kettle\.pdf/g, "[[Renamed.pdf"));
    expect(await restarted(vault)).toHaveLength(1);
  });

  it("the note as the change left it is put back with the new name, also when Obsidian has not rewritten its links", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    await notes.add(PDF, [item(2, 1)]);
    await renamed(vault, notes, false);
    expect(await notes.undo(moved)).toBe(true);
    const text = vault.files.get("texts/books/Renamed notes.md") ?? "";
    expect(text).not.toContain("[[Kettle.pdf#");
    expect(await restarted(vault)).toHaveLength(1);
  });

  it("the note as the change left it is redone with the new name too", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    expect(await notes.undo(PDF)).toBe(true);
    await renamed(vault, notes, false);
    expect(await notes.redo(moved)).toBe(true);
    expect(vault.files.get("texts/books/Renamed notes.md")).not.toContain("[[Kettle.pdf#");
    expect(await restarted(vault)).toHaveLength(1);
  });
});

describe("a line the user wrote right below a callout", () => {
  // Without ">" and without a blank line, Markdown counts it as part of the quote; the plugin keeps it as the user's text.
  const link = "[[Kettle.pdf#page=1&selection=1,0,1,5|Page 1]]";
  const withoutId = `my text\n\n> [!pdf|green] ${link}\n> > a quote\n>\n> a comment\nmy own line\n`;
  const withId = `my text\n\n> [!pdf|green] ${link}\n> > a quote\n>\n> a comment\n\n^abc123\nmy own line\n`;
  // The line that stands right above the user's line: the callout's last line (its id line, if it has one).
  const above = (text: string) => {
    const lines = text.split("\n");
    return lines[lines.indexOf("my own line") - 1];
  };

  for (const [name, text, last, edited] of [
    ["a callout without an id", withoutId, "> a comment", "> changed"],
    ["a callout with an id", withId, "^abc123", "^abc123"],
  ] as const) {
    it(`keeps the line after ${name} where it is, through every change`, async () => {
      const { vault, notes } = setup({ [NOTE]: text });
      const [w] = await notes.load(PDF);
      expect(w.comment).toBe("a comment");
      const now = () => vault.files.get(NOTE) ?? "";
      expect(await notes.recolour(PDF, w, "red")).toBe(true);
      expect(above(now()), "recolour").toBe(last);
      expect(await notes.comment(PDF, notes.of(PDF)[0], "changed")).toBe(true);
      expect(now(), "comment").toContain("my own line");
      expect(above(now()), "comment").toBe(edited);
      expect(await notes.undo(PDF)).toBe(true);
      expect(await notes.undo(PDF)).toBe(true);
      expect(now(), "undo").toBe(text);
      expect(await notes.remove(PDF, notes.of(PDF)[0])).toBeDefined();
      expect(now(), "remove").toContain("my own line");
      expect(now(), "remove").not.toContain("a quote");
    });
  }

  it("a new annotation goes in without moving that line", async () => {
    const { vault, notes } = setup({ [NOTE]: withoutId });
    await notes.load(PDF);
    await notes.add(PDF, [item(2, 1, "blue", "next")]);
    expect(above(vault.files.get(NOTE) ?? ""), "add").toBe("> a comment");
    expect(notes.of(PDF)).toHaveLength(2);
  });
});

describe("the changed signal", () => {
  it("fires once per change of its own, and once for a change from outside", async () => {
    const { vault, notes } = setup();
    const fired: string[] = [];
    notes.changed.on((pdf) => fired.push(pdf));
    const [a] = await notes.add(PDF, [item(1, 1)]);
    expect(fired).toEqual([PDF]);
    await notes.comment(PDF, a, "x");
    expect(fired).toHaveLength(2);
    await notes.refresh(NOTE);
    expect(fired).toHaveLength(2);
    vault.files.set(NOTE, vault.files.get(NOTE)!.replace("> > a quote", "> > edited quote"));
    await notes.refresh(NOTE);
    expect(fired).toEqual([PDF, PDF, PDF]);
    await notes.refresh(NOTE);
    expect(fired).toHaveLength(3);
  });

  it("fires when a note is deleted from outside", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    const fired: string[] = [];
    notes.changed.on((pdf) => fired.push(pdf));
    vault.files.delete(NOTE);
    await notes.refresh(NOTE);
    expect(fired).toEqual([PDF]);
    expect(notes.of(PDF)).toEqual([]);
  });
});

describe("user text survives any number of random changes", () => {
  it("keeps every user line in place, in order, across random operations and foreign edits", async () => {
    const random = rng(99);
    for (let round = 0; round < 60; round++) {
      const { vault, notes } = setup({ [NOTE]: "" }, round + 1);
      vault.files.set(NOTE, '---\nannotates: "[[Kettle.pdf]]"\n---\n\n# Start\n\n');
      await notes.load(PDF);
      const marks: string[] = [];
      let made: Written[] = [];
      for (let op = 0; op < 25; op++) {
        const kind = random();
        const current = notes.of(PDF);
        if (kind < 0.25) {
          const mark = `USER${round}x${op}END`;
          marks.push(mark);
          const text = vault.files.get(NOTE) ?? "";
          vault.files.set(NOTE, text + `\n${mark} ${randomText(random, 8).replace(/[\r\n]/g, " ")}\n`);
          await notes.refresh(NOTE);
        } else if (kind < 0.5 || current.length === 0) {
          made = await notes.add(PDF, [item(1 + Math.floor(random() * 4), Math.floor(random() * 300), "green", `q${op}`)]);
        } else if (kind < 0.65) {
          await notes.recolour(PDF, current[Math.floor(random() * current.length)], "blue");
        } else if (kind < 0.8) {
          await notes.comment(PDF, current[Math.floor(random() * current.length)], `comment ${op}\n\n- item`);
        } else if (kind < 0.9) {
          await notes.remove(PDF, current[Math.floor(random() * current.length)]);
        } else {
          await notes.undo(PDF);
        }
        const text = vault.files.get(NOTE) ?? "";
        for (const mark of marks) expect(text.split(mark).length - 1, mark).toBe(1);
        expect(text.startsWith('---\nannotates: "[[Kettle.pdf]]"\n---\n\n# Start\n')).toBe(true);
      }
      void made;
    }
  });
});

describe("the same place, a note without block ids, and a note not yet read", () => {
  const plainNote = [
    '---\nannotates: "[[Kettle.pdf]]"\n---\n',
    "> [!pdf|green] [[Kettle.pdf#page=1&selection=1,0,1,5|Page 1]]\n> > first quote\n",
    "\n> [!pdf|green] [[Kettle.pdf#page=2&selection=1,0,1,5|Page 2]]\n> > second quote\n",
  ].join("");

  it("returns the block that was recoloured when the note has blocks without ids", async () => {
    const { notes } = setup({ [NOTE]: plainNote });
    await notes.load(PDF);
    const [again] = await notes.add(PDF, [{ ...item(2, 1, "red"), quote: "second quote" }]);
    expect(again).toMatchObject({ colour: "red", quote: "second quote", place: { page: 2 } });
    expect(again.id).not.toBe("");
    expect(await notes.comment(PDF, again, "typed later")).toBe(true);
    expect(notes.of(PDF).map((w) => [w.place.page, w.comment])).toEqual([
      [1, ""],
      [2, "typed later"],
    ]);
  });

  it("does not make a second note when annotations are added before the note is read", async () => {
    const { vault, notes } = setup({ [NOTE]: '---\nannotates: "[[Kettle.pdf]]"\n---\n' + "> [!pdf|green] [[Kettle.pdf#page=1]]\n> > one\n\n^one1\n" });
    await notes.add(PDF, [item(3, 1)]);
    expect(notes.of(PDF).map((w) => w.place.page)).toEqual([1, 3]);
    expect(vault.notePaths().filter((p) => p.includes("Kettle notes"))).toEqual([NOTE]);
  });

  it("does not make two notes when two adds run at once with no note yet", async () => {
    const { vault, notes } = setup();
    await Promise.all([notes.add(PDF, [item(1, 1)]), notes.add(PDF, [item(2, 1)])]);
    expect(notes.of(PDF)).toHaveLength(2);
    expect(vault.notePaths().filter((p) => p.includes("Kettle notes"))).toEqual([NOTE]);
  });
});

describe("renames and moves of the PDF", () => {
  const v2 = "texts/papers/Kettle-v2.pdf";
  const v3 = "texts/books/Kettle-v2.pdf";

  it("moves the note along when the PDF is renamed and then moved to another folder", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    vault.renamePdf(PDF, v2);
    vault.rewriteLinks(PDF, v2);
    await notes.pdfMoved(PDF, v2);
    expect(vault.files.has("texts/papers/Kettle-v2 notes.md")).toBe(true);
    vault.sync();
    vault.renamePdf(v2, v3);
    await notes.pdfMoved(v2, v3);
    expect(vault.files.has("texts/books/Kettle-v2 notes.md")).toBe(true);
    expect(notes.noteOf(v3)).toBe("texts/books/Kettle-v2 notes.md");
    expect(notes.of(v3)).toHaveLength(1);
  });

  it("moves the note along on the second move when the metadata cache has not caught up", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    vault.renamePdf(PDF, v2);
    vault.rewriteLinks(PDF, v2);
    await notes.pdfMoved(PDF, v2);
    await notes.refresh("texts/papers/Kettle-v2 notes.md");
    vault.renamePdf(v2, v3);
    await notes.pdfMoved(v2, v3);
    expect(vault.files.has("texts/books/Kettle-v2 notes.md")).toBe(true);
  });

  it("reads the notes when the index still lists the note at its old path after the plugin moved it", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    vault.sync();
    vault.renamePdf(PDF, v2);
    vault.rewriteLinks(PDF, v2);
    vault.lagMoves = true;
    await notes.pdfMoved(PDF, v2);
    vault.lagMoves = false;
    vault.sync();
    expect(await notes.load(v2)).toHaveLength(1);
    expect(notes.of(v2)[0].quote).toBe("a quote");
    vault.catchUp();
    expect(await notes.load(v2)).toHaveLength(1);
  });

  it("keeps the undo steps of the PDF, and takes a change made through the old path", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    vault.renamePdf(PDF, v2);
    await notes.pdfMoved(PDF, v2);
    expect(await notes.comment(PDF, a, "through the old path")).toBe(true);
    expect(notes.of(v2)[0].comment).toBe("through the old path");
    expect(await notes.undo(v2)).toBe(true);
    expect(notes.of(v2)[0].comment).toBe("");
    expect(notes.of(v2)).toHaveLength(1);
  });

  it("writes a change to the note at its new path when the note was renamed during the save", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    const renamed = "texts/papers/Renamed notes.md";
    const save = notes.comment(PDF, a, "typed while renamed");
    await new Promise((done) => setImmediate(done));
    await vault.move(NOTE, renamed);
    notes.noteMoved(NOTE, renamed);
    expect(await save).toBe(true);
    await notes.add(PDF, [item(2, 1)]);
    expect(vault.notePaths().filter((p) => p.includes("Kettle notes") || p.includes("Renamed notes"))).toEqual([renamed]);
    expect(vault.files.get(renamed)).toContain("typed while renamed");
  });
});

describe("undo and redo", () => {
  it("skips a step that finds nothing to change, and undoes the one before it", async () => {
    const { vault, notes } = setup();
    await notes.add(PDF, [item(1, 1)]);
    const [second] = await notes.add(PDF, [item(2, 1)]);
    const text = vault.files.get(NOTE) ?? "";
    vault.files.set(NOTE, text.slice(0, second.from) + text.slice(second.to).replace(/^\n+/, ""));
    await notes.refresh(NOTE);
    expect(notes.of(PDF)).toHaveLength(1);
    expect(await notes.undo(PDF)).toBe(true);
    expect(notes.of(PDF)).toHaveLength(0);
    expect(await notes.undo(PDF)).toBe(false);
  });

  it("gives false for a redo that changes nothing, and true for one that does", async () => {
    const { notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    await notes.recolour(PDF, a, "red");
    expect(await notes.undo(PDF)).toBe(true);
    expect(await notes.redo(PDF)).toBe(true);
    expect(await notes.redo(PDF)).toBe(false);
  });

  it("skips an undo of a recolour that the note already has, and undoes the step before it", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    await notes.recolour(PDF, a, "red");
    vault.files.set(NOTE, (vault.files.get(NOTE) ?? "").replace("[!pdf|red]", "[!pdf|yellow]"));
    await notes.refresh(NOTE);
    expect(await notes.undo(PDF)).toBe(true);
    expect(notes.of(PDF)).toHaveLength(0);
  });
});

describe("undo and redo wait for the changes asked for before them", () => {
  it("an undo asked for while an add is on its way takes that add back, since the add was asked first", async () => {
    const { notes } = setup();
    const adding = notes.add(PDF, [item(1, 1)]);
    const undone = notes.undo(PDF);
    await adding;
    expect(await undone).toBe(true);
    expect(notes.of(PDF)).toEqual([]);
  });

  it("a redo asked after a recolour that was asked first finds the redo steps cleared by the recolour", async () => {
    const { notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    expect(await notes.recolour(PDF, a, "red")).toBe(true);
    expect(await notes.undo(PDF)).toBe(true);
    const recolouring = notes.recolour(PDF, a, "green");
    const redone = notes.redo(PDF);
    expect(await recolouring).toBe(true);
    expect(await redone).toBe(false);
    expect(notes.of(PDF).map((w) => w.colour)).toEqual(["green"]);
  });
});

describe("refresh and load", () => {
  it("reads the property of a note again when its text did not change", async () => {
    const { vault, notes } = setup();
    const other = "texts/papers/Other.pdf";
    vault.add(other);
    const note = "texts/papers/Notes elsewhere.md";
    const block = "> [!pdf|green] [[Other.pdf#page=1]]\n> > text\n\n^zz9z9z\n";
    vault.add(note, '---\nannotates: "[[Other.pdf]]"\n---\n' + block);
    vault.sync();
    await notes.load(other);
    const fired: string[] = [];
    notes.changed.on((pdf) => fired.push(pdf));
    vault.files.set(note, '---\nannotates: "[[Kettle.pdf]]"\n---\n' + block);
    await notes.refresh(note); // the cache has not caught up yet
    vault.sync();
    fired.length = 0;
    await notes.refresh(note); // same text, the cache is now current
    expect(fired).toContain(PDF);
    expect(notes.noteOf(PDF)).toBe(note);
  });

  it("does not bring back an older text of a note while a change is being written", async () => {
    const { vault, notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    const save = notes.comment(PDF, a, "newest");
    const reading = notes.load(PDF);
    await Promise.all([save, reading]);
    expect(notes.of(PDF)[0].comment).toBe("newest");
    expect(vault.files.get(NOTE)).toContain("newest");
  });
});

describe("deleting, and taking the deletion back", () => {
  it("gives a function that takes the deletion back, whatever was changed after it", async () => {
    const { notes } = setup();
    const [a, b] = await notes.add(PDF, [item(1, 1, "yellow", "gone"), item(2, 1, "green", "stays")]);
    const back = await notes.remove(PDF, a);
    expect(notes.of(PDF).map((w) => w.quote)).toEqual(["stays"]);
    expect(await notes.comment(PDF, b, "typed after the delete")).toBe(true);
    expect(await back!()).toBe(true);
    expect(notes.of(PDF).map((w) => [w.quote, w.comment])).toEqual([
      ["gone", ""],
      ["stays", "typed after the delete"],
    ]);
  });

  it("is no longer a step that undo takes back a second time, once it ran", async () => {
    const { notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1, "yellow", "first")]);
    await notes.add(PDF, [item(2, 1, "green", "second")]);
    const back = await notes.remove(PDF, a);
    expect(await back!()).toBe(true);
    expect(await notes.undo(PDF)).toBe(true);
    expect(notes.of(PDF).map((w) => w.quote)).toEqual(["first"]);
  });

  it("a removed block taken back into a note that is now CRLF gets the note's line endings", async () => {
    const { vault, notes } = setup({ [NOTE]: '---\nannotates: "[[Kettle.pdf]]"\n---\n\nmine\n' });
    await notes.load(PDF);
    const [a] = await notes.add(PDF, [item(1, 1, "yellow", "quoted")]);
    await notes.comment(PDF, a, "two\nlines");
    await notes.remove(PDF, notes.of(PDF)[0]);
    // The note is written again with CRLF line endings (an editor, or sync from another machine).
    vault.add(NOTE, (vault.files.get(NOTE) ?? "").replace(/\n/g, "\r\n"));
    vault.sync();
    await notes.refresh(NOTE);
    expect(await notes.undo(PDF)).toBe(true);
    expect(vault.files.get(NOTE)).not.toMatch(/(^|[^\r])\n/);
    expect(notes.of(PDF).map((w) => w.comment)).toEqual(["two\nlines"]);
  });

  it("gives undefined for an annotation that is gone, and false for a take back that undo did already", async () => {
    const { notes } = setup();
    const [a] = await notes.add(PDF, [item(1, 1)]);
    const back = await notes.remove(PDF, a);
    expect(await notes.remove(PDF, a)).toBeUndefined();
    expect(await notes.undo(PDF)).toBe(true);
    expect(notes.of(PDF)).toHaveLength(1);
    expect(await back!()).toBe(false);
    expect(notes.of(PDF)).toHaveLength(1);
  });
});

describe("loading the notes of many PDFs", () => {
  it("reads each note once for all PDFs together, and gives every PDF its own annotations", async () => {
    const { vault, notes } = setup();
    const second = "texts/books/Other.pdf";
    const third = "texts/books/Third.pdf";
    vault.add(second);
    vault.add(third);
    vault.add("texts/papers/Both notes.md", '---\nannotates:\n  - "[[Kettle.pdf]]"\n  - "[[Other.pdf]]"\n---\n' +
      "> [!pdf|green] [[Kettle.pdf#page=1]]\n> > one\n\n^aaaaa1\n\n> [!pdf|red] [[Other.pdf#page=2]]\n> > two\n\n^bbbbb2\n");
    vault.sync();
    const reads: string[] = [];
    const read = vault.read.bind(vault);
    vault.read = async (path: string) => {
      reads.push(path);
      return read(path);
    };
    await notes.loadAll([PDF, second, third]);
    expect(reads.filter((p) => p === "texts/papers/Both notes.md")).toHaveLength(1);
    expect(notes.of(PDF).map((w) => w.quote)).toEqual(["one"]);
    expect(notes.of(second).map((w) => w.quote)).toEqual(["two"]);
    expect(notes.of(third)).toEqual([]);
  });
});

describe("a note that is renamed, made elsewhere, or edited while a change waits", () => {
  const text = `---\nannotates: "[[Kettle.pdf]]"\n---\n\n> [!pdf|red] [[Kettle.pdf#page=1&selection=0,0,0,4|Page 1]]\n> > alpha\n\n^aaaaaa\n`;
  const notePaths = (vault: FakeVault) => [...vault.files.keys()].filter((p) => p.endsWith(".md"));

  it("puts a highlight into the note under its new name, not into a second note", async () => {
    const { notes, vault } = setup({ [NOTE]: text });
    await notes.load(PDF);
    const refreshing = notes.refresh(NOTE);
    const adding = notes.add(PDF, [item(2, 1)]);
    for (let k = 0; k < 2; k++) await new Promise((done) => setImmediate(done));
    await vault.move(NOTE, "texts/papers/moved.md");
    notes.noteMoved(NOTE, "texts/papers/moved.md");
    await Promise.all([refreshing, adding]);
    expect(notePaths(vault)).toEqual(["texts/papers/moved.md"]);
    expect(vault.files.get("texts/papers/moved.md")).toContain("a quote");
  });

  it("uses a note at the default place that came after the start and was not read yet", async () => {
    const { notes, vault } = setup();
    await notes.load(PDF);
    vault.add(NOTE, text);
    await notes.add(PDF, [item(2, 1)]);
    expect(notePaths(vault)).toEqual([NOTE]);
    expect(notes.of(PDF).map((w) => w.quote)).toEqual(["alpha", "a quote"]);
  });

  it("lets an undo of the renamed PDF wait for a highlight asked for before the rename", async () => {
    const { notes, vault } = setup({ [NOTE]: text });
    await notes.load(PDF);
    const renamed = "texts/papers/Renamed.pdf";
    const adding = notes.add(PDF, [item(2, 1)]);
    vault.renamePdf(PDF, renamed);
    const moving = notes.pdfMoved(PDF, renamed);
    const undone = await notes.undo(renamed);
    await Promise.all([adding, moving]);
    expect(undone).toBe(true);
    expect(notes.of(renamed).map((w) => w.quote)).toEqual(["alpha"]);
  });

  it("still changes an annotation whose id line was separated from it by hand", async () => {
    const { notes, vault } = setup({ [NOTE]: text });
    const [target] = await notes.load(PDF);
    vault.add(NOTE, text.replace("\n^aaaaaa", "\na line of mine\n\n^aaaaaa"));
    await notes.refresh(NOTE);
    expect(await notes.recolour(PDF, target, "blue")).toBe(true);
    expect(vault.files.get(NOTE)).toContain("[!pdf|blue]");
    expect(vault.files.get(NOTE)).toContain("a line of mine");
  });
});

describe("an undo step after its PDF was closed", () => {
  const areaAt = (page: number, bottom: number): Omit<Annotation, "id"> => ({ ...item(page), place: { page, rect: [0, bottom, 100, bottom + 10] } });
  const heightOf = (a: Annotation): number => (a.place.rect ? 50 : (a.place.selection?.[0] ?? 0));

  it("puts an area back at its place without asking the page again", async () => {
    const { notes, vault } = setup();
    let open = true;
    const height = (a: Annotation) => {
      if (!open) throw new Error("the page is gone");
      return heightOf(a);
    };
    await notes.add(PDF, [item(1, 10)], height);
    await notes.add(PDF, [item(1, 90)], height);
    await notes.add(PDF, [areaAt(1, 300)], height);
    const text = vault.files.get(NOTE);
    expect((await notes.load(PDF)).map((w) => w.place.selection?.[0])).toEqual([10, 90, undefined]);
    await notes.undo(PDF);
    // Text from outside, so that the step runs its own edit and does not restore the stored text.
    vault.files.set(NOTE, `${vault.files.get(NOTE)}\nmy own line\n`);
    open = false;
    expect(await notes.redo(PDF)).toBe(true);
    const order = (t = "") => [...t.matchAll(/(selection=\d+|rect=)/g)].map((m) => m[1]);
    expect(order(vault.files.get(NOTE))).toEqual(["selection=10", "rect=", "selection=90"]);
    expect(order(text)).toEqual(["selection=10", "rect=", "selection=90"]);
  });

  it("does not keep the viewer of the PDF in memory", async () => {
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as () => void;
    const { notes } = setup();
    const viewer = await (async () => {
      const it = { heightOf };
      await notes.add(PDF, [item(1, 10), item(1, 90)], (a) => it.heightOf(a));
      return new WeakRef(it);
    })();
    for (let i = 0; i < 5 && viewer.deref(); i++) {
      await new Promise((done) => setTimeout(done, 5));
      gc();
    }
    expect(viewer.deref()).toBeUndefined();
    expect(await notes.undo(PDF)).toBe(true);
  });
});
