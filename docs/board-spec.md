# board-md specification and conformance corpus

The syntax of a `.board.md` file is defined once, in [FORMATS.md, board-md](FORMATS.md#board-md); this page does not repeat it. It says what a reader or writer must do to claim conformance, and where the tests are.

A file has an optional front matter and a `board` block (what is on the board). It may also have a `<!-- board-view -->` comment (where and how it is drawn), a `## Notes` list, and further `## Page: Name` sections that each repeat that layout. See [Version 1](FORMATS.md#version-1-meaning-in-the-block-layout-under-it), [Pages](FORMATS.md#board-md) and Layers in the same file.

## Rules for a conforming reader and writer

1. **Opening writes nothing.** Parsing a file and writing it back with no change gives the same bytes: every line ending (LF or CRLF), comment, blank line, unknown view line and unreadable line is kept.
2. **An edit touches only its lines.** Changing one shape changes its code line or its view line, not its neighbours.
3. **Pages are independent.** The text is split before each `## Page: Name` heading and joined back with nothing added or lost; every page is itself a board.
4. **Newer versions are read-only.** A file whose front matter says `board: { version: N }` with N above the one the reader knows is shown, never written.
5. **Damage is reported, not repaired.** In the code block, an unknown kind, a repeated id, or an unreadable line is an error with a line number and a fix; in the view, a truncated section, an unreadable line or a repeated line is a warning with a line number; a warning may or may not carry a fix. Opening changes no text; the one exception is that any edit that writes (a move, a note, a status, anything) closes a truncated view with a `-->` line at the end (the only line added outside the edit's own lines, an exception to rule 2) before it writes notes, status or new lines, so those never land inside it ([FORMATS.md](FORMATS.md#board-md)).
6. **Unknown things are kept.** View lines for ids that no longer exist, and data keys the reader does not know, stay in the file.

## Conformance corpus

`test/board-corpus/*.board.md` plus `test/fixture/System.board.md`, run by `test/board-corpus.test.mjs`. For each file the runner asserts rules 1, 3 and 4: the whole file, every page and a CRLF copy write back byte for byte (a read-only file must refuse the write and its parsed text must equal the input), and the counts of shapes, connectors, pages and errors are the expected ones. It also checks rule 2 on `checkout.board.md` (moving one shape changes exactly one line) and, for rule 5, the line numbers and fixes of the errors the line of the truncated-view warning in `damaged.board.md`, and that a notes-only and a status-only edit of it close the view before the `## Notes` heading. Rule 6 is exercised by the round trip of the orphan view line in `damaged.board.md`; more edit cases are in `test/formats.test.mjs`.

| File | Covers |
| --- | --- |
| `minimal.board.md` | a block only; implicit shapes, auto placement |
| `checkout.board.md` | view lines, tags, `when` rules, layers, votes, guides, fan-out, `=id`, bend points, notes |
| `looks.board.md` | fraction ports (`from=0.25,1`), `labelat=`, connector `jumps`/`flow`/`underline` flags, `startLabel`/`endLabel` and `tooltip` data, inline Markdown and `%key%` in labels |
| `architecture.board.md` | `forbid` architecture rules (tags, layers) and their lint errors |
| `sequence.board.md` | lifelines, messages, `autonumber`, `alt`/`else` fragments |
| `pages.board.md` | two pages, a layer line on the second |
| `newer-version.board.md` | a newer format version, read-only |
| `damaged.board.md` | repeated id, unknown kind, unreadable line, orphan view line, truncated view |

To add a case, drop a file in `test/board-corpus/` and a row in `WANT` in the runner. A new syntax element belongs in the corpus in the same PR as its entry in FORMATS.md.
