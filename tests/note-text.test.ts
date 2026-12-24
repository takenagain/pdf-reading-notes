import { describe, expect, it } from "vitest";
import { type Annotation, placeToSub } from "../src/annotation";
import {
  eolOf,
  findBlock,
  insertBlock,
  linkParts,
  neighbours,
  newBlockId,
  normaliseComment,
  readBlocks,
  removeBlock,
  renderBlock,
  rewriteBlock,
} from "../src/note-text";
import { pick, randomText, rng } from "./random";

const NOTE = "library/papers/DualPath notes.md";
const PDF_LINK = "[[DualPath.pdf#page=1&selection=67,0,67,52|Page 1]]";

const spec = [
  "---",
  'annotates: "[[DualPath.pdf]]"',
  "---",
  "",
  "> [!pdf|yellow] [[DualPath.pdf#page=1&selection=67,0,67,52|Page 1]]",
  "> > We present DualPath, an inference system that breaks",
  ">",
  "> Is this the same idea as in the other paper?",
  "",
  "^k3f9ab",
  "",
  "> [!pdf|green] [[DualPath.pdf#page=4&rect=119,463.1,416.5,673.6|Page 4]]",
  "> The figure with the two paths.",
  "",
  "^p81xz0",
  "",
].join("\n");

const ann = (over: Partial<Annotation> = {}): Annotation => ({
  id: "abc123",
  colour: "yellow",
  place: { page: 1, selection: [67, 0, 67, 52] },
  quote: "",
  comment: "",
  ...over,
});

describe("reading the blocks of the spec example", () => {
  const blocks = readBlocks(spec, NOTE);

  it("finds both annotations with their fields", () => {
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      id: "k3f9ab",
      colour: "yellow",
      place: { page: 1, selection: [67, 0, 67, 52] },
      quote: "We present DualPath, an inference system that breaks",
      comment: "Is this the same idea as in the other paper?",
      target: "DualPath.pdf",
      note: NOTE,
      line: 4,
    });
    expect(blocks[1]).toMatchObject({
      id: "p81xz0",
      colour: "green",
      place: { page: 4, rect: [119, 463.1, 416.5, 673.6] },
      quote: "",
      comment: "The figure with the two paths.",
    });
  });

  it("gives the byte range of each block, from the title to the id", () => {
    expect(spec.slice(blocks[0].from, blocks[0].to)).toBe(
      "> [!pdf|yellow] [[DualPath.pdf#page=1&selection=67,0,67,52|Page 1]]\n" +
        "> > We present DualPath, an inference system that breaks\n" +
        ">\n" +
        "> Is this the same idea as in the other paper?\n" +
        "\n" +
        "^k3f9ab",
    );
  });
});

