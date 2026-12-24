import { describe, expect, it } from "vitest";
import { escapeQuote, pageWords, quoteFromLines, unescapeQuote, widenToWords } from "../src/quote";
import { rng, randomText } from "./random";

describe("quoteFromLines", () => {
  it("joins lines with a space and trims them", () => {
    expect(quoteFromLines(["  The kettle  ", "whistles when the water "])).toBe("The kettle whistles when the water");
  });

  it("removes a hyphen at a line end when the next line goes on with a small letter", () => {
    expect(quoteFromLines(["the genera-", "tion of text"])).toBe("the generation of text");
  });

  it("joins without a blank when the next line starts with a capital, and keeps the hyphen", () => {
    expect(quoteFromLines(["state-", "The model"])).toBe("state-The model");
    expect(quoteFromLines(["the COVID-", "19 data"])).toBe("the COVID-19 data");
    expect(quoteFromLines(["a plan–", "act loop", "with a dash –", "here"])).toBe("a plan–act loop with a dash – here");
    expect(quoteFromLines(["the Hybrid-", "Former model"])).toBe("the Hybrid-Former model");
  });

  it("keeps the blank of a dash that stands alone at the line end", () => {
    expect(quoteFromLines(["from 3 -", "to 5"])).toBe("from 3 - to 5");
    expect(quoteFromLines(["from 3 -", "To 5"])).toBe("from 3 - To 5");
  });

  it("takes the blank out before , . ; : ) ] when a blank or the end follows, and after ( and [", () => {
    expect(quoteFromLines(["InfMem , a"])).toBe("InfMem, a");
    expect(quoteFromLines(["see the model ."])).toBe("see the model.");
    expect(quoteFromLines(["f ( x ) ; g"])).toBe("f (x); g");
    expect(quoteFromLines(["[ 1 ] and [ 2 ]"])).toBe("[1] and [2]");
    expect(quoteFromLines(["the ratio : 2"])).toBe("the ratio: 2");
  });

  it("keeps the blank before a mark that a letter follows, as in .NET", () => {
    expect(quoteFromLines(["written in .NET"])).toBe("written in .NET");
    expect(quoteFromLines(["the file.txt"])).toBe("the file.txt");
  });

  it("keeps the hyphen when the page has the same word with a hyphen inside a line", () => {
    const words = pageWords(["we use pre-training data", "pre-", "training helps"]);
    expect(quoteFromLines(["a pre-", "training step"], words)).toBe("a pre-training step");
  });

  it("drops the hyphen when the page has the joined word without a hyphen", () => {
    const words = pageWords(["a retrievecompose step", "decompose-retrieve-", "compose the query"]);
    expect(quoteFromLines(["decompose-retrieve-", "compose the query"], words)).toBe("decompose-retrievecompose the query");
  });

  it("keeps the hyphen when the left word already has a hyphen inside the same word", () => {
    expect(quoteFromLines(["decompose-retrieve-", "compose the query"])).toBe("decompose-retrieve-compose the query");
  });

  it("keeps the hyphen of multi, self, non and semi words with a longer right part", () => {
    expect(quoteFromLines(["multi-", "step reasoning"])).toBe("multi-step reasoning");
    expect(quoteFromLines(["self-", "attention layer"])).toBe("self-attention layer");
    expect(quoteFromLines(["non-", "linear map"])).toBe("non-linear map");
    expect(quoteFromLines(["semi-", "supervised"])).toBe("semi-supervised");
  });

  it("drops the hyphen of multi, self, non and semi words when the right part is short or the word is ordinary", () => {
    expect(quoteFromLines(["multi-", "ple tasks"])).toBe("multiple tasks");
    expect(quoteFromLines(["multi-", "tude of models"])).toBe("multitude of models");
    expect(quoteFromLines(["semi-", "conductor chips"])).toBe("semiconductor chips");
    expect(quoteFromLines(["non-", "etheless"])).toBe("nonetheless");
  });

  it("drops the hyphen of an ordinary word that is not one of the special prefixes", () => {
    expect(quoteFromLines(["genera-", "tion of text"])).toBe("generation of text");
  });
});

describe("pageWords", () => {
  it("has the words of the page, hyphenated words whole", () => {
    const words = pageWords(["a multi-agent system", "genera-", "tion"]);
    expect(words.has("multi-agent")).toBe(true);
    expect(words.has("system")).toBe(true);
    expect(words.has("generation")).toBe(false);
  });
});

