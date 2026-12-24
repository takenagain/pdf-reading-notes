// The quoted text of an annotation: lines of the PDF joined, escaped for Markdown, and widened to whole words.

const WORD_CHAR = /[\p{L}\p{N}]/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

// The words of a page that have a hyphen inside one line ("pre-training"), lower case.
export function hyphenWords(lines: readonly string[]): Set<string> {
  const words = new Set<string>();
  for (const line of lines) {
    for (const m of line.matchAll(/(\p{L}+)-(\p{L}+)/gu)) words.add(`${m[1]}-${m[2]}`.toLowerCase());
  }
  return words;
}

// Lines of one quote. A hyphen at a line end is dropped when the next line goes on with a small letter,
// unless the page has the same word with a hyphen inside a line.
export function quoteFromLines(lines: readonly string[], inlineWords: ReadonlySet<string> = new Set()): string {
  let out = "";
  let previous = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") continue;
    if (out === "") {
      out = line;
    } else if (previous.endsWith("-") && /^\p{Ll}/u.test(line)) {
      const left = /(\p{L}+)-$/u.exec(previous)?.[1] ?? "";
      const right = /^\p{L}+/u.exec(line)?.[0] ?? "";
      const keep = inlineWords.has(`${left}-${right}`.toLowerCase());
      out = keep ? out + line : out.slice(0, -1) + line;
    } else {
      out = `${out} ${line}`;
    }
    previous = line;
  }
  return out;
}

function isPunctuation(c: string | undefined): boolean {
  return c !== undefined && ASCII_PUNCTUATION.test(c);
}

function isWordChar(c: string | undefined): boolean {
  return c !== undefined && WORD_CHAR.test(c);
}

// Escapes only what Markdown would read differently. Every escaped character is ASCII punctuation
// preceded by a backslash, so unescapeQuote can undo it exactly.
export function escapeQuote(text: string): string {
  const orderedMarker = /^\d+[.)](?=\s|$)/.exec(text);
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const prev = text[i - 1];
    const next = text[i + 1];
    let escape = false;
    if (c === "\\") escape = isPunctuation(next);
    else if (c === "*" || c === "$" || c === "<" || c === "`") escape = true;
    else if (c === "_") escape = !isWordChar(prev) || !isWordChar(next);
    else if (c === "#" || c === "-" || c === ">") escape = i === 0;
    else if (c === "+") escape = i === 0 && next === " ";
    else if (c === "[") escape = next === "[";
    else if (c === "%") escape = prev === "%" || next === "%";
    else if (c === "=" || c === "~") escape = prev === c || next === c;
    else if (c === "^") escape = i === text.length - 1 && prev === " ";
    else if (c === "." || c === ")") escape = orderedMarker !== null && i === orderedMarker[0].length - 1;
    out += escape ? `\\${c}` : c;
  }
  return out;
}

export function unescapeQuote(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

// Start and end of the whole words under a selection, given as offsets into the text of the page.
// Blanks at the ends are cut. Only a word-like piece that the selection starts or ends inside is widened.
export function widenToWords(text: string, from: number, to: number): { start: number; end: number } {
  let start = from;
  let end = to;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return { start, end };
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  for (const piece of segmenter.segment(text)) {
    if (!piece.isWordLike) continue;
    const pieceEnd = piece.index + piece.segment.length;
    if (start > piece.index && start < pieceEnd) start = piece.index;
    if (end > piece.index && end < pieceEnd) end = pieceEnd;
  }
  return { start, end };
}
