# PDF Reading Notes: design

24 December 2026

## What it is for

Open a PDF, select a sentence, click a colour. That is all a reader has to do. The highlight is painted on the page,
and a Markdown note that belongs to the PDF gets the quote with a link back to the exact place. A comment can be typed
right at the highlight. Nobody creates, names, links or reopens anything.

It works on top of Obsidian's own PDF view, on the Mac, the iPad and the phone. The PDF file is never changed.

## Goals

- First highlight in a PDF: select, click a colour. No dialog, no welcome page, no settings.
- The note is plain Markdown that reads well without the plugin, in search and for other programs. No JSON, no hidden
  data, no markers. What is painted on the page comes from the note alone, so whatever changes the note (a hand edit, a
  sync) changes the page.
- The user may write anything anywhere in the note. The plugin changes only the block it is asked to change.
- Nothing is lost silently: undo for every change, and a message where something cannot be done.

## Not goals

Freehand drawing, text recognition for scans, writing into the PDF file, EPUB, a PDF viewer of its own, importing
annotations that are inside a PDF, settings.

## Ways considered

| Way | Why not |
|---|---|
| PDF++ (0.40.31, last release August 2025) with a helper plugin | Its settings page is broken since Obsidian 1.13, it does not paint on the iPad path in our trial, 170 open issues; a fork means keeping the largest PDF plugin alive alone |
| Marglow, pdf-margin-notes, pdf-simple, lumen, pdfmark, finally-a-reader, obsidian-annotator | All tried. Each has a silent fault that this vault would meet: machine data in the note (more than half of its bytes), highlights that vanish when the note is renamed or edited by hand, highlights written into another note, phone bar over the page |
| Own plugin on the built-in viewer | **Chosen.** Smallest code, notes stay readable, trial passed on the desktop and on the iPad code path |

## The note

For `library/papers/DualPath.pdf` the plugin makes `library/papers/DualPath notes.md`. A PDF in a folder called
`attachments` gets its note one folder up. The note is made at the first annotation, not when a PDF is opened.

```markdown
---
annotates: "[[DualPath.pdf]]"
---

> [!pdf|yellow] [[DualPath.pdf#page=1&selection=67,0,67,52|Page 1]]
> > We present DualPath, an inference system that breaks
>
> Is this the same idea as in the other paper?

^k3f9ab

> [!pdf|green] [[DualPath.pdf#page=4&rect=119,463.1,416.5,673.6|Page 4]]
> The figure with the two paths.

^p81xz0
```

- One annotation is one callout of the type `pdf` whose title is a link to a page of this PDF. The word after `|` is
  the colour: `yellow`, `green`, `blue`, `red`, `purple`; anything else counts as yellow.
- The quoted text is a quotation inside the callout, directly under the title. Everything below is the comment, which
  may have several paragraphs and any Markdown.
- `selection=` is Obsidian's own format (index of the first text item, offset, index of the last item, offset), so the
  link jumps to the place and marks it, with or without the plugin. `rect=` holds PDF units (left, bottom, right, top).
  Neither of the two: a note on the page.
- `^id` after the callout is Obsidian's block id: other notes can link to and embed a single annotation. The plugin uses
  it to know which annotation it changes. If the user deletes it, the annotation is still shown, and gets a new id at
  its next change. An id written inside the callout is read only as the last line, right after the quote with no
  comment between them; a comment whose last line is `^word` stays a comment.
- Links are written with `app.fileManager.generateMarkdownLink`, so they follow the user's link settings, and Obsidian
  rewrites them when the PDF is renamed. The reader accepts wiki links and Markdown links, also with balanced
  parentheses in the file name and with `<...>` around the destination.
- Quoted text is escaped only where Markdown would change it: a `#`, `-`, `+` or `>` at the start, a numbered list
  marker, `[[`, `[^`, `![`, `[!` and `[label]:` (a link definition) at the start, a link `[text](`, `*`, `_` at the edge of a word, `$`, `%%`, `<`,
  backticks, `==`, `~~`, `&` that would start an entity, and a `^` that would end the quote as a block id. The panel
  shows it unescaped. The escaping was checked against the CommonMark reference parser on 20,000 random quotes.

### Which note belongs to a PDF

All notes whose property `annotates` links to the PDF, one or several values. A user can turn any note into the note of
a PDF by adding the property, and a note can belong to several PDFs: only callouts that link to this PDF count for it.
If several notes belong to one PDF (a sync conflict makes such copies), the annotations of all are shown, the same id
only once, and new ones go to the note at the default place, else to the one with the shortest path.

