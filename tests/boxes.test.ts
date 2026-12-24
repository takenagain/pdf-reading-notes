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
  it("needs at least half of the shorter box in common", () => {
    expect(onOneLine(box(0, 0, 1, 10), box(0, 4, 1, 14))).toBe(true);
    expect(onOneLine(box(0, 0, 1, 10), box(0, 5, 1, 15))).toBe(true);
    expect(onOneLine(box(0, 0, 1, 10), box(0, 6, 1, 16))).toBe(false);
  });

  it("takes a lower piece that overlaps exactly half of its height for the same line", () => {
    // A piece 6 high that starts 7 below the top of a 10 high one: 3 of its 6 are shared.
    expect(onOneLine(box(0, 0, 10, 10), box(10, 7, 20, 13))).toBe(true);
  });

  it("keeps a superscript on the line it stands on", () => {
    expect(onOneLine(box(0, 0, 10, 10), box(10, -3, 14, 6))).toBe(true);
  });

  it("keeps small capitals on the line of the capitals at several zooms", () => {
    for (const zoom of [0.25, 0.4, 0.5, 0.75, 1, 1.5, 2]) {
      const capital = box(0, 0, 9 * zoom, 10 * zoom);
      const small = box(3 * zoom, 3 * zoom, 14 * zoom, 10 * zoom);
      expect(onOneLine(capital, small), `zoom ${zoom}`).toBe(true);
    }
  });

  it("keeps two real lines set close apart", () => {
    expect(onOneLine(box(0, 0, 100, 10), box(0, 9, 100, 19))).toBe(false);
    expect(onOneLine(box(0, 0, 100, 10), box(0, 12, 100, 22))).toBe(false);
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
