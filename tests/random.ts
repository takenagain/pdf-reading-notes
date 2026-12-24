// Seeded random helpers so that a failing run can be repeated with the same seed.
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)];
}

// Characters that Markdown or the escaping cares about, plus plain letters and spaces.
const CHARS = [..."abcXY 019.,-#*_$%<>[]`=~^|\\()!&\"'", "ä", "ß", "中", "\t"];

export function randomText(random: () => number, max = 30): string {
  const length = Math.floor(random() * max);
  let out = "";
  for (let i = 0; i < length; i++) out += pick(random, CHARS);
  return out;
}