If there is no such note but a note at the default place holds callouts that link to this PDF, that note is it: then
its properties were damaged by hand. A note elsewhere with such callouts does not belong to the PDF. A note at the default place without any sign of belonging to the PDF is the user's
own: the plugin leaves it alone and takes the next free name (`DualPath notes 2.md`).

When the PDF is renamed or moved in Obsidian and its note is at the default place, the note is renamed or moved along,
again on a second rename or move. Obsidian's metadata cache comes after the file: right after a rename it has no entry
for the note, or a name that no longer resolves. Then the PDFs the note had stay, as long as they exist. Once the cache has an entry for the note, a note without the
property names no PDF. A call that still names the PDF by its old path works on the PDF as it is now.

Every change waits until the notes of its PDF were read. At start all notes of all PDFs are read in one pass over the
notes, each note once, with a turn for the window every 20 milliseconds.

### Where a new annotation goes

Annotations stand in reading order. By page. On a page the text comes by text index and offset. An area goes before the
first text (by index) that starts lower on the page than the area, else after the last text. A note on the page goes
last. Without heights an area goes after the text. Ties are broken by quote and comment, so any set has one order.

A new annotation is put after its predecessor and after the text the user wrote below that one, but before the next
heading. Without a predecessor it goes before its successor. Without both it goes to the end. The plugin never reorders
what is there.

## On the page

