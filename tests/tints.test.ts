import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The five highlight tints as styles.css sets them, and how far apart they look on a white page.
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const tints = Object.fromEntries(
  [...css.matchAll(/\.prn-(\w+) \{ --prn-colour: (\d+), (\d+), (\d+); \}/g)].map((m) => [m[1], [Number(m[2]), Number(m[3]), Number(m[4])]]),
);
const alpha = Number(/\.prn-group \{[^}]*opacity: ([\d.]+)/.exec(css)?.[1]);

// CIEDE2000 colour difference (Sharma, Wu and Dalal, 2005).
function toLab([r, g, b]: number[]): number[] {
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

function deltaE00(lab1: number[], lab2: number[]): number {
  const [L1, a1, b1] = lab1, [L2, a2, b2] = lab2;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1 = Math.hypot(a1p, b1), C2 = Math.hypot(a2p, b2);
  const hue = (a: number, b: number) => (a === 0 && b === 0 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360);
  const h1 = hue(a1p, b1), h2 = hue(a2p, b2);
  const dL = L2 - L1, dC = C2 - C1;
  let dh = 0;
  if (C1 * C2 !== 0) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh * Math.PI) / 360);
  const Lb = (L1 + L2) / 2, Cbp = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2 !== 0) {
    if (Math.abs(h1 - h2) > 180) hb += h1 + h2 < 360 ? 360 : -360;
    hb /= 2;
  }
  const rad = (d: number) => (d * Math.PI) / 180;
  const T = 1 - 0.17 * Math.cos(rad(hb - 30)) + 0.24 * Math.cos(rad(2 * hb)) + 0.32 * Math.cos(rad(3 * hb + 6)) - 0.2 * Math.cos(rad(4 * hb - 63));
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7)) * Math.sin(rad(60 * Math.exp(-(((hb - 275) / 25) ** 2))));
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

// A tint laid over white with multiply at the highlight's alpha.
const onWhite = (tint: number[]) => tint.map((c) => 255 - alpha * (255 - c));

describe("the highlight tints", () => {
  it("reads all five colours from the stylesheet", () => {
    expect(Object.keys(tints).sort()).toEqual(["blue", "green", "purple", "red", "yellow"]);
    expect(alpha).toBeGreaterThan(0);
  });

  it("tells any two colours apart by at least 20 CIEDE2000 on white", () => {
    const names = Object.keys(tints);
    const labs = Object.fromEntries(names.map((n) => [n, toLab(onWhite(tints[n]))]));
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const d = deltaE00(labs[names[i]], labs[names[j]]);
        expect(d, `${names[i]} and ${names[j]}`).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it("keeps the layer out of its own stacking context, so the multiply blend reaches the page", () => {
    const layer = /\.prn-layer \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(layer).not.toMatch(/z-index/);
    expect(css).toMatch(/\.prn-group \{[^}]*mix-blend-mode: multiply/);
  });
});

// The dark theme: Obsidian inverts the page, so the text is light on a dark page. The highlight must keep that text
// readable under each of the five colours (WCAG contrast of at least 4.5 to 1, the normal text limit).
describe("the highlights on a dark PDF", () => {
  const dark = /\.pdf-container\.mod-themed \.prn-group \{([^}]*)\}/.exec(css)?.[1] ?? "";
  const darkAlpha = Number(/opacity: ([\d.]+)/.exec(dark)?.[1]);
  const page = [27, 27, 27];
  const text = [240, 240, 240];
  const luminance = (c: number[]) => {
    const [r, g, b] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: number[], b: number[]) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it("is a normal blend, not screen, so the colour does not wash the text out", () => {
    expect(dark).toMatch(/mix-blend-mode: normal/);
  });

  it("keeps the light text readable under all five colours", () => {
    for (const [name, tint] of Object.entries(tints)) {
      const under = tint.map((c, i) => page[i] * (1 - darkAlpha) + c * darkAlpha);
      expect(contrast(text, under), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
