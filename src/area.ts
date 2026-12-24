import { contains, relativeTo, type Box } from "./boxes";
import type { PdfPage, PdfViewer } from "./viewer";

const DRAG_PX = 4; // less than this is a click, which ends the tool

// Lets the reader drag one rectangle over the pages, for figures and scans. The tool ends with that rectangle.
// A click that is not a drag, or Escape, ends it too. Returns the function that ends it early, for when the view goes away.
export function markAreas(viewer: PdfViewer, onArea: (page: PdfPage, rect: [number, number, number, number]) => void): () => void {
  const doc = viewer.el.doc;
  const cover = doc.body.createDiv({ cls: "prn-area-cover" });
  const shown = cover.createDiv({ cls: "prn-area-box" });
  let start: { x: number; y: number; page: PdfPage; frame: Box } | undefined;

  const end = (): void => {
    cover.removeEventListener("pointerdown", down);
    cover.removeEventListener("pointermove", move);
    cover.removeEventListener("pointerup", up);
    cover.removeEventListener("touchmove", stopScroll);
    doc.removeEventListener("keydown", key, true);
    cover.remove();
  };
  // A finger that drags the rectangle must not scroll the page under it.
  const stopScroll = (event: Event): void => event.preventDefault();
  const key = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    end();
  };
  const down = (event: PointerEvent): void => {
    const page = pageAt(viewer, event.clientX, event.clientY);
    if (!page) return;
    start = { x: event.clientX, y: event.clientY, page, frame: page.frame() };
    cover.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent): void => {
    if (!start) return;
    place(shown, screenBox(start, clamp(start.frame, event.clientX, event.clientY)));
    shown.addClass("is-shown");
  };
  const up = (event: PointerEvent): void => {
    if (!start) return;
    const done = start;
    start = undefined;
    shown.removeClass("is-shown");
    const inside = clamp(done.frame, event.clientX, event.clientY);
    const moved = Math.hypot(inside.x - done.x, inside.y - done.y);
    if (moved < DRAG_PX) {
      end();
      return;
    }
    const local = relativeTo(screenBox(done, inside), done.frame);
    // One area per use of the tool: the reader clicks "Mark an area" again for the next one.
    end();
    onArea(done.page, done.page.toPdf(local));
  };

  cover.addEventListener("pointerdown", down);
  cover.addEventListener("pointermove", move);
  cover.addEventListener("pointerup", up);
  cover.addEventListener("touchmove", stopScroll, { passive: false });
  doc.addEventListener("keydown", key, true);
  return end;
}

function pageAt(viewer: PdfViewer, x: number, y: number): PdfPage | undefined {
  return viewer.pages().find((page) => contains(page.frame(), x, y));
}

function clamp(frame: Box, x: number, y: number): { x: number; y: number } {
  return {
    x: Math.min(Math.max(x, frame.left), frame.right),
    y: Math.min(Math.max(y, frame.top), frame.bottom),
  };
}

// The dragged rectangle on the screen, from the start point to the point.
function screenBox(start: { x: number; y: number }, to: { x: number; y: number }): Box {
  return {
    left: Math.min(start.x, to.x),
    top: Math.min(start.y, to.y),
    right: Math.max(start.x, to.x),
    bottom: Math.max(start.y, to.y),
  };
}


function place(el: HTMLElement, box: Box): void {
  el.style.left = `${box.left}px`;
  el.style.top = `${box.top}px`;
  el.style.width = `${box.right - box.left}px`;
  el.style.height = `${box.bottom - box.top}px`;
}
