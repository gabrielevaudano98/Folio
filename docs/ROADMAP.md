# Folio roadmap

The plan by milestone. Every open item is a GitHub issue; the milestone names match the ones on GitHub. For what is
half-built right now (open pull requests, unmerged branches, known bugs) read [STATUS.md](STATUS.md) first. The top
priority stays the same: an app people trust with their files.

## Now: Public release

What a first release that is not pre-alpha needs.

- **No known data-loss bug**: fast tab switch [#82](https://github.com/gabrielevaudano98/folio/issues/82); the page fixes from PR #77 [#81](https://github.com/gabrielevaudano98/folio/issues/81) (in *v1.6 Pages*).
- **Signed builds** (moved to 2.0): macOS Developer ID and notarisation [#3](https://github.com/gabrielevaudano98/folio/issues/3), Windows signing [#4](https://github.com/gabrielevaudano98/folio/issues/4), signing for the auto-update [#268](https://github.com/gabrielevaudano98/folio/issues/268). No certificates are available, so they cannot be done now; they stay open on the 2.0 milestone. **Auto-update** from GitHub Releases [#2](https://github.com/gabrielevaudano98/folio/issues/2) is built (installs on the Windows installer, notifies on macOS and portable; see [updates](explanation/updates.md)).
- **Responsiveness**: startup and opening a long page under the 100 ms budget [#90](https://github.com/gabrielevaudano98/folio/issues/90).
- **Meeting recorder measured** on a real Windows call [#88](https://github.com/gabrielevaudano98/folio/issues/88).
- Accessibility of the board canvas and the spreadsheet [#6](https://github.com/gabrielevaudano98/folio/issues/6): audited and fixed ([results](explanation/accessibility.md)); spreadsheet cells for screen readers (Univer draws on a canvas) and a check with real screen readers are still open.
- Release workflow without a third-party publish action [#83](https://github.com/gabrielevaudano98/folio/issues/83).

## Now: v1.6 Pages: Notion parity

Notion-grade page editing in plain Markdown. Built as three stacked pull requests:
[#69](https://github.com/gabrielevaudano98/folio/pull/69) (chips, dates, callouts, page icon) →
[#77](https://github.com/gabrielevaudano98/folio/pull/77) (data fixes, page actions, lock) →
[#79](https://github.com/gabrielevaudano98/folio/pull/79) (search window, reminders, page appearance).
Then wave 2 batch 2 [#85](https://github.com/gabrielevaudano98/folio/issues/85), the follow-ups [#86](https://github.com/gabrielevaudano98/folio/issues/86) and wave 3 [#87](https://github.com/gabrielevaudano98/folio/issues/87).

## Done: Sheets on Univer (1.8)

Folio Sheets on [Univer](https://github.com/dream-num/univer): Excel-grade grid, pivots, charts, queries, scripts,
Python, what-if, `.xlsx`/`.xlsm` round trip, a data engine process and new MCP tools; big workbooks recalculate in under
a second. Closed [#7](https://github.com/gabrielevaudano98/folio/issues/7), [#14](https://github.com/gabrielevaudano98/folio/issues/14), [#15](https://github.com/gabrielevaudano98/folio/issues/15), [#16](https://github.com/gabrielevaudano98/folio/issues/16) and [#84](https://github.com/gabrielevaudano98/folio/issues/84). Afterwards: live sync and presence, an AI copilot
(area 28), streaming export of very large workbooks.

## Next: v1.2 Editors (open after 1.5; the name is historical)

- Slides: screen recording, screenshots and 3D models are done ([#94](https://github.com/gabrielevaudano98/folio/issues/94), 1.8; checked on real machines); video export [#97](https://github.com/gabrielevaudano98/folio/issues/97) (done: PNG per slide, animated GIF and MP4/WebM video with transitions, animations and narration, drawn by WebCodecs in a hidden window; no ffmpeg, no download; checked on real machines).
- Boards: the board upgrade [#107](https://github.com/gabrielevaudano98/folio/issues/107) (MVP [#108](https://github.com/gabrielevaudano98/folio/issues/108) for 1.8: layout section, minimal diffs, op batches for assistants, Mermaid); connector waypoints [#11](https://github.com/gabrielevaudano98/folio/issues/11) (in the format, drawn and edited on the canvas: drag the line or a + to bend it, guides and the grid snap, bend points take focus and arrows and Delete work them). Sequence diagrams ([#12](https://github.com/gabrielevaudano98/folio/issues/12)) are done: messages, fragments, activations and autonumber, with Mermaid in and out. Images and the pen ([#13](https://github.com/gabrielevaudano98/folio/issues/13)) are done, with a highlighter and an eraser.
- Charts: more types and axis titles [#17](https://github.com/gabrielevaudano98/folio/issues/17) — done: donut, combo with a secondary axis, axis titles,
  value labels, the same as native PowerPoint charts.

## Next: v1.3 AI-native

- Structured MCP tools for boards (slides and sheets done) [#19](https://github.com/gabrielevaudano98/folio/issues/19).
- Ask your AI from inside Folio [#20](https://github.com/gabrielevaudano98/folio/issues/20).
- Chat mode, phase 4 [#106](https://github.com/gabrielevaudano98/folio/issues/106): plan-then-approve, board/markdown tasks, per-change review and Ask AI on the chat agent are done; the in-app Work-mode helper (AI Writer) is done, tested with fakes only.

## Later

Linux build [#23](https://github.com/gabrielevaudano98/folio/issues/23), meeting recorder on macOS [#89](https://github.com/gabrielevaudano98/folio/issues/89),
branch clean-up [#91](https://github.com/gabrielevaudano98/folio/issues/91).

## Shipped

Releases are on [GitHub Releases](https://github.com/gabrielevaudano98/folio/releases); all are pre-alpha and unsigned.

- Live captions while presenting ([#96](https://github.com/gabrielevaudano98/folio/issues/96), 1.8): done, on-device with the Parakeet speech model (meetings stay on Whisper), checked with the real model.
- **On `main`, ships in 1.8 as a preview** (maintainer decision, 13 Dec): picture background removal in slides, after a consented model download ([#95](https://github.com/gabrielevaudano98/folio/issues/95), PR #318), and the ChatGPT plan sign-in for Chat mode ([#105](https://github.com/gabrielevaudano98/folio/issues/105)); both tested with fakes only, so the 1.8 notes (`docs/release-notes/v1.8.0.md`) call them previews. Their issues close after the maintainer's real check.
- **1.8.1** (13 Dec 2026): patch. The ChatGPT plan model picker now always offers a list plus "Other model…" and says why OpenAI's list could not be loaded ([#420](https://github.com/gabrielevaudano98/folio/pull/420)); the ChatGPT plan sign-in ([#105](https://github.com/gabrielevaudano98/folio/issues/105)) stays a preview.
- **1.8.0** (13 Dec 2026, milestone 1.8): closes the milestone. New since 1.7.1: Board layout V1 (pinned anchors under ELK, layout preview, pin and unpin, relative placement, org chart, container layout; [#404](https://github.com/gabrielevaudano98/folio/issues/404)) and Board render V1 (line jumps, flow, label place, port points, Markdown labels, placeholders, tooltips; [#406](https://github.com/gabrielevaudano98/folio/issues/406)), both [#109](https://github.com/gabrielevaudano98/folio/issues/109); the two previews, picture background removal ([#95](https://github.com/gabrielevaudano98/folio/issues/95)) and the ChatGPT plan sign-in ([#105](https://github.com/gabrielevaudano98/folio/issues/105)). Leftovers (VS Code board preview, HCL .tf import, parallel-edge nudging, per-page extras) are in [#418](https://github.com/gabrielevaudano98/folio/issues/418).
- **1.7.1** (13 Dec 2026): the bulk of milestone 1.8: Folio Sheets on Univer, slides leftovers ([#9](https://github.com/gabrielevaudano98/folio/issues/9), [#92](https://github.com/gabrielevaudano98/folio/issues/92), [#93](https://github.com/gabrielevaudano98/folio/issues/93)), the Review sheet edit ([#18](https://github.com/gabrielevaudano98/folio/issues/18)), live captions ([#96](https://github.com/gabrielevaudano98/folio/issues/96)), the Board upgrade ([#107](https://github.com/gabrielevaudano98/folio/issues/107), [#108](https://github.com/gabrielevaudano98/folio/issues/108), [#109](https://github.com/gabrielevaudano98/folio/issues/109), [#110](https://github.com/gabrielevaudano98/folio/issues/110)) with its MCP board tools, profiles and prompts (84 tools in 1.8.0), Chat mode phase 4 and the **AI Writer** for Work mode ([#106](https://github.com/gabrielevaudano98/folio/issues/106), [#403](https://github.com/gabrielevaudano98/folio/issues/403)), PDF, Word and HTML exports that follow the remote-image choice ([#387](https://github.com/gabrielevaudano98/folio/issues/387)), and the MP4 export fixes ([#366](https://github.com/gabrielevaudano98/folio/issues/366)).
- **1.7.0** (28 Nov): no data lost on a fast tab switch for slides, boards and sheets ([#82](https://github.com/gabrielevaudano98/folio/issues/82)); Notion follow-ups: MCP lock, toggle titles, search filters, reminders, appearance ([#86](https://github.com/gabrielevaudano98/folio/issues/86)).
- **1.6.0** (28 Nov 2026): **Notion-parity pass on pages** (reminders, search window, page appearance, locks, page dates and icon, duplicate and move, `+name` links, reopen closed tab, light/dark command, favourites and recent, turn blocks into a page, drop files on a page, page info); **AI**: review each change with Accept/Reject, 9 board and sheet MCP tools, "Ask AI about this note"; **Linux AppImage**; opt-in automatic update checks from GitHub Releases ([#2](https://github.com/gabrielevaudano98/folio/issues/2)); security pass (CodeQL findings, safer Open on attached files, template fetch redirects, Dependabot).
- **1.5.1** (27 Nov): the speech model uses more threads on bigger processors, at most 5.
- **1.5.0** (27 Nov): one-click meeting recording from the sidebar; on Windows, an offer to record when another app starts
  a call (reads the microphone consent store, off by default); image fixes.
- **1.4.0–1.4.2** (21–22 Nov): web images in notes load only when asked; meeting recorder fixes (empty audio, no-sound warning).
- **1.3.0–1.3.2** (21 Nov): **Pages Studio** (D0–D16 and attachments in `.asset/`, [plan](PAGES-PLAN.md)); English and Italian interface; meeting
  recorder as an optional download (local Whisper, checked notes); Phase 2: lean installer (14 MB of app code), faster
  start, atomic writes, crash recovery, this documentation set.
- **1.2.0** (20 Nov): **Slides Studio** P0–P15 ([plan](SLIDES-PLAN.md)).
- **1.1.0** (19 Nov) and 1.0: page editor, slides-md with PowerPoint and PDF export, board-md canvas, sheet-md grid,
  charts, MCP server with live reversible AI edits, CI, CodeQL, Dependabot, AI reviews.

## Done in 1.4.0

- Web images in notes are opt-in. The preview and the editor no longer load them by themselves, so a note you did not write cannot tell that you opened it. A notice offers to load them for that note, or Settings loads them always; either way they go through the app's guarded fetch (public addresses only), and the page's security policy no longer allows `https:` images.

## Done in 1.2.3

- The MCP bridge now runs inside the app binary (`--mcp-stdio`), so the `RunAsNode` fuse is off on macOS and Linux (Windows keeps it, its exe gets no stdin). Existing client configs keep working; on macOS and Linux Connect rewrites them to the new form, while Windows keeps the legacy form. CI starts the packaged builds and talks MCP to them. Fuses are set per platform in `build/afterPack.cjs`.

## Done in 1.2.2

- Security review of the main process. A note can no longer pull a file from outside the open folder into an export (`file:` images, and links, are checked against the folder and limited to media types); remote images are fetched only from public addresses (checked by name and by what the name resolves to) and are limited to media types and 30 MB. Links inside the folder that lead outside are refused, as are hidden files and folders (`.git`, `.env`, `.ssh`) and changes to the folder itself, for the app and for AI assistants alike. Only the app page can call the main process, the window cannot be navigated to another page, only the microphone permission is granted, the settings file (which holds the MCP token) is owner-only, PDF export uses a private temporary folder, and the token is compared in constant time. Electron 45.4.1; the packaged app turns off `NODE_OPTIONS` and the inspector. Also fixes the image picker, which failed with an error, and asks macOS for microphone access so narration works in signed builds.

## Done in 1.2.1

- Undo and redo everywhere: one history per tab (pages, visual editor, slides, boards, sheets), toolbar buttons, Edit menu and palette; undo and redo for file actions (create, rename, move, trash); back and forward between notes.
- Security: transitive `image-size` and `katex` pinned to patched versions; CodeQL action v4; animation comment scanner without regex backtracking.
