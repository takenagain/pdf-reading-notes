import { describe, expect, it } from "vitest";
import { area, inPercent, joinLines, onOneLine, type Box } from "../src/boxes";

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

describe("joinLines", () => {
  it("joins the pieces that stand on one text line into one band", () => {
    const joined = joinLines([box(10, 100, 40, 112), box(40, 100, 90, 112), box(90, 101, 120, 113)]);
    expect(joined).toEqual([box(10, 100, 120, 113)]);
  });

  it("keeps two text lines apart", () => {
    const joined = joinLines([box(10, 130, 200, 142), box(10, 100, 200, 112)]);
    expect(joined).toEqual([box(10, 100, 200, 112), box(10, 130, 200, 142)]);
  });

  it("drops boxes with no area", () => {
    expect(joinLines([box(5, 5, 5, 20), box(5, 5, 20, 5)])).toEqual([]);
  });

  it("does not join the lines of two columns across the gap between them", () => {
    const left = box(60, 100, 280, 112);
    const right = box(320, 100, 540, 112);
    expect(joinLines([left, right])).toEqual([left, right]);
  });

  it("joins a piece that is near the line, even with a wide word space", () => {
    expect(joinLines([box(10, 100, 40, 112), box(52, 100, 90, 112)])).toEqual([box(10, 100, 90, 112)]);
  });

  it("does not join a box that barely touches the line", () => {
    expect(joinLines([box(0, 0, 10, 10), box(10, 8, 20, 18)])).toHaveLength(2);
  });
});

describe("onOneLine", () => {
  it("needs more than half of the shorter box in common", () => {
    expect(onOneLine(box(0, 0, 1, 10), box(0, 4, 1, 14))).toBe(true);
    expect(onOneLine(box(0, 0, 1, 10), box(0, 5, 1, 15))).toBe(false);
  });
});

describe("inPercent", () => {
  it("gives the box in percent of the page size", () => {
    expect(inPercent(box(100, 50, 300, 150), { width: 400, height: 800 })).toEqual({
      left: 25,
      top: 6.25,
      right: 75,
      bottom: 18.75,
    });
  });
});

describe("area", () => {
  it("is width times height", () => {
    expect(area(box(1, 1, 4, 5))).toBe(12);
  });
});
