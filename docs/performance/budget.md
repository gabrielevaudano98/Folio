# Performance budget

Folio applies Apple's responsiveness thresholds to its two interface threads (the Electron main process and the window):

- **Under 100 ms** of synchronous work in response to a discrete interaction (a click, a key, opening a document).
- **No hang**: never 250 ms or more without updating the interface.
- **Frames**: for scrolling and typing, keep the work per frame well under 16.7 ms (60 Hz).
- **Launch**: defer work that is not needed to show the first window.

Sources: Apple, [Improving app responsiveness](https://developer.apple.com/documentation/xcode/improving-app-responsiveness)
and [WWDC22 Track down hangs](https://developer.apple.com/wwdc22/10082); Electron,
[Performance](https://www.electronjs.org/docs/latest/tutorial/performance).

## Budgets

| What | Budget | Baseline, 20 Nov 2026 | 29 Nov 2026, before → after #90 |
|---|---|---|---|
| Process start to page loaded | < 1,000 ms | 470–500 ms | 650–670 ms → 590–720 ms |
| Longest task at startup | < 100 ms | 91–108 ms (over budget in some runs) | 120–127 ms → 107–132 ms (over budget) |
| Longest task opening a 400-section page | < 100 ms | 101–110 ms (over budget) | 330–415 ms → 115–154 ms (over budget) |
| Longest task per keystroke | < 100 ms | 50–57 ms | 300–353 ms, 14–16 of 40 keys over 50 ms → 50–78 ms, 1–7 keys |
| Scroll / command palette / quick open | < 100 ms | 0–57 ms | 255–318 / 230–248 / 269–330 ms → 52–89 / 54–96 / 85–126 ms |
| Memory at rest, all processes | as low as possible | 597 MB |
| Installer: app code inside the asar | as small as possible | 14 MB (was 322 MB) |
| JavaScript parsed at startup | as small as possible | 863 KB after 1.3.0 (237 KB before it; 1.3 MB before lazy editors) |
| Meeting recorder: worker / whole app | 3,072 / 4,096 MB | 1.5 GB / 2.2 GB (see [spike](meeting-spike.md)) |

The baseline was measured with `scripts/perf.mjs` in a Linux cloud machine (2 vCPU, software rendering); Windows and
macOS computers are usually faster, with less GPU-process memory. The 29 Nov column is three runs each on a 4 vCPU Linux
machine, also with software rendering. Re-measure on the target computer before and after a change
([how-to](../how-to/measure-performance.md)). `test/perf-budget.test.mjs` runs in CI and fails if the costs below come
back; its bounds sit about twice above the current numbers.

## What #90 fixed (29 Nov 2026)

Profiled with `Profiler` over each action (the app's `profile` test step):

- **Every block of a long page was laid out.** `content-visibility` only applied above 2,500 top-level blocks, and a
  400-section page has about 2,000, so each keystroke forced a 30 ms reflow (ProseMirror's scroll-into-view) and the
  first layout was most of the open. It now applies above 600 blocks, and the class is set before the first layout.
- **Code highlighting walked the whole page on each edit.** It now re-highlights only the code blocks a change touches
  and maps the rest.
- **The link and tag decorations resolved every text node's position** (two tree searches per node per keystroke). The
  walk now passes the parent and the end of the block along.
- **Opening a page initialised every plugin twice** (setting the content, then a fresh state for a clean history). Only
  the history plugin starts over now.
- **Quick open rendered the whole selected page** for its preview pane; it renders a 12,000-character slice around the
  first match.

## Next to look at

- Opening a long page (115–154 ms) and the startup task (107–132 ms) are still over the 100 ms budget on this machine.
  Opening runs the page codec in one task: TipTap's Markdown parser, markdown-it, the lezer Markdown parser and a
  serialisation for the round-trip check, then ProseMirror builds about 2,000 block views. Splitting that work, for
  example by parsing once and sharing the tree, is a codec change of its own. The startup task is the window's script
  evaluation and first render. Measure both on a Windows PC, which usually runs faster.
- Memory at rest: about 600 MB on Linux, a third of it the software GPU process; measure on Windows first.
