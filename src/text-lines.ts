import { onOneLine, union, type Box } from "./boxes";

export interface Piece {
  text: string;
  box: Box;
}

// Pieces of text in reading order, joined into lines. A line break is not in the text of the
// selection, so it is put back here: the next piece starts a line unless it stands on the last one.
export function textLines(pieces: readonly Piece[]): string[] {
  const lines: { box: Box; text: string }[] = [];
  for (const piece of pieces) {
    if (piece.text === "") continue;
    const last = lines[lines.length - 1];
    if (last && onOneLine(last.box, piece.box)) {
      last.text += piece.text;
      last.box = union(last.box, piece.box);
    } else {
      lines.push({ box: { ...piece.box }, text: piece.text });
    }
  }
  return lines.map((line) => line.text);
}