describe("tolerance to hand edits", () => {
  it("reads a block without an id and gives it the empty id", () => {
    const [b] = readBlocks("> [!pdf|red] [[a.pdf#page=2]]\n> a comment\n", NOTE);
    expect(b).toMatchObject({ id: "", colour: "red", place: { page: 2 }, comment: "a comment" });
  });

  it("reads an id that follows the callout without a blank line", () => {
    const [b] = readBlocks("> [!pdf|green] [[a.pdf#page=1]]\n> text\n^xyz\n", NOTE);
    expect(b.id).toBe("xyz");
  });

  it("reads an id written as the last line of the callout, directly after the quote", () => {
    const [b] = readBlocks("> [!pdf|green] [[a.pdf#page=1]]\n> > quote\n> ^xyz\n", NOTE);
    expect(b).toMatchObject({ id: "xyz", quote: "quote", comment: "" });
  });

  it("does not read a last line ^word of a comment as an id", () => {
    const [b] = readBlocks("> [!pdf|green] [[a.pdf#page=1]]\n> text\n> ^xyz\n", NOTE);
    expect(b).toMatchObject({ id: "", comment: "text\n^xyz" });
    const [c] = readBlocks("> [!pdf|green] [[a.pdf#page=1]]\n> > quote\n>\n> ^xyz\n", NOTE);
    expect(c).toMatchObject({ id: "", quote: "quote", comment: "^xyz" });
  });

  it("reads a comment that ends in a line ^word the way it was written", () => {
    for (const quote of ["", "a quote"]) {
      for (const comment of ["^word", "first\n^word", "> quoted\n^word", "x\n\n^abc"]) {
        const text = renderBlock({ id: "", colour: "green", place: { page: 2 }, quote, comment }, "[[a.pdf#page=2]]");
        const [b] = readBlocks(text + "\n", NOTE);
        expect(b, `${quote}|${comment}`).toMatchObject({ id: "", quote, comment });
      }
    }
    // A block that has a real id keeps it, and its comment reads back as written.
    const kept = "> [!pdf|green] [[a.pdf#page=1]]\n> > q\n\n^k1\n";
    const [before] = readBlocks(kept, NOTE);
    const [after] = readBlocks(rewriteBlock(kept, before, { comment: "x\n^word" }), NOTE);
    expect(after).toMatchObject({ id: "k1", comment: "x\n^word" });
  });

  it("reads several quote lines as one quote, and extra blank lines after it", () => {
    const text = "> [!pdf|blue] [[a.pdf#page=1]]\n> > first part\n> > second part\n>\n>\n> the comment\n";
    const [b] = readBlocks(text, NOTE);
    expect(b).toMatchObject({ quote: "first part second part", comment: "the comment" });
  });

  it("reads a changed title text and an unknown colour word as yellow", () => {
    const [b] = readBlocks("> [!pdf|magenta] any words here [[a.pdf#page=3&selection=1,0,1,4|x]]\n\n^m1\n", NOTE);
    expect(b).toMatchObject({ colour: "yellow", place: { page: 3, selection: [1, 0, 1, 4] }, id: "m1" });
  });

  it("reads the fold mark of a callout", () => {
    const [b] = readBlocks("> [!pdf|purple]- [[a.pdf#page=1]]\n> c\n\n^f1\n", NOTE);
    expect(b).toMatchObject({ colour: "purple", id: "f1" });
  });

  it("reads wiki and Markdown links, and a link to a file in a folder", () => {
    expect(readBlocks("> [!pdf|yellow] [P](papers/My%20Paper.pdf#page=7)\n", NOTE)[0]).toMatchObject({
      target: "papers/My Paper.pdf",
      place: { page: 7 },
    });
    expect(readBlocks("> [!pdf|yellow] [[papers/Paper [2024].pdf#page=2|x]]\n", NOTE)[0]).toMatchObject({
      target: "papers/Paper [2024].pdf",
      place: { page: 2 },
    });
  });

  it("does not take a pdf callout without a link for an annotation", () => {
    expect(readBlocks("> [!pdf|yellow] no link here\n> text\n", NOTE)).toEqual([]);
  });

  it("ignores callouts inside code blocks, top level and inside quotes", () => {
    const text = [
      "```md",
      "> [!pdf|yellow] [[a.pdf#page=1]]",
      "> text",
      "```",
      "",
      "> a quote",
      "> ```",
      "> > [!pdf|red] [[a.pdf#page=2]]",
      "> ```",
      "",
      "~~~",
      "> [!pdf|green] [[a.pdf#page=3]]",
      "~~~",
    ].join("\n");
    expect(readBlocks(text, NOTE)).toEqual([]);
  });

  it("reads a callout after a code block that closes", () => {
    const text = "```\n> [!pdf|yellow] [[a.pdf#page=1]]\n```\n\n> [!pdf|red] [[a.pdf#page=2]]\n";
    expect(readBlocks(text, NOTE).map((b) => b.colour)).toEqual(["red"]);
  });

  it("reads CRLF files and gives byte offsets that cut out the block", () => {
    const text = spec.replace(/\n/g, "\r\n").replace(/\r\n$/, "");
    const blocks = readBlocks(text, NOTE);
    expect(blocks).toHaveLength(2);
    expect(blocks[1].comment).toBe("The figure with the two paths.");
    expect(text.slice(blocks[1].from, blocks[1].to)).toContain("^p81xz0");
  });
});

