# board-md specification and conformance corpus

The syntax of a `.board.md` file is defined once, in [FORMATS.md, board-md](FORMATS.md#board-md); this page does not repeat it. It says what a reader or writer must do to claim conformance, and where the tests are.

A file has a front matter (optional), a `board` block (what is on the board), a `<!-- board-view -->` comment (where and how it is drawn), a `## Notes` list, and further `## Page: Name` sections that each repeat that layout. See [Version 1](FORMATS.md#version-1-meaning-in-the-block-layout-under-it), [Pages](FORMATS.md#board-md) and Layers in the same file.

## Rules for a conforming reader and writer

1. **Opening writes nothing.** Parsing a file and writing it back with no change gives the same bytes: every line ending (LF or CRLF), comment, blank line, unknown view line and unreadable line is kept.
2. **An edit touches only its lines.** Changing one shape changes its code line or its view line, not its neighbours.
3. **Pages are independent.** The text is split before each `## Page: Name` heading and joined back with nothing added or lost; every page is itself a board.
4. **Newer versions are read-only.** A file whose front matter says `board: { version: N }` with N above the one the reader knows is shown, never written.
5. **Damage is reported, not repaired.** An unknown kind, a repeated id, an unreadable line or a truncated view is an error with a line number and a fix; the text is not changed.
6. **Unknown things are kept.** View lines for ids that no longer exist, and data keys the reader does not know, stay in the file.

## Conformance corpus

`test/board-corpus/*.board.md` plus `test/fixture/System.board.md`, run by `test/board-corpus.test.mjs`. For each file the runner asserts rules 1 to 5: the whole file, every page and a CRLF copy write back byte for byte (a read-only file must refuse the write), and the counts of shapes, connectors, pages and errors are the expected ones.

| File | Covers |
| --- | --- |
| `minimal.board.md` | a block only; implicit shapes, auto placement |
| `checkout.board.md` | view lines, tags, `when` rules, layers, votes, guides, fan-out, `=id`, bend points, notes |
| `sequence.board.md` | lifelines, messages, `autonumber`, `alt`/`else` fragments |
| `pages.board.md` | two pages, a layer line on the second |
| `newer-version.board.md` | a newer format version, read-only |
| `damaged.board.md` | repeated id, unknown kind, unreadable line, orphan view line, truncated view |

To add a case, drop a file in `test/board-corpus/` and a row in `WANT` in the runner. A new syntax element belongs in the corpus in the same PR as its entry in FORMATS.md.
