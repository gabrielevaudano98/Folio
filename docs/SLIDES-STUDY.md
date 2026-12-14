# Slides vs PowerPoint: study and plan (#428)

Status survey of 13 December 2026 (code grep, [SLIDES-PLAN.md](SLIDES-PLAN.md), FORMATS.md, and the fidelity test below). It is a plan, not an implementation. "Has" means shipped and tested, "Partial" means a usable core with named gaps, "Missing" means nothing yet.

## 1. Feature comparison

| Area | PowerPoint feature | Folio Slides |
|---|---|---|
| Insert | Text boxes, shapes, lines and connectors that follow, icons, pictures, tables, charts (8 types incl. combo), equations, code, video, audio, screen recording, screenshots, 3D models, SmartArt (process, cycle, hierarchy, matrix, pyramid, list) | Has |
| Insert | WordArt | Has (outline, glow, shadow, gradient; exported natively) |
| Insert | Photo album, action buttons, header/footer picker, date and slide number fields | Partial (footer and slide numbers through front matter; photo album and action buttons done in #440) |
| Insert | Hyperlinks, Zoom (slide, section, summary) | Has |
| Home | Layouts, reset, sections, fonts, paragraph, columns, selection pane, find and replace | Has |
| Home | Format painter | Done in #438 |
| Design | Themes, variants, slide size (7 sizes), background format, Designer | Has (offline rules; AI ideas through MCP) |
| Master | Slide master, layouts, placeholders, theme fonts and colours, shared template deck | Has |
| Transitions | 24 effects, duration, advance after N s, Morph | Has |
| Animations | Entrance, emphasis, exit, motion paths, pane, triggers, delay, repeat, by paragraph | Has |
| Animations | Animation painter (done in #438), sound on transitions | Missing |
| Picture | Crop, crop to shape, corrections, grayscale, background removal | Has |
| Picture | Compress pictures, artistic effects | Missing |
| Shape tools | Merge shapes, edit points, freeform | Has |
| Shape tools | Ink, ink to shape, ink-to-text | Partial (ink and ink to shape done in #442; the pen takes the slide's text colour, width fixed at 4 px; ink-to-text not planned) |
| Tables | Styles, merge cells, resize | Partial (Markdown tables in a box: no merged cells, no per-cell fill) |
| Show | From start/current, custom shows, loop, kiosk, rehearse timings, narration, presenter view, pen, laser, magnifier, hide slide | Has |
| Show | Live captions, audience Q&A and polls | Partial (captions: #96; Q&A: local network; polls missing) |
| Review | Spelling, accessibility checker, alt text, comments | Has |
| Review | Compare decks | Has (Review → Compare with another deck or a version, slide by slide, #443) |
| View | Outline, sorter, notes page, guides, grid, ruler, zoom, greyscale | Has |
| Output | PDF, handouts, notes pages, PNG, GIF, MP4/WebM, PPTX | Has |
| .pptx | Export: native geometry, text runs, charts, tables, notes, transitions, animations | Has (see section 3) |
| .pptx | Import: shapes, text, pictures, charts, tables, notes, masters from a .pptx/.potx | Partial (section 3) |
| .pptx | Embedded fonts, SmartArt as `.dgm`, macros, OLE | Missing, and mostly NOT to be copied (section 2) |
| Templates | `.potx`, `.potm`, ODF `.otp`/`.odp` as templates | Partial (`.potx` imports; `.potm` and ODF: #430) |

## 2. Where Folio should be better, and what not to copy

Better than PowerPoint, and worth protecting: the deck is readable text with clear git diffs; MCP lets an AI build and edit positioned slides; slides embed live sheet values, boards and other slides by reference; it works offline and starts fast; exports bake values.

Do not copy: real-time co-authoring (files and git instead), Copilot/Designer cloud services, real SmartArt `.dgm` (exports as grouped shapes), macros and OLE objects (never executed, see #430), stock-image cloud search, password-protected files.

Libraries (reuse before building, as asked): **pptxgenjs** (export, MIT, already used), **pptxtojson** (import, MIT, already used), **PPTist** (AGPL-3.0 like Folio; ported code keeps its licence and copyright notices, stays under AGPL and is covered by Folio's corresponding-source offer, and is credited in NOTICE: table editor, format painter, ink, slide compare UI), **Univer Slides** (Apache-2.0, same family as Sheets, but young and not a PowerPoint superset: not adopted, revisit), **pptx-renderer** (`@aiden0z/pptx-renderer`, Apache-2.0, a dev dependency used only by the fidelity test, never packaged in the app; about 5.5 MB plus ECharts): adopted in #444 to draw the exported `.pptx` files in a hidden Electron window. No new runtime dependency is needed for the first six work items.

## 3. .pptx fidelity on a test set

`test/slides-fidelity.test.mjs` exports four decks (`test/fidelity/`: flow text with notes, a table and two columns; placed boxes, shapes, lines and SmartArt; transitions and animations; charts) to `.pptx` and imports each back. Measured, and asserted in CI:

| Deck | Slides (source→package→import) | Notes | Tables | Charts | Transitions | Animations | Words lost on export | Words lost on round trip |
|---|---|---|---|---|---|---|---|---|
| Flow | 4→4→4 | 10/10 | 1 | 0 | 0 | 0 | none | none |
| Placed | 2→2→2 | none | 0 | 0 | 0 | 0 | none | none |
| Motion | 2→2→2 | none | 0 | 0 | 2 | 2 | none | none |
| Charts | 2→2→2 | none | 0 | 2 | 0 | 0 | none | none |

Found by this test and fixed in the same PR: PowerPoint-style bar-chart categories (`multiLvlStrRef`) were not read, so an imported column chart lost its labels (Jan, Feb, Mar became 0, 1, 2). Four import gaps found by the same test were closed in #437: a chart title is imported (`title:`), a slide keeps its Folio layout name (the export now writes it even without a master), a numbered list counts on, and a slide title comes back as a heading, not bold text. A second, independent check (#444) draws each exported deck with the reference renderer (see below). Layout is not compared pixel by pixel: there is no PowerPoint in CI to produce ground-truth images.

## 4. Work plan (sub-issues, in order)

Sizes: S under a day, M a few days, L a week or more.

| # | Item | Size | Risk |
|---|---|---|---|
| 1 | **#429** Visual-only editor: remove the Markdown source mode, keep `.slides.md` as the stored format (decision below) | L | Data loss: none by design (no conversion); round-trip tests stay. Before the source pane goes, code and equation blocks, mixed-marker lists and placeholders need visual editors, and editing flowed text must not move the other blocks |
| 2 | **#422** Ribbon for Slides (and Board) | L | Many existing commands to move: no command may disappear |
| 3 | **#430** Import `.potx`, `.potm`, `.otp`, `.odp` templates | M | Untrusted files: size limits, zip-bomb and path checks, macros ignored |
| 4 | Import fidelity (chart title, layouts, list numbering, heading levels), done in #437 | S | Low |
| 5 | Format painter and animation painter, done in #438 | S | Low |
| 6 | Tables: merged cells and cell fill done in #439; row/column resize (port from PPTist where licence-compatible) | M | No editor UI for merging or resizing yet; authors write the syntax documented in FORMATS.md |
| 7 | Photo album, action buttons, done in #440 | S | Low |
| 8 | Compress pictures, artistic effects | S | Export fidelity of filters |
| 9 | Ink and ink to shape, done in #442 | M | Pen input on desktop is hard to test |
| 10 | Compare with another deck (slide by slide), done in #443 | M | Low |
| 11 | Visual fidelity in CI against a reference renderer, done in #444 | M | Licence and size of the renderer (Apache-2.0, dev only) |
| 12 | Embedded fonts in `.pptx` export | M | Font licences |

## 5. Decision for #429

Folio keeps `.slides.md` on disk. "Visual only" is a change of the editor, not of the storage: the whole-file Code/Split modes go away (the small per-slide content panel stays, so code, equation and list blocks stay editable without a second editor), creating and editing is always on the canvas, the thumbnail panel and the notes. Reasons: boards (frames), MCP slide tools, `![[Deck#5]]` embeds, git diffs, PPTX/PDF/video export and Marp reading all depend on the text format, and rewriting them would break the lossless round-trip invariant. Existing flow decks keep opening as they are; no conversion is forced, so there is nothing to lose. The file is still plain text for AI and git, but a person edits one slide's text at a time, never the whole file. The original is also kept by version history (`.folio/history/`), so no extra backup file is written (AGENTS.md invariant 2 allows only `.md` writes).
