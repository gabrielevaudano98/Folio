# 0015. ELK ships in 1.8 as an optional board layout engine

- Status: Accepted
- Date: 2026-12-06
- Supersedes: D3 of [0014](0014-board-meaning-and-layout.md) (elkjs allowed, not used in 1.8)

## Context and problem

ADR 0014 allowed elkjs from 0.12.0 under its GPL-3.0-or-later option, but kept dagre as the only layered engine in 1.8.
The maintainer then decided that every #109/#110 item ships in 1.8, ELK auto-layout among them. Startup must not grow,
and the ops (`applyOps`) are synchronous everywhere: canvas, MCP, merge, undo.

## Decision

- Ship elkjs **0.12.2**, pinned exactly. Its `LICENSE.md` still carries the Exhibit A notice naming GPL-3.0-or-later as a
  secondary licence (checked in the npm tarball on 6 Dec 2026). It is listed in NOTICE.
- It is the `elk` engine in `board-layout.js`, and the record reads `layout elk 0.12.2 LR`, so the shapes it placed are
  never moved by another engine or version by surprise. dagre stays the default.
- It is loaded on first use from `elkjs/lib/elk.bundled.js`, the file Mermaid already ships in a lazy window chunk, so
  the window gains no size. The Node bundles (`main.mjs`, `mcp-stdio.mjs`) carry their own copy, about 1.5 MB each.
- Once loaded, it runs synchronously through elkjs's in-process worker dispatcher, so the ops stay synchronous. Until it
  is loaded, a `layout` op with `engine: elk` is refused. The canvas and the MCP write path load it before applying.
- It runs on the calling thread, as dagre already does. Measured in Node: 50 / 200 / 500 / 1,000 shapes take about
  0.26 / 0.53 / 1.3 / 2.8 s with ELK, against 0.08 / 0.34 / 2.6 / 8.1 s with dagre. A worker would only be worth it for
  both engines together.

## Consequences

- An upgrade of elkjs is a deliberate change: bump the pin, check `LICENSE.md` again, update `ELK_VERSION` (a test
  compares it with the installed package).
- The dispatcher is an elkjs internal. The pinned version and the tests (formats, MCP tools, the canvas menu) catch a
  change to it.