describe("rendering", () => {
  it("writes the form of the spec", () => {
    const text = renderBlock(
      ann({ id: "k3f9ab", quote: "We present DualPath, an inference system that breaks", comment: "Is this the same idea as in the other paper?" }),
      PDF_LINK,
    );
    expect(text).toBe(
      "> [!pdf|yellow] [[DualPath.pdf#page=1&selection=67,0,67,52|Page 1]]\n" +
        "> > We present DualPath, an inference system that breaks\n" +
        ">\n" +
        "> Is this the same idea as in the other paper?\n" +
        "\n" +
        "^k3f9ab",
    );
  });

  it("writes no separator when there is only a comment that does not start with a quote mark", () => {
    expect(renderBlock(ann({ comment: "one\n\ntwo" }), PDF_LINK)).toBe(
      "> [!pdf|yellow] [[DualPath.pdf#page=1&selection=67,0,67,52|Page 1]]\n> one\n>\n> two\n\n^abc123",
    );
  });

  it("writes a separator before a comment whose first line starts with >", () => {
    const block = renderBlock(ann({ comment: "> quoted by the user" }), PDF_LINK);
    const [b] = readBlocks(block, NOTE);
    expect(b.quote).toBe("");
    expect(b.comment).toBe("> quoted by the user");
  });

  it("normalises a comment to LF and no blank lines around it", () => {
    expect(normaliseComment("\r\n\r\n  a \r\nb\n\n")).toBe("  a \nb");
  });
});

describe("round trip of random annotations", () => {
  const random = rng(11);
  const pieces = [
    "a plain line",
    "- a list item",
    "1. ordered",
    "> a quote in the comment",
    "```js",
    "const x = 1;",
    "```",
    "# a heading",
    "[!pdf|red] [[other.pdf#page=9]]",
    "",
    "   indented",
    "| a | b |",
    "%% hidden %%",
  ];

  function randomComment(): string {
    const count = Math.floor(random() * 6);
    const lines: string[] = [];
    for (let i = 0; i < count; i++) lines.push(random() < 0.3 ? "" : pick(random, pieces));
    return lines.join("\n");
  }

  function randomAnnotation(i: number): Annotation {
    const kind = random();
    const place =
      kind < 0.5
        ? { page: 1 + Math.floor(random() * 9), selection: [Math.floor(random() * 900), 0, Math.floor(random() * 900), 12] as [number, number, number, number] }
        : kind < 0.8
          ? { page: 1 + Math.floor(random() * 9), rect: [1.5, 2.25, 300.75, 400.5] as [number, number, number, number] }
          : { page: 1 + Math.floor(random() * 9) };
    return {
      id: `r${i}x${Math.floor(random() * 1000)}`,
      colour: pick(random, ["yellow", "green", "blue", "red", "purple"] as const),
      place,
      quote: randomText(random, 40),
      comment: randomComment(),
    };
  }

  it("reads back what was written, for 2000 random annotations", () => {
    for (let i = 0; i < 2000; i++) {
      const a = randomAnnotation(i);
      const block = renderBlock(a, `[[DualPath.pdf#${placeToSub(a.place)}|Page]]`);
      const [b] = readBlocks(`${block}\n`, NOTE);
      expect(b, block).toBeDefined();
      expect(b).toMatchObject({ id: a.id, colour: a.colour, place: a.place });
      expect(b.quote).toBe(a.quote.replace(/\s+/g, " ").trim());
      expect(b.comment).toBe(normaliseComment(a.comment));
    }
  });
});

