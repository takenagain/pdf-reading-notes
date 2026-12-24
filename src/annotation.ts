export const COLOURS = ["yellow", "green", "blue", "red", "purple"] as const;
export type Colour = (typeof COLOURS)[number];

// Where an annotation is in the PDF. Neither selection nor rect: a note on the page.
export interface Place {
  page: number; // from 1
  selection?: [firstItem: number, firstOffset: number, lastItem: number, lastOffset: number]; // Obsidian's own numbers
  rect?: [left: number, bottom: number, right: number, top: number]; // PDF units
}

export interface Annotation {
  id: string; // "" when the note has no block id for it
  colour: Colour;
  place: Place;
  quote: string; // unescaped
  comment: string;
}

// An annotation as it stands in a note.
export interface Written extends Annotation {
  note: string; // path of the note
  from: number; // offsets of the whole block in the text, with the id line
  to: number;
  line: number; // of the title, from 0
}

// Obsidian's colour words for the callout; anything else counts as yellow.
export function colourOf(word: string): Colour {
  const name = word.trim().toLowerCase();
  return (COLOURS as readonly string[]).includes(name) ? (name as Colour) : "yellow";
}

// The part of a link after "#": the page, then the selection or the rectangle.
export function placeToSub(place: Place): string {
  const parts = [`page=${place.page}`];
  if (place.selection) parts.push(`selection=${place.selection.join(",")}`);
  else if (place.rect) parts.push(`rect=${place.rect.map((n) => Math.round(n * 100) / 100).join(",")}`);
  return parts.join("&");
}

// Reads a place back. A damaged or missing key gives page 1 without a selection, so nothing is lost.
export function subToPlace(sub: string): Place {
  const fields = new Map<string, string>();
  for (const pair of sub.split("&")) {
    const equals = pair.indexOf("=");
    if (equals > 0) fields.set(pair.slice(0, equals), pair.slice(equals + 1));
  }
  const page = Number(fields.get("page"));
  const place: Place = { page: Number.isInteger(page) && page >= 1 ? page : 1 };
  const selection = numbers(fields.get("selection"), 4, true);
  if (selection) {
    place.selection = selection as [number, number, number, number];
    return place;
  }
  const rect = numbers(fields.get("rect"), 4, false);
  if (rect) place.rect = rect as [number, number, number, number];
  return place;
}

function numbers(text: string | undefined, count: number, whole: boolean): number[] | undefined {
  if (text === undefined) return undefined;
  const parts = text.split(",").map((p) => p.trim());
  if (parts.length !== count) return undefined;
  const values = parts.map(Number);
  const valid = parts.every((p, i) => p !== "" && Number.isFinite(values[i]) && (!whole || Number.isInteger(values[i])));
  return valid ? values : undefined;
}

// The reading order of the annotations, for any set of them at once. Text comes by page and item index. An area
// goes before the first text on its page (by index) that starts lower than it, else after the last text. A note on
// the page goes last. With the heights unknown an area goes after the text. Ties are broken by quote and comment,
// so the same set always gives the same order.
export function sortAnnotations<T extends Annotation>(list: readonly T[], height?: (a: Annotation) => number | undefined): T[] {
  const keys = new Map<T, number[]>(); // page, position, height, minus the top of an area
  const pages = [...new Set(list.map((a) => a.place.page))];
  for (const page of pages) {
    const here = list.filter((a) => a.place.page === page);
    const texts = here.filter((a) => a.place.selection !== undefined).sort((a, b) => compareSelections(a, b));
    const heights = texts.map((t) => height?.(t));
    texts.forEach((t, i) => keys.set(t, [page, 2 * i + 2, 0, 0]));
    const after = 2 * texts.length + 1;
    for (const a of here) {
      if (a.place.selection !== undefined) continue;
      const top = -(a.place.rect?.[3] ?? 0);
      const h = height?.(a);
      if (a.place.rect === undefined) {
        keys.set(a, [page, 2 * texts.length + 3, 0, 0]); // a note on the page
      } else if (h === undefined) {
        keys.set(a, [page, after, Infinity, top]);
      } else {
        const first = heights.findIndex((th) => th !== undefined && th > h);
        keys.set(a, [page, first < 0 ? after : 2 * first + 1, h, top]);
      }
    }
  }
  return [...list].sort((a, b) => {
    const ka = keys.get(a) ?? [];
    const kb = keys.get(b) ?? [];
    for (let i = 0; i < 4; i++) {
      if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    }
    return compareText(a, b);
  });
}

function compareSelections(a: Annotation, b: Annotation): number {
  const sa = a.place.selection ?? [0, 0, 0, 0];
  const sb = b.place.selection ?? [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    if (sa[i] !== sb[i]) return sa[i] - sb[i];
  }
  return compareText(a, b);
}

function compareText(a: Annotation, b: Annotation): number {
  for (const [x, y] of [
    [a.quote, b.quote],
    [a.comment, b.comment],
    [a.id, b.id],
  ]) {
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// The same place in the PDF: a second highlight of it recolours the first one instead of adding a second.
export function samePlace(a: Place, b: Place): boolean {
  const same = (x?: readonly number[], y?: readonly number[]) =>
    x === undefined || y === undefined ? x === y : x.length === y.length && x.every((n, i) => n === y[i]);
  return a.page === b.page && same(a.selection, b.selection) && same(a.rect, b.rect);
}

// The same annotation as it was before a change: by its block id when it has one, else by its place.
export function sameAnnotation(a: Annotation, b: Annotation): boolean {
  if (a.id !== "" && b.id !== "") return a.id === b.id;
  return samePlace(a.place, b.place);
}
