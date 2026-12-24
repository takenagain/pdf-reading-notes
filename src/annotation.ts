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
