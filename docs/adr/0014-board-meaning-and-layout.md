# 0014. Boards keep meaning in the block and layout under it; ELK allowed later, no PlantUML

- Status: Accepted
- Date: 2026-11-28

## Context and problem

A board-md file mixed what a diagram says with where it is drawn: `api: component "Orders API" @400,105 {fill: #eee}`. A canvas edit re-wrote the whole block, so dragging one shape produced a diff on every line and pinned every auto-placed shape. Code review, merges and assistants all paid for it (#107, #108).

## Options considered

- Keep one block, write it more carefully.
- Meaning in the block, layout in a `<!-- board-view -->` comment after it, comments in a `## Notes` section (D1).
- A JSON sidecar file for the layout.

For automatic layout: dagre (already bundled), elkjs, or both. For text diagrams: Mermaid import and export, and PlantUML.

## Decision

- **D1.** The block holds ids, kinds, labels, `in`, `#tags`, `{data}`, connectors with fan-out and chains. Places, sizes, styles, locks and layers go in the view comment; notes go in `## Notes`. Old inline boards stay readable and are written back in their own form; *Separate layout* converts one on request. The file stays one Markdown file that renders on GitHub.
- **D2.** A connector is named with `=id`, so the view can style it.
- The writer keeps every line it did not change (a concrete syntax tree of lines and tokens): renaming a shape changes one line, moving it changes one view line, opening writes nothing.
- **D3, elkjs.** The licence allows it from 0.12.0; it is not used in 1.8 because the MVP does not need a second engine. elkjs before 0.12 is EPL-2.0 only, which cannot be combined with Folio's AGPL-3.0. elkjs 0.12.x declares `EPL-2.0 OR GPL-3.0-or-later` in `package.json`, and the `LICENSE.md` in the published 0.12.2 package fills in Exhibit A ("This Source Code may also be made available under the following Secondary Licenses … GNU General Public License v3.0 or later"), checked in the npm tarball on 28 Nov 2026. GPL-3.0-or-later can be combined with AGPL-3.0 (section 13 of both licences), so Folio may ship elkjs 0.12.2 or later under that option, pinned to an exact version whose `LICENSE.md` still carries the notice. Until then dagre is the only engine; the view's `layout dagre 3.1.3 LR` line records which engine placed the shapes, so a later engine does not move them by surprise.
- **D4, PlantUML.** Never bundled: it needs a Java runtime and a GPL jar, and a board does not need it. Mermaid flowcharts import and export instead, with a report of everything that could not be carried over.

## Consequences

- Diffs of a canvas edit are one or two lines, and the file and the canvas can be edited at the same time: unsaved canvas edits merge per element and field with a change on disk.
- Assistants change boards with batches of ops on ids (`apply_board_ops`), all or nothing, guarded by a revision.
- Two places to look for one shape. The canvas, the code view's selection sync and `get_board` hide that; the format doc explains it.
- Adding elkjs is a separate change: pin the version, check its `LICENSE.md` again, record it in the licence list. Done in 1.8 (6 Dec 2026): elkjs 0.12.2, whose `LICENSE.md` still carries the Exhibit A notice, pinned exactly and listed in NOTICE, as the `elk` engine. Revisit D4 only if PlantUML can run without Java.