describe("escapeQuote and unescapeQuote", () => {
  it("escapes what Markdown would change and nothing else", () => {
    expect(escapeQuote("plain words, 1.87x and a/b")).toBe("plain words, 1.87x and a/b");
    expect(escapeQuote("# head")).toBe("\\# head");
    expect(escapeQuote("- item")).toBe("\\- item");
    expect(escapeQuote("[[link]]")).toBe("\\[[link]]");
    expect(escapeQuote("cost $5 and 50%")).toBe("cost \\$5 and 50%");
    expect(escapeQuote("a %% b")).toBe("a \\%\\% b");
    expect(escapeQuote("<b>")).toBe("\\<b>");
    expect(escapeQuote("`code`")).toBe("\\`code\\`");
    expect(escapeQuote("x == y")).toBe("x \\=\\= y");
    expect(escapeQuote("~~gone~~")).toBe("\\~\\~gone\\~\\~");
    expect(escapeQuote("end ^")).toBe("end \\^");
  });

  it("escapes a quote that starts like a link definition, and a plus that starts a list item", () => {
    expect(escapeQuote("[x]: /url")).toBe("\\[x]: /url");
    expect(escapeQuote("+")).toBe("\\+");
    expect(escapeQuote("+\tx")).toBe("\\+\tx");
    expect(escapeQuote("+ x")).toBe("\\+ x");
    expect(escapeQuote("a +")).toBe("a +");
    expect(escapeQuote("a [x]: /url")).toBe("a [x]: /url");
    expect(unescapeQuote(escapeQuote("[x]: /url"))).toBe("[x]: /url");
  });

  it("escapes underscores only at the edge of a word", () => {
    expect(escapeQuote("snake_case")).toBe("snake_case");
    expect(escapeQuote("_emph_")).toBe("\\_emph\\_");
  });

  it("escapes an ampersand that would start an entity, and only that", () => {
    expect(escapeQuote("R&D and AT&T")).toBe("R&D and AT&T");
    expect(escapeQuote("AT&amp;T")).toBe("AT\\&amp;T");
    expect(escapeQuote("x &#35; y &#x23; z")).toBe("x \\&#35; y \\&#x23; z");
    expect(unescapeQuote(escapeQuote("&copy; &lt;"))).toBe("&copy; &lt;");
  });

  it("escapes a footnote marker, an image start and a link with a destination", () => {
    expect(escapeQuote("see [^1] here")).toBe("see \\[^1] here");
    expect(escapeQuote("![alt](img.png)")).toBe("!\\[alt](img.png)");
    expect(escapeQuote("see [paper](x.pdf) now")).toBe("see \\[paper](x.pdf) now");
    expect(escapeQuote("[!note] text")).toBe("\\[!note] text");
    expect(escapeQuote("![x] only")).toBe("!\\[x] only");
  });

  it("leaves brackets that Markdown does not read as a link alone", () => {
    expect(escapeQuote("array[0] and [1] and f(x)")).toBe("array[0] and [1] and f(x)");
    expect(escapeQuote("[a] (b)")).toBe("[a] (b)");
  });

  it("escapes a caret that would end the line as a block id", () => {
    expect(escapeQuote("see ^abc")).toBe("see \\^abc");
    expect(escapeQuote("a ^ b")).toBe("a ^ b");
  });

  it("escapes a numbered list marker at the start", () => {
    expect(escapeQuote("1. first")).toBe("1\\. first");
    expect(escapeQuote("1.5 is a number")).toBe("1.5 is a number");
  });

  it("round trips random strings", () => {
    const random = rng(7);
    for (let i = 0; i < 5000; i++) {
      const text = randomText(random, 25);
      expect(unescapeQuote(escapeQuote(text))).toBe(text);
    }
  });
});

describe("widenToWords", () => {
  const widen = (text: string, from: number, to: number) => {
    const r = widenToWords(text, from, to);
    return text.slice(r.start, r.end);
  };

  it("widens a selection that starts or ends inside a word", () => {
    expect(widen("generation of", 3, 6)).toBe("generation");
    expect(widen("generation of", 0, 6)).toBe("generation");
  });

  it("keeps a selection that already starts and ends on word edges", () => {
    expect(widen("one two three", 4, 7)).toBe("two");
  });

  it("cuts blanks at both ends", () => {
    expect(widen("  one two  ", 0, 11)).toBe("one two");
  });

  it("keeps German umlauts and apostrophes in one word", () => {
    expect(widen("Größe und don't stop", 2, 4)).toBe("Größe");
    expect(widen("it's fine", 1, 3)).toBe("it's");
  });

  it("widens inside a Chinese sentence", () => {
    const text = "我们使用深度学习模型";
    const r = widenToWords(text, 1, 2);
    expect(r.start).toBeLessThanOrEqual(1);
    expect(r.end).toBeGreaterThanOrEqual(2);
    expect(r.start).toBeGreaterThanOrEqual(0);
  });
});
