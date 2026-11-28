# 0014. Boards keep meaning in the block and layout under it; no ELK yet, no PlantUML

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
- **D3, elkjs.** Not used in 1.8. elkjs before 0.12 is EPL-2.0 only, which is not compatible with Folio's AGPL-3.0. elkjs 0.12.0 and later (0.12.2 is current) declares `EPL-2.0 OR GPL-3.0-or-later` in `package.json`; GPL-3.0-or-later can be combined with AGPL-3.0 (section 13 of both licences). But the `LICENSE.md` it ships is the plain EPL-2.0 text without the Exhibit A notice that grants the secondary licence, so the GPL option rests on the `package.json` field alone. Before elkjs ships, the maintainers have to confirm the dual licence upstream (a notice in the repository, or a reply on the issue tracker), and Folio pins a version that carries it. Until then dagre is the only engine; the view's `layout dagre 3.1.3 LR` line records which engine placed the shapes, so a later engine does not move them by surprise.
- **D4, PlantUML.** Never bundled: it needs a Java runtime and a GPL jar, and a board does not need it. Mermaid flowcharts import and export instead, with a report of everything that could not be carried over.

## Consequences

- Diffs of a canvas edit are one or two lines, and the file and the canvas can be edited at the same time: unsaved canvas edits merge per element and field with a change on disk.
- Assistants change boards with batches of ops on ids (`apply_board_ops`), all or nothing, guarded by a revision.
- Two places to look for one shape. The canvas, the code view's selection sync and `get_board` hide that; the format doc explains it.
- Revisit D3 when elkjs's licence notice is fixed upstream; revisit D4 only if PlantUML can run without Java.
