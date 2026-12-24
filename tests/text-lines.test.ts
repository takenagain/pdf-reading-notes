import { describe, expect, it } from "vitest";
import { jointOf, textLines } from "../src/text-lines";

const piece = (text: string, left: number, top: number, right = left + 40) => ({
  text,
  box: { left, top, right, bottom: top + 12 },
});

describe("textLines", () => {
  it("joins the items of one line without a break", () => {
    expect(textLines([piece("We present ", 10, 100), piece("DualPath", 60, 100)])).toEqual(["We present DualPath"]);
  });

  it("starts a new line when the next item is lower", () => {
    expect(textLines([piece("first", 10, 100), piece("second", 10, 120)])).toEqual(["first", "second"]);
  });

  it("starts a new line in the second column", () => {
    const column = [piece("end of ", 10, 700), piece("column one", 60, 700), piece("top of two", 300, 100)];
    expect(textLines(column)).toEqual(["end of column one", "top of two"]);
  });

  it("skips empty items", () => {
    expect(textLines([piece("", 10, 100), piece("a", 10, 120)])).toEqual(["a"]);
  });

  // The page gives a DOMRect: its edges are getters of its class, so a spread copy of it is empty.
  class Rect {
    constructor(private readonly edges: { left: number; top: number; right: number; bottom: number }) {}
    get left() { return this.edges.left; }
    get top() { return this.edges.top; }
    get right() { return this.edges.right; }
    get bottom() { return this.edges.bottom; }
  }
  const rect = (text: string, left: number, right: number, top: number, bottom: number) => ({ text, box: new Rect({ left, top, right, bottom }) });

  it("reads small capitals as one word (the pieces of a real page, as the browser gives them)", () => {
    const pieces = [
      rect("control via a P", 443.2, 599.5, 437.7, 448.1),
      rect("RE", 599.8, 611.2, 439.3, 447.7),
      rect("T", 611.7, 618.1, 437.7, 448.1),
      rect("HINK", 618.8, 641.6, 439.3, 447.7),
      rect("–", 642, 647.8, 437.7, 448.1),
      rect("R", 443.5, 451, 450.2, 460.6),
      rect("ETRIEVE", 451.1, 489.7, 451.8, 460.2),
      rect("–W", 490.1, 505.9, 450.2, 460.6),
      rect("RITE", 506.5, 527, 451.8, 460.2),
      rect(" ", 526.9, 529.2, 451.8, 460.2),
      rect("protocol.", 530.7, 646.5, 450.2, 460.6),
    ];
    expect(textLines(pieces)).toEqual(["control via a PRETHINK–", "RETRIEVE–WRITE protocol."]);
  });

  it("puts a blank where the page shows one and the text has none (cells of a table)", () => {
    expect(textLines([piece("Method", 10, 100, 50), piece("Accuracy", 80, 100, 130)])).toEqual(["Method Accuracy"]);
    expect(textLines([piece("Method ", 10, 100, 50), piece("Accuracy", 80, 100, 130)])).toEqual(["Method Accuracy"]);
    expect(textLines([piece("ab", 10, 100, 50), piece("cd", 51, 100, 90)])).toEqual(["abcd"]);
  });

  it("starts a new line when a tall piece reaches into the line below", () => {
    const pieces = [rect("sum ", 10, 60, 100, 112), rect("∑", 60, 70, 96, 130), rect("of all", 70, 120, 100, 112), rect("next", 10, 40, 116, 128)];
    expect(textLines(pieces)).toEqual(["sum ∑of all", "next"]);
  });

  it("keeps an accent that stands over its letter on the line, and text that runs from right to left", () => {
    expect(textLines([rect("Montr", 422.4, 446.3, 829.9, 839.3), rect("´", 446.7, 449.9, 829.8, 839.2), rect("eal", 446.2, 460, 829.9, 839.3)])).toEqual(["Montr´eal"]);
    expect(textLines([rect("א", 100, 140, 100, 112), rect("ב", 60, 99.5, 100, 112)])).toEqual(["אב"]);
  });
});

describe("jointOf", () => {
  const at = (left: number, right: number, top = 100) => ({ left, right, top, bottom: top + 10 });
  it("tells the pieces of a word, the cells of a table and two lines apart", () => {
    expect(jointOf(at(10, 50), at(50.5, 90))).toBe("word");
    expect(jointOf(at(10, 50), at(53, 90))).toBe("gap");
    expect(jointOf(at(10, 50), at(10, 90, 114))).toBe("line");
  });
});
