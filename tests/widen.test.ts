import { describe, expect, it } from "vitest";
import { widenPart } from "../src/widen";

describe("widenPart", () => {
  it("keeps a selection of whole words", () => {
    const out = widenPart(["Hello ", "world"], [0, 0, 1, 5], ["Hello world"]);
    expect(out.selection).toEqual([0, 0, 1, 5]);
    expect(out.lines).toEqual(["Hello world"]);
  });

  it("widens a start inside a word to the word's start", () => {
    const out = widenPart(["Hello world"], [0, 2, 0, 11], ["llo world"]);
    expect(out.selection).toEqual([0, 0, 0, 11]);
    expect(out.lines).toEqual(["Hello world"]);
  });

  it("widens across items: a word cut between two items", () => {
    // "Yongtong Wu" is one word in two text items; the selection is "ngton".
    const out = widenPart(["Yong", "tong Wu"], [0, 2, 1, 3], ["ngton"]);
    expect(out.selection).toEqual([0, 0, 1, 4]);
    expect(out.lines).toEqual(["Yongtong"]);
  });

  it("cuts blanks at both ends", () => {
    const out = widenPart(["  Hi there  "], [0, 0, 0, 12], ["Hi there"]);
    expect(out.selection).toEqual([0, 2, 0, 10]);
    expect(out.lines).toEqual(["Hi there"]);
  });

  it("skips an empty item between the parts of a word", () => {
    const out = widenPart(["Wor", "", "ld"], [0, 1, 2, 2], ["orld"]);
    expect(out.selection).toEqual([0, 0, 2, 2]);
    expect(out.lines).toEqual(["World"]);
  });

  it("widens the end of a selection inside a word", () => {
    const out = widenPart(["Hello world"], [0, 0, 0, 8], ["Hello wo"]);
    expect(out.selection).toEqual([0, 0, 0, 11]);
    expect(out.lines).toEqual(["Hello world"]);
  });

  it("does not join a word across a line break: the heading above is not part of the word", () => {
    // "INTRODUCTION" ends its line, "Large" starts the next one: the selection starts inside "Large".
    const out = widenPart(["INTRODUCTION", "Large Language"], [1, 1, 1, 14], ["arge Language"], [false, true]);
    expect(out.selection).toEqual([1, 0, 1, 14]);
    expect(out.lines).toEqual(["Large Language"]);
  });
});
