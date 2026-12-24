// Reads and changes the annotation blocks of a note's text. Every change is a splice: the bytes outside the
// touched block (and the blank lines that separate it) stay as they were.
import { type Annotation, type Colour, type Written, colourOf, samePlace, sortAnnotations, subToPlace } from "./annotation";
import { escapeQuote, unescapeQuote } from "./quote";

export interface Block extends Written {
  target: string; // the file part of the title link, as written
}

// The callout title: "> [!pdf|colour]" with an optional fold mark, then the link.
const TITLE = /^>[ ]?\[!pdf(?:\|([^\]]*))?\][+-]?[ \t]*(.*)$/i;
const BLOCK_ID = /^\^([A-Za-z0-9_-]+)$/;
const FENCE = /^(`{3,}|~{3,})/;
const HEADING = /^#{1,6}(\s|$)/;
const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

interface Line {
  text: string; // without the line break and a CR
  start: number;
  end: number; // offset after the text, before the CR or LF
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (;;) {
    const newline = text.indexOf("\n", start);
    const stop = newline < 0 ? text.length : newline;
    const end = stop > start && text[stop - 1] === "\r" ? stop - 1 : stop;
    lines.push({ text: text.slice(start, end), start, end });
    if (newline < 0) return lines;
    start = newline + 1;
  }
}

export function eolOf(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

// The quote marker of a callout line: "> text" gives "text", ">text" too. Other lines give undefined.
function unquote(line: string): string | undefined {
  if (!line.startsWith(">")) return undefined;
  return line.slice(1).startsWith(" ") ? line.slice(2) : line.slice(1);
}

// A Markdown link: its text, its destination "(...)" with balanced parentheses or "<...>" (a title in quotes after
// the destination is not part of it), and where the whole link is in the text.
function markdownLink(text: string): { alias: string; raw: string; index: number; end: number } | undefined {
  const open = /\[([^\]]*)\]\(/.exec(text);
  if (!open) return undefined;
  const start = open.index + open[0].length;
  if (text[start] === "<") {
    const close = text.indexOf(">", start);
    if (close < 0) return undefined;
    const paren = text.indexOf(")", close);
    return { alias: open[1], raw: text.slice(start + 1, close), index: open.index, end: paren < 0 ? close + 1 : paren + 1 };
  }
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") {
      if (depth === 0) {
        return { alias: open[1], raw: text.slice(start, i).trim().replace(/\s+"[^"]*"$/, ""), index: open.index, end: i + 1 };
      }
      depth--;
    }
  }
  return undefined;
}

// The first link of a text, wiki or Markdown: where it is, the file it points to, the part after "#" and its text.
export interface LinkAt {
  from: number;
  to: number;
  target: string;
  sub: string;
  alias: string;
}

export function firstLink(text: string): LinkAt | undefined {
  const wiki = /\[\[(.+?)\]\]/.exec(text);
  const markdown = markdownLink(text);
  let raw: string;
  let alias: string;
  let from: number;
  let to: number;
  if (wiki && (!markdown || wiki.index <= markdown.index)) {
    const bar = wiki[1].indexOf("|");
    raw = bar < 0 ? wiki[1] : wiki[1].slice(0, bar);
    alias = bar < 0 ? "" : wiki[1].slice(bar + 1);
    from = wiki.index;
    to = wiki.index + wiki[0].length;
  } else if (markdown) {
    raw = markdown.raw;
    try {
      raw = decodeURI(raw);
    } catch {
      // A link that is not valid percent-encoding keeps its text as written.
    }
    alias = markdown.alias;
    from = markdown.index;
    to = markdown.end;
  } else {
    return undefined;
  }
  const hash = raw.indexOf("#");
  const target = hash < 0 ? raw : raw.slice(0, hash);
  const sub = hash < 0 ? "" : raw.slice(hash + 1);
  return { from, to, target, sub, alias };
}

export function linkParts(text: string): { target: string; sub: string } | undefined {
  const link = firstLink(text);
  return link && { target: link.target, sub: link.sub };
}

// The id written inside a callout: a last line "^id" right after the quote, with no comment between them. The
// body is the lines after the title, without their quote marks. Undefined when there is no such id.
function insideId(body: readonly string[]): { id: string; at: number } | undefined {
  let k = 0;
  while (k < body.length && body[k].startsWith(">")) k++;
  if (k === 0 || k !== body.length - 1) return undefined;
  const id = BLOCK_ID.exec(body[k].trim());
  return id ? { id: id[1], at: k } : undefined;
}

// A callout as found in the lines: the title line, the body lines after it, and the id line if any.
interface Found {
  first: number; // title line
  bodyEnd: number; // first line after the body
  idLine?: number;
}

function scan(lines: Line[]): { found: Found[]; headings: number[] } {
  const found: Found[] = [];
  const headings: number[] = [];
  let fence: { mark: string; quoted: boolean } | undefined;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].text;
    const quoted = line.startsWith(">");
    const content = line.replace(/^[ >]*/, "");
    if (fence) {
      if (fence.quoted && !quoted) {
        fence = undefined; // a quote ends, and with it any code block inside it
      } else {
        if (closesFence(content, fence.mark)) fence = undefined;
        i++;
        continue;
      }
    }
    const opening = FENCE.exec(content);
    if (opening) {
      fence = { mark: opening[1], quoted };
      i++;
      continue;
    }
    if (TITLE.test(line)) {
      let end = i + 1;
      while (end < lines.length && lines[end].text.startsWith(">")) end++;
      let idLine: number | undefined;
      if (end < lines.length && lines[end].text.trim() === "" && end + 1 < lines.length && BLOCK_ID.test(lines[end + 1].text)) {
        idLine = end + 1;
      } else if (end < lines.length && BLOCK_ID.test(lines[end].text)) {
        idLine = end;
      }
      found.push({ first: i, bodyEnd: end, idLine });
      i = idLine === undefined ? end : idLine + 1;
      continue;
    }
    if (!quoted && HEADING.test(line)) headings.push(i);
    i++;
  }
  return { found, headings };
}

function closesFence(content: string, mark: string): boolean {
  const run = /^(`+|~+)\s*$/.exec(content);
  return run !== null && run[1][0] === mark[0] && run[1].length >= mark.length;
}

