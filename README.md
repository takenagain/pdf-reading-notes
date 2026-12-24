# PDF Reading Notes

An Obsidian plugin for highlighting and commenting PDFs in the built-in PDF viewer. Each highlight, area and comment is written to a Markdown note of its own, next to the PDF's other notes. The highlight is painted back on the PDF whenever the PDF is opened.

## What it does

- Select text in a PDF, then click a colour in the bar that appears above the selection. The note, a link to the place, and the highlight are created in the background.
- Select text and choose Comment to add a comment to the highlight.
- Mark an area (a figure or a scan) with a rectangle. Use this on pages with no text layer. The tool ends after one rectangle; its card opens at once.
- Note on a page: a note that is not tied to any text. Its card opens at once, with the cursor in the comment.
- The three page actions are also in the "More options" menu of a PDF tab, for a narrow window.
- Click a highlight to open a small card: change the colour, write or edit the comment, copy a link, open the note, or delete.
- A small speech bubble at the end of a highlight, area or note on a page means it has a comment. Click the highlight to read or change it.
- A side panel lists every annotation of the open PDF, grouped by page. Click a quote to jump to it; click a comment to edit it.
- Undo and redo (Mod+z and Mod+Shift+z) for colour changes, comments, and deletes. A deletion shows a notice with an Undo button.
- A change that cannot be written (a read-only note, a note that another program changed) shows a notice. A comment whose annotation is gone is given back in the notice.
- Renaming a PDF or its note in Obsidian keeps the links and the note association.

Commands are available in the command palette under "PDF Reading Notes": highlight selection, comment selection, mark an area, note on this page, open the notes of this PDF, open the panel, undo, redo.

## Using it on Mac and iPad

Mac: works in the built-in PDF viewer in the desktop app.

iPad: the plugin runs in the Obsidian app for iPad. Select text with touch, then use the bar. The notes are ordinary files in the vault. The touch path was run on Obsidian's iOS code path in a web view on a Mac, with a tablet and a phone screen size; it has not been run on a real iPad, so finger, pencil, system menu and keyboard behaviour on the device are not confirmed.

On a touch screen the bar sits at the lower edge, above Obsidian's own bar, and wraps into two rows on a phone. The card is a bottom sheet above the keyboard. Fields are 16px, so the page does not zoom when one is focused.

## Note format

One PDF gets one note, placed where the user chooses. Each annotation is a callout:

```markdown
---
annotates: "[[dualpath.pdf]]"
---

> [!pdf|green] [[dualpath.pdf#page=1&selection=67,0,67,45|Page 1]]
> > We present DualPath, an inference system that ...
> Comment text, if any.

^cdkm6p
```

- The callout type is `pdf`; the colour is one of yellow, green, blue, red, purple.
- The link points to the page and the selected text (or to the area with `rect=`). Brackets and `&` in file names are handled.
- The quote is written as a nested quote, and the comment sits below it.
- Each annotation has a block id (`^id`) on its own line after the callout, so other notes can link to it. Obsidian hides that line in reading view.
- The annotations stand in reading order: by page, then by their place on the page. A new one goes after the one before it.
- The frontmatter property `annotates` names the PDF. The panel and the highlights are read from it.

Text you write yourself in the note is left alone.

To remove an annotation by hand, delete its callout (all its lines, the quote and any comment) and the `^id` line below it. Once the note is saved, the highlight is no longer painted. The steps were not run in the test copy for this version: check the result in Live Preview and in Source mode before you rely on it.

## Limits

- Only the built-in PDF viewer of Obsidian is supported. The plugin uses internal parts of that viewer; if a future Obsidian release changes them, the plugin shows a notice and does nothing else.
- Pages with no text layer (scans) take an area highlight, not a text highlight.
- Highlights are painted from the stored link each time the PDF is opened; very large notes (hundreds of annotations on one PDF) add some time when the PDF opens.
- Comments are saved after a short pause (about half a second) and again when the card closes.
- Text selections that cross a line break are joined into a single quote with the words repaired at the break; hyphenated words are rejoined when the quote is built.
- Two notes that both name the same PDF both show in the panel.
- Text that runs in another direction than the selection (a stamp in the margin) is left out of a quote, and is not painted.
- A word set in small capitals can come out with a blank inside it: "SkillWeaver" set in small capitals is quoted as "SKILLWEAVER" at the default zoom, and some zoom levels show "S KILL W EAVER". The plugin cannot tell that blank from a real word space safely, so the blank is kept.
- The changes of this version were checked on the Mac with a mouse. The touch behaviour (the keyboard for an area and for a note on a page, the card's sheet) was not checked on a phone or tablet.

## Development

```
npm install
npm test
npm run build
```

`npm run build` writes `main.js`; copy it with `manifest.json` and `styles.css` into a vault's `.obsidian/plugins/pdf-reading-notes/` folder to try the plugin.