// User text that the plugin must never change: headings, lists, code, tables, other callouts, properties.
const USER_PARTS = [
  "# Heading\n",
  "## Second\n",
  "some text line\n",
  "- list item\n",
  "1. ordered\n",
  "| a | b |\n|---|---|\n| 1 | 2 |\n",
  "```js\n> [!pdf|yellow] [[x.pdf#page=1|P]]\n> > quoted\n```\n",
  "~~~\n> [!pdf|green] [[y.pdf#page=3]]\n~~~\n",
  "> [!note] Note\n> body [[z.pdf]]\n> > [!pdf|red] [[x.pdf#page=2]]\n",
  "> a plain quote\n>\n> more\n",
  "%% hidden %%\n",
  "text [[brackets]] and $math$ and ==mark==\n",
  "    indented code\n",
  "\n",
  "\n",
];

function randomUserNote(random: () => number): string {
  const intro = random() < 0.3 ? "text above the properties\n\n" : "";
  const head = intro + (random() < 0.5 ? "---\nannotates: \"[[DualPath.pdf]]\"\n---\n" : "");
  const count = 1 + Math.floor(random() * 8);
  let text = head;
  for (let i = 0; i < count; i++) text += pick(random, USER_PARTS) + (random() < 0.5 ? "\n" : "");
  if (random() < 0.3) text = text.replace(/\n/g, "\r\n");
  if (random() < 0.3) text = text.replace(/(\r?\n)+$/, "");
  return text;
}

// Text with the line breaks made equal and the blank lines removed: the words and their order must match.
function words(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\n+/g, "\n").replace(/^\n|\n$/g, "");
}

describe("random notes with annotations between user text", () => {
  it("changes only the block that it is asked to change", () => {
    const random = rng(2024);
    for (let round = 0; round < 400; round++) {
      let text = randomUserNote(random);
      const taken = new Set<string>();
      let count = 0;
      const ops = 2 + Math.floor(random() * 8);
      for (let op = 0; op < ops; op++) {
        const blocks = readBlocks(text, NOTE);
        const kind = random();
        if (kind < 0.45 || blocks.length === 0) {
          const id = newBlockId(taken, random);
          taken.add(id);
          const a = ann({ id, colour: pick(random, ["yellow", "red"] as const), place: { page: 1 + Math.floor(random() * 5), selection: [Math.floor(random() * 100), 0, Math.floor(random() * 100), 3] }, quote: randomText(random, 12).replace(/\s+/g, " ").trim(), comment: `c${count++}\n\n> x` });
          const { before, after } = neighbours(blocks, a);
          const block = renderBlock(a, `[[DualPath.pdf#${placeToSub(a.place)}|Page]]`, eolOf(text));
          const next = insertBlock(text, block, before, after);
          expect(next.startsWith(text.slice(0, next.indexOf(block)).replace(/(\r?\n)+$/, ""))).toBe(true);
          expect(words(removeBlock(next, readBlocks(next, NOTE).find((b) => b.id === id)!))).toBe(words(text));
          text = next;
          continue;
        }
        const target = pick(random, blocks);
        if (kind < 0.7) {
          const colour = pick(random, ["green", "blue", "purple"] as const);
          const next = rewriteBlock(text, target, { colour });
          expect(next.startsWith(text.slice(0, target.from))).toBe(true);
          expect(next.endsWith(text.slice(target.to))).toBe(true);
          expect(readBlocks(next, NOTE).find((b) => b.id === target.id)?.colour).toBe(colour);
          text = next;
        } else if (kind < 0.85) {
          const comment = `new comment ${count++}\n\n- point`;
          const next = rewriteBlock(text, target, { comment, id: newBlockId(taken, random) });
          expect(next.startsWith(text.slice(0, target.from))).toBe(true);
          expect(next.endsWith(text.slice(target.to))).toBe(true);
          const again = readBlocks(next, NOTE).find((b) => b.id === target.id || b.comment === comment);
          expect(again?.comment).toBe(comment);
          text = next;
        } else {
          const next = removeBlock(text, target);
          // When the block was the last one, its blank line before goes too.
          expect(next.startsWith(text.slice(0, target.from).replace(/\r?\n$/, ""))).toBe(true);
          expect(words(next)).toBe(words(text.slice(0, target.from) + text.slice(target.to)));
          expect(readBlocks(next, NOTE).some((b) => b.id === target.id)).toBe(false);
          text = next;
        }
      }
    }
  });

  it("keeps everything outside a block when a comment is written to a block without an id", () => {
    const random = rng(5);
    for (let round = 0; round < 300; round++) {
      const text = randomUserNote(random);
      const blocks = readBlocks(text, NOTE).filter((b) => b.id === "");
      for (const b of blocks) {
        const next = rewriteBlock(text, b, { comment: "added", id: "newone" });
        expect(next.startsWith(text.slice(0, b.from))).toBe(true);
        expect(next.endsWith(text.slice(b.to))).toBe(true);
      }
    }
  });
});

