# Project memory

Decisions and current state that are not obvious from the code. Short on purpose: it is for any agent or person picking
Folio up. Detail lives in [STATUS.md](STATUS.md), [ROADMAP.md](ROADMAP.md) and the [ADRs](adr/).
**Agents: update this file in the same PR whenever a decision or the status changes** (rule in [AGENTS.md](../AGENTS.md)).
No secrets, tokens, emails or personal data here.

*Hand-written parts last reviewed: 13 December 2026.*

## What Folio is
Electron desktop app (Windows, macOS, Linux build in CI) for Markdown documents: pages, slides, boards and sheets, all
plain `.md` files that AI assistants edit through MCP. Maintainer: Gabriele Vaudano (writes Italian; code, docs and PRs
are in English).

## Priorities
Robustness, stability and speed, in that order of concern. Lossless round-trip and data safety win over new features.
Folio Sheets targets: recalculation under 1 s, opening a big workbook under 4 s, incremental recalculation.

## Decisions
- **No code signing for now.** There are no certificates. Signing and notarisation (#3 macOS, #4 Windows) move to milestone 2.0, a few weeks out. Builds are unsigned.
- **Release rule.** When a batch of tasks is merged to `main`, even if follow-ups remain, bump the version and publish a GitHub release (see [release how-to](how-to/release.md)). Auto-update reads GitHub releases.
- **Milestone 1.8 keeps everything except signing.** Later milestones are defined by the maintainer.
- **Exports and the workspace boundary** (maintainer, 2026-12-06): exports may write outside the open folder only to the path picked in the OS save dialog, with that export's file type (AGENTS.md invariant 2).
- **Merging is delegated.** Agents may merge their own green PRs and cut releases without asking, unless a step needs a person.
- **Budget.** Avoid heavy token use. At most about two parallel jobs; rely on CI instead of local full test suites.
- **Review bots.** CodeRabbit, cubic and CodeAnt review every PR. Address their findings before merging.
- **Board upgrade** is planned as epic #107 with phases MVP #108, V1 #109, V2 #110 (see ADR 0015 for ELK). Maintainer decision (2026-12-05): every missing #109/#110 item ships in 1.8, nothing deferred. They go in as lean, independent PRs, one at a time. Heavy dependencies use the consent-download pattern. Tabular imports (CSV/TSV, SQL DDL) are merged by id through `mergeOpsFromMermaid`, so a re-import never duplicates; a CSV column the file owns, left empty, clears that data key, while data the file does not name stays. The board minimap shows only while part of the board is off screen, is a per-viewer choice kept in localStorage, and is hidden from assistive technology because the canvas keys already move the view. Guides are file data (one `guides x … y …` view line, merged per coordinate); connector bend points are edited on the canvas (no format change: still `via x,y …`): dragging the selected line adds one, a dragged point snaps to a guide else the grid, and each bend is a focusable button (Shift+B enters, arrows nudge, Delete removes); rulers are a per-viewer choice. ELK is the `elk` layout engine: elkjs pinned exactly at 0.12.2 (GPL-3.0-or-later option, ADR 0015 superseding D3 of 0014), imported from `elkjs/lib/elk.bundled.js` because Mermaid already ships that file in a lazy renderer chunk (no extra renderer size; the node bundles carry their own copy, about 1.6 MB each). It loads on first use (`loadEngine`, `loadEnginesFor` before `applyOps` in the MCP write path) and then runs synchronously through elkjs's in-process worker dispatcher, so ops stay synchronous; until loaded the op is refused. Mind maps are no new format: a `mindmap` layout engine plus an outline import/export (`parseOutline`/`boardToOutline` in board-data.js; ids from labels, or the Mermaid id before a wrapper; merged by id, `treeParent` like CSV but left out for roots; only plain `->` arrows are exported as the tree); a flat list or prose is never detected as an outline. The legend is derived (`boardLegend` in board-legend.js), never stored: no format change; showing it is a per-viewer localStorage choice like the minimap and rulers. BPMN is kinds only (task, event-start/-intermediate/-end, gateway, gateway-parallel, gateway-inclusive) plus existing operators and shapes for flows, pools and data; no new syntax. Sequence fragments (loop, alt/else, opt, par/and, break, critical/option), activate/deactivate and autonumber are plain lines in the board block (`board-sequence.js`; the model keeps them as `directives` anchored to the connector they follow); structure is derived in message numbers, edited by the `sequence` op, and imported/exported with Mermaid; a board with any activate/deactivate line draws only those bars. The highlighter is a pen stroke styled `{stroke: #9a9a9a; width: 14; opacity: 0.45}` (no format change) and the eraser removes whole unlocked pen strokes in one `erase` op; both are canvas tools beside Pen, Esc stops them. Custom shapes are kind `custom` plus the data `svg` (an SVG in the folder, same path rule as images, `customSvgSrc`/`IMAGE_SRC_RE` in board-core.js); no new syntax. The canvas library's "Custom shape from SVG" button saves the picked file as an asset and adds the shape through one `add` op (`placeCustomShape`, sharing `savePicture` with images); `savePicture` saves against the note captured before its awaits (`saveAssetFor`); `IMAGE_SRC_RE` rejects leading blank/control chars and any `..` (also `%2e`, newline-split); an export with an images map draws an unloaded custom shape as the dashed `.b-image-wait` frame; remaining: save selection as snippet. Pages (1.8 tail item 3, first slice): `## Page: Name` sections after the first page, each its own board block/view/notes, split and joined byte for byte by `board-pages.js`; the canvas shows tabs and *Add page*, the active page is the board (undo history restarts per page). Rename and delete (arrange menu, further pages only; `renamePage`/`removePage`, the dialog result is applied only if the tab and the file are unchanged after it). MCP get_board/render_board/export_board/apply_board_ops take an optional `page` (`pageSlice` in board-pages.js, the one helper; revision is of the whole file; a newer first page makes all pages read-only); `folio check`/`check_board_consistency` use `boardTargets` (ids and page names over all pages, lint with line offsets); `[[Board#Page name]]` links and `![[…]]` embeds name a page (`pageForPart`; shape ids win). Not yet: the canvas jumping to a linked page; other MCP tools beyond page 1. Layers are no new syntax for membership: a shape's `layer` data key names its layer, and the existing view line `layer name hidden locked` sets its state (`board-layers.js`: `isLocked`, `withoutHiddenLayers`, applied in the canvas render and `renderBoardSvg`, so a hidden layer is not drawn or exported); the `layer` op writes only that line (`remove` also clears the key on its shapes; undo and merge per name, a clash with the file is reported); a layer belongs to its page. Left of the tail item: the canvas jumping to a linked page of another board (not done). Conditional rules are view lines `when KEY OP VALUE {style}` (KEY a data key or `connections`; shapes only; a missing key never matches; applied in file order with the tag rules, under a shape's own style), read by `effectiveStyle` through the one `whenMatches` in board-render.js, written by hand or by an assistant as text (no op, no canvas editor yet). Dot votes (1.8 tail item 6, first slice) are the data key `votes` (whole number 1 to 9999; `votesOf`/`rankByVotes`/`MAX_VOTES` in board-doc.js, one `votesBadge` in board-render.js, styled in the export CSS too): written by `set_data` (the ops `attrs` refuses anything else) and the inspector's Votes field, read as `ranking` by `get_board`; no new op. The canvas *Ranking* button (`drawRanking` in board.js, a localStorage choice like the legend, derived and never written) lists `rankByVotes` of the shown model (view and hidden layers applied); a row selects the shape. Hand-drawn style (item 6 slice): render only, a per-viewer *Sketch* button and `renderBoardSvg` option `sketch` (one fixed-seed turbulence filter, `SKETCH_FILTER`/`SKETCH_CSS`; no format change; MCP render_board does not take it yet). Presentation (item 7, first slice): `board-present.js` `boardSteps` (frames of the shown board: numeric `step` data first, then reading order; hidden/collapsed/view-hidden skipped) and the canvas *Present* bar (arrows/Space/Esc; fits each frame; per-viewer, nothing written, no format change); `viewShowing` also pans the ranking panel to an off-screen row. MCP checkpoint (1.8 tail item 7, first slice): `checkpoint`/`restore_checkpoint` in `mcp-tools.js` are named versions of the existing version history (a board only; a reused name moves; restore is a normal write, so the text before is a version; chat policy asks like `restore_version`); no new store or format. MCP profiles (item 7, second slice): `PROFILES`/`profileFilter` in `mcp-tools.js` (`full`, `read-only`, `diagram-author`), chosen by `?profile=` on the HTTP URL or `--profile`/`FOLIO_MCP_PROFILE` on the stdio bridge; they only narrow `buildServer`'s list (never widen the write setting); no Settings row yet. Left of item 7: presenter notes/timer/laser, reveal by step, per-step PDF, hidden frames. ER crow's-foot ends are six more connector end names (one, onlyOne, zeroOne, many, oneMany, zeroMany) in the one `MARKERS` list in board-core.js that ops validation and the end menu share; Mermaid ER cardinalities and draw.io `ER*` arrows map to them; no new syntax. BPMN 2.0 XML (`board-bpmn.js`) is the first of the interchange tail (#110): `bpmn` in `import_diagram`/`export_board`, detected by its `definitions` element; redacted export (`board-redact.js` `redactModel`, `export_board` `redact`: labels/data/notes; ids kept; svg without source; hidden-layer shapes dropped first through `withoutHiddenLayers`, so no writer sees them; no format change); PowerPoint from frames (`board-pptx.js` `framesToPptx`, canvas Export menu only, no MCP tool: it is a binary export from the window; one slide per `boardSteps` frame of the shown board (named view and hidden layers applied through `shownModel`, a clone taken before the awaits), each the frame's region drawn by `renderBoardSvg` `region` to a PNG, native shapes not rebuilt; board and title captured before the awaits; no format change); vsdx; spec and conformance corpus (`docs/board-spec.md` links FORMATS.md instead of repeating it; `test/board-corpus/` fixtures plus `test/fixture/System.board.md`, runner `test/board-corpus.test.mjs` asserts whole-file, per-page and CRLF byte-identical round-trips, read-only refusal and counts; add a fixture for each new syntax element); MCP prompts (`PROMPTS` in `mcp-tools.js`, one table that `buildServer` and the generated reference share): `diagram_repo` (read a repo with the assistant's own file tools, build one `apply_board_ops` batch, then check) and `check_board_picture` (the vision self-check checklist: `render_board` svg or text, `get_board_issues`); a prompt is offered only when the tool it names is (write permission and profile apply); no new tool, no format change; board follow-ups (#363, no format change; the draw.io head reset and the bend-point hit test are in #402): a fragment's `depth` (op field, from Mermaid import) keeps an empty fragment written inside its parent's last slot nested; fragment and branch labels keep their wrapping quotes through Mermaid, titles and descriptions keep backslashes; `penPaths` is the one pen-path reader (Excalidraw export too) and takes `100.` and `.5.5`; the eraser reach uses the drawn width and counts the release point; add handles are drawn above bend hit squares; Layout V1 (PR for #109): the layout op gains `scope: container` (lays out one container's children inside it), `dirs` (per-container direction, ELK only), engines `org` and `route` (routing only: drops bend points, moves nothing), and ops `pin` and `unpin`; `add`/`move` take `below|above|left_of|right_of` + `gap` and write plain view lines. Spike result (test/board-layout.test.mjs): ELK's interactive layering keeps the order and layers the hints give but NOT their coordinates, so pinned shapes are held by Folio (autoLayout never writes a placed shape; with `scope: auto` and ELK the free shapes are laid out among the pinned ones, shifted by the median offset of the pinned, and `clearOf` pushes them off any shape that stays). The canvas Layout menu shows a layout first (`previewOps`: ops run on a copy, Apply/Cancel, any other change cancels it); `layout_board` takes `preview`, `scope`, `container`, `dirs`, `pin`, `unpin` and, in preview, returns `moves` (applied calls do not). ELK still loads lazily in-process (no separate worker file); not done: ELK in a worker. Remaining in order: icon packs, Terraform, architecture rules and the rest. Keyboard guides (item d): rulers are buttons (Enter/Space adds a guide mid-view and focuses it), a guide is a focusable slider (arrows along its axis, Shift 50, Alt 1, Delete, Escape), and *Arrange > Guides* edits the set as text; all go through the one `guides` op, with `guidesText`/`parseGuidesText`/`moveGuide` in board-guides.js; no format change.
- **Chat mode** (BYOK AI chat bound to a folder) is merged (#114, #125). Phase 2 (#104, PR #331): `FOLIO.md` instructions and `FOLIO-memory.md` are ordinary notes, `@` mentions, prompt caching, a token meter (cost only from a price the person enters, never a built-in price list), retry/edit/skip, and per-turn undo kept in `.folio/chat/undo/`. Phase 3 (#105, PR #334): terms were read for each provider (below); never reuse another vendor's OAuth tokens or reverse-engineered sessions.
- **Chat subscriptions (#105, 2026-12-05; the maintainer asked for primary terms to be read and only allowed routes built):** only OpenAI's "Sign in with ChatGPT" for open-source apps is implemented (ChatGPT Plus/Pro, preview, fakes only; doubt: Folio is not on OpenAI's named list of supported tools). Anthropic (Commercial Terms needed to run Claude Code, unclear for Folio), Google (forbidden), Mistral (not offered) and xAI (unclear) stay API-key only. Terms and sources are in `docs/explanation/chat-mode.md`. New local models need a person to read hashes from Hugging Face (blocked for agents); never add an unpinned model.
- **Chat phase 4 (#106, 2026-12-05):** `propose_plan` is a chat-only tool that is not a file change: the agent asks for the person's ticked steps (answer = list of step numbers) and the result names the approved and skipped steps, so a declined or empty plan does nothing. Tasks, milestones and status stay ordinary `.board.md` / `.md` files (prompt guidance only; no hidden store). The in-app Work-mode helper was built as AI Writer (below).
- **AI Writer (#106, 2026-12-12, maintainer-approved design):** the Work-mode helper is named *AI Writer* (Italian: *Scrivi con l’AI*). One piece of text (selection, else paragraph), 9 actions, `Mod+J`, palette, bubble button, `/ai` on an empty line; Write and code views. Sends only the text, title and about 2,000 characters around it, quoted as data, to the Chat-mode provider with no tools (`chat/writer.js`, `ai:assist`). Preview with the change marked; nothing written until Accept; Accept is one editor undo step saved through `ai:assist-accept` (history `before-ai`/`ai` by AI Writer, AI banner). Refused with no model call when editing is off, the page is locked (Explain still works), Chat is not set up, or a local model is picked while a meeting records. Fakes only; no real provider verified.
- **Chat per-change review (#106, 2026-12-10):** *Review changes* on a step's row gives Accept and Reject per change (hunk), reusing `ai-hunks.js` and the turn-undo record. Accept moves a review baseline; Undo this step still goes back to before the step and Retry stays blocked. Reject writes through `write_note`, only if the note still holds the reviewed text. Notes that are too big to diff quickly, or created, deleted, moved or edited since, stay with Undo this step. Details (pending mark, pinning, limits) are in `docs/explanation/chat-mode.md`.
- **1.8 previews and version notes (2026-12-13, maintainer decision):** background removal (#95) and the ChatGPT plan sign-in (#105) ship in 1.8 as previews (tested with fakes only); `docs/release-notes/v<version>.md`, when present, is added to the release notes by `release.yml`. The board epics #109 and #110 stay in 1.8 (maintainer decision). The Work-mode helper (#106) waits for the maintainer's answer to the design proposal.
- **Release survives a missing macOS runner (2026-12-11, maintainer decision):** GitHub sometimes cancels the macOS job after about 15 minutes in the queue (no runner free), which used to stop the whole release. `release.yml` now builds each OS through `package.yml`, publishes with Windows and Linux, and adds the macOS files in `publish-mac`; `release-retry.yml` re-runs a cancelled macOS build twice at most. `ci.yml` packaging is unchanged.
- **Ask AI on the chat agent (#20, #106, 2026-12-10):** when a chat provider is set up (`chat-route.js`), Ask AI on a selection sends the instruction and the quoted selection (as data, with the note named by an `@` mention) to the chat agent through `chat:ask`, in the current conversation or a new one (a switch in the dialog), and the edit arrives as a normal chat edit (per-change review, Undo this step). It opens Chat mode in the side-panel layout so the note stays beside it, saves the open note first, and is refused up front when "Let AI edit notes" is off or the note is locked. With no provider set up it keeps queueing for an outside assistant (`ai:ask`) and the toast offers *Set up chat*. The queue's IPC handler had lost its argument (`(_e, r)` behind a wrapper that strips the event) and is fixed.
- **Background removal in slides** (#95, PR #318) is on `main`: U2-Netp and onnxruntime-web download only after the person confirms, through the shared installer, and run in a utilityProcess. Agents have only tested it with fakes: the issue stays open until a person checks the real model (see STATUS, Waiting on a person).
- **Slides: screen recording, screenshots and 3D models** (#94). `::: model` is a new object kind (`src`, `poster`, `orbit=az,el,dist`, `autorotate`); the viewer is three.js (MIT, GLTFLoader and OrbitControls) in its own lazy chunk (`slides-model.js`, the only importer of three), not `<model-viewer>`; only a `.glb` or a self-contained `.gltf` is accepted (`gltf-check.js`), checked in the window on bytes (the main process only checks type, size and path), the loader refuses non-`data:`/`blob:` addresses, and the CSP `connect-src` gained `blob:` and `data:` for that. The poster PNG (drawn on insert and when *Use this view* is chosen) is what every export, thumbnail and no-WebGL case shows (a model without `poster` shows a neutral box with its file name instead), so exports never need the viewer. The video export (#97) draws the same poster (it uses the page the PNG export draws); a screen recording is a media object, so the video export removes it like any other video or audio player, and its poster is not drawn either. Screen capture is granted by a **scoped one-shot grant**, and **the screen capture picker is owned by main; the app renderer cannot list sources or grab stills**: main opens the picker as its own modal window (`capture-picker.js`, own preload, strict CSP), sends the sources to that window only, records the choice and either saves the screenshot itself or arms one display-media request for the chosen source for 15 s; the app page only asks to open the picker (`capture:pick`) and receives the result, anything else is refused as before; the meeting recorder's loopback path is untouched. Recordings are WebM from MediaRecorder (no duration header; PowerPoint may not play WebM, the poster stands in). Tests fake the screens (`FOLIO_FAKE_CAPTURE`) and use software WebGL (`FOLIO_SOFT_GL`).
- **Slides video export** (#97): MP4/WebM by WebCodecs plus the mediabunny muxer (MPL-2.0) in a hidden render window (its own process), frames drawn on a paused animation clock; no ffmpeg, no download. MP4 is offered only where an H.264 encoder exists (Opus-in-MP4 when there is no AAC). Embedded audio/video clips are not part of the video; narration is. #366 (random MP4 failures on Electron 45.6.1, cause not reproduced): hardening in STATUS.md; take 45.6.1 only after the UI test is green repeatedly. Electron 45.6.1 and later (#366): the first snapshot of the offscreen render window can throw `UnknownVizError` or come back black, so `captureStage` also retries a throw (with `invalidate()`) and the page takes snapshots of a white cover until one shows it before frame 0; pinned at 45.7.0.
- **Board follow-ups (#363, 2026-12-12):** the draw.io import now gives every non-ER, non-diamond connector explicit `start`/`end` heads, so a re-import replaces a custom end changed in draw.io (merge compares them with the file's resolved heads; no format change). A guide's hit band lies over the canvas, so `pressTarget` in board.js hands a press (and double-click) to the bend point or its 24 px hit square under it; a bend snapped to a guide was otherwise ungrabbable.
- **Board architecture rules (#109, 2026-12-13):** `forbid #tag -> #tag` / `forbid layer a -> layer b` view lines; a connector against one is an `architecture-rule` error (`folio check`, `get_board_issues`; not shown on the canvas). No op, no canvas editor, not drawn; a shape's own tags and layer. Terraform state (.tfstate JSON) import is in (`board-terraform.js`). Icon packs are in (2026-12-13: `board-icons.js`, packs are data; kind `icon` or data `icon`; `list_shape_kinds` returns `icons`). Autoshape (2026-12-13): the `autoshape` op (`board-autoshape.js` `fitShape`: stroke resampled, mean distance to each candidate outline under 12% of the diagonal, closed only) replaces a pen stroke by an ordinary shape; canvas *Autoshape* button on the selection; no format change. History replay (2026-12-13): the existing version-history panel, opened on a board, draws each stored revision (own versions, checkpoints, git commits) as a read-only picture of its first page (`board-replay.js` `revisionSvg`, hidden layers dropped by `renderBoardSvg`; falls back to the source when the text is no board) with prev/next and a slider (`stepId`); restore is the panel's normal undoable restore; no store or format change; known gap: pictures and custom SVG shapes keep their relative path, so they do not load in the panel (needs an async data-URL step). libavoid: no dependency (LGPL/WASM); `edgePath`/`routeAround` in board-core.js already route connectors around shapes, so the item is treated as satisfied (no measurable gap found; parallel-edge nudging not done). Remaining 1.8 board tail: HCL, VS Code plugin (needs a tooling decision: new package, not started).
- **Board picture paths are never decoded twice** (cubic on #378): `IMAGE_SRC_RE` rejects `%25` and `%5c`, and `fs:abs-url` builds the file URL with `pathToFileURL` (percent-encoded), so a literal `%2e` in a name cannot become `..`.
- **Folio Sheets** runs on Univer; the Excel-style ribbon and Univer UI land in 1.8 (PR #122).
- **Milestone 1.9 (meeting recorder, set by the maintainer):** floating controller while Folio is in the background (#157) and a live AI assistant on the transcript (#158). The assistant runs only when the person turns it on and an AI provider is ready (own API key, or a subscription once #105 allows it); never a local model during a recording (RAM budget). Nothing is sent to the provider until the person asks.
- **Live captions while presenting** (#96): captions use **Parakeet TDT 0.6B v3 int8**, meetings stay on Whisper (Whisper pads every segment to 30 s: 26 s of audio took 28 s on the maintainer's CPU). They reuse the meeting recorder's speech worker in a captions mode (microphone only, 2.5 s segments, two threads, short queue; no language is passed, Parakeet detects it); the model is a download row in Settings, Optional features, after the person's confirmation; one speech job at a time (a meeting and captions refuse each other), on-device, not saved, worker ended when captions go off or the show ends. Narration and captions share one microphone stream.
- **Settings** (#159): a full-window page, not a dialog: categories replace the sidebar, the search is an icon that opens on click, Mod+F or typing, Esc goes back to the notes. Categories (General, Appearance, Pages and writing, Dates and time, AI, Optional features, About), opened from the gear in the sidebar footer, `Mod+,`, the More menu or the palette (one command for each category except About). Every setting the person chooses is listed in `RESETTABLE` in `main.js` and gets a default there, so it shows under *Changed* and can be reset; a new setting must be added to both that list and `settings-view.js`. Optional features (meeting recorder, Sheets components) keep their own controls and are not part of Changed or Reset. Reset all never touches the token, folders, tabs, per-workspace state or the two AI permissions (access, editing), which are reset only row by row.
- **Build-tool security overrides** (2026-12-11): electron-builder 26 still declares old build dependencies with open advisories, so `overrides` in `package.json` force `tar` `^8.0.2` (app-builder-lib and node-gyp 12 declare tar 7), `@electron/asar` `^4.3.4` (asar 3 pulls glob 7; asar 4 is ESM-only and needs Node 22.12+, and its API used by app-builder-lib, `@electron/universal` 2 and electron-winstaller is unchanged) and `rimraf` `^6.1.4` under `temp` (electron-winstaller only calls `temp.track`/`mkdir`, whose `cleanupSync` uses `rimraf.sync`). Checked with a Linux `--dir` package and asar/temp smoke tests; `npm audit` reports 0. Drop all three once electron-builder 27 is stable (it ships tar 8 and asar 4).
- **Code scanning** (2026-12-12): CodeQL (`security-and-quality`) can be run locally with the CodeQL CLI bundle to reproduce GitHub's alerts. Table cells (sheets, slide tables from PowerPoint) escape only `|` as `\|`; this is lossless because the reader takes `\|` left to right, so a `\` stays a `\`. Do not add backslash escaping (CodeQL `js/incomplete-sanitization` there is a false positive): the reader never unescapes `\\`, so every save would double backslashes. Slide comment parsing in `slides-core.js` reads Folio's own format and is not an HTML filter (rendering goes through DOMPurify). UI tests write values into JavaScript run in the window with `lit()` from `test/lit.mjs`, not bare `JSON.stringify`.

## Current focus
Generated by `scripts/memory-sync.mjs` (workflow `memory-sync.yml`) when a pull request is opened or merged and daily.
**Do not edit between the markers**; write decisions and notes outside them. Live list: [GitHub Issues](https://github.com/gabrielevaudano98/folio/issues).

<!-- auto:start -->
`main` is at 1.7.0.

**Open pull requests**

- #406 Board: line jumps, flow, label place, port points, Markdown labels, placeholders, tooltips (#109) (`feat/board-render-v1`)
- #404 Board: layout V1 - pinned anchors under ELK, preview, pin/unpin, relative placement, org chart, container layo (`feat/board-layout-v1`)
- #400 Board follow-ups from #348, #360, #364 and #367 (#363) (`fix/board-followups-363`)

**Open issues, milestone 1.8**

- #95 Slides: remove a picture's background
- #102 Major update: Chat mode (AI chat bound to a folder, BYOK)
- #105 Chat mode, phase 3: use an AI subscription where the provider allows it (needs a person)
- #107 Board view upgrade: one graph, code and canvas in sync, everything through MCP
- #109 Board upgrade V1: layout engines, classes and tags, comments and status, visual diff, walkthrough, more format
- #110 Board upgrade V2: draw.io and Excalidraw, optional renderers, C4 views, published spec, git merge driver

**Open issues, milestone 1.9**

- #163 Settings polish: visual theme and size choices, search highlights, clearer changed state, one row pattern
- #164 Settings 1/3: one source of truth (schema, validation, missing rows)
- #165 Settings 2/3: one place for everything (AI inside Settings, deep links, accessibility)
- #166 Settings: startup choice and export/import (safe, after the schema)
- #167 Settings: meeting recordings and cache where they are, size, delete to Trash
- #168 Settings: Copy debug info (allowlisted, previewed, never sent)
- #169 Settings fixes: language follows the system, one count, port errors, layout, safe confirms, Italian copy

**Open issues, milestone 1.11**

- #171 Epic: architecture foundations for Folio as an app platform (contracts, layers, modules)
- #172 Epic: data safety (1.11)
- #173 Epic: regression net before 1.11 refactors (coverage, contracts, flaky tests, upgrades)
- #174 Epic: performance and scale (1.11)
- #175 Epic: release and supply-chain security
- #183 Pages: external changes are never lost (expect on save, external versions, conflict bar)
- #184 AI Undo never erases later typing (inverse op, per-client baseline, safe dirty-tab draft)
- #185 History integrity: atomic index, per-file snapshot queue, kept corrupt index, object GC
- #186 A damaged settings.json must not reset page locks, MCP token or reminders (keystore model)
- #187 MCP stdio relay: a tool never runs twice (direct fallback only if the app refuses)
- #188 Pages: autosave must not recreate a file renamed or deleted outside Folio
- #189 Draft journal after failed writes: unsaved text survives a crash and is offered on restart
- #190 Encoding and names: BOM, CRLF in source editor, NFC/NFD names, case-only renames
- #191 Cloud folders: skip on-demand placeholders during scans, detect sync conflict copies
- #192 Meeting notes: split by markers, not English headings; surface work-file write errors
- #193 Backlinks scale linearly: name maps built once, one link pass, one shared resolution rule
- #194 Note cap: visible warning, link rewrite past 5,000 notes, tag index reads fewer pages
- #195 Large pages: profile per-keystroke cost, notice and source mode above the size limit
- #196 Nightly benchmarks with the FOLIO SHOT harness (notes, large pages, slides, boards)
- #197 CI: reliable headless coverage report (unbundled tests, c8, report only)
- #198 CI: in-app coverage (CDP precise coverage + monocart) for the Electron UI steps, per file
- #199 CI: nightly workflow for the existing fuzz, stress and performance tests, with artifacts
- #200 Contract snapshots: MCP schemas, IPC channels and CLI help fail CI on unintended change
- #201 Flaky tests: retry once with a visible list, quarantine registry, no wall-clock asserts
- #202 Round-trip property tests (fast-check) for pages, slides, boards: idempotent saves
- #203 Crash safety test: SIGKILL during save leaves old or new file, never half
- #204 Upgrade test: current build opens a 1.6 workspace and userData without data loss
- #205 Security tests: Windows path cases (drive, UNC, backslash) run on Windows and macOS CI
- #206 Chat policy: any tool not in the policy table asks, whatever write or annotations say
- #207 Sheets: consent to run hooks is stored on this computer, not in the file
- #208 Harden GitHub workflows: least permissions per job, trusted triggers, SHA-pinned actions
- #209 Releases cannot be altered: immutable releases, protected tags, smoke and update tests
- #210 Release provenance: SHA256SUMS, build attestation and CycloneDX SBOM in every release
- #211 Electron hardening: asar integrity fuse, stdio launcher review, written upgrade policy
- #212 XSS guard: lint rule on HTML sinks, hostile file-name and note corpus in UI tests
- #213 netguard: close the DNS rebinding gap and behave correctly behind a corporate proxy
- #216 Local diagnostics: crash handlers, rotating local log, and Copy diagnostics (no telemetry)
- #217 ADR 0015 extension model (Folio as app platform) and AGENTS.md invariants 8 to 10
- #218 Lint: import-direction rules via dependency-cruiser baseline, madge cycles, editorconfig
- #219 Split modules that mix DOM and logic (slides-core, refs, i18n, page-docx and more)
- #220 Create src/shared; fix reverse imports; update tests, build and docs maps
- #221 IPC contract: zod schema per channel in main, settings:set only schema keys
- #222 Settings after
- #223 Format versions for pages, slides, sheets; newer versions open read-only
- #224 Editor (surface) contract: docs/reference/surfaces.md, JSDoc typedef, conformance test
- #225 RPC: one helper src/main/rpc.js for the sheets engine and meeting worker
- #226 Split main.js into modules (settings, window, IPC, MCP, menu); main.js as composition root
- #227 Renderer: app context, store with actions and events, Disposable, error ownership
- #228 app.js: extract leaf sections (UI kit, assets, search, export), one PR per section
- #229 One command manifest in src/shared; palette, menu and shortcuts generated from it
- #230 One doc-type source (src/shared/doctypes.js) replaces 34 duplicated suffix regexes
- #231 Contribution registry in two halves (shared core, main, window); built-ins as builtin:
- #232 Pages: one block registry and view tree shared by Reading, Writing and Word export
- #233 applyDocOps: one document write path with base revision, actor and inverse op
- #234 Small correctness fixes: Marp theme warnings, board kinds from files, sheets extensions
- #235 Decision point after L46/L47: measure app.js, decide on splitting it in 1.12 (needs a person)
- #240 Gallery for slide, sheet and board templates, and 'Share to Community
- #247 Folder instructions: .folio/instructions.md with path-glob rules, editable in Settings
- #248 Prompt library: reusable AI prompts in palette and chat /, output as suggestions
- #249 Skills: SKILL.md loader (Agent Skills standard), restrict-only tools, first-use preview
- #305 src/shared (a): move the leaf modules
- #306 src/shared (b): move the board modules
- #307 src/shared (c): move the slides modules
- #308 src/shared (d): move refs, sheet-core, page-props, i18n and locales; fix reverse imports;
- #309 main.js split (a): extract settings, connections, menu and dev-shot
- #310 main.js split (b): extract mcp-server, window and workspace
- #311 main.js split (c): ipc/ per namespace and main.js as a thin root
- #320 Epic: fast community phase (1.11) - data-only packs, community repo, AI-assisted review
- #321 folio-community repo bootstrap: pack format v0, DCO, CONTRIBUTING, PR template, licences p (needs a person)
- #322 AI review agent for community pull requests: read-only, untrusted input, structured commen
- #323 App themes and icon packs, early: token-only CSS sanitizer, SVG sanitizer, minimal loader
- #324 Pack store v0 and loaders for page, slide, sheet and board templates and / snippets
- #325 Skills and prompt packs early: SKILL.md and prompt files from the community, install with
- #326 Seed 26 first-party packs covering every kind, published through the community repo

**Open issues, milestone 1.12**

- #176 Epic: AI extensibility and agents
- #177 Epic: Folio as an app platform (plugins as full apps: ERP, headless CMS, agent-built)
- #178 Epic: plugins with code (plugin host, Folio Script API v1, Rules, L3 UI, doc types)
- #179 Epic: connections and automation
- #180 Epic: data-only contribution points (L1) for pages, themes, slides, boards, charts, sheets
- #181 Epic: packages and registry (manifest, package manager, signed registry, language packs)
- #236 Package manifest v1 (folio-pack.json): one schema, one validator, documented data
- #237 Package manager: install from zip, folder or registry, atomic swap, rollback to N-1
- #238 Registry repo folio-community: signed index v2, shared-validator CI, revocation list
- #239 Library view, Extensions settings, permission dialog, safe mode, workspace trust
- #241 Language packs: JSON catalogues, completeness test, localizations contribution point
- #242 Pages L1 contribution points: callouts, snippets, statuses, property types, themes
- #243 App themes and icon packs: token-only CSS, SVG sanitizer, colour-literal lint
- #244 Slides L1: Marp-compatible themes, layout masters, icon and animation packs, SmartArt
- #245 Boards and charts L1: ShapeRegistry, shape libraries, themes, notations, renderers, elkjs
- #246 Sheets L1: workbook templates and presets, LAMBDA libraries
- #250 AI providers as data: Ollama, LM Studio, Mistral, Azure OpenAI, one address per provider
- #251 Meeting presets and note templates by profession (sales, PM, medical, legal)
- #252 MCP server prompts and resources (format guides, notes) next to the tools
- #253 Agents with triggers: definition file, background runs, approval proposals, budgets
- #254 Multi-step workflows: file format, runner, approval gates, retries, run log
- #255 Plugin MCP tools: mandatory schema and annotations, writes via applyDocOps
- #256 Folio as MCP client in chat: remote servers, OAuth, per-write approval
- #257 netguard exception for user-typed local hosts (n8n, local MCP): pinned IP, no redirects
- #258 Automation surface: event bus, signed webhooks, folio CLI, folio:// links, n8n guide
- #259 Query block, page index with limits and cache, query pages MCP tool, freeze as table
- #260 Publish a folder (or part of it) as a static site, with a one-page guide
- #261 Plugin host: utilityProcess, one QuickJS module per plugin, CPU budgets, memory arbiter
- #262 Folio Script API v1 (folio. ): error model, versioning, permissions, types package
- #263 Folio Rules: readable rules language in .rules.md, with parser, dry-run and undo
- #264 Sheets code extensions: functions, script libraries, commands, hooks via registry
- #265 L3 UI host: isolated WebContentsView per plugin, message bridge, panels, a11y rules
- #266 Plugin document types (e.g. .kanban.md) with L3 editor and round-trip test
- #267 Plugin dev tooling: npm create folio-plugin, hot reload, permissions view, pack test
- #269 Quality: split app.js central sections if the L53 decision confirms
- #270 Plugins: opt-in crash reports (local crash register, prefilled GitHub issue, no telemetry)
- #271 Agents: plugin-building agent (built-in skill, MCP tools, install after approval)
- #272 Collections: typed records as Markdown or sheet tables, schema, migrations, relations
- #273 Plugin apps: apps contribution point (sidebar, routes, settings); data stays readable
- #274 Plugins: inter-plugin services with versioned provides/requires and dependency rules
- #275 Headless content API: opt-in local read-only HTTP/JSON API with scoped tokens
- #276 Background job scheduler for plugins and agents: triggers, budgets, pause, job list
- #292 Slides L1 (a): Marp-compatible themes and the CSS sanitizer
- #293 Slides L1 (b): Layouts, icon libraries, animation and transition packs
- #294 Slides L1 (c): Declarative SmartArt JSON engine
- #295 Boards L1 (a): ShapeRegistry, shape libraries and board themes
- #296 Boards L1 (b): Notations with lint rules and the diagram formats registry
- #297 Boards L1 (c): Chart types per renderer with table fallback
- #298 Boards L1 (d): elkjs layout engine with an async engine contract
- #299 Folio Script API (a): M27a: principles, schema, errors, versioning, permissions, workspace
- #300 Folio Script API (b): M27b: typed readers and operations for slides, boards and sheets
- #301 Folio Script API (c): M27c: net broker, secrets, events and commands
- #302 Folio Rules (a): M28a: spec, IT/EN keyword table, parser, IR and diagnostics
- #303 Folio Rules (b): M28b: executor, consent, safety guards, run log and undo
- #304 Folio Rules (c): M28c: editor support, rule cards, panel and dry-run preview

**Open issues, milestone 1.13**

- #182 Epic: guides, language references and ecosystem launch (1.13)
- #277 User guide: extensions, permissions, safe mode, agents, workflows, Folio Rules
- #278 Developer guide: first pack, first Script plugin, first UI panel, testing, publishing
- #279 Folio Script API reference generated from folio/plugin-api types, plus cookbook
- #280 Folio Rules reference: grammar, triggers, conditions, actions, IT/EN keywords
- #281 Generated references: manifest, contribution points, MCP tools/prompts/resources, IPC
- #282 Example packages for every level in community/packs, tested in CI
- #283 Seed 20-30 first-party packs before opening the registry (all document types)
- #284 Registry governance: author terms, review policy, trademark, privacy and DSA pages (needs a person)
- #285 Plugin API 1.0 freeze, compatibility CI against the top packs, integrator changelog
- #286 Accessibility audit of contribution points and Library (axe, keyboard, screen reader)
- #287 Launch: README, in-app Library Recommended, three-community announcement, metrics (needs a person)
- #288 Velocity retro over 1.11-1.12: estimates vs actual per category, roadmap update (needs a person)
- #289 Build an app on Folio: ERP-like and headless CMS tutorials, agent-built plugin guide
- #312 User guide (a): Library, permissions, safe mode, connections
- #313 User guide (b): prompts, skills, agents, workflows
- #314 User guide (c): Folio Rules tutorial with 10 recipes and the docs link test
- #315 Developer guide (a): tutorials (first pack, first plugin, first panel)
- #316 Developer guide (b): how-to pages (testing, publishing, versioning, permissions)
- #317 Developer guide (c): explanation pages (security model, compatibility) and index

**Open issues, milestone 2.0**

- #3 Sign and notarize the macOS build

**Open issues, milestone Later**

- #214 Code signing: apply to SignPath Foundation on day 1, decide on Apple Developer Program (needs a person)
- #215 Contributions: DCO sign-off, CONTRIBUTING update, plugin exception for legal review (needs a person)
- #268 Release: signed Windows builds via SignPath, updater verifies publisherName (needs a person)
<!-- auto:end -->

Notes on the current focus (hand-written, keep short):
- Pages #85 and #87 are done except image alignment, which has no lossless syntax (PR #142).
- #90 (startup and long-page opening over the 100 ms budget): re-measure before fixing.
- #105: terms read (see chat mode doc); what remains is a real Plus or Pro run of the ChatGPT sign-in and pinned hashes for any new local model.

## Working with several agents (Claude and Codex)
Rules are in [AGENTS.md](../AGENTS.md#working-rules-for-agents). In short: read this file and STATUS.md first, one agent per
PR or branch, never push to a branch another agent worked on in the last day, claim an issue before starting, and say in
the PR description what you changed and what is left.

## Change log of this file
- 2026-11-29: created. The "Current focus" list is generated (memory-sync workflow); decisions stay by hand.
- 2026-12-10: chat per-change review (#106) recorded under Decisions.
- 2026-12-10: Ask AI on the chat agent (#20, #106) recorded under Decisions.
- 2026-12-11: build-tool security overrides (tar, asar, rimraf) recorded under Decisions.
- 2026-12-12: code scanning notes (table escaping, comment parsing, `lit()`) recorded under Decisions.
- 2026-12-12: BPMN 2.0 XML import and export (#110) recorded under Decisions.
- 2026-12-12: Visio .vsdx (#110): `board-vsdx.js` reuses the `jszip` already in dependencies (no new one); shapes and connectors only, first page; import by drop, export from the Export menu (binary, so canvas only, not `export_board`); the kind rides in a `folio` User cell. Next in the tail: spec and conformance corpus.
- 2026-12-12: Board spec and conformance corpus (#110): docs/board-spec.md, test/board-corpus/, test/board-corpus.test.mjs (bundled with formats). Next: icon packs, Terraform, architecture rules.
- 2026-12-12: redacted export drops hidden-layer shapes before the writers (#394 review follow-up).
- 2026-12-13: Board links (#110): opening `[[Board#part]]` switches the canvas to the page holding the shape or named (`partTarget` in board-pages.js), then selects it.
- 2026-12-13: Terraform state import (#110): `board-terraform.js` reads `terraform.tfstate` JSON only (resource shapes tagged by type, dependencies as connectors); HCL, autoshape, history replay, libavoid and the VS Code plugin remain in the tail.
- 2026-12-13: board MCP tools (#109, #110): `set_layer`, `set_rules` (new `rules` op, one view line per rule), `get_board_rules`, `create_board` (templates in `board-templates.js`; the app has no board template picker yet), `find_shapes` scope folder, board prompts (`mcp-prompts.js`, offered with write access only) (architecture `forbid` rules and the Diagram this repo prompt already came with #411 and #408, so this PR adds neither; `require` rules are not done). 84 tools once #405 merges. Left for a follow-up (tracked in #109/#110, the 2026-12-05 "nothing deferred" decision still stands): image-to-diagram prompt, several candidates as alternative hunks, the user flow, retro, story map, 2x2, ER and BPMN templates, and a board template picker in the app.
