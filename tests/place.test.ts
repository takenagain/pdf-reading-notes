import { describe, expect, it } from "vitest";
import { beside, GAP } from "../src/place";

// A pane whose PDF box starts below a toolbar at y=80 and is 600 wide and 500 high.
const bounds = { left: 100, top: 80, right: 700, bottom: 580 };
const size = { width: 260, height: 200 };

describe("where the card goes beside a highlight", () => {
  it("goes to the right of a highlight that has room", () => {
    const at = beside({ left: 200, top: 200, right: 300, bottom: 220 }, size, bounds);
    expect(at).toEqual({ left: 300 + GAP, top: 200 });
  });

  it("goes to the left when there is no room on the right", () => {
    const at = beside({ left: 500, top: 200, right: 600, bottom: 220 }, size, bounds);
    expect(at.left).toBe(500 - size.width - GAP);
  });

  it("never covers the toolbar above the PDF box", () => {
    const at = beside({ left: 200, top: 10, right: 300, bottom: 30 }, size, bounds);
    expect(at.top).toBe(bounds.top + GAP);
  });

  it("stays above the bottom of the PDF box", () => {
    const at = beside({ left: 200, top: 540, right: 300, bottom: 560 }, size, bounds);
    expect(at.top + size.height).toBe(bounds.bottom - GAP);
  });

  it("stays inside the box on the left and the right", () => {
    const left = beside({ left: 0, top: 200, right: 10, bottom: 210 }, size, bounds);
    expect(left.left).toBeGreaterThanOrEqual(bounds.left + GAP);
    const right = beside({ left: 650, top: 200, right: 690, bottom: 210 }, size, bounds);
    expect(right.left + size.width).toBeLessThanOrEqual(bounds.right - GAP);
  });
});
