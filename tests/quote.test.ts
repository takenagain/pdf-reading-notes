import { describe, expect, it } from "vitest";
import { escapeQuote, hyphenWords, quoteFromLines, unescapeQuote, widenToWords } from "../src/quote";
import { rng, randomText } from "./random";

describe("quoteFromLines", () => {
  it("joins lines with a space and trims them", () => {
    expect(quoteFromLines(["  We present  ", "an inference system "])).toBe("We present an inference system");
  });

  it("removes a hyphen at a line end when the next line goes on with a small letter", () => {
    expect(quoteFromLines(["the genera-", "tion of text"])).toBe("the generation of text");
  });

  it("keeps the hyphen when the next line starts with a capital", () => {
    expect(quoteFromLines(["state-", "The model"])).toBe("state- The model");
  });

  it("keeps the hyphen when the page has the same word with a hyphen inside a line", () => {
    const inline = hyphenWords(["we use pre-training data", "pre-", "training helps"]);
    expect(quoteFromLines(["a pre-", "training step"], inline)).toBe("a pre-training step");
  });

  it("finds hyphenated words only inside a line", () => {
    expect([...hyphenWords(["a multi-agent system", "genera-", "tion"])]).toEqual(["multi-agent"]);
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

  it("escapes underscores only at the edge of a word", () => {
    expect(escapeQuote("snake_case")).toBe("snake_case");
    expect(escapeQuote("_emph_")).toBe("\\_emph\\_");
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
