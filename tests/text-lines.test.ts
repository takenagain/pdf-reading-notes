import { describe, expect, it } from "vitest";
import { textLines } from "../src/text-lines";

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
});
