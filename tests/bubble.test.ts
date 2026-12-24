import { describe, expect, it } from "vitest";
import { bubbleSpots, EDGE_PX, sideOf } from "../src/bubble";

describe("the margin a speech bubble stands in", () => {
  it("is the left margin when the highlight is in the left half of the page", () => {
    expect(sideOf({ left: 100, right: 300 }, 800)).toBe("left");
  });

  it("is the right margin when the highlight is in the right half", () => {
    expect(sideOf({ left: 500, right: 700 }, 800)).toBe("right");
  });
});

describe("where the bubbles stand", () => {
  it("stands EDGE_PX inside the left edge, centred on its height", () => {
    const [spot] = bubbleSpots([{ side: "left", y: 200 }], 800, 14);
    expect(spot).toEqual({ left: EDGE_PX, top: 200 - 7 });
  });

  it("stands EDGE_PX inside the right edge", () => {
    const [spot] = bubbleSpots([{ side: "right", y: 200 }], 800, 20);
    expect(spot).toEqual({ left: 800 - EDGE_PX - 20, top: 190 });
  });

  it("puts two bubbles at the same height side by side", () => {
    const spots = bubbleSpots(
      [
        { side: "left", y: 200 },
        { side: "left", y: 203 },
      ],
      800,
      14,
    );
    expect(spots[0].left).toBe(EDGE_PX);
    expect(spots[1].left).toBe(EDGE_PX + 14 + 2);
    expect(spots[1].top).toBe(203 - 7);
  });

  it("does not move a bubble for one that is far above it", () => {
    const spots = bubbleSpots(
      [
        { side: "left", y: 200 },
        { side: "left", y: 400 },
      ],
      800,
      14,
    );
    expect(spots[1].left).toBe(EDGE_PX);
  });

  it("does not move a bubble for one at the same height on the other side", () => {
    const spots = bubbleSpots(
      [
        { side: "left", y: 200 },
        { side: "right", y: 200 },
      ],
      800,
      14,
    );
    expect(spots[1].left).toBe(800 - EDGE_PX - 14);
  });
});