// Turns one found callout into a block. Undefined when the title has no link: it is not an annotation.
function toBlock(lines: Line[], found: Found, note: string): Block | undefined {
  const title = TITLE.exec(lines[found.first].text);
  if (!title) return undefined;
  const link = linkParts(title[2]);
  if (!link) return undefined;
  let id = found.idLine === undefined ? "" : BLOCK_ID.exec(lines[found.idLine].text)?.[1] ?? "";
  const body = lines.slice(found.first + 1, found.bodyEnd).map((l) => unquote(l.text) ?? "");
  const inside = found.idLine === undefined ? insideId(body) : undefined;
  if (inside) id = inside.id;
  const end = inside ? inside.at : body.length;
  let k = 0;
  const quoteParts: string[] = [];
  while (k < end && body[k].startsWith(">")) {
    quoteParts.push(unquote(body[k]) ?? "");
    k++;
  }
  const quote = unescapeQuote(quoteParts.map((q) => q.trim()).filter((q) => q !== "").join(" "));
  while (k < end && body[k].trim() === "") k++;
  const comment = body.slice(k, end).join("\n").replace(/\s+$/, "");
  const block: Block = {
    id,
    colour: colourOf(title[1] ?? ""),
    place: subToPlace(link.sub),
    quote,
    comment,
    note,
    from: lines[found.first].start,
    to: lines[found.idLine ?? found.bodyEnd - 1].end,
    line: found.first,
    target: link.target,
  };
  return block;
}

export function readBlocks(text: string, note: string): Block[] {
  const lines = splitLines(text);
  const blocks: Block[] = [];
  for (const found of scan(lines).found) {
    const block = toBlock(lines, found, note);
    if (block) blocks.push(block);
  }
  return blocks;
}

// Comment text as it is written: LF line breaks, no blank lines at the start, no blanks at the end.
export function normaliseComment(comment: string): string {
  return comment.replace(/\r\n?/g, "\n").replace(/^\n+/, "").replace(/\s+$/, "");
}

// The comment lines inside a callout. A blank line between the quote and the comment keeps a comment that
// starts with ">" from being read as a second quote.
function commentLines(comment: string, hasQuote: boolean): string[] {
  const text = normaliseComment(comment);
  if (text === "") return [];
  const lines = text.split("\n");
  const separate = hasQuote || lines[0].startsWith(">");
  const out = separate ? [">"] : [];
  for (const line of lines) out.push(line === "" ? ">" : `> ${line}`);
  return out;
}

// The text of one block as it is written, with its id. The link is the title link, made by Obsidian.
export function renderBlock(annotation: Annotation, link: string, eol = "\n"): string {
  const quote = annotation.quote.replace(/\s+/g, " ").trim();
  const lines = [`> [!pdf|${annotation.colour}] ${link}`];
  if (quote !== "") lines.push(`> > ${escapeQuote(quote)}`);
  lines.push(...commentLines(annotation.comment, quote !== ""));
  if (annotation.id !== "") lines.push("", `^${annotation.id}`);
  return lines.join(eol);
}

export function newBlockId(taken: ReadonlySet<string>, random: () => number = Math.random): string {
  for (;;) {
    let id = "";
    for (let i = 0; i < 6; i++) id += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
    if (!taken.has(id)) return id;
  }
}

// The block with the id of the target. Without an id, the block that starts at the same place, or
// with the same title line and quote.
export function findBlock(blocks: readonly Block[], target: Written): Block | undefined {
  if (target.id !== "") {
    const same = (b: Block) => b.id === "" && samePlace(b.place, target.place) && b.quote === target.quote;
    // Text written by hand between the callout and its id line takes the id away from it.
    return blocks.find((b) => b.id === target.id) ?? blocks.find(same);
  }
  return (
    blocks.find((b) => b.id === "" && b.from === target.from) ??
    blocks.find((b) => b.id === "" && b.line === target.line && b.quote === target.quote)
  );
}

