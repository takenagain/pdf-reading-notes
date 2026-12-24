import { gapOf, onOneLine, union, type Box } from "./boxes";

interface Piece {
  text: string;
  box: Box; // may be a DOMRect: read its edges, a spread copy of one is empty
}

// How a piece of text follows the text before it: it goes on with the word, it stands apart on the same line (the
// next cell of a table), or it is on another line.
type Joint = "word" | "gap" | "line";

const WORD_GAP = 0.2; // from this part of the line's height on, the space between two pieces is a blank

export function jointOf(before: Box, piece: Box): Joint {
  if (!onOneLine(before, piece)) return "line";
  const height = Math.min(before.bottom - before.top, piece.bottom - piece.top);
  // A piece that goes back into the text before it stands on the line below, which a tall sign can reach into. An
  // accent over the last letter goes back less than the height of the line.
  if (piece.left < before.right - height && piece.right > before.left + height) return "line";
  return gapOf(before, piece) >= WORD_GAP * height ? "gap" : "word";
}

// Pieces of text in reading order, joined into lines. A line break is not in the text of the
// selection, so it is put back here: the next piece starts a line unless it stands on the last one.
export function textLines(pieces: readonly Piece[]): string[] {
  const lines: { box: Box; text: string }[] = [];
  for (const piece of pieces) {
    if (piece.text === "") continue;
    const last = lines[lines.length - 1];
    const joint = last ? jointOf(last.box, piece.box) : "line";
    if (joint === "line") {
      lines.push({ box: piece.box, text: piece.text });
      continue;
    }
    const blank = joint === "gap" && !/\s$/.test(last.text) && !/^\s/.test(piece.text);
    last.text += (blank ? " " : "") + piece.text;
    last.box = union(last.box, piece.box);
  }
  return lines.map((line) => line.text);
}
