import { Platform } from "obsidian";

// A touch screen: a phone or a tablet, or a window whose main pointer is a finger. The bar and the card
// are then bigger, and sit at the lower edge where a thumb reaches them.
export function isTouchScreen(doc: Document): boolean {
  return Platform.isMobile || (doc.defaultView?.matchMedia("(pointer: coarse)").matches ?? false);
}
