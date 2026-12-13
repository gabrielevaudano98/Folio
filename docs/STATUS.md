# Project status

**As of 13 December 2026 · `main` at 1.8.1 (pre-alpha) · maintainer: Gabriele Vaudano.**

This is the page to read first when you pick Folio up: what ships, what is half-built and where, what is broken, what
comes next, and what only a person can do. It is written by hand; update it in the same pull request that changes the
picture (merging a branch, closing a milestone, finding a bug). The live list of work is
[GitHub Issues](https://github.com/gabrielevaudano98/folio/issues); open work below links to an issue where one exists.

- [At a glance](#at-a-glance)
- [What ships on main](#what-ships-on-main)
- [In flight](#in-flight): open pull requests and unmerged branches
- [Known bugs on main](#known-bugs-on-main)
- [Not started](#not-started)
- [Waiting on a person](#waiting-on-a-person)
- [How to pick up work](#how-to-pick-up-work)

## At a glance

| Area | On `main` | In flight | Main gaps |
|---|---|---|---|
| App shell (files, tabs, search, undo, history, i18n) | Shipped, with the search window and page actions (Notion stack, 28 Nov) | — | Linux build is in CI (first AppImage unchecked on a real desktop) |
| Pages (`.md`) | Pages Studio D0–D16, `.asset/` attachments and Notion gap waves 1–2 shipped (the F1–F6 data and UI fixes of [#81](https://github.com/gabrielevaudano98/folio/issues/81) included) | Wave 3 part F (`feat/notion-wave3-f`): image alignment | #86 |
| Boards (`.board.md`) | Canvas, shape libraries, UML, auto-layout | **Board upgrade MVP** ([#108](https://github.com/gabrielevaudano98/folio/issues/108), branch `feat/board-mvp`, milestone 1.8): board-view layout section, line-preserving writer, `apply_board_ops`, Mermaid (flowchart, class, ER, state and sequence import), images that carry their board, D2/DOT/JSON Canvas/draw.io/Excalidraw, `folio check` and the merge driver, named views and Structurizr DSL (C4), align/distribute/tidy/layout and frames tools, `src:` stale checks and `check_board_consistency`, CSV/TSV import (identity column, parent tree), CSV export, and SQL DDL import and export, a minimap, contrast lint (text 4.5:1, shapes and connectors 3:1, per theme), guides kept in the view (rulers a per-viewer choice; made and moved from the keyboard, and edited as text in *Arrange > Guides*), ELK layered layout (elkjs 0.12.2, loaded on first use, ADR 0015), mind maps (a `mindmap` layout; an indented list or Mermaid mindmap imports as one and exports back), a derived legend (canvas button, `get_board`), BPMN tasks, events and gateways, bend points edited on the canvas, ER crow's-foot connector ends, highlighter and eraser for the pen, custom shapes (kind `custom` drawing an SVG from the folder, added from the library button), sequence fragments, activations and autonumber, several pages in one file (tabs, Add, Rename and Delete page; MCP `page` argument, `folio check` and `[[Board#Page name]]` links across pages; the canvas jumps to the linked page and selects the shape; not yet: the other MCP board tools beyond page 1), layers (a `layer` data key; hide and lock from the view), conditional style rules in the view (`when status = blocked {…}`, `when connections > 5 {…}`; MCP `set_rules`, `get_board_rules`, `set_layer`, `create_board` templates, `find_shapes` over the folder and more board prompts in flight (#405); no canvas editor yet), architecture rules (`forbid #ui -> #data`, `forbid layer a -> layer b`; lint error `architecture-rule`), dot votes (data `votes`: a count pill on the shape, an inspector field, `ranking` in `get_board`, a canvas *Ranking* panel), a hand-drawn *Sketch* look (per-viewer, render only, in exports), a canvas *Present* walkthrough over the frames (`step` data key orders them; no presenter notes, laser, timer or per-step PDF yet), the ranking panel panning to an off-screen row and BPMN 2.0 XML import and export (`bpmn` in `import_diagram` and `export_board`; redacted export through `export_board` `redact` (labels, data, notes masked, hidden layers left out; no canvas button yet; *PowerPoint from frames (.pptx)* in Export: one slide per walkthrough frame, each an image; Visio .vsdx import (drop) and export (shapes and connectors, first page; canvas only, not MCP); a conformance spec ([board-spec.md](board-spec.md)) and corpus of fixtures with a byte-identical round-trip runner (`test/board-corpus.test.mjs`); Terraform state (.tfstate JSON) import; icon packs (kind `icon` or data `icon`, a built-in Basic pack of 21 glyphs; not yet: HCL), autoshape (`autoshape` op and canvas *Autoshape* button: a closed pen stroke becomes the best-fitting rect, ellipse, diamond or triangle) | — History replay: the Version history panel draws a board's stored revisions read-only with prev/next and a slider (tool count: 84). Connector routing around shapes already exists (no libavoid). VS Code plugin not started. |
| Slides (`.slides.md`) | Slides Studio P0–P15 shipped (1.2.0); Insert → Screen recording, Screenshot and 3D model (glTF, three.js in a lazy chunk; [#94](https://github.com/gabrielevaudano98/folio/issues/94)); picture background removal after a consented model download ([#95](https://github.com/gabrielevaudano98/folio/issues/95), [PR #318](https://github.com/gabrielevaudano98/folio/pull/318); tested with fakes only, the real model has never been run) | — (real-model check: see Waiting on a person) | Live captions ([#96](https://github.com/gabrielevaudano98/folio/issues/96)), video export ([#97](https://github.com/gabrielevaudano98/folio/issues/97)) and screen capture and 3D ([#94](https://github.com/gabrielevaudano98/folio/issues/94)) checked on real machines by the maintainer (10 Dec) |
| Sheets (`.sheet.md`) | **Folio Sheets on Univer** (merged for 1.8) | — | Live sync and presence; area 28 (AI) |
| AI / MCP | 84 tools (board and sheet tools included) and 2 board prompts (`diagram_repo`, `check_board_picture`), HTTP and stdio, tool profiles (`?profile=` / `--profile`: full, read-only, diagram-author), one-click connect, per-change review, Ask AI ([#20](https://github.com/gabrielevaudano98/folio/issues/20)); **Chat mode** ([#102](https://github.com/gabrielevaudano98/folio/issues/102)): BYOK providers, approvals, local models ([#115](https://github.com/gabrielevaudano98/folio/issues/115)), and with [#104](https://github.com/gabrielevaudano98/folio/issues/104) project context (`FOLIO.md`, memory, `@` mentions), prompt caching, token and cost meter, retry, edit, skip, turn undo | **AI Writer** (#106): the Work-mode helper (Rewrite, Shorten, Expand, Fix, Tone, Translate, Continue, Explain, free instruction) in the Write and code views, preview with the change marked, Accept/Try again/Discard, `Mod+J`, `/ai`; fakes only; **Chat phase 4** (#106): plan-then-approve (`propose_plan`, per-step approval), tasks as ordinary board or markdown notes, per-change Accept/Reject review inside the chat (*Review changes* on a step; same hunks as the Review sheet), and **Ask AI on a selection** on the chat agent when a provider is set up (queue for an outside assistant otherwise); **Chat phase 3** ([#105](https://github.com/gabrielevaudano98/folio/issues/105), PR #334): the ChatGPT plan through OpenAI's sign-in for open-source apps, tested with fakes only (Anthropic is unclear, xAI unclear, Google and Mistral not allowed: [chat mode](explanation/chat-mode.md#provider-matrix)) | AI Writer (#106): not run against a real provider yet; new pinned local models (#105, hashes needed); `set_cells` to reconcile with Univer |
| Meeting recorder (optional, Windows) | Shipped (1.5.x): one-click, call detection | — | Real-call measurements on Windows ([#88](https://github.com/gabrielevaudano98/folio/issues/88)) |
| Release | Tests and CodeQL on pull requests to `main`; Windows and macOS packages on every push to `main`; a release when `package.json` changes | 5 Dependabot PRs | Code signing and notarisation (no certificates available) |

Quality bar on `main`: `npm test` green (formats, MCP end to end, security, atomic writes, components, UI tests under
xvfb). The two performance budgets that are over: the longest task at startup and when opening a 400-section page
([budget](performance/budget.md), [#90](https://github.com/gabrielevaudano98/folio/issues/90)).

## What ships on main

Version history of what landed is in [ROADMAP.md](ROADMAP.md#shipped). By area:

- **Shell.** Open a folder; tree with drag and drop, rename, system trash; tabs; Write / Split / Read for pages and
  Visual / Split / Code for the other types; command palette (`Mod+Shift+P`), Go to note (`Mod+P`), search in all notes
  (`Mod+Shift+F`); undo and redo per tab, undo of file actions, back and forward; autosave and reload when the file
  changes on disk; export PDF, HTML and Word; version history (`.folio/history/` plus read-only git log); templates,
  template gallery and community templates; link health; English and Italian interface (i18next); Settings.
- **Pages** ([PAGES-PLAN.md](PAGES-PLAN.md); its *Progress* section is current, its feature-inventory marks are not): lossless page codec, `/` and `@` menus, `[[` links and embeds, block handles,
  callouts, toggles, columns, maths, footnotes, tables, properties and tags, templates, comments and suggestions
  (CriticMarkup), paste and import from Word, Google Docs and Notion, backlinks and unlinked mentions, find and replace,
  attachments in `.asset/`, ribbon (compact and full).
- **Slides** ([SLIDES-PLAN.md](SLIDES-PLAN.md)): free placement, arrange, text on the slide, themes and masters, templates,
  SmartArt and Design ideas, transitions (Marp names too), animations and Morph, incremental lists (Marp `*` and `1)` lists, built in the show and in PowerPoint), rulers and guides (view state, objects snap to them), Place a text block as a free box, per-word colour and size, WordArt effects and text columns (all exported to PowerPoint), links and Zoom, presenter view with audience window,
  pen and laser, narration, audience Q&A, PowerPoint in and out with native motion, handouts and PDF, PNG per slide, animated GIF, and MP4/WebM video (WebCodecs in a hidden window, no ffmpeg; MP4 only where the computer has an H.264 encoder).
- **Boards**: draw.io-style canvas on board-md; general, flowchart, UML, ER and architecture shapes; UML connectors;
  auto-layout (dagre); PNG and SVG export. On `feat/board-mvp` (1.8): meaning in the block and layout in a `board-view` comment (old inline boards still work; *Separate layout* converts), a writer that changes only the lines an edit touches, exact undo, locks, find, notes, merges with changes on disk, Mermaid import and export, SVG and PNG that carry the board, and MCP batches (`apply_board_ops`, `create_flow`, `describe_board`, issues). See [ADR 0014](adr/0014-board-meaning-and-layout.md).
- **Sheets (light)**: grid over Markdown tables, ~390 functions (hot-formula-parser), formats, fill, copy and paste with
  Excel, several sheets, Kanban view, charts, `.xlsx` and CSV export.
- **Charts** (one spec for pages, slides and sheets, [format](FORMATS.md#charts)): column, bar, line, area, pie, donut,
  combo (bars and lines, optional secondary axis) and scatter; axis titles and value labels; type and labels from the
  page chart bar, every option in the sheet chart panel; native PowerPoint charts on export
  ([#17](https://github.com/gabrielevaudano98/folio/issues/17)). Sheet `.xlsx` export carries the data, not the charts.
- **AI**: MCP server on `127.0.0.1:47321` with token and Host/Origin checks, stdio bridge inside the app binary, one-click
  setup for Claude Desktop, Cursor, VS Code, Windsurf, LM Studio and a command for Claude Code; 84 tools
  ([reference](reference/mcp-tools.md)); every AI write is highlighted with Undo and kept in version history; the Review
  sheet accepts, rejects or edits each change ([#18](https://github.com/gabrielevaudano98/folio/issues/18)), never settles a
  change the note no longer shows, and keeps the reviewed text as its own version.
- **Meeting recorder** ([explanation](explanation/meeting-recorder.md)): optional download, local Whisper transcription,
  notes checked against the transcript, one-click start, offer to record when a call starts.
- **Safety**: workspace boundary, atomic writes, sandboxed window with strict CSP, web images only when asked, pinned
  downloads, Electron fuses ([security](explanation/security.md), [data safety](explanation/data-safety.md)).

## In flight

Work that exists in code but is not on `main`. Nothing here ships until it is merged.


### Pages: the Notion gap

The plan lives in the Folio project notes (`NOTION-GAP-PLAN.md`, `NOTION-EXECUTION-PLAN.md`). The stack is **merged**:
[#69](https://github.com/gabrielevaudano98/folio/pull/69) (chips, date popover, callouts, page icon, compact `/` menu),
[#77](https://github.com/gabrielevaudano98/folio/pull/77) (data fixes, Duplicate, Move to…, Copy link, Lock page, code
Copy/Wrap, expand/collapse all) and [#79](https://github.com/gabrielevaudano98/folio/pull/79) (search window on `Mod+P`,
dates with time, end date and reminders, per-page appearance) reached `main` on 28 Nov 2026. Quick wins on top: `+name`
to link or create a page, Reopen closed tab (`Mod+Shift+T`), a light/dark command, weekday names that always look forward.
The "not done" list of #79 is tracked in [#86](https://github.com/gabrielevaudano98/folio/issues/86); every item is done on
`fix/86-notion-followups` (not merged yet): the page lock is enforced for MCP writes (only the arguments that name a file
are checked), toggle titles keep colour, comments and suggestions, Word export marks resolved threads as resolved, search
has Created sort and Date / Created by filters and shares one recents store with the sidebar's Recent, `Mod+P` opens once,
reminders missed while Folio was closed are announced at the next start, front matter dates take a `<name>-remind:`
line, a notification click brings Folio forward on the note, the cover has Change / Remove in Read and Split, the icon
sits on the cover's edge, and Settings has page defaults (font, small text, full width). The reminder scan stayed on
the main thread: measured on 19,000 notes its longest stall is 34–51 ms (p99 9 ms) after it stopped stat-ing files.

Wave 2 batch 2 ([#117](https://github.com/gabrielevaudano98/folio/pull/117), merged 28 Nov): Turn into page
(block menu), files dropped on a page copied into `.asset/`, Page info (menu and command, Details panel with backlinks),
Favorites and Recent in the sidebar.

Wave 3, part B ([#133](https://github.com/gabrielevaudano98/folio/pull/133), merged 29 Nov): the rest of [#85](https://github.com/gabrielevaudano98/folio/issues/85)
(image Alt text / Replace / Open / Download, page header with clickable breadcrumb and favourite star, page icons in the
tree, Turn into pages one per block, audio and video players for dropped media, footnotes carried by Turn into page) and
most of [#87](https://github.com/gabrielevaudano98/folio/issues/87): bulk sidebar actions (move, trash, icon), week
start, backlinks at the top of the page (expanded, count or off), Tab and drag-to-nest for any block, `[]` to-do rule,
right to left per block (`{dir=rtl}`), up to eight columns, Shift-click peek of a linked page, settings search, synced
block from a selection, bookmark title and description read on request. Wave 3, part C ([#134](https://github.com/gabrielevaudano98/folio/pull/134), merged 29 Nov): importers in ••• → Import (WorkFlowy and other outliners .opml, Evernote .enex, Notion Markdown zip with
sub-pages and pictures, Dropbox Paper and Quip as .md, .docx or .html) and Export folder as Markdown (sub-pages, .asset files,
an index.md, [[links]] made relative). Wave 3, part D ([#139](https://github.com/gabrielevaudano98/folio/pull/139), merged 29 Nov): Comment on page
(a thread alone on its line under the title), who suggested a change and when (a `[suggested]` tag Suggesting mode writes,
shown on the card, removed with the change), Open comments in this folder (every unresolved thread, click to open), and
Keep running for reminders (tray icon; optional Start at sign-in without a window; nothing fires after Folio quits).
Wave 3, part E ([#142](https://github.com/gabrielevaudano98/folio/pull/142), merged 29 Nov): sub-pages. Turn into page puts the new page in the folder
named after the source page (`Plan.md` -> `Plan/Name.md`, linked `[[Plan/Name]]`), and the sidebar shows a page and the folder
of the same name as one row with its sub-pages under it (New sub-page in its menu). Wave 3, part F (branch `feat/notion-wave3-f`, open pull request): image alignment, the last
#85 item: Align left, centre or right in a picture's options, written after the width in the alt text (`![Alt|400|center](…)`).

### Sheets: Folio Sheets on Univer (merged for 1.8)

[Univer](https://github.com/dream-num/univer) replaces the light sheet grid ([ADR 0012](adr/0012-sheets-on-univer-with-a-data-engine.md)):
Excel-grade grid, 400+ functions in a Web Worker, pivots, charts (ECharts), queries (FQL on Arquero, optional DuckDB),
scripts (QuickJS), Python (optional Pyodide), what-if analysis, protection and encryption, `.xlsx`/`.xlsm` round trip,
a separate *data engine* process and new MCP tools. Design and status: [sheets/README.md](sheets/README.md). Big
workbooks (50k rows, 100k formulas): recalculation after an edit under 1 s, formula values on screen in about 2 s.
Licences of the new packages are all permissive (NOTICE); startup time, startup JavaScript and memory at rest measured
equal to `main` before the merge. Still open: live sync and presence (contracts only), visual baselines for the 93 px
ribbon on macOS and Windows, streaming `.xlsx` export above ~200k rows, an `.xlsm` with VBA checked in Excel.

### Dependency updates

Dependabot pull requests [#71](https://github.com/gabrielevaudano98/folio/pull/71) (editor group, 19 packages),
[#72](https://github.com/gabrielevaudano98/folio/pull/72) (lucide-static), [#73](https://github.com/gabrielevaudano98/folio/pull/73)
(pixelmatch 5 → 8, a major version used by the visual tests), [#74](https://github.com/gabrielevaudano98/folio/pull/74)
(pptxtojson), [#75](https://github.com/gabrielevaudano98/folio/pull/75) (dompurify, the sanitiser: merge soon).
Dependabot allows at most 5 open npm pull requests, so **it cannot open another one, a security update included, until
one of these is merged or closed**.

### Old branches

About 30 remote branches belong to merged pull requests (`release-*`, `fix-*`, `security/*`, `slides-p10-p15`, `pages`,
`pages-studio`, `meeting-recorder`…). They can be deleted; keep the three `pages-ui-notion-pass` /
`notion-gap-wave*` branches and open Dependabot branches ([#91](https://github.com/gabrielevaudano98/folio/issues/91)).

## Known bugs on main

| Bug | Impact | Where the fix is | Issue |
|---|---|---|---|
| Fixed with #18: the page editor wrote LF around a block it rewrote in a CRLF page (mixed line endings after typing, or after an undo) | Unrelated bytes change (invariant 1) | `page-core.js` save uses the page's line ending; test in `formats.test.mjs` | [#18](https://github.com/gabrielevaudano98/folio/issues/18) |
| Startup and opening a long page go over the 100 ms budget | Responsiveness | — | [#90](https://github.com/gabrielevaudano98/folio/issues/90) |
| Slides MP4 export failed at random on Electron 45.6.1: root cause: the first snapshot of the offscreen window. Defences: the MP4/WebM probe uses the real bitrate, a window snapshot that comes back empty is retried (`captureStage`), a short bitmap is an error, and the UI test now asserts the success toast and prints the real error toast | A failing export now says why instead of a silent toast | `video-export.js`, `video-render.js`; a thrown `UnknownVizError` from `capturePage` is retried and a white-cover warm-up avoids black first frames (found with #407); Electron is pinned at 45.7.0 | [#366](https://github.com/gabrielevaudano98/folio/issues/366) |

## Not started

Each is an open issue with its milestone. The ones that matter most for a first public release are in bold.

- Signed and notarised builds for macOS ([#3](https://github.com/gabrielevaudano98/folio/issues/3)) and Windows
  ([#4](https://github.com/gabrielevaudano98/folio/issues/4)): **not possible for now, there are no certificates**; kept open only for the day they exist.
- Auto-update ([#2](https://github.com/gabrielevaudano98/folio/issues/2)) is built, see [updates](explanation/updates.md); it needs a manual check on Windows after the first release that carries `latest.yml`.
- Accessibility of the board canvas and the spreadsheet ([#6](https://github.com/gabrielevaudano98/folio/issues/6)): audited against WCAG 2.2 AA
  and fixed (keyboard creation, selection, resizing and connection of shapes, names for shapes and lines, focus kept in
  the format panel, no keyboard trap on the board or the slide canvas; Univer's controls mended: no positive tabindex,
  named buttons); results in [accessibility](explanation/accessibility.md). Cells of the canvas grid are still not exposed
  to screen readers.
  Left for a person: trying it with NVDA, JAWS and VoiceOver.
- Meeting recorder on macOS (system sound capture) ([#89](https://github.com/gabrielevaudano98/folio/issues/89)).

Sheet issues [#7](https://github.com/gabrielevaudano98/folio/issues/7), [#14](https://github.com/gabrielevaudano98/folio/issues/14),
[#15](https://github.com/gabrielevaudano98/folio/issues/15) and [#16](https://github.com/gabrielevaudano98/folio/issues/16)
are closed by the Univer merge.

## Waiting on a person

Things an agent cannot do from a cloud machine.

| What | Who | Why it blocks | Issue |
|---|---|---|---|
| Run background removal on real pictures (download, transparent PNG in `.asset/`, original untouched, packaged Windows and macOS builds) | Maintainer | No agent has run the real U2-Netp and onnxruntime-web path; CI uses fakes | [#95](https://github.com/gabrielevaudano98/folio/issues/95) |
| Record a real one-hour Teams call on Windows with headphones and read `worker_peak_mb`, `app_peak_mb`, `transcription_speed` from the note | Maintainer | The recorder's go/no-go gates and the Whisper vs Parakeet choice | [#88](https://github.com/gabrielevaudano98/folio/issues/88) |
| Turn on *Offer to record when a call starts* and join a call | Maintainer | Call detection is tested only with sample data | [#88](https://github.com/gabrielevaudano98/folio/issues/88) |
| Buy or set up signing (Apple Developer ID, a Windows route such as Azure Trusted Signing) and add the secrets | Maintainer | Unsigned builds warn on first open | [#3](https://github.com/gabrielevaudano98/folio/issues/3), [#4](https://github.com/gabrielevaudano98/folio/issues/4) |
| Sign in with a real ChatGPT Plus or Pro plan in Settings → AI, send a chat message, let the token renew, sign out | Maintainer | The sign-in, the token renewal and the Responses API route were written from OpenAI's documentation and tested with fakes only (1.7.1 test: signing in worked but the model could not be chosen; fixed, the picker is now a select with known ids plus Other and shows OpenAI's error if the list fails); the feature is a preview on OpenAI's side | [#105](https://github.com/gabrielevaudano98/folio/issues/105) |
| Pin more local models: read each file's SHA-256, size and revision from Hugging Face's file records (`huggingface.co` is not reachable from the agent environment) | Maintainer | The catalogue never offers an unpinned model, so no model can be added without those hashes | [#105](https://github.com/gabrielevaudano98/folio/issues/105) |
| Open an `.xlsm` with VBA through Folio Sheets and back in Excel | Maintainer | Last unchecked Excel round trip | [#84](https://github.com/gabrielevaudano98/folio/issues/84) |

## How to pick up work

1. Read [`AGENTS.md`](../AGENTS.md) (invariants, map, commands), then this page, then the issue you are taking.
2. `npm ci && npm run build && npm test` (on Linux `xvfb-run -a npm test`). Everything must be green before you start.
3. Find your way in the code with the [source map](reference/source-map.md) and [how the editors work](explanation/editors.md).
4. Work on a branch from `main`. If you continue an in-flight branch, read its pull request description and, for Sheets,
   `docs/HANDOFF.md` on that branch.
5. A change to a file format updates [FORMATS.md](FORMATS.md) and adds a round-trip test in `test/formats.test.mjs`.
   A change to MCP tools, IPC or the component catalog is followed by `node scripts/docs-reference.mjs`. A new file in
   `src/` gets a line in the source map. New interface text goes through [i18n](how-to/add-ui-text.md).
6. Open a pull request against `main` (a PR on another base gets no CI); CI runs the tests, cubic and CodeAnt review it,
   and the maintainer merges. `main` has no branch protection: do not push to it directly.
   A merge that changes the version in `package.json` publishes a release ([how-to](how-to/release.md)).
7. Update this page and close or comment on the issue.
