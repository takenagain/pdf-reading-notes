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

// Reading order: by page; by text item and offset when both are text; by height on the page when both have one.
// Otherwise text comes before areas and areas before notes on the page; a higher area comes first.
export function compareAnnotations(a: Annotation, b: Annotation, height?: (a: Annotation) => number | undefined): number {
  if (a.place.page !== b.place.page) return a.place.page - b.place.page;
  const sa = a.place.selection;
  const sb = b.place.selection;
  if (sa && sb) return sa[0] - sb[0] || sa[1] - sb[1] || sa[2] - sb[2] || sa[3] - sb[3];
  const ha = height?.(a);
  const hb = height?.(b);
  if (ha !== undefined && hb !== undefined) return ha - hb;
  const rank = (p: Place) => (p.selection ? 0 : p.rect ? 1 : 2);
  if (rank(a.place) !== rank(b.place)) return rank(a.place) - rank(b.place);
  const ra = a.place.rect;
  const rb = b.place.rect;
  return ra && rb ? rb[3] - ra[3] : 0;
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