describe("placing a new block", () => {
  const base = [
    "# Notes",
    "",
    "My own text about the paper.",
    "",
    "> [!pdf|yellow] [[DualPath.pdf#page=1&selection=1,0,1,4|Page 1]]",
    "> > first",
    "",
    "^first1",
    "",
    "Text the user wrote below the first one.",
    "",
    "## Section",
    "",
    "> [!pdf|green] [[DualPath.pdf#page=2&selection=1,0,1,4|Page 2]]",
    "> > second",
    "",
    "^second",
    "",
  ].join("\n");

  it("goes after the predecessor and the user's text below it, before the next heading", () => {
    const blocks = readBlocks(base, NOTE);
    const a = ann({ id: "newone", place: { page: 1, selection: [5, 0, 5, 3] } });
    const { before, after } = neighbours(blocks, a);
    expect(before?.id).toBe("first1");
    expect(after?.id).toBe("second");
    const next = insertBlock(base, renderBlock(a, PDF_LINK), before, after);
    expect(next).toContain("Text the user wrote below the first one.\n\n> [!pdf|yellow]");
    expect(next.indexOf("^newone")).toBeLessThan(next.indexOf("## Section"));
    expect(next.startsWith(base.slice(0, base.indexOf("## Section")))).toBe(true);
  });

  it("goes before the successor when there is no predecessor", () => {
    const blocks = readBlocks(base, NOTE);
    const a = ann({ id: "early", place: { page: 1, selection: [0, 0, 0, 1] } });
    const { before, after } = neighbours(blocks, a);
    expect(before).toBeUndefined();
    const next = insertBlock(base, renderBlock(a, PDF_LINK), before, after);
    expect(next.indexOf("[!pdf|yellow]")).toBeLessThan(next.indexOf("> > first"));
    expect(next.indexOf("^early")).toBeLessThan(next.indexOf("> [!pdf|yellow] [[DualPath.pdf#page=1&selection=1,0,1,4"));
  });

  it("goes to the end of the note when it has no neighbours", () => {
    const plain = "just text\n";
    const a = ann({ id: "only" });
    const next = insertBlock(plain, renderBlock(a, PDF_LINK));
    expect(next).toBe(`just text\n\n${renderBlock(a, PDF_LINK)}\n`);
  });

  it("keeps a note without a final newline as it is, before the new block", () => {
    const plain = "just text";
    const next = insertBlock(plain, renderBlock(ann({ id: "x" }), PDF_LINK));
    expect(next.startsWith("just text\n\n> [!pdf|")).toBe(true);
  });
});

describe("changing one block by what the text holds", () => {
  it("takes the offsets of the callout in the text, not those the caller passes", () => {
    const text = "intro\n\n> [!pdf|yellow] [[a.pdf#page=1]]\n> > quote\n\n^abc123\n\nafter\n";
    const [b] = readBlocks(text, NOTE);
    const right = rewriteBlock(text, b, { comment: "new" });
    expect(rewriteBlock(text, { ...b, from: 0, to: 5 }, { comment: "new" })).toBe(right);
    expect(rewriteBlock(text, { ...b, from: 2, to: text.length }, { comment: "new" })).toBe(right);
  });
});

