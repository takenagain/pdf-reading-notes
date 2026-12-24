import { describe, expect, it } from "vitest";
import { colourOf, compareAnnotations, placeToSub, sameAnnotation, samePlace, subToPlace, type Annotation } from "../src/annotation";
import { rng } from "./random";

const at = (place: Annotation["place"], id = "a"): Annotation => ({ id, colour: "yellow", place, quote: "", comment: "" });

describe("link text of a place", () => {
  it("writes the page and the selection in Obsidian's own keys", () => {
    expect(placeToSub({ page: 1, selection: [67, 0, 67, 52] })).toBe("page=1&selection=67,0,67,52");
  });

  it("writes a rectangle with at most two decimals", () => {
    expect(placeToSub({ page: 4, rect: [119, 463.1, 416.5, 673.6] })).toBe("page=4&rect=119,463.1,416.5,673.6");
    expect(placeToSub({ page: 4, rect: [1.234, 2, 3, 4] })).toBe("page=4&rect=1.23,2,3,4");
  });

  it("writes only the page for a note on the page", () => {
    expect(placeToSub({ page: 2 })).toBe("page=2");
  });

  it("reads back what it wrote, for random places", () => {
    const random = rng(3);
    for (let i = 0; i < 500; i++) {
      const page = 1 + Math.floor(random() * 400);
      const selection: [number, number, number, number] = [0, 0, 0, 0].map(() => Math.floor(random() * 900)) as [
        number, number, number, number,
      ];
      const place = { page, selection };
      expect(subToPlace(placeToSub(place))).toEqual(place);
      const rect = [0, 0, 0, 0].map(() => Math.round(random() * 80000) / 100) as [number, number, number, number];
      expect(subToPlace(placeToSub({ page, rect }))).toEqual({ page, rect });
    }
  });

  it("reads a damaged or missing key as page 1 without a selection", () => {
    expect(subToPlace("")).toEqual({ page: 1 });
    expect(subToPlace("page=abc&selection=1,2,3")).toEqual({ page: 1 });
    expect(subToPlace("page=3&selection=1,2,x,4")).toEqual({ page: 3 });
    expect(subToPlace("page=2&selection=1.5,0,1,2")).toEqual({ page: 2 });
  });
});

describe("colour word", () => {
  it("takes the five colours and counts anything else as yellow", () => {
    expect(colourOf("green")).toBe("green");
    expect(colourOf(" Purple ")).toBe("purple");
    expect(colourOf("magenta")).toBe("yellow");
    expect(colourOf("")).toBe("yellow");
  });
});

describe("reading order", () => {
  it("orders by page first", () => {
    expect(compareAnnotations(at({ page: 2, selection: [0, 0, 0, 1] }), at({ page: 3, selection: [0, 0, 0, 1] }))).toBeLessThan(0);
  });

  it("orders text by item index and then by offset", () => {
    const a = at({ page: 1, selection: [5, 3, 5, 9] });
    const b = at({ page: 1, selection: [5, 7, 5, 9] });
    const c = at({ page: 1, selection: [6, 0, 6, 1] });
    expect(compareAnnotations(a, b)).toBeLessThan(0);
    expect(compareAnnotations(b, c)).toBeLessThan(0);
  });

  it("puts text before areas and areas before notes on the page when there are no heights", () => {
    const text = at({ page: 1, selection: [1, 0, 1, 1] });
    const area = at({ page: 1, rect: [0, 0, 10, 10] });
    const note = at({ page: 1 });
    expect(compareAnnotations(text, area)).toBeLessThan(0);
    expect(compareAnnotations(area, note)).toBeLessThan(0);
  });

  it("puts a higher area first", () => {
    const high = at({ page: 1, rect: [0, 500, 10, 600] });
    const low = at({ page: 1, rect: [0, 100, 10, 200] });
    expect(compareAnnotations(high, low)).toBeLessThan(0);
  });

  it("uses the heights on the page to put text and areas in order", () => {
    const text = at({ page: 1, selection: [40, 0, 40, 1] });
    const area = at({ page: 1, rect: [0, 0, 10, 10] });
    const heights = new Map([[text, 100], [area, 300]]);
    const height = (a: Annotation) => heights.get(a);
    expect(compareAnnotations(text, area, height)).toBeLessThan(0);
    expect(compareAnnotations(area, text, height)).toBeGreaterThan(0);
  });
});

describe("same place", () => {
  it("is true for the same selection or rectangle on the same page only", () => {
    expect(samePlace({ page: 1, selection: [1, 2, 3, 4] }, { page: 1, selection: [1, 2, 3, 4] })).toBe(true);
    expect(samePlace({ page: 1, selection: [1, 2, 3, 4] }, { page: 2, selection: [1, 2, 3, 4] })).toBe(false);
    expect(samePlace({ page: 1, selection: [1, 2, 3, 4] }, { page: 1, selection: [1, 2, 3, 5] })).toBe(false);
    expect(samePlace({ page: 1, rect: [0, 0, 1, 1] }, { page: 1 })).toBe(false);
    expect(samePlace({ page: 3 }, { page: 3 })).toBe(true);
  });
});

describe("sameAnnotation", () => {
  const at = (id: string, from: number): Annotation => ({ id, colour: "yellow", place: { page: 1, selection: [from, 0, from, 3] }, quote: "", comment: "" });

  it("compares by block id when both have one, else by place", () => {
    expect(sameAnnotation(at("a1", 1), at("a1", 9))).toBe(true);
    expect(sameAnnotation(at("a1", 1), at("b2", 1))).toBe(false);
    expect(sameAnnotation(at("", 1), at("", 1))).toBe(true);
    expect(sameAnnotation(at("", 1), at("", 2))).toBe(false);
  });
});
