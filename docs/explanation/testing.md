# Testing, CI and review

How Folio is checked, from a pure function to a packaged installer. Commands are in
[build, run and test](../how-to/build-run-test.md); this page explains what each layer protects and where to add a test.

## Layers

| Layer | Runs | Protects | Files |
|---|---|---|---|
| **Format round trips** | Node (bundled with esbuild first) | Invariant 1: parse → serialize gives the same bytes; one edit changes only its lines. Every format change adds a case here. | `test/formats.test.mjs`, fixtures in `test/fixture/` (`pages/` is the Markdown fidelity corpus) |
| **Pure cores** | Node | Page tools, history, assets, git log, i18n catalogues, components and catalog pins, call detection, thread count | `pagetools`, `history`, `assets`, `git-log`, `i18n`, `features`, `mic-watch`, `threads` `.test.mjs` |
| **Security** | Node and in-app | Workspace boundary (`..`, links out, hidden folders), token and Host/Origin checks, remote images only from public addresses, window lockdown | `security.test.mjs`, `security-app.test.mjs`, `remote-images.test.mjs`, `export-remote.test.mjs` |
| **Data safety** | Node and in-app | Atomic writes, a failed save keeps the text, undo everywhere | `atomic.test.mjs`, `save-fail-ui.test.mjs`, `undo.test.mjs` |
| **MCP end to end** | Node and in-app | Every tool over stdio (and over HTTP with a running app), read-only switch, locked pages refuse AI writes (stdio direct, HTTP and relay, a lock set in the window applies at once), server version matches `package.json` | `mcp.test.mjs`, `mcp-gating.test.mjs`, `mcp-lock-app.test.mjs`, `stdio-binary.test.mjs` |
| **Generated docs** | Node | `docs/reference/` matches the code; the source map lists every file | `scripts/docs-reference.mjs --check`, `docs-map.test.mjs` |
| **In-app UI** | Electron under xvfb on Linux | Each feature driven in the real window, with the file on disk checked after | about 35 files: `pages`, `tables-ui`, `chips-ui`, `review-ui`, `canvas`, `arrange`, `text`, `motion`, `presenter`, `interop`, `templates`… |
| **Accessibility** | In-app | axe-core on the shell, the board and the spreadsheet; keyboard, names and no trap on the slide and board canvases ([audit](accessibility.md)) | `a11y-ui.test.mjs`, `a11y-canvas.test.mjs`, `a11y-board-sheet.test.mjs` |
| **Performance** | In-app | 200-slide deck opens and edits within budget | `perf.test.mjs`; the full baseline is `scripts/perf.mjs` ([how-to](../how-to/measure-performance.md)) |
| **Visual regression** | In-app, Linux only | Slide rendering, compared with pixelmatch against `test/visual/*.png` | `visual.test.mjs` |
| **Smoke** | In-app | The app starts, opens every type, no console errors | `smoke.test.mjs` |
| **Opt-in** | On request | Meeting recorder end to end with real models (`FOLIO_MEETING_E2E=1`), packaged binary (`FOLIO_BINARY`) | `meeting.test.mjs`, `stdio-binary.test.mjs` |

`test/run.mjs` runs them in this order and skips the in-app ones when there is no display (`FOLIO_SKIP_UI=1` skips them
on purpose).

## The in-app harness

UI tests start the real app with `FOLIO_SHOT` pointing to a JSON list of steps; the app runs them in the window and quits
(`devShot` in `src/main/main.js`, development builds only). `test/harness.mjs` gives the building blocks:

- `workspace(name, port)`: a temporary copy of `test/fixture/` and a settings folder with its own MCP port;
- `runApp(w, steps)`: starts Electron and collects the values the steps log;
- steps: `{ js, wait, log }` to run code in the window, `{ size }`, `{ out }` for a screenshot, and others such as
  `{ dark }`, `{ metrics }`, `{ quit }` (see `devShot` in `main.js`); helpers `open(file)`, `step(expr)`, `log(expr)`,
  `errors` (console errors seen by the page) and, for slides, `pick(id)` (select an object on the canvas).

