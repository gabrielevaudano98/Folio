# Source map

Every file under `src/`, what it does, and whether it is a **core** (pure: no DOM, no Electron, tested in Node) or a
**surface** (draws and edits in the window). `test/docs-map.test.mjs` fails when a file in `src/` has no row of its own
in the table of its folder, so this list cannot fall out of date unnoticed. For the processes these files run in, see
[process model](../explanation/process-model.md); for how the editors fit together, see [editors](../explanation/editors.md).

Sizes are approximate (November 2026) and only there to show where the weight is.

## Main process — `src/main/`

Node.js inside Electron. Owns the window, the disk, the network and the MCP server. Bundled by `build.mjs` into
`dist/main.mjs`.

| File | Kind | Responsibility |
|---|---|---|
| `boot.js` | entry | One binary, two jobs: starts the app (`main.js`), or the stdio MCP bridge when run with `--mcp-stdio`. |
| `dev-shot.js` | dev | Unpackaged only (`FOLIO_SHOT`): the scripted steps, clicks, keys and screenshots of the UI tests. Built as `dist/dev-shot.mjs` and left out of the installers. |
| `main.js` | composition root (~800 lines) | Settings (`settings.json`, batched atomic writes), window and its lockdown, workspace and file watcher (chokidar), every IPC handler (`h()`), renderer round-trips for app-only MCP tools, the MCP HTTP server on 127.0.0.1, one-click connection to AI apps, native menu, lifecycle and crash recovery. |
| `updater.js` | core (injected Electron) | Update checks and installs from GitHub releases through electron-updater: which builds can install, the state machine, the `update:*` handlers. See [updates](../explanation/updates.md). |
| `preload.cjs` | bridge | The window's only door to the system: exposes `window.folio` (requests and events). See [IPC](ipc.md). |
| `notes.js` | core (Node fs) | Every file operation: `resolve()` checks that a path stays inside the workspace, then tree, read, write, rename/move with link rewriting, search, backlinks. Shared by the app, the HTTP MCP server and the stdio bridge. (Moving to the system trash is `fs:trash` in `main.js`.) |
| `atomic.js` | core | Atomic writes: temp file in the same folder, flush, rename ([ADR 0008](../adr/0008-atomic-writes.md)). |
| `assets.js` | core (Node fs) | The hidden `.asset/` folder beside each page: content-hashed copies of pictures and attachments, unused/missing checks, refusal of folders that link outside. |
| `duplicate.js` | core (Node fs) | Duplicate a page or a folder of pages next to the original: every attachment gets its own copy in the copy's `.asset`, links stay as written; atomic, removes only what it made on failure. |
| `locks.js` | core (Node fs) | Locked pages, kept per workspace in the app settings (never in the `.md`); read by the window, the MCP write gate and the stdio bridge. |
| `reminders.js` | core (Node fs) | Reminders: finds `[[day]]{… remind …}` mentions in the workspace, fires each once while Folio is open (OS notification and toast); states kept in settings, never in the `.md`. |
| `projects.js` | core (Node fs) | Projects: a folder with `.folio/project.json` (name, instructions); convert, update, convert back. |
| `history.js` | core (Node fs) | Version history in `<workspace>/.folio/history/`: content-addressed gzip objects plus an index per document. |
| `history-diff.js` | core | Line diff helpers for the history view (also used by the window). |
| `git-log.js` | core | Read-only `git log` / `git show` for a page, for the version timeline. |
| `critic-text.js` | core | CriticMarkup (comments, suggestions) on plain text, shared by the editor, the Read view and MCP tools. |
| `page-tools.js` | core | Section-level Markdown edits for AI tools: find a section by heading or `^block-id`, replace, insert after. |
| `mcp-tools.js` | core | The MCP tool table (zod schemas, descriptions, read/write flags) and `runTool()`; one table for both hosts. See [MCP tools](mcp-tools.md). |
| `mcp-prompts.js` | core | MCP prompts for boards (Diagram this repository, Diagram this note, Review architecture, Cluster stickies and more): instructions that use the board tools; offered only with write access. |
| `mcp-slides.js` | core | Slide-specific MCP tools (objects, motion, links, alt text, notes, design ideas). |
| `open-guard.js` | core | Which workspace files "Open" may hand to the system (documents and media; never programs, scripts or shortcuts). |
| `mcp-board-sheet.js` | core | Structured MCP tools for boards (shapes, connectors, layout) and sheets (cells, sheets). |
| `folio-check.js` | core | `folio check` for CI (run as `node bin/folio.mjs check`): board lint errors, links to missing documents or shapes, exported images older than their board, stale `src:` paths (warnings); exit 1 on errors. |
| `board-consistency.js` | core | A board against its folder: `src:` paths gone or changed after the board (git or file times), links out of and into it; used by `folio check` and `check_board_consistency`. |
| `merge-driver.js` | core | The git merge driver for `.board.md` (`folio merge-driver`, `--install` registers it): per-element merge through `mergeBoards`, falling back to `git merge-file` on a real conflict. |
| `sheets-engine.js` | main | Starts and stops Folio Sheets' data engine (utilityProcess), resolves its paths, allows its methods. |
| `plantuml.js` | main | PlantUML boards: consent-gated download of the MIT renderer (.jar) through the shared installer, and the Java process that draws SVG in the SANDBOX profile. |
| `matting.js` | main | Slides background removal: consent-gated download of the model and runtime through the shared installer, and the engine process that runs it. |
| `matting-worker.js` | main | The background removal engine (utilityProcess): ONNX Runtime Web (WASM) running U2-Netp; receives numbers, returns numbers. |
| `ai-requests.js` | core | Queue of requests the user writes with "Ask AI"; assistants read and close them over MCP. |
| `gif.js` | core | Animated GIF writer with no dependencies (a 256-colour palette per frame, LZW, per-frame delay); used by Export → Animated GIF for slides. |
| `gltf-check.js` | core | What a 3D model file must be before it is copied into a deck (checked in the window, on bytes; the main process only checks type, size and path): a `.glb`, or a `.gltf` with its data inside; refuses files that need other files or use compression the viewer cannot read. |
| `capture.js` | main | Screen and window capture for slides (Insert, Screen recording and Screenshot): lists sources with thumbnails (only for the picker window), arms one display-media grant for the one source a person picked, takes full-size stills (only of that source, in main). |
| `capture-picker.js` | main | The capture picker, owned by main: a small modal window with its own preload and one local page; main sends it the sources (never the picker itself), and returns the choice to the `capture:pick` handler in `main.js`, which saves the screenshot (in the folder that was open when the picker opened) or arms the one-shot recording grant. IPC `cappick:*` only from that page. |
| `capture-picker-preload.cjs` | bridge | The picker page's only door: `window.folioPicker` (`init`, `list`, `choose`, `cancel`, `onTheme`). |
| `export-path.js` | core | Where an export may be written: only the save-dialog path, only with the export's own file type (a missing extension is added unless that file exists; any other is refused). Used by every export handler. |
| `network-switches.js` | core | Chromium switches set before the app is ready so a local-first app opens no background connection (component updater, background networking, domain reliability). Spell-check dictionary downloads are left alone. |
| `read-capped.js` | core | Reads a file through one handle and refuses it once more than a limit is read (PowerPoint and template imports, Folio Sheets imports in main and in the data engine). |
| `video-export.js` | core (injected Electron) | Slides → Export → Video: starts the hidden video window, hands it the deck, takes a snapshot of that window when asked, writes the pieces it streams into a hidden temporary file next to the target (exclusive, bounded chunks, deleted on cancel or failure) and returns its path. Only that page's `video:*` IPC is accepted; a session of its own, no network, an idle watchdog and cancel. The frames are drawn and encoded in the window's process, not here. |
| `video-preload.cjs` | bridge | The video window's only door: `window.folioVideo` (`job`, `capture`, `progress`, `write`, `done`, `fail`). |
| `folder-export.js` | core | A folder and its sub-pages as plain Markdown with an index.md; [[links]] inside the export become relative links. |
| `importers.js` | core | Other apps' exports as pages, read locally: OPML (WorkFlowy), Evernote .enex, Notion Markdown zip (ids dropped, links to [[wiki links]]). |
| `background.js` | core | Reminders while the window is closed: optional Keep running (tray icon) and Start at sign-in. |
| `bookmark.js` | core | A web bookmark's title and description, read on request: https and public addresses only, 1 MB, no cookies. |
| `netguard.js` | core | Is an address loopback or private? Guards every remote image fetch. |
| `permissions.js` | core | Which browser permissions the app page gets (microphone only). |
| `qa.js` | main | Audience Q&A web page on the local network, only while the presenter has it open. |
| `features/catalog.js` | core (data) | Optional features and the pinned components they download (address, SHA-256, size, licence). See [components](components.md). |
| `features/installer.js` | main | Resumable, hash-checked, atomic download and install of catalog components. |
| `features/unpack.js` | core | Reads `.tgz`/`.zip` in memory and decides which entries are safe to write. |
| `chat/providers.js` | core | Chat providers: Anthropic, OpenAI (and compatible) and Google over streaming `fetch`, one neutral message format. |
| `chat/policy.js` | core | What the chat may do alone, what needs approval, what is denied. |
| `chat/agent.js` | core | The chat's tool loop: step cap, context trimming, approvals, stop. |
| `chat/chat-tools.js` | core | The chat-only tools: `create_folder`, `delete_path`, `remember` and `propose_plan`. |
| `chat/prompt.js` | core | The chat's system prompt (folder tree, standing instructions, rules). |
| `chat/keystore.js` | main | API keys encrypted with Electron `safeStorage`; refuses plain text. |
| `chat/openai-plan.js` | main | Sign in with ChatGPT for open-source apps: PKCE sign-in on a loopback callback, token refresh and the encrypted token store, so the chat can use a Plus or Pro plan. |
| `chat/context.js` | core | What the chat knows beyond the note list: `@` mentions, relevant-note selection, the instructions and memory note names, the fenced context block. |
| `chat/turns.js` | main | Turn-level undo: the text of every note a turn changed, kept in `.folio/chat/undo/`, and putting it back without overwriting later edits; also the baseline for the per-change review (`review`, `settle`). |
| `chat/limits.js` | core | The limits a provider reports for the person's key (#434): rate-limit headers (Anthropic, OpenAI), OpenRouter's key credit; the tightest one and whether it is nearly used up. |
| `chat/attach.js` | core | Files attached to a chat message (#457): the kinds each provider takes, checks (kind, signature, count, size), files kept beside the conversation, and the newest few read back for the model. |
| `chat/usage.js` | core | The token and cost meter: adding usage, cost from a price the person entered. |
| `chat/artifact.js` | core | The few plain lines on a chat artifact card (kind of file, title, first lines, counts); pure text, nothing rendered. |
| `chat/web.js` | main | The chat's internet (#433): search, read a page, download a file into the folder, make an image; public addresses only, size limits, never replaces a file. |
| `chat/tasks.js` | core (Node fs) | Scheduled chat tasks: the list in `<folder>/.folio/tasks.json` and when a task is due. |
| `chat/remote-mcp.js` | core (Node, MCP SDK) | Remote MCP servers as chat tools: https only, public addresses only, one pool of connections. |
| `chat/store.js` | main | Conversations as files in `<folder>/.folio/chat/`. |
| `chat/local/catalog.js` | core | Open models the chat can run locally (llama.cpp); an entry is offered only once its revision, size and SHA-256 are pinned. |
| `chat/local/service.js` | main | Local models for the chat: download with consent through the shared installer, and the llama.cpp server on 127.0.0.1 (on demand, idle stop). |
| `chat/local/system.js` | main | Reads cores, memory and free disk; decides which local models fit and which to recommend. |
| `chat/writer.js` | main | AI Writer: one completion with no tools on the chat provider (`ai:assist`, streamed on `ai:assist-event`, `ai:assist-stop`); validates and bounds every request, refuses up front (editing off, locked page, local model while recording). See [chat mode](../explanation/chat-mode.md#ai-writer). |
| `chat/service.js` | main | Chat mode in the main process: settings, keys, runs, IPC. See [chat mode](../explanation/chat-mode.md). |
| `meeting/service.js` | main | Optional-features service: installs, the meeting session, the memory guard; IPC for Settings. |
| `meeting/asr-worker.js` | utilityProcess | Voice detection (Silero) and transcription (Whisper via sherpa-onnx) for one recording, or for live captions (`mode: 'captions'`: microphone only, short segments, bounded queue); bundled as `dist/meeting-asr.cjs`. |
| `meeting/transcript.js` | core | Segments in, Markdown transcript out; de-duplication of echoed lines. |
| `meeting/notes-core.js` | core | Builds the prompt and checks the model's notes against the transcript (quote must be on the cited line). |
| `meeting/notes-engine.js` | main | Starts `llama-server` as a child process for one meeting, asks it for notes, stops it. |
| `meeting/mic-watch.js` | main (Windows) | Notices when another app holds the microphone (a call) by reading the consent store with `reg query`. |
| `meeting/captions-core.js` | core | Live captions: the one-speech-job-at-a-time rule, the engine settings (Parakeet, 2.5 s segments, two threads, short queue) and why captions cannot start. |
| `meeting/threads.js` | core | How many CPU threads the speech model may use (2 to 5). |
| `meeting/widget.js` | main | The floating meeting controller: a small always-on-top window shown while recording with Folio in the background; created per recording, `widget:*` IPC from its own page only. |
| `meeting/widget-core.js` | core | Where the controller goes on screen (saved place kept inside a display), how its panel opens, when it shows. |
| `meeting/widget-preload.cjs` | bridge | The controller page's only door: `window.folioWidget` with the `widget:*` channels. |
| `meeting/assistant.js` | main | The meeting assistant: one question at a time about the live transcript, streamed from the provider chosen in chat mode (own key); never a local model while recording. |
| `meeting/assistant-core.js` | core | When the assistant is offered, the ready-made questions, and the request sent (time-ordered lines without echoes, newest 40 000 characters, only the last 5 minutes for “What did I miss?”, transcript marked as data). |

## MCP bridge — `src/mcp/`

| File | Kind | Responsibility |
|---|---|---|
| `stdio.js` | entry | Stdio MCP server started by AI apps. Relays to the running app over HTTP, or works directly on the last folder when Folio is closed. Bundled as `dist/mcp-stdio.mjs`. |

## Shared — `src/shared/`

| File | Kind | Responsibility |
|---|---|---|
| `escape.js` | core | The one HTML escape of the app (`& < > " '`); no file defines its own (`test/escape.test.mjs`). |

## Window — `src/renderer/`

A sandboxed Chromium page with no Node.js. Bundled by esbuild with code splitting: the slides, board and sheet editors
are separate chunks loaded on first use ([ADR 0009](../adr/0009-lazy-visual-editors.md)).

### Shell and shared services

| File | Kind | Responsibility |
|---|---|---|
| `index.html` | markup | The window's static layout: title bar, sidebar, tabs, panes, docks, sheets. |
| `app.js` | surface (~2,600 lines) | The shell: boot, theme, tree and tabs, view switch (Write/Split/Read, Visual/Code), open and save, surfaces' host context, AI edit banner and undo, command palette, settings, export, templates, back/forward, undo routing, assets prompts, toasts and menus. |
| `editor.js` | surface | CodeMirror 6 tuned for prose: the source view of every document type. |
| `write-ai.js` | core | AI Writer's pure part: the actions, request checks and bounds, the prompt (the text quoted as data), answer cleaning, the preview rows (same split as `ai-hunks.js`), and when a request is refused. |
| `write-ai-ui.js` | surface | AI Writer's surface: the action menu, the panel under the text (Accept, Try again, Discard), the Explain popover, the request's life. |
| `write-ai-rich.js` | surface | AI Writer in the Write view: finds and tracks the text in TipTap, draws the panel as a widget, writes the answer in one transaction. |
| `write-ai-code.js` | surface | AI Writer in the code view: the same adapter on CodeMirror, with a block widget under the text. |
| `ai-hunks.js` | core | Per-change review of an AI edit, for every document type: split a diff into changes, accept, reject or edit one (line endings kept), keys that keep a draft across redraws. |
| `markdown.js` | core-ish | Markdown to sanitised HTML (markdown-it + DOMPurify) for the Read view and exports, with source-line anchors and AI-edit marks; Mermaid, KaTeX, charts. |
| `history.js` | core | Per-document undo stacks for the surfaces and the file-action undo stack. |
| `history-view.js` | surface | Version history as a mode: compare, restore, name a version. |
| `i18n.js` | shared | i18next set-up and `t()`; language remembered in local storage. See [add interface text](../how-to/add-ui-text.md). |
| `locales/en.js` | data | English catalogue, the source of truth for every string the app shows. |
| `locales/it.js` | data | Italian catalogue; missing keys fall back to English. |
| `icons.js` | data | Folio's own line icons (16 px grid, `currentColor`). No icon font, no emoji. |
| `fuzzy.js` | core | Fuzzy matching for the palette and the `/`, `@`, `[[` menus. |
| `events.js` | core | One registry of delegated document events: a native listener per type, priorities, groups, selector matched once per event. |
| `search-core.js` | core | The search window's pure core: query words and quoted phrases, content snippets, ranking and sorts, recent-pages groups, the Date and Created by filters. Shared with the main process. |
| `search-window.js` | surface | The search window on Ctrl+P: recent pages, title and content results with snippets, filters (folder, Date, Created by), sorts (Best match, Last edited, Created), read-only preview. |
| `recents.js` | core | Recently opened pages per folder (window storage): one store for the search window and the sidebar's Recent list. |
| `home.js` | surface | The Home screen: full-window file view (New row, Recent/Favorites/All, kind chips, grouping, list or grid). |
| `home-core.js` | core | Home's data, pure: tabs, kind filter, search, sort and grouping of the folder's files. |
| `settings-view.js` | surface | The Settings page ([#159](https://github.com/gabrielevaudano98/folio/issues/159)): a page over the whole window with the categories in the sidebar's place (General, Appearance, Pages and writing, Dates and time, AI, Optional features, About), a search that stays an icon until clicked or typed into and looks across every category with keywords in both languages, the All / Changed filter, Reset per setting and Reset all. Draws controls only; `app.js` applies every change. |
| `refs-syntax.js` | core | Reference syntax between documents: `[[Doc#part]]`, `{{Doc#part}}`, `![[Doc#part]]`; rename rewriting; unlinked mentions. |
| `refs.js` | core | Resolves a reference to a value or an embed and fills placeholders in rendered HTML; also imported by `main/mcp-tools.js` for `resolve_ref`. |
| `chart.js` | core | One chart spec (```` ```chart ````) drawn as SVG in pages, slides and sheets. |
| `callouts.js` | core | Callout types (GitHub and Obsidian), aliases, Notion-style icon and colour. |
| `tokens.css` | design tokens | Every colour, font, radius, shadow and motion value. See [design system](../explanation/design-system.md). |
| `styles.css` | styles | The shell's and the page editor's styles, built only on tokens. |
| `chat.js` | surface | Chat mode in the window: conversation, approval cards, per-change review of a step, composer and the Settings → AI group. Loaded on demand. |
| `chat-dictation.js` | surface | Dictation in the chat composer: microphone to the local speech worker (captions mode), phrases into the message box. |
| `chat-route.js` | core | Whether chat mode is set up (a model and a way to answer) and where "Ask AI" goes: the chat agent, or the queue for an outside assistant. |
| `chat-groups.js` | core | Which day group of the chat sidebar a conversation belongs to: pinned, today, yesterday, last 7 days, last 30 days, older. |
| `chat-panel.js` | core | The chat artifact panel: a note, deck, board or sheet a step made, read beside the conversation, with its saved versions and Open in Folio. |
| `meeting.js` | surface | Meeting recorder in the window: Settings section, audio capture, recording bar. Loaded on demand. |
| `meeting-worklet.js` | audio thread | AudioWorklet: mono 16 kHz, 100 ms Int16 blocks to the worker. Copied as is into `dist/`. |
| `shared-mic.js` | core | One microphone stream shared by narration recording and live captions; the last user to let go closes it. |
| `meeting-core.js` | core | Recording clock without paused time, the one-line state, and the pause/mute gate on audio blocks; shared by the bar and the controller. |
| `meeting-widget.js` | surface (own window) | The floating meeting controller's page: clock, mute, pause, stop, open Folio. Bundled alone (about 20 KB); strings come translated from the main process. |
| `meeting-widget.html` | page | The controller's page, strict CSP, copied into `dist/renderer/`. |
| `meeting-widget.css` | style | The controller's styles, tokens only. |
| `capture-picker.js` | surface (own window) | The capture picker's page: tiles of screens and windows, keyboard access, Hide Folio's window, microphone option. Bundled alone, talks only to `window.folioPicker`. |
| `capture-picker.html` | page | The picker's page, strict CSP, copied into `dist/renderer/`. |
| `capture-picker.css` | style | The picker's styles, tokens only. |
| `template-gallery.js` | surface | Template gallery: browse, search, preview, favourites, community templates. |
| `template-starters.js` | data | The template collection that ships with Folio. |

### Pages (`.md`)

| File | Kind | Responsibility |
|---|---|---|
| `rich.js` | surface (~1,500 lines) | The Write view: `createRich`, the TipTap 3 (ProseMirror) editor with Markdown in and out, bubble menu, pickers, block handles. |
| `rich-code.js` | surface | Code blocks of the Write view: language list, syntax highlighting decorations, the code block node view. |
| `rich-parts.js` | surface | Write view pieces: chips and decorations, source block and inline views, math and footnote views, typing rules, image node, page commands, slash menu, mentions, word keys. |
| `page-core.js` | core | Lossless page codec: splits a page into top-level blocks, keeps what the editor cannot hold as raw blocks, rewrites only changed blocks on save (markdown-it as the oracle). |
| `page-schema.js` | core | The TipTap extensions that define what a page can hold; shared by the editor and the format tests. |
| `page-syntax.js` | core | Syntax beyond CommonMark (sub/superscript, maths, footnotes, colour, alignment, hidden comments, toggles, columns…) and how each reads and writes Markdown. |
| `page-blocks.js` | surface | Notion-style block handle, `+`, block menu, block keyboard commands. |
| `page-table.js` | core + surface | GFM tables: grips, insert/move/sort, paste from spreadsheets, "Open as sheet". |
| `page-ui.js` | surface | Callout menus and fold, collapsible headings, live TOC, breadcrumb, page break. |
| `page-ribbon.js` | data | The Pages ribbon definitions (tabs, groups, one-row layout); drawn by `ribbon.js`. |
| `ribbon.js` | surface | The shared ribbon component (#480): builds and wires tabs, lazy panels, layout steps and overflow, three display modes, keyboard model, contextual tabs, combos. |
| `inserts.js` | data + logic | Everything you can insert, in one registry read by the `/` menu, `@` menu and palette. |
| `page-mentions.js` | core | What the `[[`, `@`, `#` and `:` pickers offer (pages, people, dates, tags, emoji). |
| `page-props.js` | core | YAML front matter as typed properties; edits rewrite only that property's lines. |
| `page-props-ui.js` | surface | The Properties panel above the title. |
| `page-dates.js` | core | How a day link (`[[2026-11-23]]`) is shown: Today, Friday, 3 Dec…; parsing of typed dates. The file keeps the ISO day. |
| `page-date-ui.js` | surface | The date popover of a day chip: natural-language field, quick picks, month grid, open the daily note, remove. |
| `page-icon.js` | surface | Emoji picker for the page icon and callouts: search, categories, random, remove. |
| `page-icon-of.js` | core | The page icon of a page's text (front matter `icon:`), for the sidebar; used by the main process and the window. |
| `page-when.js` | core | A date mention with time, end date and reminder (`[[2026-12-01]]{09:00 → 10:30 remind 30m}`): parse and write. |
| `page-appearance.js` | core | Per-page appearance in front matter (`font`, `small-text`, `full-width`, `toc`, `cover`, `cover-y`), each line written only when not the default. |
| `page-appearance-ui.js` | surface | The Appearance popover, the cover picker and the floating table of contents. |
| `page-critic.js` | core | Comments and suggestions in CriticMarkup: list, accept, reject, thread. |
| `page-review.js` | surface | Review pane: comment threads and suggestions beside the text. |
| `page-reactions.js` | core | Emoji reactions and mentions in comments, without new syntax. |
| `page-find.js` | surface | Find and replace in the Write view. |
| `page-outline.js` | core | Sections of a page (heading plus content) for the outline, moves and AI tools. |
| `page-info.js` | core | The Info tab: counts, reading time, file facts. |
| `page-help.js` | core | The help sheet: shortcuts and syntax. |
| `page-templates.js` | core | Templates: variables, prompts, merge into a page. |
| `page-paste.js` | surface helper | Paste and import: HTML from Word, Google Docs, Notion and the web to clean Markdown (turndown), as a TipTap extension. |
| `page-docx.js` | surface helper | Word export (docx) with real Word structure, tracked changes for suggestions; PDF page setup. |

### Slides (`.slides.md`)

| File | Kind | Responsibility |
|---|---|---|
| `ribbon-bridge.js` | surface | Runs a shared-ribbon command on the hidden old-toolbar control that owns it, and mirrors that control's state back (Slides, Board). |
| `ribbon-keytips.js` | surface | KeyTips of the shared ribbon (#480): Alt alone shows tab tips, a letter opens a tab, a control's letter runs it; `assignKeyTips` is pure. |
| `board-ribbon.js` | ui | The Board ribbon (#484): tab and group data, and the command-to-control map of the hidden engine toolbar. |
| `slides-core.js` | core | slides-md engine (Marp superset): split, directives, layouts, render a slide to HTML. |
| `slides-objects.js` | core | Placed objects (`::: box #id x= y= …`): parse, serialise, geometry. |
| `slides-motion.js` | core | Transitions and animations as slides-md lines. |
| `slides-templates.js` | core | Slide templates: theme tokens, masters with placeholders, variants. |
| `slides-designer.js` | core | Design ideas: rule-based layouts for one slide. |
| `slides-smartart.js` | core | SmartArt-style diagrams from a Markdown list. |
| `slides-a11y.js` | core | Accessibility checker for a deck. |
| `slides.js` | surface (~1,350 lines) | The slide editor: thumbnails, stage, panels, insert, format, export menu. |
| `slides-canvas.js` | surface | Select, move, resize, rotate, snap (Moveable + Selecto); each gesture is one text edit. |
| `slides-span.js` | core | Styled words (`[text]{color= size= outline= glow= text-shadow= gradient=}`), box text effects and columns: parsing and CSS. |
| `slides-compare.js` | core | Review → Compare: matches the slides of the open deck against another deck or a history version (same, changed, moved, new, missing). |
| `slides-ink.js` | core | Insert → Ink pen and Ink to shape: a pen stroke becomes a free path; a rough line, triangle, rectangle or oval becomes the clean object (deck text out). |
| `slides-album.js` | core | Insert → Photo album (pictures → slides, 1 or 4 per slide) and Action buttons (a shape with `link=`): the deck text they write. |
| `slides-tables.js` | core | Table cells in slides: `<` and `^` merge a cell left or up, `{fill=#hex}` fills it (markdown-it core rule). |
| `slides-rulers.js` | surface | Rulers along the slide and guides dragged out of them; view state only, never written to the file. |
| `slides-text.js` | surface | Edit a box's text on the slide with a lean TipTap editor. |
| `slides-anim-pane.js` | surface | The Animations pane. |
| `slides-merge.js` | surface helper | Merge shapes (union, intersect, subtract) with polygon-clipping. |
| `slides-present.js` | surface | The slide show: build steps, transitions, Morph. |
| `captions-core.js` | core | Live captions: wraps text into lines and keeps the last two, each fading out five seconds after it arrived. |
| `slides-captions.js` | surface helper | Live captions while presenting: opens the shared microphone, feeds the captions worker, draws the caption bar in the show, the audience window and the presenter view. |
| `slides-targets.js` | surface helper | Which elements of a rendered slide an animation moves (`targetsOf`, `fragmentsIn`, `enteringIds`). It queries the rendered slide's DOM and is kept small so the live show, the engine and the video window share it without the Markdown engine. |
| `slides-video-timeline.js` | core | The timetable of a deck as video, with no DOM: slide lengths (advance, narration, builds), transitions, which frames can reuse the last picture, output size and bitrate. Unit tested. |
| `slides-video.js` | surface | Export → Video: the resolution sheet and progress with Cancel, what the deck sends (slides' timing, builds, narration clips), the MP4 support probe. Loaded only when a video is exported. |
| `video-render.js` | surface (own window) | The video window's page: lays the deck out once, sets every paused animation to the clock of frame n, asks for a snapshot, encodes with WebCodecs and muxes MP4 or WebM through mediabunny, streaming the file in pieces to the main process, which writes it (the page never touches the disk). Bundled alone (about 290 KB, never loaded by the app window). |
| `video-render.html` | page | The video window's page, strict CSP (no network, no inline scripts), copied into `dist/renderer/`. |
| `slides-presenter.js` | surface | Presenter view and audience window; pen, laser, Q&A, timer. |
| `slides-handouts.js` | surface helper | Handouts and notes pages as one HTML document for PDF. |
| `slides-pptx.js` | surface helper | PowerPoint export at 1:1 (measures the rendered slide, pptxgenjs). |
| `slides-pptx-motion.js` | core | Transitions and animations as PowerPoint XML, both ways. |
| `slides-import.js` | surface helper | `.pptx`, `.potx` and `.potm` import (pptxtojson plus the package's own XML). |
| `slides-odf.js` | core | OpenDocument `.otp` and `.odp` import as a slide template (own small XML reader). |
| `slides-package.js` | core | Safe opening of untrusted template packages: size, entry and path limits, report of macros and objects left out. |
| `slides-matting.js` | surface helper | Remove a picture's background: asks before the first download, runs the engine, saves a new PNG in `.asset/`. |
| `slides-fonts.js` | core | Embed the deck's own TrueType/WOFF font files in an exported .pptx (EOT parts), after checking the font's embedding permissions. |
| `slides-compress.js` | surface helper | Compress a slide picture into a smaller copy (never the original) and the artistic-effect presets. |
| `slides-painter.js` | core | Format painter and animation painter: which attributes are copied, and the animation list after painting. |
| `slides-ribbon.js` | ui | The Slides ribbon (#481): tab and group data for the shared ribbon, and the bridge that runs each command on the hidden engine toolbar. |
| `slides-capture.js` | surface helper | The screen recorder (MediaRecorder, WebM) with its Stop bar, loaded on first use; the picker is main's (`capture-picker.js`). |
| `slides-model-core.js` | core | The camera of a 3D model object (`orbit=az,el,dist`): read, write and convert to a camera position; names. No three.js. |
| `slides-model-ui.js` | surface helper | Puts the 3D viewer over a drawn model object (Reset view, orbit mode with Use this view) and falls back to the poster picture when 3D cannot run. |
| `slides-model.js` | surface helper | The 3D viewer: the only file that imports three.js (a lazy chunk); loads a `.glb` or self-contained `.gltf` from bytes, orbits and zooms, renders PNG posters. Loads nothing from the network. |
| `matting-core.js` | core | Background removal maths: picture to model input, model output to alpha (pure, tested on a fixture). |
| `slides-icons.js` | data | Lucide icons for slides, loaded on first use. |
| `slides.css` | styles | Slide editor and show styles. |
| `home.css` | styles | Home screen styles. |

### Boards (`.board.md`) and sheets (`.sheet.md`)

| File | Kind | Responsibility |
|---|---|---|
| `board-core.js` | core | board-md: shapes, connectors, library, auto-layout (engines in board-layout.js), collapsed containers, orthogonal routing around shapes, SVG of each shape. |
| `board-layout.js` | core | board-md layout engines behind one interface: dagre (layered, nests containers), elk (ELK layered from elkjs, loaded on first use by `loadEngine`, then run synchronously), tree, radial, mindmap, circle and grid; each returns a centre per shape. |
| `board-diff.js` | core | What changed between two versions of a board (shapes, connectors, notes, statuses) and a one-line summary; feeds the canvas overlay and `diff_board_versions`. |
| `board-formats.js` | core | D2, Graphviz DOT and JSON Canvas in and out of board-md (readers in the Mermaid import shape, writers with warnings), format detection, a new board from an import. |
| `board-vsdx.js` | core | Visio (.vsdx, a zip of XML parts) in and out of board-md: shapes with their kind, glued connectors with arrows and dashes; first page only. |
| `board-bpmn.js` | core | BPMN 2.0 XML (.bpmn) in and out of board-md: tasks, events, gateways, data objects, lanes, sequence and message flows, diagram bounds. |
| `board-terraform.js` | core | Terraform state (terraform.tfstate JSON) into a board import: a shape per resource tagged with its type, a connector per dependency. |
| `board-autoshape.js` | core | Ink to shape: the rect, ellipse, diamond or triangle that best fits a closed rough pen stroke (`fitShape`), or the line or arrow an open one looks like (`fitArrow`, `arrowPath`). |
| `board-ink.js` | core | Draw tools on pen strokes: lasso hit test, area eraser (cuts a stroke into the pieces left), scaling a path. Pure; the canvas applies them through the `draw`, `erase` and `update_drawing` ops. |
| `board-icons.js` | core | Board icon packs: line glyphs by name (data, so packs can be added), drawn by kind `icon` or data `icon`. |
| `board-interop.js` | core | draw.io (.drawio, compressed pages, .drawio.svg) and Excalidraw in and out of board-md, a small linear XML reader, pen paths as points. |
| `board-diagram-core.js` | core | Mermaid, PlantUML and Excalidraw boards: the kind of a `.board.md` from its first block, the block's source, new-file text, and the Excalidraw scene's read and write. |
| `board-diagram.js` | surface | The text-diagram surface (source beside the drawing, SVG and PNG export) and the wrapper that picks it, the Excalidraw surface or the visual board. |
| `board-excalidraw.js` | surface | The Excalidraw board surface: loads the editor on first use, keeps the scene JSON in the ```excalidraw block, exports SVG and PNG. |
| `board-doc.js` | core | board-md v1: parser to a canonical model (code, board-view, notes), line-preserving writer, Separate layout, per-field merge. |
| `board-ops.js` | core | Batches of board operations on ids (validated, all or nothing, with an inverse), undo hunks. |
| `board-render.js` | core | DOM-free SVG of a whole board (accessible, deterministic), source in SVG metadata and PNG iTXt. |
| `board-mermaid.js` | core | Mermaid flowchart import (with a fidelity report) and export. |
| `board-sequence.js` | core | Sequence diagram structure on a board: fragments (loop, alt, opt, par, break, critical), activate/deactivate and autonumber lines, their message-number structure and the lines a structure stands for. |
| `board-plantuml.js` | core | PlantUML sequence, class, state, component and use-case text into Mermaid text (a declared subset, with a report), so a PlantUML board can become a visual board. |
| `board-mermaid-uml.js` | core | Mermaid class, ER, state and sequence diagrams into board code (members, attributes, lifelines), with a report. |
| `board-data.js` | core | CSV/TSV rows to board shapes by an identity column (a parent column as a tree) and back; SQL DDL to ER tables and back; an indented outline (Markdown list or Mermaid mindmap) to a mind map and back. |
| `board-layers.js` | core | Board layers: the layer a shape is on (its `layer` data), layers locked or hidden by the view, and the model without hidden layers. |
| `board-guides.js` | core | Ruler ticks at a zoom and the shift that snaps a moving box onto a guide. |
| `board-arch.js` | core | Architecture rules in a board's front matter (`forbid A -> B`, `require A -> B`) and their check for `get_board_issues`. |
| `board-templates.js` | core | Starter boards (flowchart, C4 context, org chart, mind map, sequence) as ops on ids; `create_board` writes one. |
| `board-redact.js` | core | Redacted export: a copy of a board model with chosen labels, data or notes masked. |
| `board-pptx.js` | core | PowerPoint from a board's frames: one slide per walkthrough step, each an image of the frame, fitted and centred (pptxgenjs). |
| `board-present.js` | core | Walkthrough steps (the shown board's frames: a numeric `step` data key first, then reading order) and the view that brings an off-screen shape into sight. Derived, never stored. |
| `board-legend.js` | core | The board's legend, derived and never stored: one entry per look (shape kind with fill, stroke and line; connector style), named by a shared tag, else the label or kind. |
| `board-minimap.js` | core | Minimap geometry: the board and the visible frame scaled into the corner map, and the view a click there moves to. |
| `contrast.js` | core | WCAG contrast of two plain colours, shared by the slide and board accessibility checks. |
| `board-views.js` | core | Named views over a board (filters by tag, container, kind, id) and Structurizr DSL (C4) export. |
| `board-replay.js` | core | History replay of a board: one stored revision as a read-only SVG (first page, hidden layers dropped) and the step between revisions, for the version-history panel. |
| `board-pages.js` | core | Several pages in one board file: split on `## Page: Name` headings (outside fences and comments), join back byte for byte, add, rename and remove a page; pick a page for a tool or link (`pageSlice`, `pageForPart`) and list what a file's links can name (`boardTargets`). |
| `board-lint.js` | core | Board issues (syntax, structure, overlaps, crossings, reachability), compact outline, shape search. |
| `board.js` | surface | draw.io-style canvas over board-md: minimal writes, exact undo, locks, find, bend points (pointer and keyboard), exports. |
| `sheet-core.js` | core | sheet-md: Markdown tables as sheets, formulas (hot-formula-parser), formats. |
| `sheets-components.js` | surface | Settings section for the spreadsheet's optional components (DuckDB, Pyodide). |

> `sheet-core.js` stays: it evaluates sheet-md tables in pages and slides and in the plain view. The spreadsheet
> editor itself is Folio Sheets on Univer, in `src/sheets/` below ([ADR 0012](../adr/0012-sheets-on-univer-with-a-data-engine.md)).

## Folio Sheets — `src/sheets/`

The spreadsheet editor on [Univer](https://univer.ai) ([ADR 0012](../adr/0012-sheets-on-univer-with-a-data-engine.md), design in
[sheets/README.md](../sheets/README.md)). `core/` is pure and shared by the window, the data engine, the command line
and tests; `engine/` runs in the data engine (an Electron utilityProcess, `src/main/sheets-engine.js`); `ui/` draws in
the window.

| File | Kind | Responsibility |
|---|---|---|
| `cli.js` | core | The `folio-sheets` command line: formulas, FQL, conversion and what-if without a window. |
| `core/a1.js` | core | A1 addresses and Univer ranges. |
| `core/cell-text.js` | core | How one cell value is written in a Markdown table cell and read back. |
| `core/collab.js` | core | Operation log and contracts for a future sync service (no network code). |
| `core/convert.js` | core | sheet-md v2 ⇄ Univer workbook data, lossless for sheets the person did not change. |
| `core/diff.js` | core | What changed between two versions of a workbook, cell by cell. |
| `core/formula-cache.js` | core | Univer's compiled-formula cache: raised limit, emptied when names, sheets or tables change. |
| `core/formula-incremental.js` | core | Incremental recalculation: reuses Univer's dependency trees, rebuilds only changed formulas. |
| `core/preview.js` | core | The first screen of a big workbook, cut out and computed first (pure formulas only). |
| `core/region.js` | core | Excel's current region: the block of filled cells around a cell (Ctrl+T on one cell). |
| `core/fql/parse.js` | core | FQL parser (Power Query and Power Pivot as text). |
| `core/fql/run.js` | core | FQL compiler and runtime on Arquero column tables. |
| `core/jquery-lite.cjs` | core | The part of jQuery pivottable needs, without a DOM. |
| `core/pivot-jquery.js` | core | Makes jQuery global for pivottable before it loads. |
| `core/pivot.js` | core | PivotTables as readable ```` ```pivot ```` blocks. |
| `core/refs.js` | core | Which cells a formula reads; circular and broken references from the file alone. |
| `core/replay.js` | core | Replays the operations a Folio Script returns as undoable Univer commands. |
| `core/sheetmd.js` | core | sheet-md v2 documents: parse and write. |
| `core/style.js` | core | Cell styles: sheet-md keys ⇄ Univer style data. |
| `engine/book.js` | engine | Whole-workbook jobs (Refresh all, macros) on a headless Univer. |
| `engine/crypto.js` | engine | Protection passwords, encryption and signatures (node-forge). |
| `engine/duck.js` | engine | External data through DuckDB (optional component). |
| `engine/headless.js` | engine | Univer without a window, with Folio's formula cache and incremental recalculation. |
| `engine/io.js` | engine | Import and export: .xlsx/.xlsm, CSV, PDF and more. |
| `engine/python.js` | engine | Python in Pyodide (optional component). |
| `engine/script-describe.js` | core | The functions a script defines, read without running it. |
| `engine/script.js` | engine | Folio Script in a QuickJS sandbox. |
| `engine/whatif.js` | engine | Goal seek, data tables, scenarios, Monte Carlo on a headless copy. |
| `engine/worker.js` | engine | The data engine's entry point and method table (includes `calc.preview`). |
| `engine/xlsx-stream.js` | engine | Streaming .xlsx export for workbooks past ~400k rows (row by row to a file, progress, cancel). |
| `engine/xlsx-chart.js` | engine | Charts to and from .xlsx (column, bar, line, area, pie, donut, scatter, radar). |
| `engine/values.js` | engine | Computed values of a workbook on a headless Univer, and the ranges dynamic arrays fill (for export). |
| `engine/xlsx-cf.js` | engine | Conditional formatting to and from .xlsx. |
| `engine/xlsx-formula.js` | engine | Excel function prefixes (`_xlfn.`) in and out of formulas. |
| `ui/charts.js` | surface | Charts over the grid (ECharts). |
| `ui/commands.js` | surface | Ribbon command id → Univer command. |
| `ui/engine-client.js` | surface | The window's calls to the data engine. |
| `ui/extensions.js` | surface | Workbook hooks and extension points. |
| `ui/floats.js` | surface | Slicers, timelines and macro buttons over the grid. |
| `ui/formula-worker.js` | surface | Univer's formula engine in a Web Worker, with the formula cache and incremental recalculation. |
| `ui/functions.js` | data | Function library menus. |
| `ui/i18n.js` | core | Interface text for Sheets. |
| `ui/icons.js` | data | Generated Lucide icons. |
| `ui/locale-it.js` | data | Italian interface text. |
| `ui/panels/audit.js` | surface | Formula auditing: precedents, dependents, errors, cycles. |
| `ui/panels/cf.js` | surface | Quick conditional formatting rules. |
| `ui/panels/chart.js` | surface | Chart settings. |
| `ui/panels/code-style.js` | surface | Syntax colours for panel code editors. |
| `ui/panels/entity.js` | surface | Rich data types in cells. |
| `ui/panels/form.js` | surface | Data form, one record at a time. |
| `ui/panels/fql-lang.js` | surface | FQL highlighting and completion. |
| `ui/panels/history.js` | surface | Versions, comparison and activity. |
| `ui/panels/index.js` | surface | The side panel host; panels load on first use. |
| `ui/panels/kit.js` | surface | Building blocks every panel uses. |
| `ui/panels/model.js` | surface | Data model (Power Pivot). |
| `ui/panels/pivot.js` | surface | PivotTable fields. |
| `ui/panels/print.js` | surface | Page setup. |
| `ui/panels/protect.js` | surface | Protection, encryption and signatures. |
| `ui/panels/python.js` | surface | Python blocks. |
| `ui/panels/queries.js` | surface | Queries and connections (FQL). |
| `ui/panels/scripts.js` | surface | Scripts, macros, custom functions, hooks. |
| `ui/panels/series.js` | surface | Fill series. |
| `ui/panels/slicer.js` | surface | Slicers and timelines. |
| `ui/panels/text-to-cols.js` | surface | Text to columns. |
| `ui/panels/whatif.js` | surface | What-if analysis and simulation. |
| `ui/print-ui.js` | surface | Print and PDF. |
| `ui/protection.js` | surface | Sheet protection. |
| `ui/ribbon.js` | data | The ribbon's tabs, groups and controls. |
| `ui/sheets.css` | styles | Univer's styles, then Folio's. |
| `ui/shortcuts.js` | surface | Excel shortcuts Univer lacks: Ctrl+T table, Ctrl+; date and time, Alt+= AutoSum. |
| `ui/surface.js` | surface | The sheet surface: ribbon, grid, side panel; load, save, first-screen preview. |
| `ui/univer.js` | surface | Univer in the window, and the formula worker's start. |
| `ui/value-cache.js` | surface | Computed values of big workbooks kept between sessions. |

## Built-in slide templates — `src/templates/`

`Corporate`, `Editorial`, `Folio`, `Graphite`, `Mono`, `Pitch`, `Studio`, `Swiss` (`*.slides.md`): the decks the template
gallery offers. They are imported as text into the bundle. How to write one: [TEMPLATES.md](../TEMPLATES.md).

<!-- docs-map: src/templates/Corporate.slides.md src/templates/Editorial.slides.md src/templates/Folio.slides.md src/templates/Graphite.slides.md src/templates/Mono.slides.md src/templates/Pitch.slides.md src/templates/Studio.slides.md src/templates/Swiss.slides.md -->