describe("changing one block", () => {
  const text = "> [!pdf|yellow] [[a.pdf#page=1&selection=1,0,1,4|Page 1]]\n> > quote here\n>\n> old comment\n\n^abc123\n\nafter\n";
  const [b] = readBlocks(text, NOTE);

  it("changes only the colour word", () => {
    expect(rewriteBlock(text, b, { colour: "red" })).toBe(text.replace("[!pdf|yellow]", "[!pdf|red]"));
  });

  it("changes the comment and keeps the quote and the id", () => {
    const next = rewriteBlock(text, b, { comment: "new text\n\nsecond" });
    expect(readBlocks(next, NOTE)[0]).toMatchObject({ id: "abc123", quote: "quote here", comment: "new text\n\nsecond" });
    expect(next.endsWith("\n\n^abc123\n\nafter\n")).toBe(true);
  });

  it("removes the comment when it is empty and keeps the quote", () => {
    const next = rewriteBlock(text, b, { comment: "" });
    expect(next).toBe("> [!pdf|yellow] [[a.pdf#page=1&selection=1,0,1,4|Page 1]]\n> > quote here\n\n^abc123\n\nafter\n");
  });

  it("adds an id to a block that has none", () => {
    const plain = "> [!pdf|yellow] [[a.pdf#page=1]]\n> comment\n\nafter\n";
    const [p] = readBlocks(plain, NOTE);
    const next = rewriteBlock(plain, p, { comment: "comment", id: "addme1" });
    expect(next).toBe("> [!pdf|yellow] [[a.pdf#page=1]]\n> comment\n\n^addme1\n\nafter\n");
  });

  it("finds a block by id, or without an id by its place in the note", () => {
    const blocks = readBlocks(text, NOTE);
    expect(findBlock(blocks, { ...blocks[0], id: "abc123" })).toBe(blocks[0]);
    expect(findBlock(blocks, { ...blocks[0], id: "gone" })).toBeUndefined();
  });
});

describe("link parts", () => {
  it("splits a link into file and subpath", () => {
    expect(linkParts("[[a.pdf#page=2&rect=1,2,3,4|x]]")).toEqual({ target: "a.pdf", sub: "page=2&rect=1,2,3,4" });
    expect(linkParts("text only")).toBeUndefined();
  });

  it("reads a Markdown link whose file name has balanced parentheses", () => {
    expect(linkParts("[Page 1](Smith%20(2020).pdf#page=1&selection=0,0,0,4)")).toEqual({
      target: "Smith (2020).pdf",
      sub: "page=1&selection=0,0,0,4",
    });
    expect(linkParts("[Page 2](<Smith (2020).pdf#page=2>)")).toEqual({ target: "Smith (2020).pdf", sub: "page=2" });
    const [b] = readBlocks("> [!pdf|blue] [Page 1](Smith%20(2020).pdf#page=1&selection=0,0,0,4)\n> > q\n", NOTE);
    expect(b).toMatchObject({ quote: "q", place: { page: 1, selection: [0, 0, 0, 4] }, target: "Smith (2020).pdf" });
  });
});

describe("removing and inserting keep the rest", () => {
  it("removes a block between blank lines and leaves one blank line", () => {
    const text = "before\n\n> [!pdf|red] [[a.pdf#page=1]]\n\n^r1\n\nafter\n";
    const [b] = readBlocks(text, NOTE);
    expect(removeBlock(text, b)).toBe("before\n\nafter\n");
  });

  it("removes the last block of a note", () => {
    const text = "before\n\n> [!pdf|red] [[a.pdf#page=1]]\n> c\n\n^r1\n";
    const [b] = readBlocks(text, NOTE);
    expect(removeBlock(text, b)).toBe("before\n");
  });
});
