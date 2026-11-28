# Accessibility

Folio aims at **WCAG 2.2 AA**. This page records how the parts that are hardest to make accessible, the canvases and the
grid, meet it: the audit for [#6](https://github.com/gabrielevaudano98/folio/issues/6) (November 2026), what was fixed,
what is tested, and what is still open. The shell (Write view, docks, menus, gallery) is covered by
[design system → accessibility](design-system.md#accessibility) and `test/a11y-ui.test.mjs`.

## How it was audited

- **axe-core** (from `node_modules`, the version in `package.json`) run inside the real window on the board surface
  (with nothing selected, with a shape selected) and on the sheet surface, in light and dark mode. Before the fixes it
  reported: on the board, `aria-prohibited-attr` (an `aria-label` on a plain `div` canvas) and `target-size` (library
  category headers under 24 px); on the sheet, `aria-required-children` (the add-sheet button inside the `tablist`) and
  `empty-table-header` (the corner cell). After: none serious or critical.
- **By hand** against the criteria below, reading `board.js`, `sheet.js` and `slides-canvas.js` and driving each surface
  with the keyboard only. axe cannot judge keyboard operation, focus order or whether a name is useful, so those were
  checked by hand and are now pinned by tests.

## Results per criterion

| Criterion | Board canvas | Sheet grid | Slide canvas |
|---|---|---|---|
| **2.1.1 Keyboard** | Was: shapes could be created (library buttons) and moved (arrows), but not selected, connected or resized from the keyboard. Now: Tab / Shift+Tab select shapes then lines in reading order; Alt+arrows select the nearest shape in that direction; **C** starts a connection, Tab or arrows choose the other shape, Enter connects, Esc cancels; Alt+Shift+arrows resize; arrows scroll the view when nothing is selected; Enter edits the label, Delete removes. | Was already keyboard-first (arrows, Enter/F2, Shift+arrows, Ctrl+D/R fill). Added Ctrl+Space (column) and Shift+Space (row); the context menu opens from the keyboard (Menu key, Shift+F10) on the active cell; sheet tabs move with Left/Right/Home/End and rename with F2. | Already operable (Tab walks objects, arrows nudge, Delete, Ctrl+D). |
| **2.1.2 No keyboard trap** (A) | New Tab walk ends: past the last item (or before the first) the selection clears and Tab moves focus on. | **Was a trap**: Tab and Shift+Tab always moved between cells, so focus could not leave the grid. Now Shift+Tab in the first column, Tab in the last, or Esc then Tab leave the grid. | **Was a trap**: Tab wrapped round the objects forever. Now it leaves the slide past either end. |
| **2.4.3 Focus order** | Library, canvas, format panel follow the visual order. The library was ~100 tab stops; it is now **one** (arrows move between tiles, three a row). Was: every change in the format panel redrew it and focus fell to the page (after choosing a line style, a colour, Delete). Now the redrawn list, swatch or button keeps focus, text fields keep caret and text (from #121), and when the control is gone (Delete) focus goes to the canvas. | Grid, formula bar, sheet tabs in visual order; the tablist is one stop (roving tabindex). | Unchanged. |
| **2.4.7 Focus visible** | Was: the canvas had `outline: none` and no other sign of focus. Now a 2 px ring inside its edge (`--color-focus`) when it has the keyboard; the selection frame shows which shape. | Was: the scroll box had `outline: none`. Now, when the grid has the keyboard, the active cell's frame thickens to 3 px with a focus ring around it (a ring round the whole table would be mostly off screen). | Unchanged (selection handles). |
| **2.4.11 Focus not obscured** (minimum) | A shape reached with the keyboard (Tab, Alt+arrows, moving, the connection target) is scrolled into view if it was off screen. | The active cell is scrolled into view (existing `scrollIntoView`, below the sticky header row). | Unchanged. |
| **2.5.7 Dragging movements** | Move: arrows, X/Y fields. Resize: Alt+Shift+arrows, W/H fields. **Connect** (was drag-only from the dots): C on the keyboard, and a **Connect to** list in the format panel for pointer users who cannot drag. Pan: arrows, scroll. Add: click a library tile (drop is optional). | Select a range: Shift+click or Shift+arrows. Fill: Ctrl+D / Ctrl+R. **Column width** (was drag-only): *Column width…* in the context menu. | Move and resize have arrows and the format fields. |
| **2.5.8 Target size** (minimum) | Library category headers were under 24 px high; now at least 24 px. | — | — |
| **4.1.2 Name, role, value** | Was: the SVG shapes and lines had no names; the canvas had an `aria-label` on a role-less `div`. Now the canvas is `role="application"` with `aria-roledescription="board"`, a name, and a description of its keys; every shape is `role="img"` named "label, type" (for example "Orders API, Component") and every line "Connector from A to B, label"; the selected one is the canvas's `aria-activedescendant`; a polite live region says where it is ("x 400, y 105, 150 by 54. 2 connectors"), and what moving, resizing and connecting did. Format panel: the field labels are tied to their controls, swatch rows and X/Y/W/H are labelled groups, swatches are named "White", "Grey 89 %" instead of hex codes, line, width, size and alignment lists have names. | Was: focus sat on a scroll box with a name but no role, and the active cell was not exposed. Now the table (`role="grid"`) takes focus and points `aria-activedescendant` at the active cell, which carries `aria-selected` (as does the selected range) and its formula as `aria-description`; column and row headers name the cell; the corner header says "Select all"; the grid has a description of its keys. | Live region describes the selection (existing). |
| **1.4.11 Non-text contrast** | Selection frame and handles are `--color-ink` on `--color-paper`: about 17:1 light, 15:1 dark. Focus ring (`--color-focus`, ink at 55 %): about 3.8:1 light, 5.2:1 dark. The connection target uses the same ink outline. | Selection frame `--color-ink`: as above. | Same tokens. |

## Tests

- `test/a11y-board-sheet.test.mjs`: axe on board and sheet (light and dark, with and without a selection); Tab order and
  names; Alt+arrows, Alt+Shift+arrows; focus kept in the format panel; every panel control named; Connect to; a shape
  created from the library, named and connected with C, Tab, Enter; no trap on the canvas; arrows scroll; the grid's
  active cell, formula description and no trap; Ctrl+Space and Shift+Space; Column width… from the keyboard context menu;
  sheet tabs with arrows.
- `test/a11y-canvas.test.mjs`: the slide canvas, now also that Shift+Tab before the first object lets focus leave.
- `test/a11y-ui.test.mjs`: the shell.

## Still open

- **Real screen readers.** Names and live regions were checked in the accessibility tree that Chromium builds; they
  have not been tried with NVDA, JAWS or VoiceOver, which needs a person on Windows and macOS.
- **Kanban view of a sheet** and **charts**: not part of this audit.
- **Text inside board shapes** follows the author's colours; Folio does not check their contrast as the slide checker does.
- **Board status line** ("12 shapes, 9 connectors") and some board tooltips are still English-only.
