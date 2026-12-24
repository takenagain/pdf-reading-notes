// The quoted text of an annotation: lines of the PDF joined, escaped for Markdown, and widened to whole words.

const WORD_CHAR = /[\p{L}\p{N}]/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
// A link starts with "[" and a "](" after it; an entity is "&name;" or "&#digits;" or "&#x hex;".
const LINK_AHEAD = /^\[[^\]]*\]\(/;
// A link definition "[label]: destination" at the start of a paragraph is not text.
const DEFINITION_AHEAD = /^\[[^\]]*\]:/;
const ENTITY_AHEAD = /^&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/;

// The words of a page, lower case: a word with a hyphen inside a line ("pre-training") is one word.
export function pageWords(lines: readonly string[]): Set<string> {
  const words = new Set<string>();
  for (const line of lines) {
    for (const m of line.matchAll(/\p{L}+(?:-\p{L}+)*/gu)) words.add(m[0].toLowerCase());
  }
  return words;
}

// The left parts that a hyphen at a line end keeps when the word goes on, and the joined words that are ordinary.
const COMPOUND_PREFIXES = new Set(["multi", "self", "non", "semi"]);
const ORDINARY = new Set([
  "multiple", "multiples", "multiply", "multiplies", "multiplied", "multiplying", "multiplicity",
  "multitude", "multitudes", "selfish", "seminar", "seminars", "semiconductor", "semiconductors", "nonetheless",
]);

// Whether the hyphen at the end of the previous line stays, when the next line goes on with a small letter. The
// page's words decide first; then a left part with a hyphen inside keeps it; then the compound prefixes.
function keepsHyphen(previous: string, line: string, words: ReadonlySet<string>): boolean {
  const head = /(\p{L}+(?:-\p{L}+)*)-$/u.exec(previous)?.[1] ?? "";
  const left = head.slice(head.lastIndexOf("-") + 1).toLowerCase();
  const right = (/^\p{L}+/u.exec(line)?.[0] ?? "").toLowerCase();
  if (words.has(`${left}-${right}`)) return true;
  if (words.has(`${left}${right}`)) return false;
  if (head.includes("-")) return true;
  return COMPOUND_PREFIXES.has(left) && right.length >= 4 && !ORDINARY.has(`${left}${right}`);
}

// A hyphen at a line end that belongs to a word: a letter or a digit stands before it. A dash with a blank before it
// is a dash of its own.
const WORD_HYPHEN = /[\p{L}\p{N}]-$/u;
// A long dash right after a letter ("plan–" "act") goes on without a blank too, and stays.
const WORD_DASH = /[\p{L}\p{N}][–—]$/u;

// Lines of one quote. A word hyphenated at a line end is joined to the next line without a blank: a small letter
// drops the hyphen unless keepsHyphen says it stays; a capital or a digit keeps it ("COVID-" "19" is "COVID-19").
// Any other line is joined with a blank.
export function quoteFromLines(lines: readonly string[], words: ReadonlySet<string> = new Set()): string {
  let out = "";
  let previous = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") continue;
    if (out === "") {
      out = line;
    } else if (WORD_HYPHEN.test(previous) && /^\p{Ll}/u.test(line)) {
      out = keepsHyphen(previous, line, words) ? out + line : out.slice(0, -1) + line;
    } else if ((WORD_HYPHEN.test(previous) && /^[\p{Lu}\p{N}]/u.test(line)) || (WORD_DASH.test(previous) && /^[\p{L}\p{N}]/u.test(line))) {
      out += line;
    } else {
      out = `${out} ${line}`;
    }
    previous = line;
  }
  return tightenMarks(out);
}

// No blank before a mark that ends a clause when a blank or the end follows it ("InfMem , a" is "InfMem, a", but
// ".NET" stays), and no blank after an opening bracket.
function tightenMarks(text: string): string {
  return text.replace(/\s+([,.;:)\]])(?=\s|$)/g, "$1").replace(/([([])\s+/g, "$1");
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
    else if (c === "+") escape = i === 0 && (next === undefined || next === " " || next === "\t");
    else if (c === "[") escape = next === "[" || next === "^" || prev === "!" || (i === 0 && next === "!") || LINK_AHEAD.test(text.slice(i)) || (i === 0 && DEFINITION_AHEAD.test(text));
    else if (c === "&") escape = ENTITY_AHEAD.test(text.slice(i));
    else if (c === "%") escape = prev === "%" || next === "%";
    else if (c === "=" || c === "~") escape = prev === c || next === c;
    else if (c === "^") escape = (i === 0 || /\s/.test(prev)) && /^\^[A-Za-z0-9-]*$/.test(text.slice(i));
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