Prefer conditions to fixed times. A step with `until` (an expression run in the window) goes on as soon as it is
truthy, `wait` being then only the most to wait (a timeout prints `[folio-error] shot until timed out`), and `settle`
an optional pause after it. `window.__folioIdle()` is true when nothing is waiting to be read or written: no file being
opened, no change waiting for the page editor's pause or autosave, no save on its way, every tab saved, and the shown
document's editor loaded; `window.__folioActive` is the path shown. Opening a document is then
`{ js: click, until: "__folioActive === 'pages/a.md' && __folioIdle()", wait: 8000 }`. A fixed wait stays where no
condition says the app is done (a surface's own pause before it reports a change, an animation).

A good UI test does the gesture, then reads **the file on disk** (`w.read('Name.md')`), because the file is the
document. Give each test file its own port so they can run in parallel.

## Where to add a test

- Changed a format (page syntax, slides, board, sheet, meeting note): a round-trip case in `test/formats.test.mjs` and
  a line in [FORMATS.md](../FORMATS.md). Required.
- Added or changed an MCP tool: a case in `test/mcp.test.mjs`, then `node scripts/docs-reference.mjs`.
- Touched paths, IPC or network: `test/security.test.mjs` or `security-app.test.mjs`.
- New interface feature: an in-app test with the harness that checks the file afterwards.
- New file in `src/`: a line in the [source map](../reference/source-map.md).
- Fixed a bug: a test that fails before the fix.

## Continuous integration (`.github/workflows/`)

| Workflow | When | What |
|---|---|---|
| `ci.yml` | Push to `main`, pull requests **targeting `main`**, manual | The suite in 14 parallel shards (`tests.yml`, below), then the check `Test (formats, MCP, UI smoke)` (all shards green + attribution check, AGPL 7(b)). On push it also packages Windows, macOS and Linux in parallel with the tests, checks Electron fuses and talks MCP to the packaged binary, uploads the installers; packaging is skipped when only docs, templates or repository settings changed |
| `tests.yml` | Called by `ci.yml` and `release.yml` | `FOLIO_SHARD=i/14 FOLIO_JOBS=2 xvfb-run -a npm test` on 14 machines, `node_modules` cached by the lockfile. `test/run.mjs` packs the steps by their durations in `test/timings.json` (longest first onto the least loaded shard) and runs two at a time, each in its own network namespace (`unshare -rn`, so fixed ports never clash) with its own Xvfb display per lane; perf, visual and reminders UI tests run alone. `FOLIO_SHARD=2/14 FOLIO_JOBS=2 FOLIO_LIST=1 xvfb-run -a node test/run.mjs` lists a shard's steps (without a display the UI steps are left out, so the packing differs from CI). Add a test file to the `STEPS` list in `test/run.mjs`; a new step gets a default estimate until a CI run measures it; after a run on `main` that includes it, `node scripts/test-timings.mjs` refreshes `test/timings.json` (or pass a pull request's run id) |
| `release.yml` | Push to `main` that changes `package.json` (or `release.yml`), a `v*` tag, manual | Tests again (same shards), builds Windows (NSIS x64/arm64, portable), Linux (AppImage) and macOS (universal DMG and ZIP) through `package.yml`, publishes a GitHub release `v<version>` with Windows and Linux, then adds the macOS files when that build succeeds ([how-to](../how-to/release.md)) |
| `package.yml` | Called by `release.yml`, once per operating system | Builds the installers for one OS and uploads them as the artifact `folio-<OS>` |
| `release-retry.yml` | A **Release** run that did not succeed | When the only job that did not succeed is a cancelled macOS build (no macOS runner was free), waits five minutes and re-runs it, which also re-runs `publish-mac`. At most two retries; nothing is re-run when another job failed |
| `codeql.yml` | Push to `main`, pull requests targeting `main`, weekly (Monday 04:23 UTC) | GitHub CodeQL security analysis |
| `roadmap.yml` | Push to `main` changing `.github/roadmap.json` | Creates labels, milestones and issues listed there (skips titles that exist) |
| `claude.yml` | `@claude` in an issue or a PR | Claude Code answers, reviews or opens a fix (needs `ANTHROPIC_API_KEY`) |

A pull request whose base is another branch (a stacked PR) gets **no** test run; run the suite locally.

Dependabot (`.github/dependabot.yml`) opens npm updates weekly (editor and build packages grouped, at most 5 open pull
requests) and GitHub Actions updates monthly. `main` has no branch protection.

## Review

Pull requests are reviewed by the maintainer and by AI reviewers: [cubic](https://cubic.dev) reads `cubic.yaml` (deeper
"ultrareview" when `src/main/**`, `src/mcp/**` or a format parser changes) and `AGENTS.md`; CodeAnt AI (a GitHub app,
no config in the repository) also comments; Claude Code answers when mentioned as `@claude`.
Their comments are suggestions; the maintainer decides. The PR template (`.github/PULL_REQUEST_TEMPLATE.md`) asks for
the invariants each change keeps.