- **Highlights**: a layer above each rendered page, rectangles from the text layer in percent of the page, so zoom does
  not move them. One group per annotation on a page, with `mix-blend-mode: multiply` and the strength as its opacity
  (50 %); the boxes inside are solid, so boxes that overlap inside one annotation do not paint darker. Only text lines
  are joined into one rectangle, and not across a gap of more than about one and a half line heights, so the two columns
  of a page stay apart. On a page that Obsidian darkens (`.pdf-container.mod-themed`) the group is a normal blend at 35 %:
  screen lights the bright colours so far that the light text on them is lost (`tests/tints.test.ts` checks at least 4.5
  to 1 for all five). The layer has no z-index: a z-index would make it a stacking context, the blend would reach nothing,
  and black text would turn coloured. The five tints are at 50 % strength on white and any two differ by at least 20
  CIEDE2000 there. Areas have an outline. An annotation with a comment has a thin line under each of its lines, in its
  colour. A comment has a speech bubble (Obsidian's `message-square` icon, 14 px, 20 px on touch) in the margin of the
  page, 4 px inside the nearer edge (left when the highlight's middle is in the left half of the page), at the height of the
  end of the highlight (the area's bottom edge for an area). Two bubbles at one height stand side by side. A note on the
  page has the same bubble at the top of the left margin. Its tooltip is the start of the comment; a click or tap within a
  24 px square (44 px on touch) opens the card. Pieces of text that run in another direction than the piece where the
  selection starts (a stamp in the margin) are not in the quote and not painted; the link keeps Obsidian's numbers.
- **Selection bar**: five colours, "Comment", "Copy link". With a mouse it stands above the selection (below it when
  there is no room). On touch devices it is a bar at the lower edge of the PDF view, above Obsidian's own bar and the
  safe area, because iOS puts its own menu above a selection. A click on a colour highlights; "Comment" highlights in
  the colour used last and opens the card with the cursor in the comment. The bar never takes the selection away before
  it has used it.
- **Card**: a click or tap on a highlight or a bubble opens a small card beside it: the comment (a text field, saved half a
  second after the last key and when the card closes), the five colours, "Copy link", "Open in note", "Delete". With a
  mouse the cursor goes to the end of the comment; on touch the keyboard stays shut until the comment is tapped. The card
  is at most 260 px wide and never wider than its pane minus 8 px on each side, and it stays inside the scrolling part of
  the PDF pane, below the toolbar and the tab header. On a phone it is a sheet at the lower
  edge, above the keyboard (`visualViewport`). Escape, a click outside or scrolling away closes it. Overlapping
  highlights: the one with the smallest area under the pointer. Every change the card makes is a job of its own queue:
  a job that fails shows a notice, and the jobs after it still run. A comment that cannot be saved because its
  annotation is gone is given back in the notice, with the text the reader typed.
- **Buttons in the header of the PDF tab** (`view.addAction`, they exist only on PDF tabs): "Notes of this PDF" (opens
  the panel), "Mark an area" (drag a rectangle, for figures and scans; Escape or a click that is not a drag ends it),
  "Note on this page". The same three are in the "More options" menu of a PDF tab, always: in a narrow pane Obsidian
  hides the buttons. "Mark an area" ends with its one rectangle: the tool does not stay on for a second area, and the
  card of the rectangle opens at once with the cursor in the comment (on a phone the keyboard stays shut for an area).
  "Note on this page" opens its card at once, with the cursor in the comment, and on a phone the keyboard opens too.
- A selection that starts or ends inside a word is widened to the whole word. Blanks at its ends are cut off.
- A selection over several pages makes one annotation per page; the comment goes to the first.
- Vertical text in the margin (the arXiv stamp of a preprint) is not in a quote that runs over it, and is not painted.
- The quote joins the lines of the text. A hyphen at the end of a line is removed when the next line goes on with a
  small letter, except: the page has the word with the hyphen inside a line (kept); the page has the joined word
  (removed); the word before the hyphen already has a hyphen (kept); the word before is multi, self, non or semi, the
  rest has four letters or more and the joined word is not an ordinary one such as multiple or seminar (kept).
  Otherwise removed. A next line that starts with a capital or a digit keeps the hyphen. Spaces that the join leaves before `, . ; : ) ]`
or after `( [` are removed.
- The same selection highlighted twice changes the colour of the first one instead of making a second.
- A failed write (the vault refuses it, the note is read-only) shows "The change could not be saved", and the reader can
  try again; nothing is changed silently.
- A PDF without text (a scan): the first drag that selects nothing on a page without a text layer shows a notice that
  names "Mark an area", once per PDF and session.

## The panel "PDF notes"

In the right sidebar, for the PDF in the active or last active tab. Rows by page: colour, quote (at most four lines),
comment. A click on the quote goes to the place and flashes it; a click on the comment edits it in place; the menu of a
row has the colours, "Copy link", "Open in note", "Delete". The header has the name of the PDF, "Open note" and the
number of annotations. A click on a highlight in the PDF marks and shows its row when the panel is open; it does not
open the panel.

## Undo

Cmd+Z and Cmd+Shift+Z while the PDF tab is active and no text field has the focus, two commands, and an "Undo" button
in the notice after a deletion. Every change stores the note's text before and after. If the note still is as the change
left it, undo writes the old text back byte for byte, except that the links name the PDF as it is now. If not, it takes back only its own annotation (removes the
created one, puts back the deleted one, the old colour or comment). A step that changes nothing (its annotation is
already gone or already so) is dropped, and the step before it is taken, so one key press does something visible while
a step can. Undo and redo of one PDF run in the order they were asked: each waits for the changes asked before it, such
as an add still being written. Undo and redo report whether the note changed. The "Undo" button of a deletion takes that deletion back
and moves it to the redo steps, so Cmd+Z does not take it back a second time; when Cmd+Z already took it back, the button
does nothing. At most 100 steps per PDF, in memory.

## Commands

"Highlight the selected text" (last colour), "Comment on the selected text", "Mark an area", "Note on this page", "Open
the notes of this PDF", "Open the panel of PDF notes", "Undo", "Redo". Undo and Redo have the hotkeys Mod+Z and
Mod+Shift+Z; the other commands have no hotkey. No ribbon icon. The menu of a PDF file has "Open its notes" when there
is a note; the menu "More options" of a PDF tab has the three page actions too.

## When Obsidian changes

Obsidian has no public interface for its PDF view. Everything private is in one file, `src/viewer.ts`, which looks
before it uses and returns nothing when a part is missing. Then the page stays plain, the panel still works, and one
notice per session says that highlights cannot be shown with this version of Obsidian and that the notes are safe.
Nothing is written that was not understood.

## Files

| File | Job | Uses Obsidian |
|---|---|---|
| `src/annotation.ts` | Types `Annotation`, `Place`, `Colour`, the order on a page, link text to place and back | no |
| `src/note-text.ts` | Reads annotations from the text of a note; adds, changes, removes one | no |
| `src/quote.ts` | Lines to quote, hyphens, escaping, widening to whole words | no |
| `src/text-lines.ts` | Lines of the text pieces of a selection, for the quote | no |
| `src/history.ts` | Undo and redo | no |
| `src/notes.ts` | Which note belongs to a PDF, reading and writing (`vault.process` only), following renames, signal "changed" | yes |
| `src/host.ts` | The notes' view of the vault: reads a file's text, writes it only through `vault.process` | yes |
| `src/signal.ts` | A list of listeners for one kind of event (the notes' "changed", a tap on a highlight) | no |
| `src/queue.ts` | Runs the jobs of the card one after another; a failed job is reported and the next still runs | no |
| `src/viewer.ts` | The only file that touches the private parts of the PDF view: pages, text layer, selection, events | private |
| `src/boxes.ts` | Rectangles: lines of pieces joined (not across a column gap), percent of a page, points inside | no |
| `src/paint.ts` | The layer with the highlights (one group per annotation), underlines, bubbles, what is under the pointer | DOM |
| `src/bubble.ts` | Where the speech bubbles stand in the margin, side by side when two are at one height | no |
| `src/bar.ts`, `src/card.ts`, `src/area.ts` | Selection bar, card, area tool | DOM |
| `src/place.ts` | Where a card goes beside a highlight, and how wide it is in its pane | no |
| `src/touch.ts` | Whether the window is a touch screen (phone, tablet, or a finger as the main pointer) | yes |
| `src/widen.ts` | Widens a selection to whole words, using the text items of the page | no |
| `src/panel.ts` | The panel | yes |
| `src/main.ts` | Wiring, commands, buttons, notices, which tab a note opens in | yes |

The shared types, fixed so that the parts can be built at the same time:

```ts
export type Colour = "yellow" | "green" | "blue" | "red" | "purple";
export interface Place {
  page: number; // from 1
  selection?: [firstItem: number, firstOffset: number, lastItem: number, lastOffset: number];
  rect?: [left: number, bottom: number, right: number, top: number];
}
export interface Annotation {
  id: string; // "" when the note has no block id for it
  colour: Colour;
  place: Place;
  quote: string; // unescaped
  comment: string;
}
// An annotation as it stands in a note.
export interface Written extends Annotation {
  note: string; // path of the note
  from: number; // offsets of the whole block in the text, with the id line
  to: number;
  line: number; // of the title, from 0
}

// src/notes.ts
export class PdfNotes {
  readonly changed: Signal<string>; // path of the PDF
  of(pdf: string): Written[]; // what is known now, in reading order; empty before load
  load(pdf: string): Promise<Written[]>;
  noteOf(pdf: string): string | undefined;
  // height: distance from the page's top, for places on the page now shown, to put areas between text
  add(pdf: string, items: Omit<Annotation, "id">[], height?: (a: Annotation) => number | undefined): Promise<Written[]>;
  recolour(pdf: string, target: Written, colour: Colour): Promise<boolean>; // false: the annotation or its note is gone
  comment(pdf: string, target: Written, text: string): Promise<boolean>; // false: the annotation or its note is gone
  // undefined: the annotation is gone; else a function that takes this deletion back, whatever was changed after it
  remove(pdf: string, target: Written): Promise<(() => Promise<boolean>) | undefined>;
  undo(pdf: string): Promise<boolean>; // true only when the text of the note changed
  redo(pdf: string): Promise<boolean>;
  loadAll(pdfs: readonly string[]): Promise<void>; // the notes of many PDFs in one pass over the notes
}

// src/viewer.ts
export interface PdfPage {
  number: number;
  el: HTMLElement; // the page element, position: relative
  hasText: boolean; // text layer rendered and not empty
  items(): HTMLElement[]; // text items by index
  toView(rect: [number, number, number, number]): DOMRect; // PDF units to CSS pixels in the page element
  toPdf(rect: DOMRect): [number, number, number, number];
}
export interface PdfViewer {
  readonly file: TFile;
  readonly el: HTMLElement;
  page(number: number): PdfPage | undefined; // only rendered pages
  pages(): PdfPage[]; // the rendered ones
  readonly currentPage: number;
  onPage(listener: (page: PdfPage) => void): () => void; // a page or its text layer was rendered again
}
export function viewerOf(view: View): Promise<PdfViewer | undefined>; // undefined: not a PDF view, or its parts changed
```

## Looks

Obsidian's own classes and variables only (`--background-primary`, `--shadow-s`, `--radius-m`, `clickable-icon`,
`suggestion`-like rows), light and dark, touch targets of at least 44 px on touch devices. The callout type `pdf` gets
the icon `highlighter` and, from `data-callout-metadata`, the five colours. Without the plugin it looks like a plain
callout.

## Checks

- Unit tests (vitest, no Obsidian) for `place` and `queue` (the card), the tints of the highlights (`tints`, CIEDE2000 and
  the layer's stacking), `annotation`, `note-text`, `quote`, `history`, and `notes` with a small vault in
  memory: round trips on random notes; text the plugin did not write is the same byte for byte after any change; damaged
  blocks; missing ids; several notes; properties damaged; CRLF; wiki and Markdown links; names with brackets.
- In a test copy of Obsidian with real mouse and key events: the wish (select, click, done), comment, colour, delete,
  undo; reopen, restart, zoom, rotate; second PDF; rename and move of PDF and note; own text in the note survives; the
  file replaced from outside while the PDF is open; two panes with the same PDF; two-column paper, page break, 24 MB
  book, 399 pages, scan, brackets and `&` in the name; light and dark; find bar; PDF bytes unchanged.
- On the iPad code path (tablet and phone): selection by finger, bar, colour, card with keyboard, panel as drawer,
  reopen.
- Time: click to painted highlight under 100 ms; page with 100 highlights painted under 50 ms; opening a PDF with 500
  annotations not slower than 100 ms compared with none.
