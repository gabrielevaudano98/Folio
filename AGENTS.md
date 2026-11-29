# AGENTS.md — context for AI coding and review agents

This file is the single source of truth for every agent (Claude Code, Codex, Copilot, reviewers). `CLAUDE.md` only points here; do not copy rules into it.

Folio is an Electron desktop app (Windows, macOS) for Markdown documents that
AI assistants edit through MCP. Everything the user creates is a `.md` file.

## Map
- `src/main/` main process: window, IPC, file watcher, MCP HTTP server, AI app config writers.
- `src/main/notes.js` all file operations; every path goes through `resolve()` and must stay inside the workspace.
- `src/main/mcp-tools.js` MCP tool table shared by the HTTP server and `src/mcp/stdio.js`.
- `src/renderer/app.js` shell: tabs, tree, views, AI edit banner and undo.
- Document types, each a pure core plus a surface: `rich.js` (pages, TipTap), `slides-core.js`/`slides.js`/`slides-pptx.js`,
  `board-core.js`/`board.js`, `sheet-core.js` + `src/sheets/` (Folio Sheets: Univer surface, panels, data engine process; docs/sheets/README.md), `chart.js` (shared charts).
- Formats are specified in `docs/FORMATS.md`. That file is also served to AI assistants by the `get_format_guide` tool.
- `src/main/features/` and `src/main/meeting/` optional features: pinned downloads (`catalog.js`) and the meeting recorder.
- Full documentation: `docs/README.md` (architecture in arc42, decisions in `docs/adr/`, generated references in `docs/reference/`).
- **Before starting work read `docs/MEMORY.md`** (decisions, rules of the road, current focus) **and `docs/STATUS.md`** (open PRs, unmerged branches, known bugs, what needs a person).
- Every file in `src/` has its own row in `docs/reference/source-map.md` (`test/docs-map.test.mjs` enforces it); how the editors work: `docs/explanation/editors.md`.

## Invariants (reviewers: flag violations)
1. **Lossless round-trip.** Opening a file must not rewrite it. Editing one thing must not reformat unrelated text.
   Every format change ships with a test in `test/formats.test.mjs`.
2. **Workspace boundary.** No file access outside the open folder; writes only to `.md .markdown .mdx .txt` (pictures and other attached files are copied into the note's `.asset/` folder by `src/main/assets.js`, which refuses a folder that leads outside through a link).
3. **MCP safety.** HTTP server binds 127.0.0.1, checks the bearer token and Host/Origin. Write tools respect "Let AI edit notes".
4. **Electron security.** `contextIsolation: true`, `sandbox: true`, no `nodeIntegration`, no remote content in the app window.
5. **Design system.** Colours, fonts, radii and motion only through `src/renderer/tokens.css`. Grey palette only (chroma 0).
   No uppercase tracked labels, no emoji as icons, visible `:focus-visible`, `prefers-reduced-motion` respected.
   Exception: colours an author gives to page content (`[text]{color=…}`) use the `--content-*` tokens; the interface itself never does.
6. **Responsiveness and data safety.** In the main process, reading and writing notes and all network work are
   asynchronous; the few small synchronous calls are listed in [process-model](docs/explanation/process-model.md) and
   must not grow. Every file Folio replaces (notes, settings, `mcp-bridge.json`) is written with `atomic.js`. Heavy work
   runs outside the main process and the window ([budget](docs/performance/budget.md)).
7. **Attribution.** Never remove "Based on Folio by Gabriele Vaudano" from NOTICE, README or the About window.

## Commands
- `npm ci` · `npm run build` · `npm test` (formats, MCP end to end, UI smoke test under xvfb on Linux) · `npm start`
- After changing MCP tools, IPC or the component catalog: `node scripts/docs-reference.mjs`. After adding a file in `src/`: a line in the source map. Performance baseline: `node scripts/perf.mjs`.
- Packaging: `npm run dist:win`, `npm run dist:mac` (CI packages them on pushes to `main` that change the app, next to the 4 test shards (`FOLIO_SHARD=i/4`, see docs/explanation/testing.md); a release is published when a merge changes the version in `package.json`, see `docs/how-to/release.md`).

## Working rules for agents
- **Memory file.** `docs/MEMORY.md` holds the project's decisions and current state. **Update it in the same PR** whenever a decision is made, the roadmap or a rule changes, a release ships, or the focus moves. Keep it short and current; delete what is no longer true. `docs/STATUS.md` stays the detailed picture of the code.
- **No secrets.** Never write tokens, keys, passwords, emails, private URLs or personal data into the repo, a PR, an issue or the memory file.
- **One agent per PR.** Before touching a branch or PR, check the open PRs and the branch's recent commits. If another agent or person pushed there in the last day, do not push to it: comment, or open your own branch (`feat/...`, `fix/...`). Never rewrite history on a branch you did not open. Claim an issue by assigning yourself or commenting before starting.
- **Pull requests.** Branch from `main`, keep a PR to one goal, fill the PR template, wait for green CI and review bots (CodeRabbit, cubic, CodeAnt) and answer their findings. The maintainer has delegated merging: merge your own PR when it is green and reviews are addressed, unless it needs a person (see `docs/STATUS.md`).
- **Releases.** When a batch is merged to `main`, bump `version` in `package.json` and publish the GitHub release (`docs/how-to/release.md`); auto-update reads releases.
- **CI over local runs.** Run only the tests that cover your change locally; let CI run the full suite. At most about two parallel jobs.
