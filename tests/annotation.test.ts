import { describe, expect, it } from "vitest";
import { colourOf, placeToSub, sameAnnotation, samePlace, sortAnnotations, subToPlace, type Annotation } from "../src/annotation";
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
    const later = at({ page: 3, selection: [0, 0, 0, 1] }, "later");
    const earlier = at({ page: 2, selection: [0, 0, 0, 1] }, "earlier");
    expect(sortAnnotations([later, earlier]).map((a) => a.id)).toEqual(["earlier", "later"]);
  });

  it("orders text by item index and then by offset", () => {
    const a = at({ page: 1, selection: [5, 3, 5, 9] }, "a");
    const b = at({ page: 1, selection: [5, 7, 5, 9] }, "b");
    const c = at({ page: 1, selection: [6, 0, 6, 1] }, "c");
    expect(sortAnnotations([c, b, a]).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("puts text before areas and areas before notes on the page when there are no heights", () => {
    const text = at({ page: 1, selection: [1, 0, 1, 1] }, "text");
    const area = at({ page: 1, rect: [0, 0, 10, 10] }, "area");
    const note = at({ page: 1 }, "note");
    expect(sortAnnotations([note, area, text]).map((x) => x.id)).toEqual(["text", "area", "note"]);
  });

  it("puts a higher area first", () => {
    const high = at({ page: 1, rect: [0, 500, 10, 600] }, "high");
    const low = at({ page: 1, rect: [0, 100, 10, 200] }, "low");
    expect(sortAnnotations([low, high]).map((x) => x.id)).toEqual(["high", "low"]);
  });

  it("puts an area after the text that starts above it, and before a text that starts lower", () => {
    const text = at({ page: 1, selection: [40, 0, 40, 1] }, "text");
    const area = at({ page: 1, rect: [0, 0, 10, 10] }, "area");
    const heights = new Map([[text, 100], [area, 300]]);
    const height = (a: Annotation) => heights.get(a);
    expect(sortAnnotations([area, text], height).map((x) => x.id)).toEqual(["text", "area"]);
    const lower = at({ page: 1, selection: [50, 0, 50, 1] }, "lower");
    heights.set(lower, 400);
    expect(sortAnnotations([lower, area, text], height).map((x) => x.id)).toEqual(["text", "area", "lower"]);
  });

  it("has no cycle when text is by index and areas by height", () => {
    // The first text lies lower than the area, the second higher: the area goes before the first text.
    const first = at({ page: 1, selection: [1, 0, 1, 1] }, "first");
    const second = at({ page: 1, selection: [2, 0, 2, 1] }, "second");
    const area = at({ page: 1, rect: [0, 0, 10, 10] }, "area");
    const heights = new Map<Annotation, number>([[first, 500], [second, 100], [area, 300]]);
    expect(sortAnnotations([second, area, first], (a) => heights.get(a)).map((x) => x.id)).toEqual(["area", "first", "second"]);
  });

  it("gives the same order for any set and any order of the list", () => {
    const random = rng(11);
    for (let round = 0; round < 300; round++) {
      const list: Annotation[] = [];
      const heights = new Map<Annotation, number>();
      const n = 1 + Math.floor(random() * 9);
      for (let i = 0; i < n; i++) {
        const page = 1 + Math.floor(random() * 2);
        const kind = random();
        const place: Annotation["place"] =
          kind < 0.5
            ? { page, selection: [Math.floor(random() * 6), Math.floor(random() * 3), Math.floor(random() * 6), 4] }
            : kind < 0.8
              ? { page, rect: [0, Math.floor(random() * 900), 10, 900 + Math.floor(random() * 90)] }
              : { page };
        const a = at(place, `id${i}`);
        a.quote = `q${i}`;
        list.push(a);
        if (random() < 0.85) heights.set(a, Math.round(random() * 1000) + i / 100);
      }
      const height = (a: Annotation) => heights.get(a);
      const once = sortAnnotations(list, height).map((a) => a.quote);
      for (let shuffle = 0; shuffle < 5; shuffle++) {
        const copy = [...list].sort(() => random() - 0.5);
        expect(sortAnnotations(copy, height).map((a) => a.quote)).toEqual(once);
      }
      // Each area with a height sits after the texts before its first lower text, and before that text.
      const seq = sortAnnotations(list, height);
      for (const area of list.filter((a) => a.place.rect && heights.has(a))) {
        const texts = sortAnnotations(
          list.filter((a) => a.place.selection && a.place.page === area.place.page),
          height,
        );
        const lower = texts.findIndex((t) => heights.has(t) && (heights.get(t) ?? 0) > (heights.get(area) ?? 0));
        const at = seq.indexOf(area);
        if (lower >= 0) {
          expect(seq.indexOf(texts[lower])).toBeGreaterThan(at);
          if (lower > 0) expect(seq.indexOf(texts[lower - 1])).toBeLessThan(at);
        } else if (texts.length > 0) {
          expect(seq.indexOf(texts[texts.length - 1])).toBeLessThan(at);
        }
      }
    }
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
