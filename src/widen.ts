import type { Place } from "./annotation";
import { widenToWords } from "./quote";

type Selection = NonNullable<Place["selection"]>;

interface WidenedPart {
  selection: Selection;
  lines: string[];
}

// A selection in Obsidian's numbers, widened to whole words, with the quote lines that follow it.
// texts[i] is the text of text item i of the page; breaks[i] is true when item i starts a line or stands apart on it,
// so that a word does not run on from the item before. The lines are the quote's lines before the change; the letters the
// widening adds are put on the first and the last line.
export function widenPart(
  texts: readonly string[],
  selection: Selection,
  lines: readonly string[],
  breaks: readonly boolean[] = [],
): WidenedPart {
  const starts: number[] = [];
  let pageText = "";
  texts.forEach((text, i) => {
    if (i > 0 && breaks[i]) pageText += "\n";
    starts.push(pageText.length);
    pageText += text;
  });
  const [first, firstOffset, last, lastOffset] = selection;
  const from = (starts[first] ?? 0) + firstOffset;
  const to = (starts[last] ?? 0) + lastOffset;
  const widened = widenToWords(pageText, from, to);
  const out = [...lines];
  if (out.length > 0) {
    if (widened.start < from) out[0] = pageText.slice(widened.start, from) + out[0];
    if (widened.end > to) out[out.length - 1] += pageText.slice(to, widened.end);
  }
  return {
    selection: [...locate(widened.start, texts, starts, false), ...locate(widened.end, texts, starts, true)] as Selection,
    lines: out,
  };
}

// The item and the offset in it for a point of the page text. A start point falls into the item it begins; an
// end point into the item it ends.
function locate(point: number, texts: readonly string[], starts: readonly number[], end: boolean): [number, number] {
  for (let i = 0; i < texts.length; i++) {
    const stop = starts[i] + texts[i].length;
    const inside = end ? point > starts[i] && point <= stop : point >= starts[i] && point < stop;
    if (inside) return [i, point - starts[i]];
  }
  const last = texts.length - 1;
  return [last, texts[last]?.length ?? 0];
}
