# PDF Reading Notes

An Obsidian plugin for highlighting and commenting PDFs in the built-in PDF viewer. Each highlight, area and comment is written to a Markdown note of its own, next to the PDF's other notes. The highlight is painted back on the PDF whenever the PDF is opened.

## What it does

- Select text in a PDF, then click a colour in the bar that appears above the selection. The note, a link to the place, and the highlight are created in the background.
- Select text and choose Comment to add a comment to the highlight.
- Mark an area (a figure or a scan) with a rectangle. Use this on pages with no text layer. The tool ends after one rectangle; its card opens at once.
- Note on a page: a note that is not tied to any text. Its card opens at once, with the cursor in the comment.
- The three page actions are also in the "More options" menu of a PDF tab, for a narrow window.
- Click a highlight to open a small card: change the colour, write or edit the comment, copy a link, open the note, or delete.
- A speech bubble in the margin of the page, beside the end of a highlight, area or note on the page, means it has a comment. Hover it to read the start of the comment; click it or the highlight to open the card. A highlight with a comment has a thin line under it in its colour.
- A side panel lists every annotation of the open PDF, grouped by page. Click a quote to jump to it; click a comment to edit it.
- Undo and redo (Mod+z and Mod+Shift+z) for colour changes, comments, and deletes. A deletion shows a notice with an Undo button.
- A change that cannot be written (a read-only note, a note that another program changed) shows a notice. A comment that could not be saved, or whose annotation is gone, is given back in the notice.
- Renaming a PDF or its note in Obsidian keeps the links and the note association.

"Open note" and "Open in note" show the note in its tab when it is open already, else in a new tab; the PDF's tab stays where it is.

Commands are available in the command palette under "PDF Reading Notes": highlight selection, comment selection, mark an area, note on this page, open the notes of this PDF, open the panel, undo, redo.

## Install

The plugin is not in Obsidian's plugin list. Install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat): run its command "Add a beta plugin for testing" with `takenagain/pdf-reading-notes`. Or copy `main.js`, `manifest.json` and `styles.css` of the [latest release](https://github.com/takenagain/pdf-reading-notes/releases/latest) into the folder `.obsidian/plugins/pdf-reading-notes/` of the vault, and switch the plugin on in the settings.

## Using it on Mac and iPad

Mac: works in the built-in PDF viewer of the desktop app, in light and dark themes.

iPad: the plugin is written for the Obsidian app on iPad: select text with touch, then use the bar. The notes are ordinary files in the vault. The touch path was tried on Obsidian's iPad code on a Mac, with a tablet and a phone screen size; it has not been tried on a device.

On a touch screen the bar sits at the lower edge, above Obsidian's own bar, and wraps into two rows on a phone. The card is a bottom sheet above the keyboard. Fields are 16px, so the page does not zoom when one is focused. Bubbles and their taps are larger there (20 px, and a 44 px hit area).

## Note format

One PDF gets one note, beside the PDF: `papers/kettle.pdf` has `papers/kettle notes.md`. Each annotation is a callout. This is what the plugin writes for a highlight with a comment:

```markdown
---
annotates: "[[kettle.pdf]]"
---

> [!pdf|green] [[kettle.pdf#page=1&selection=40,0,46,7|Page 1]]
> > The kettle whistles when the water in it boils
>
> Look at this comment.

^vskacf
```

- The callout type is `pdf`; the colour is one of yellow, green, blue, red, purple.
- The link points to the page and the selected text (or to the area with `rect=`). Brackets and `&` in file names are handled.
- The quote is written as a nested quote, and the comment sits below it.
- Each annotation has a block id (`^id`) on its own line after the callout, so other notes can link to it. Obsidian hides that line in reading view.
- The annotations stand in reading order: by page, then by their place on the page. A new one goes after the one before it.
- The frontmatter property `annotates` names the PDF. The panel and the highlights are read from it.

Text you write yourself in the note is left alone.

To remove an annotation by hand, delete its callout (all its lines, the quote and any comment) and the `^id` line below it. The highlight is no longer painted once the note is saved.

## Limits

- Only the built-in PDF viewer of Obsidian is supported. The plugin uses internal parts of that viewer; if a future Obsidian release changes them, the plugin shows a notice and does nothing else.
- Pages with no text layer (scans) take an area highlight, not a text highlight.
- Highlights are painted from the stored link each time the PDF is opened; very large notes (hundreds of annotations on one PDF) add some time when the PDF opens.
- Comments are saved after a short pause (about half a second) and again when the card closes.
- Text selections that cross a line break are joined into a single quote with the words repaired at the break; hyphenated words are rejoined when the quote is built.
- Two notes that both name the same PDF both show in the panel.
- Text that runs in another direction than the selection (a stamp in the margin) is left out of a quote, and is not painted.
- A selection dragged into a vertical stamp in the margin selects the whole page, as Obsidian does itself. A click on a highlight or a bubble opens its card; a drag does not.

## Development

```
npm install
npm run lint
npm test
npm run build
```

Two TypeScript versions are installed on purpose: version 7 does the type check (`tsc`), version 6 serves ESLint, whose TypeScript parser cannot use 7 yet. The `overrides` in `package.json` let the lint plugins run on ESLint 10 and keep an old `minimatch` with security notices out; drop them when `eslint-plugin-obsidianmd` no longer needs them.

`npm run build` writes `main.js`; copy it with `manifest.json` and `styles.css` into a vault's `.obsidian/plugins/pdf-reading-notes/` folder to try the plugin.