// The block just before and just after a new annotation, in reading order. Blocks are the ones of the same note.
export function neighbours(
  blocks: readonly Block[],
  annotation: Annotation,
  height?: (a: Annotation) => number | undefined,
): { before?: Block; after?: Block } {
  // The new annotation is last in the list, so that it comes after the blocks that have the same place in the order.
  const order = sortAnnotations<Block | Annotation>([...blocks, annotation], height);
  const at = order.indexOf(annotation);
  return {
    before: at > 0 ? (order[at - 1] as Block) : undefined,
    after: at >= 0 && at + 1 < order.length ? (order[at + 1] as Block) : undefined,
  };
}

// Where a new block goes: after the predecessor and the text the user wrote below it, before the next heading
// and before the successor. Without a predecessor, before the successor. Without both, at the end.
function insertPosition(text: string, before?: Block, after?: Block): number {
  const lines = splitLines(text);
  const { headings } = scan(lines);
  if (before) {
    const heading = headings.map((h) => lines[h].start).find((s) => s >= before.to);
    const limit = after && after.from >= before.to ? after.from : Infinity;
    return Math.min(heading ?? Infinity, limit, text.length);
  }
  return after ? after.from : text.length;
}

export function insertBlock(text: string, block: string, before?: Block, after?: Block): string {
  const eol = eolOf(text);
  const position = insertPosition(text, before, after);
  const head = text.slice(0, position);
  const tail = text.slice(position);
  let separator = "";
  if (head !== "" && !head.endsWith(eol + eol)) separator = head.endsWith(eol) ? eol : eol + eol;
  const following = tail === "" || tail.startsWith(eol) ? "" : eol;
  return head + separator + block + eol + following + tail;
}

// Removes one block with the line break after it. A blank line that stood before or after it goes too, so that
// no double blank line is left behind.
export function removeBlock(text: string, block: Block): string {
  const eol = eolOf(text);
  let stop = block.to;
  if (text.startsWith("\r\n", stop)) stop += 2;
  else if (text[stop] === "\n") stop += 1;
  const head = text.slice(0, block.from);
  const tail = text.slice(stop);
  if (head.endsWith(eol + eol) && tail === "") return head.slice(0, -eol.length);
  if ((head === "" || head.endsWith(eol + eol)) && tail.startsWith(eol)) return head + tail.slice(eol.length);
  return head + tail;
}

export interface Change {
  colour?: Colour;
  comment?: string;
  id?: string; // used when the block has no id yet
}

// The block with a changed colour word, comment or new id. Only the block's own lines change.
export function rewriteBlock(text: string, block: Block, change: Change): string {
  const eol = eolOf(text);
  const lines = splitLines(text);
  const callout = scan(lines).found.find((f) => f.first === block.line);
  if (!callout) return text;
  // The offsets are those of the callout in this text, not of the block the caller read before.
  const from = lines[callout.first].start;
  const to = lines[callout.idLine ?? callout.bodyEnd - 1].end;
  let title = lines[callout.first].text;
  if (change.colour !== undefined) {
    title = title.replace(/^(>[ ]?\[!pdf)(?:\|[^\]]*)?(\])/i, `$1|${change.colour}$2`);
  }
  // An id written inside the callout is replaced by the standard form below.
  const allBody = lines.slice(callout.first + 1, callout.bodyEnd).map((l) => l.text);
  const inside = callout.idLine === undefined ? insideId(allBody.map((l) => unquote(l) ?? "")) : undefined;
  const rawBody = allBody.slice(0, inside ? inside.at : allBody.length);
  let k = 0;
  while (k < rawBody.length && (unquote(rawBody[k]) ?? "").startsWith(">")) k++;
  const quoteRaw = rawBody.slice(0, k);
  let commentRaw = rawBody.slice(k);
  if (change.comment !== undefined) {
    commentRaw = commentLines(change.comment, quoteRaw.length > 0);
  } else {
    while (commentRaw.length > 0 && (unquote(commentRaw[0]) ?? "").trim() === "") commentRaw = commentRaw.slice(1);
    // The blank line that the writer puts before a comment is lost by the reading; put it back where it is needed.
    const startsQuote = commentRaw.length > 0 && (unquote(commentRaw[0]) ?? "").startsWith(">");
    if (commentRaw.length > 0 && (quoteRaw.length > 0 || startsQuote)) commentRaw = [">", ...commentRaw];
  }
  const out = [title, ...quoteRaw, ...commentRaw];
  if (callout.idLine !== undefined) {
    out.push("", lines[callout.idLine].text);
  } else {
    // A line of the user right below the callout (no blank between) stays right below it, so no id goes between
    // them. Such a block keeps no id for now; it is found by its place.
    const userBelow = callout.bodyEnd < lines.length && lines[callout.bodyEnd].text.trim() !== "";
    const id = block.id !== "" ? block.id : change.id ?? "";
    if (id !== "" && !userBelow) out.push("", `^${id}`);
  }
  return text.slice(0, from) + out.join(eol) + text.slice(to);
}
