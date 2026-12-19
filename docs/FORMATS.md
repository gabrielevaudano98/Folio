# Folio formats

Every Folio document is a Markdown file. The type comes from the file name.

| File name | Type | Visual view |
| --- | --- | --- |
| `name.md` | Page | Word-style editor |
| `name.slides.md` | Slides (slides-md) | Slide editor, presenter, PowerPoint and PDF export |
| `name.board.md` | Board (board-md), or a Mermaid or PlantUML diagram | draw.io-style canvas, or text with the drawing beside it |
| `name.sheet.md` | Sheet (sheet-md) | Excel-style grid, Kanban |

Line endings: a file written with CRLF only stays CRLF when the page editor rewrites a block (a paragraph, a list, a fenced code block) and when an AI change is accepted, rejected or edited in the Review sheet. A file with mixed endings is not normalised: the lines the page editor rewrites are written with LF, the others keep their own endings; in the Review sheet an edited change uses the line ending of that change.

## References between documents

Any document can point at a part of another one. References are plain text, so they work in pages, slides (flow text and boxes), and anything an AI writes.

| Write | Shows |
|---|---|
| `[[Budget.sheet#Costs!H6]]` or `[[Budget.sheet#Costs!H6\|the total]]` | a link; Ctrl/⌘ click opens the document at that part |
| `{{Budget.sheet#Costs!H6}}` | the live value, formatted like the cell (e.g. €28,050.00) |
| `![[Budget.sheet#Costs!A1:H5]]` | the part drawn in place |

- Target: a document name (`Budget`, `Budget.sheet`), a file name (`Budget.sheet.md`), a path relative to this document, or a path from the workspace root (`/Finance/Budget.sheet.md`).
- Parts: sheets `Sheet!A1`, `Sheet!A1:D9`, `A1` (first sheet) or `Sheet` (whole sheet); slides `3` (slide number, value is its title); boards nothing (whole board) or a shape id (value is its label); pages `Heading text` (a section) or `^block-id`.
- In the Write view a `![[…]]` alone on a line is also drawn live under the line (read-only, with an Open button); the text on disk stays exactly as written.
- Values and embeds update when the source changes. Renaming or moving a document in Folio (or with the `move_note` tool) rewrites every reference to it.
- References inside code spans and code fences are text.
- In sheet formulas a reference is a value: `={{Budget.sheet#Costs!H6}}*1.22`, `=SUM({{Budget.sheet#Costs!D2:D5}})`. A missing target or a loop between documents gives `#REF!`.
- Synced slide copies: a slide that starts with `<!-- source: Pitch.slides#2 -->` is a copy of that slide. Folio shows when the source has changed and offers Update (replace this slide with the source) or Unlink (remove the comment).
- MCP tools: `resolve_ref`, `get_backlinks`, `find_broken_links`.

## Pages

A page is plain Markdown (CommonMark, GFM, Obsidian syntax) plus a few extensions. Write it as you would anywhere else.

| What | Markdown | Notes |
| --- | --- | --- |
| Bold, italic, strike, code, link | `**b**` `*i*` `~~s~~` `` `c` `` `[text](url)` | |
| Underline | `<u>text</u>` | |
| Highlight | `==text==` | |
| Superscript, subscript | `E = mc<sup>2</sup>`, `H<sub>2</sub>O` | |
| Inline maths | `$e^{i\pi} + 1 = 0$` | KaTeX. No space after the opening `$` or before the closing one, no digit right after it, so `$5 and $10` stays text. |
| Maths block | `$$` on its own line, the formula, `$$` | |
| Footnote | `Claim[^1]` and, anywhere, `[^1]: Source text.` | Labels can be words: `[^source]`. |
| Inline footnote | `Claim^[Source text.]` | |
| Hidden comment | `%%only in the file%%` | Not shown in Read view or exports. |
| Callout | `> [!tip] Title` then `> body` | GitHub and Obsidian types: note, abstract (summary, tldr), info, todo, tip (hint), success (check, done), question (help, faq), warning (attention), important, failure (fail, missing), danger (error), caution, bug, example, quote (cite). Unknown types are notes. `[!tip]-` starts folded, `[!tip]+` can fold. Without a title only the type's icon is drawn, beside the text (Notion); `[!note\|💡 yellow]` sets an emoji and a colour. |
| Notion callout (icon, colour) | `> [!callout|💡 yellow] Title` | Obsidian metadata after `|`: an emoji and/or a colour from the list below. Works on any type. |
| Toggle | `<details>`, `<summary>Title</summary>`, a blank line, the content, `</details>` | `<details open>` starts open. Toggles can nest. |
| Toggle heading | `<summary><h2>Title</h2></summary>` inside a toggle | h1 to h3. |
| Formatting in a toggle title | `<summary><strong>Bold</strong> and <a href="https://…">link</a></summary>` | `<summary>` is HTML, so a title's formatting uses inline tags: `<a href="…">`, `<strong>`, `<em>`, `<s>`, `<u>`, `<mark>`, `<sup>`, `<sub>`, `<code>`, nested in that order (a link outside, code inside). In a formatted title every `<` in the text is written `&lt;` and `&` before an entity `&amp;`. Any other text in a title, `**Bold**` included, is kept literally as written. |
| Colour and comments in a toggle title | `<summary>Plan [urgent]{color=red} {==check==}{>>Ann, 2026-11-20 10:00: why?<<}</summary>` | The page's own syntax, as in a paragraph: `[text]{color=… bg=…}` and CriticMarkup (`{==…==}{>>…<<}`, `{++…++}`, `{--…--}`, `{~~old~>new~~}`). Nesting, outermost first: suggestions and highlights, colour, then the inline tags above. Text that would read as this syntax is escaped: `{` as `&#123;` where it would open CriticMarkup or follow `]`, `}` as `&#125;` after `==` `++` `--` `~~`, and `[` `]` as `&#91;` `&#93;` inside a colour span. A title is only read as formatted when writing it back gives the same characters; otherwise it stays literal text. Space at either end of a title is not kept. |
| Columns | `:::: columns`, then two to eight `::: column` … `:::`, then `::::` | The outer fence has four colons so it can hold the inner ones. A row with more than eight columns is kept as written (shown drawn, edited as source). |
| Table of contents | `[TOC]` on its own line | Live list of the page's headings. |
| Breadcrumb | `[BREADCRUMB]` on its own line | Where the page sits in the workspace. Folio only. |
| Page break | `<div class="page-break"></div>` | A new page in print and PDF export. |
| Image with width, alignment and caption | `![Alt|400](.asset/3fa9c1d2-photo.png "Caption")`, `![Alt|400|center](…)`, `![Alt|right](…)` | Width in pixels after `|` (Obsidian), then an optional `|left`, `|center` or `|right` for a picture (Folio; removed by Export → Markdown, kept in code); a `|400x300` height is kept in the file but the picture keeps its aspect; the title is the caption. |
| Video, audio | `![Demo](.asset/9be41c07-clip.mp4)`, `![](.asset/1c0d5e22-talk.mp3)` | Image syntax with a media file: mp4, webm, mov, m4v; mp3, m4a, wav, ogg, aac, flac. |
| PDF | `![Annual report](.asset/77ab0e91-report.pdf)` | A card that opens the file. |
| Web embed | `![](https://www.youtube.com/watch?v=…)` | YouTube, Vimeo, Loom, Figma, Google Maps and Drive, Miro, X, CodePen, Gist, Spotify, SoundCloud, Excalidraw, Canva: a card that opens in the browser (Folio does not load other sites inside the page). |
| Web bookmark, file | a paragraph that is only a link: `[https://site.com](https://site.com)`, `[budget.xlsx](.asset/d20f6a3b-budget.xlsx)` | Drawn as a card. Block menu → Get title and description (asked for, never automatic) writes `[Page title](https://site.com "Description")`: plain Markdown link text and title. |
| Code block | ```` ```python ```` | Coloured as in the Read view; the language is chosen in the block's top bar, which also has Copy and Wrap (Wrap is view only and never saved). |
| Wiki link | `[[Note]]`, `[[Note#Heading|label]]` | |
| Block id, link to a block | `A paragraph. ^abc123`, then `[[Note#^abc123]]` | Obsidian syntax. For a table, quote or code block the id is a line `^abc123` after it. **Copy link to block** adds one. |
| Link to a day | `[[2026-11-21]]` | The daily note, `Journal/2026-11-21.md`, made when you first open it. `@tomorrow`, `@next friday`, `@domani` and their first letters (`@tod`, `@ven`) write it. The file always keeps the ISO day; the page shows it as a date mention in the user's format (Settings → Date format: relative “Today”, “Friday”, “3 Dec”; full; short; D/M/Y; M/D/Y; ISO). A valid day link is never reported as broken; an impossible calendar date is. |
| Date with time, end, reminder | `[[2026-12-01]]{09:00}`, `[[2026-12-03]]{→ 2026-12-05}`, `[[2026-12-01]]{09:00 → 10:30 remind 30m}`, `[[2026-12-01]]{remind 1d}` | The day link stays as it is (date only: `[[2026-12-01 09:00]]` is never written, it would be a missing page); a brace group follows `]]` with no space. Inside, in this order, separated by spaces: a start time `HH:MM` (24 h); `→` then an end day `YYYY-MM-DD`, an end time, or both (an end time needs a start time); `remind` (at the start) or `remind N` with `m`, `h`, `d` or `w` (minutes, hours, days, weeks before). An all-day date reminds from 9:00 on its day (`{remind 1d}` = 9:00 the day before). Folio writes `→`; `->` is read too. Braces that do not read exactly like this (`[[2026-12-07]]{see notes}`) are ordinary text. The page shows one chip: “@Tomorrow 9:00”, “@3 Dec → 5 Dec”, a bell when there is a reminder, red from the day it is due (unless the to-do is checked). Set from the date popover (Include time, End date, Remind) or typed: `@tomorrow 9am`, `@3 dec - 5 dec`, `@remind tomorrow 9am`, `@ricordami domani alle 9`. Other editors show the day link followed by the braces. |
| Link to a person | `[[Ada Lovelace]]` | A note in a `People/` folder; shown as a person chip. |
| Tag | `#project`, `#project/alpha` | Starts after a space, has a letter, may contain `-`, `_`, `/`. Also read from front matter `tags:`. Not in code. |
| Status chip, inline field | `[status:: In progress]`, `[owner:: Ada]` | Dataview inline field. `status` is a coloured chip (Not started, In progress, Blocked, Done; other words are grey). Click the chip to change it. A page can offer its own words in the front matter: `folio:` then `  status: [Idea, Design, Shipped]` (or a `- Idea` list); the `@` picker offers the same words. |
| Emoji | `😄` | The character itself. `:smile` in the Write view looks it up. |
| Table column alignment | `\| :--- \| :---: \| ---: \|` | GFM. Set from a column's menu or the Table tab; sorting, moving rows and columns (menu or dragging a grip) rewrite only the table. **Header row** off leaves the header cells empty (`\|  \|  \|`, valid GFM, hidden in Folio); on removes an empty header again. |
| Properties | YAML front matter: `title: Text`, `count: 3`, `done: true`, `due: 2026-12-01`, `tags: [a, b/c]`, `owner: "[[Ada]]"` | Edited as fields above the title (a type chosen from a field's menu is remembered per property name in `.folio/property-types.json`; it only applies when the value fits); only the changed property's lines are rewritten. Nested maps are kept and shown read-only. A date's `<name>-remind: 1d` sibling is its reminder (see *Reminders*). |
| Page icon | front matter `icon: 🚀` | One emoji shown large above the title (Notion). Not listed with the properties; other editors see an ordinary property. |
| Page appearance (Notion's Appearance & layout) | front matter `font: serif` (or `mono`, `sans`), `small-text: true` (or `false`), `full-width: true` (or `false`), `toc: true`, `cover: .asset/<file>` (or `gradient-1` to `gradient-6`), `cover-y: 30` | Per page, written only when not the default, so a default page has none of these lines. The default for font, small text and full width is the app-wide one in Settings (Page font, Small text on every page, Full width on every page; sans, off, off when unset): a page writes `font: sans`, `small-text: false` or `full-width: false` only to differ from a Settings default that is otherwise, and choosing the default again removes the line. The text size, the line length and the docked outline are Settings only. Exports (HTML, PDF) carry the Text size setting and the font, small text and full width the page shows (its own lines over the Settings defaults); the cover band Folio draws is not exported (nor the floating contents). `font` absent = the Page font of Settings (the sans-serif of the interface when that is unset), and likewise `small-text` and `full-width` absent follow Settings; `small-text` makes the page text 87.5 % of the Text size setting; `full-width` overrides the page width setting; `toc: true` shows a floating table of contents on the right edge when the page has two or more headings (thin lines that open to the list on hover or focus; the current section is marked; a click scrolls). `cover` is a picture copied into the page's `.asset/` folder or a built-in gradient; any other value (a web address, a path elsewhere) is not drawn, is never requested and stays an ordinary property. Its Change and Remove are on the cover in the Write view (with Reposition) and also in the Read and Split views (not on a locked page). With a cover, the page icon sits on the cover's lower edge, half over it. `cover-y` is the picture's vertical position, 0 (top) to 100 (bottom), absent = 50; removing the cover removes it. These keys are not listed with the properties. Changing one rewrites only its own line (CRLF files stay CRLF), except that choosing a different cover also removes `cover-y`, so a new picture starts centred. Other editors see ordinary properties. |
| Template button (Folio) | ```` ```template-button ```` with `label: New meeting`, `template: Meeting notes`, optional `where: above` | Drawn as a button; inserts the template from `Templates/` (or a starter). Other editors show a code block. |
| Suggested insertion, deletion, replacement | `{++new text++}`, `{--old text--}`, `{~~old~>new~~}` | CriticMarkup. Accept or reject in the review pane; Suggesting mode writes them as you type. |
| Comment | `{==quoted text==}{>>Ada, 2026-11-20 14:05: Comment<<}` | CriticMarkup. The `Author, date time:` prefix is optional; comments that follow each other are replies. |
| Who suggested a change | `{++new text++}{>>Bob, 2026-11-29 11:00: [suggested]<<}` | A comment whose text is exactly `[suggested]` right after a suggestion (or a deletion and an addition side by side) names who made it and when; the review card shows it. Suggesting mode writes it with your name on the first keystroke of a change; `suggest_edit` writes it for an AI without a comment. It is not a comment thread, the Read view does not show it, and Accept or Reject removes it with the change. |
| Comment on the page | `{>>Ada, 2026-11-29 10:00: Overall fine<<}` alone on its own line (under the title) | A comment thread with nothing else in its paragraph is about the whole page (review pane → Comment on page). Replies and `[resolved]` work as for any thread. |
| Resolved comment | `{==quoted text==}{>>Ada, …: Comment<<}{>>Bob, 2026-11-27 10:05: [resolved]<<}` | Resolve adds a reply whose text is exactly `[resolved]`; the comments and the highlight stay in the file. A thread is resolved while that reply is its last one (one-emoji reactions aside), so a later reply reopens it; Reopen removes the marker. Resolved threads are hidden in the review pane until Show resolved. Delete thread removes the comments and keeps the text. Word export makes it a resolved Word comment, without the marker as a reply. |
| Text colour, background (Folio) | `[text]{color=red}`, `[text]{bg=yellow}`, `[text]{color=blue bg=yellow}` | Colours: gray, brown, orange, yellow, green, blue, purple, pink, red. |
| Alignment, text direction (Folio) | a paragraph, then `{align=center}` on the next line; a heading: `## Title {align=right}`. Right to left: `{dir=rtl}`, or both `{align=right dir=rtl}` (in that order) | Alignment: left, center, right, justify. Direction: `rtl` or `ltr`; without it a paragraph or heading takes its direction from its first letters (Arabic and Hebrew read right to left). Set from the block menu (Right to left). Removed by portable export. |

The Write view has pickers for these: `[[` (pages, people, `Note#` headings, `Note#^` blocks, "Create"), `@` (people, pages, dates in English and Italian, status), `#` (tags in the workspace) and `:` (emoji). They only insert the plain text above.

### Assets (`.asset`)

Pictures, video, audio, PDFs, fonts and attachments live in a hidden `.asset` folder next to the page that first used them. A reference is an ordinary relative path in the Markdown (`![](.asset/3fa9c1d2-photo.png)`, `../.asset/…` from a sub-folder), so the file stays portable and any editor can read it.

- **Names.** `<8 hex of the content hash>-<name>`: the same bytes are stored once (pasting a picture twice, or the same file into two pages, reuses the file). Writes are atomic (temp file, then rename). One file is at most 250 MB.
- **Hidden and protected.** The folder starts with a dot, so the tree, search, tags and backlinks never list it, and Folio also sets the hidden attribute on Windows and macOS. Folio refuses to rename, move, create or trash a path inside `.asset`. The operating system can still delete it: Folio then reports which files a page is missing (on open and when the window regains focus).
- **Removing a picture from a page** asks once whether to remove the file too, only if no other page uses it. The choice can be remembered (move to the asset trash, delete permanently, or keep). Nothing is removed while you can still press Undo: the question appears about two seconds after the save, and a reference that comes back cancels it.
- **AI edits.** When an AI assistant's edit drops the last reference to a file, Folio asks the same question. Removal re-checks that no page uses the file at that moment. MCP tools `find_unused_assets` and `find_missing_assets` list them; none of them removes anything.
- **Asset trash.** `.asset/.trash/<time>~<name>`, purged after 30 days. A reference to a file that is gone (Undo after removing it, restoring an old version) brings it back from there automatically.
- **Moving a page** to another folder copies the files it uses into the new folder's `.asset` and rewrites its references.
- **Duplicating a page** (Duplicate in the sidebar or ••• menu) writes `<name> copy.md` next to it (the word follows the interface language; then `copy 2`, `copy 3`…). Every file the page uses gets a new file of its own in the copy's `.asset` (`<hash>-<name>-2.<ext>` when the plain name is taken), so the two pages share no files; only those references change, `[[links]]` stay as written. A folder is duplicated with all its pages and sub-folders by the same rules; other files in it are not copied.
- **Old workspaces.** `assets/` references keep working. *Files: clean up unused files…* lists unused and missing files and moves `assets/` into `.asset` (a version of every changed page is kept first; the old files go to the asset trash).

### Paste, import and export

Nothing here adds syntax: pasting and importing write the Markdown above. HTML from Word, Google Docs, Notion and web pages becomes headings, lists, `- [ ]` tasks, GFM tables (column alignment kept), links, `**bold**`, `*italic*`, `~~strike~~`, `==highlight==`, `<sub>`, `<sup>`, `<u>` and `![alt|width](.asset/…)` images (pasted pictures are saved in the page's `.asset` folder). Export to Word writes headings, real lists and tables, footnotes, a contents field for `[TOC]`, and turns CriticMarkup into tracked changes (`{++ ++}`, `{-- --}`, `{~~ ~>  ~~}`) and comments (`{== ==}{>> <<}`, replies threaded); "Final text only" accepts every suggestion and drops comments. Hidden `%%comments%%`, front matter and `[BREADCRUMB]` are not exported.

Colour and alignment use Pandoc attribute syntax. Other editors show them as plain text; **Export as portable Markdown** removes them.

The Write view never reformats what you did not touch:

- Opening a page does not change the file.
- Editing a block rewrites only that block (a paragraph, a heading, a whole list or table). Every other byte stays as written, including blank lines, bullet markers and front matter.
- A rewritten list keeps the bullet marker (`*`, `+`, `-`) and numbering style (`1.` or `1)`) the page already uses.
- Markdown the Write view cannot edit without loss (raw HTML, link reference definitions) is shown drawn, marked "Kept as written", and edited as source (double-click, Enter, or "Edit source"). It is written back exactly as typed.

Assistants editing a page through MCP can rely on the same rule: unchanged blocks keep their text.

### Working on a page as an assistant (MCP)

Work by section instead of rewriting the page: `get_outline` (level, text, first and last line of each section), `read_section`, `replace_section` (everything under a heading, sub-sections included; the heading stays), `insert_after` (after a heading's section, or after the block ending with a block id ` ^abc123`). A heading is named by its text (case does not matter), by a path (`Plan > Goals`) when twins exist, or by its line. To propose instead of apply, `suggest_edit` writes a tracked change (`{~~old~>new~~}`, `{--old--}`, or `{++new++}` after an anchor) and `add_comment` writes `{==passage==}{>>Client, date: comment<<}`; the person accepts or rejects them in the Review tab. The passage must match exactly once outside code (pass `occurrence` otherwise) and may not contain CriticMarkup delimiters. `resolve_link` says where `[[Note#Heading]]` or `[[Note#^id]]` points. Every write adds a version, and `list_versions`, `get_version`, `diff_versions` and `restore_version` (itself a version first) bring any earlier text back.

## slides-md

A superset of [Marp](https://marp.app) Markdown. A Marp deck opens as is.

```markdown
---
marp: true
theme: folio          # folio | graphite | paper (Marp default, gaia, uncover map to these)
size: 16:9            # or 4:3
paginate: true
footer: Company, 2027
---

<!-- layout: title -->
# Title of the talk

Subtitle

---

## A normal slide

- Bullet
- Bullet

<!--
Any other HTML comment is a speaker note.
-->

---

<!-- layout: two-columns -->
## Compare

::: left
Left column
:::

::: right
Right column
:::

---

![bg right:40%](assets/photo.jpg)

## Text with a picture on the right
```

- Slides are separated by a line with `---`.
- Directives (Marp): `theme`, `paginate`, `header`, `footer`, `class`, `backgroundColor`, `backgroundImage`, `color`. Without `_` they apply to this and following slides, with `_` (for example `<!-- _class: invert -->`) to this slide only.
- Folio layouts, per slide: `<!-- layout: X -->` with X one of `default`, `title`, `section`, `two-columns`, `image-right`, `image-left`, `quote`, `big-number`, `cards`, `blank`.
- Blocks: `::: left`, `::: right`, `::: columns` with `::: column` inside, `::: card`, `::: center`, `::: note`, `::: small`, `::: big`.
- Backgrounds (Marp): `![bg](img)`, `![bg left](img)`, `![bg right:40%](img)`, `![bg contain](img)`, filters `grayscale`, `blur`, `brightness:0.5`.

### Themes, masters and templates

How to build a template, step by step: [TEMPLATES.md](TEMPLATES.md).

Front matter can set theme tokens; Marp ignores them:

```yaml
paper: "#fafaf7"        # slide background
ink: "#1f1f1f"          # text
muted: "#666666"        # secondary text
accent: "#0a5c36"       # links and accents
card: "#f2f2f2"         # cards
heading-font: Georgia
body-font: Inter
fonts: assets/Inter-Regular.woff2, assets/Inter-Bold.woff2   # font files; family and weight come from the file name
size: 16:9              # 16:9, 4:3, 16:10, 1:1, 9:16, A4, A4-portrait
template: Brand.slides  # take theme, tokens, fonts and masters from another deck
```

- A slide starting with `<!-- master -->` is a master: its placed objects and background appear behind every slide. `<!-- master: title -->` applies only to slides with that layout. Masters are not numbered, presented or exported, and the flow text on a master is a note for the author.
- Placeholders: in a master, `::: box placeholder=title|subtitle|body x= y= w= h= size= …` places and styles the slide's first heading (title) and the rest of its text (body, or subtitle when there is no body placeholder). `<!-- master: title only -->` leaves out the all-slides master on title slides. A master's own background applies to its slides.
- With `template:`, the template's front matter is the base (the deck's own keys win) and the template's masters come before the deck's own.
- Slide backgrounds: `<!-- _backgroundColor: #f2f2f2 -->` or `<!-- _backgroundImage: linear-gradient(135deg, #ffffff, #d9d9d9) -->` for one slide, the same keys in front matter for all slides, or `![bg](picture.jpg)`.

### Sections, hidden slides and comments

- `<!-- section: Results -->` starts a section at this slide; it runs until the next section.
- `<!-- hidden -->` keeps a slide in the deck but leaves it out of presenting and exports. It keeps its number.
- `<!-- comment (Ana, 2026-11-19): Check these numbers -->` is a review comment on the slide. Author and date are optional. Comments are not speaker notes; Resolve deletes the line.

### Transitions and animations

```markdown
<!-- transition: push-left 0.6s -->

::: box #claim x=80 y=160 w=520 h=300
...
:::

<!--
animate: #claim fade-in
animate: #chart fly-in-up after 0.4s delay=200ms
animate: body appear by=paragraph
-->
```

- `transition:` applies to the slide it is on (front matter `transition:` sets the deck default). Names: `none`, `fade`, `fade-black`, `dissolve`, `push-left|right|up|down`, `wipe-left|right|up|down`, `cover-left|right`, `uncover-left|right`, `split`, `reveal`, `zoom`, `zoom-out`, `iris`, `clock`, `blinds`, `flip`, `cube`, `fall`, `morph`. An optional duration follows (`0.6s`, `800ms`; default 0.5s).
- **Morph:** objects with the same `#id` on the previous slide glide to their new place and size; everything else cross-fades.
- `animate:` lines live in one comment at the end of the slide, in build order. Each line: target (`#id` or `body` for the slide text), effect, then in any order: trigger `click` (default), `with` (with the previous) or `after` (after the previous ends); a duration; `delay=`; `repeat=2` or `repeat=loop`; `by=paragraph` (one click per paragraph or list item); `path=dx,dy` for `path-custom`.
- Effects. Entrance: `appear`, `fade-in`, `zoom-in`, `grow-in`, `fly-in-left|right|up|down`, `float-in`, `wipe-in`, `spin-in`, `bounce-in`. Emphasis: `pulse`, `spin`, `grow`, `teeter`, `flash`, `shake`. Exit: `disappear`, `fade-out`, `zoom-out`, `fly-out-left|right|up|down`, `wipe-out`. Motion paths: `path-left|right|up|down|arc|custom`.
- Objects whose first animation is an entrance start hidden. An unchanged line is written back exactly as typed. Marp ignores both (they are comments).
- **Incremental lists** (Marp fragmented lists): list items written with `*` bullets or `1)` numbers appear one per click when presenting, in reading order (the slide text, then its boxes and shapes, nested items too); items written with `-`, `+` or `1.` are always shown. They build before the slide's `animate:` lines (lines that start with the slide, `with` or `after` before any click, still do), and appear as one paragraph build each in PowerPoint (a loose item's paragraphs together). Items inside an object whose first animation is an entrance appear with that object instead. The editing canvas, thumbnails, PDF and handouts show every item. The on-canvas text editor keeps a box's `*` and `1)` markers (a box that mixes `*` with `-`, or `1)` with `1.`, is edited in the Markdown instead).

  ```markdown
  * Shown on the first click
  * Then this one
  - Always visible
  ```
- **Marp transition names** play as the nearest Folio transition and export the same way: `push`, `slide`, `swipe`, `swoosh` → `push-left`; `cover` → `cover-left`; `pull` → `uncover-left`; `wipe` → `wipe-left`; `melt` → `wipe-down`; `iris-in`, `iris-out`, `diamond`, `star` → `iris`; `clockwise`, `counterclockwise`, `wiper` → `clock`; `coverflow`, `cylinder`, `swap` → `cube`; `drop`, `pivot` → `fall`; `explosion` → `zoom`; `implode`, `in-out` → `zoom-out`; `fade-out` → `fade-black`; `overlap` → `dissolve`; `glow` → `fade`; `rotate` → `flip`. The file keeps the name as written. `<!-- _transition: … -->` means the same as `<!-- transition: … -->` (this slide only); unlike Marp, a transition directive on a slide does not carry over to the following slides (use front matter for the deck default).

### Links, zooms and how a show runs

```markdown
---
show-short: 1, 3, 5-7      # a custom show: slide numbers, ranges allowed
loop: true                 # start again after the last slide
kiosk: true                # loop, and only links and Esc work (for a stand or a screen)
advance: 8s                # deck default for auto-advance
---

<!-- advance: 5s -->       # this slide moves on by itself after its builds

::: box #cta x=80 y=520 w=320 h=80 link=next
Continue
:::

::: zoom #z1 x=80 y=180 w=384 h=216 section=Results :::
::: zoom #z2 x=520 y=180 w=384 h=216 slide=7 return=false :::
```

- `link=` on any placed object: `next`, `prev`, `first`, `last`, `back` (last slide viewed), `end`, `slide:7`, a web address (`https://…`, `mailto:…`) or a Folio document (`"[[Budget#Totals]]"`). Links work when presenting; web addresses and slide jumps export as PowerPoint hyperlinks.
- `::: zoom` shows a live copy of a slide (`slide=` number) or of a section's first slide (`section=`). When presenting, a click zooms into it; a section zoom plays the section, then comes back (`return=false` stays). Insert → Summary zoom makes a slide with one zoom per section. In PowerPoint a zoom becomes a card that jumps to its slide.
- Custom shows appear in the Present menu. `advance:` (per slide or for the deck) and `loop`/`kiosk` also apply in PowerPoint (`advTm`).

### Presenting

- **Present** starts full screen from the current slide; the ▾ menu adds From the beginning, **Presenter view**, **Rehearse timings** and custom shows.
- Keys: → Space Enter next, ← previous, Home/End, a number then Enter jumps to that slide, B black screen, W white screen, C live captions (on-device, needs the Parakeet speech model from Optional features), + and − magnifier, Ctrl+P pen, Ctrl+I highlighter, Ctrl+E eraser, Ctrl+L laser, Ctrl+A arrow, E erases the ink on the slide, Esc ends (or leaves a tool first).
- **Presenter view:** the live slide, the next slide (or the next build), speaker notes with A− / A+, elapsed time with pause and reset, the clock and the tools. **Audience window** opens the show full screen on a second display and keeps it in step.
- **Rehearse timings** records the time spent on each slide; keep them and each slide gets `<!-- advance: Ns -->`.
- **Q&A** opens a page on the local network (address and QR code in the presenter view); questions appear beside the notes. It listens only while Q&A is open and keeps questions in memory.
- **Record narration** records one audio clip per slide from the microphone and adds it to the slide as `::: media #narration … autoplay=true :::`.

### Slides and AI assistants (MCP)

Connected assistants can work on a deck object by object instead of rewriting the file:

- Read: `list_slides`, `list_slide_objects` (ids, kinds, geometry in px, attributes, text, links), `get_design_ideas`.
- Change: `add_object`, `move_object`, `restyle_object`, `remove_object`, `set_animations`, `set_transition` (one slide or all), `rewrite_links`, `set_alt_text`, `set_speaker_notes`, `apply_design_idea`.
- **Translate a deck:** `read_note` the deck, then `write_note` it back with every heading, paragraph, list item, table cell and object text translated, keeping front matter, `:::` lines, `#ids`, attributes, comments (`animate:`, `transition:`, notes) and links unchanged; translate the notes with `set_speaker_notes`. Save as a copy (`Deck (Italiano).slides.md`) unless asked to replace it.
- **Describe pictures:** `list_slide_objects` on each slide, then `set_alt_text` for every image, icon, chart and diagram without a description; the Review pane's accessibility check lists what is still missing.

### PowerPoint in and out

- **Export to PowerPoint** (File menu) renders each slide at its real size and measures it, so the .pptx matches Folio: text frames keep position, fonts, sizes, colours and spacing; placed objects become native shapes, lines and arrows, freeforms, pictures (crop kept), tables, charts, video and audio; masters become slide layouts with title, subtitle and body placeholders; the deck's tokens become the theme colours and fonts. Hidden slides stay hidden, sections and speaker notes are kept. Gradients are drawn as pictures. Fonts are named by their portable family (`Segoe UI` for the system stack, `Georgia` for serif, `Consolas` for mono); the deck's own font files (`fonts:` in the front matter) are also embedded as PowerPoint `.fntdata` parts (Embedded OpenType, uncompressed) when they are TrueType (`.ttf`, or `.woff` which is unpacked) and the font's own embedding permissions (OS/2 `fsType`) allow it: a restricted-licence font, a bitmap-only one, a CFF `.otf`, a `.woff2` or a file whose internal family name differs from the name the deck uses is left out, and the export's toast lists each with the reason. The package structure is tested; opening the result in PowerPoint on Windows and macOS has not been verified yet. Test: `test/slides-fonts.test.mjs`, `test/slides-fonts-ui.test.mjs`.
- **Handouts and notes pages** (File menu) are PDFs on A4: 1, 2, 3, 4, 6 or 9 slides a page (3 a page adds lines for notes), or one slide a page with its speaker notes.
- **Import PowerPoint** reads a `.pptx` into a new deck next to the open note, with pictures and media saved in `assets/`: each PowerPoint layout in use becomes a `<!-- master: … only -->` with its shapes, background and placeholders; titles and body text become ordinary Markdown in the flow; everything else becomes placed objects at the same geometry (scaled to the nearest Folio size); hidden slides, sections and speaker notes come across. A `.potx` becomes a template in `Templates/` (its layouts as masters, one sample slide each), ready in New from template.
- **Import slide templates** also reads `.potm` (macros are never read or run; the report says they were ignored) and the OpenDocument `.otp` and `.odp` (an `.odp` is taken as a template too): each master page becomes a `<!-- master: … only -->` with its background colour and title/subtitle/body placeholders (page number, date and footer left out), one sample slide per master, theme tokens (paper, ink, accent, heading and body font) from the drawing and presentation styles, the page size mapped to the nearest Folio size; pictures are saved next to the template. The package is untrusted: at most 4000 parts, 64 MB per part, 400 MB expanded (a 200:1 expansion ratio check applies above 20 MB expanded; a full `.pptx` deck gets roomier limits for its videos), no part path that leaves the package, no DOCTYPE or entities, no outside pictures fetched, no OLE or ActiveX read. A gradient page background becomes its plain colour when one is declared and a picture background is left out; macros, embedded objects, outside pictures, animations and drawing objects other than text, pictures, rectangles and ellipses (lines, groups, charts) are left out, and a custom shape comes in as a plain rectangle; the toast after the import lists these (shape-level gradients are simply drawn as plain fills). A saved template applies to an existing deck from Design, Change template. Test: `test/slides-template-import.test.mjs`.
- Layouts map by type or name: title → `title`, section header → `section`, two content or comparison → `two-columns`, blank → `blank`, title only → `title-only`, everything else → `default`.

### Placed objects (slides-md v2)

Content is laid out by the slide's layout (flow). Objects with explicit geometry sit on top, in slide pixels on a 1280×720 canvas (960×720 for `size: 4:3`), origin top left.

```markdown
::: box #claim x=80 y=160 w=520 h=300 rotate=0 z=2 fill=#f2f2f2 radius=12
### Any Markdown
- lists, images, charts, tables
:::

::: shape #dot type=ellipse x=700 y=220 w=200 h=200 fill=#111

Optional label
:::

![Photo](assets/a.jpg){x=960 y=200 w=240 h=240 crop=0,0,1,.8 alt="Team"}
```

- `::: box` holds Markdown. `::: shape` draws one of the board shapes (`type=`: `rect`, `rounded`, `ellipse`, `diamond`, `triangle`, `star`, `cloud`, `cylinder`, ...) with the body as its label. A shape may also be written on one line: `::: shape type=rect x=0 y=0 w=100 h=60 :::`.
- `#id` is optional and stable; animations, links and tools refer to it. Without an id an object is addressed by its order.
- Attributes: `x y w h` (px), `rotate` (degrees), `z` (stacking, default 0), `fill`, `color` (text), `radius`, `border`, `stroke`, `opacity` (0..1). Images take them in curly braces after the image; `crop=x,y,w,h` is the visible part as fractions of the picture; `fit=cover|contain`. Unknown attributes are kept.
- Text attributes (boxes and shape labels): `font` (`sans`, `serif`, `mono`, `rounded` or a font name), `size` (px), `color`, `align` (`left`, `center`, `right`, `justify`), `valign` (`top`, `middle`, `bottom`), `line` (line height, e.g. `1.4`), `fit=shrink` (shrink text until it fits). Bold, italic, lists, headings and links are ordinary Markdown in the body.
- Styled words (any slide text, boxes and labels): the page syntax `[text]{color=red bg=yellow}` with more keys: `size=48` (px), `outline=#111,2` (colour, width in px), `glow=yellow,10` (colour, radius in px), `text-shadow=soft|medium|hard`, `gradient=red,blue,90` (2 to 6 colours, then an optional angle in degrees as in CSS). Colours are the author palette (gray, brown, orange, yellow, green, blue, purple, pink, red: the `--content-*` tokens, light values on light slides and dark values on dark ones) or `#hex`. Keys are written in any order and kept as written; a bracket with an unknown key or a bad value is ordinary text. Marp shows the brackets as text.
- Text effects and columns (boxes and shape labels): the same `outline=`, `glow=`, `text-shadow=` and `gradient=` keys on the opener apply to the whole text (WordArt), and `columns=2..6 gap=px` (default gap 32) flows the text into columns. PowerPoint export carries each one natively: run colour and size, `<a:ln>` outline, glow, outer shadow and gradient fill on the runs, and `numCol`/`spcCol` columns on the text body.
- Lines and connectors: `::: line #id x=100 y=100 w=300 h=0 head=arrow :::` draws from (x, y) to (x+w, y+h); `w` and `h` may be negative. `from=` and `to=` attach an end to another object by id, optionally with a side (`from=a.right to=b.left`); without a side Folio picks the facing sides, and the line follows when the objects move. Options: `head=arrow`, `tail=arrow`, `stroke=#111`, `width=3`, `dash=true`, `route=elbow`.
- Icons: `::: icon #id name=rocket x= y= w= h= color=#111 weight=2 :::` (any [Lucide](https://lucide.dev) icon name).
- Video and audio: `::: media #id src=assets/clip.mp4 x= y= w= h= poster=assets/still.jpg loop=true muted=true :::`. Insert → Screen recording saves a WebM into `.asset/` and writes this line with `poster=` set to its first frame when that frame could be taken (best effort: a source that gives none leaves `poster=` out); Insert → Screenshot is an ordinary picture.
- 3D models: `::: model #id src=.asset/1a2b3c4d-robot.glb poster=.asset/5e6f7a8b-robot-poster.png orbit=30,15,1 autorotate=true alt="A small robot" x= y= w= h= :::` (see [3D models](#3d-models)).
- Diagrams (SmartArt): `::: smartart #id type=process x= y= w= h= fill=#0a5c36` with a Markdown list as the body; indented items are sub-items (children in a hierarchy, details elsewhere). Types: `process`, `chevron`, `cycle`, `timeline` (items like `2026: Launch`), `hierarchy`, `pyramid`, `funnel`, `matrix`, `venn`, `list`, `stack`. Screen readers get the list.
- Tables, charts, equations and code are boxes with a Markdown table, a ` ```chart ` block, `$$ … $$` or a code block inside.
- Photo album and action buttons (#440): Insert → Photo album… (also four per slide) adds one slide per picture chosen (a grid of four with captions for the second form), each picture a placed image with its file name as alt text; Insert → Action button… places a rounded `::: shape` whose `link=` is `prev`, `next`, `first`, `last`, `back` or `end`. Neither adds syntax: an album is ordinary slides and a button is a shape with `link=`, which presenting follows and PowerPoint export writes as a hyperlink. Tests: `test/slides-album.test.mjs`, `test/slides-album-ui.test.mjs`.
- Table cells (#439): a cell that is only `<` joins the cell on its left (colspan), a cell that is only `^` joins the cell above (rowspan), and `{fill=#e8f0ff}` (a hex colour or a palette name) at the end of a cell fills it: `| **Total** | < | 12 {fill=#e8f0ff} |`. A `<` in the first column, a `^` in the first row or a bad colour stays ordinary text. PowerPoint export writes `gridSpan`/`rowSpan` and the cell fill; import writes them back. Tests: `test/slides-tables.test.mjs`, `test/slides-fidelity.test.mjs`.
- Format attributes (any placed object): `fill=#f2f2f2`, `fill=none`, `fill=linear(#111,#888,90)` (angle in degrees, as in CSS), `fill=radial(#fff,#ccc)`; `stroke=#333 border=2 dash=true` (boxes, shapes, pictures, free shapes); `shadow=soft|medium|hard|glow`; `opacity=0.6`; `flip=h|v|hv`.
- Picture attributes: `mask=circle|ellipse|rounded|diamond|hexagon|triangle|star` (crop to shape), `crop=x,y,w,h` (visible part, fractions), `adjust=brightness:1.1,contrast:1.2,saturate:0.8,grayscale:1,blur:2`, `radius=12`, `alt="…"`.
- Ink (#442): Insert → Ink pen and Ink to shape write ordinary objects (`::: path ... smooth=true stroke=#111111 border=4`, `::: shape type=rect|ellipse|triangle ... fill=none stroke= border=`, `::: line ... stroke= width=`), so there is no new syntax.
- Free shapes: `::: path #id x= y= w= h= points="0,0 1,0 0.5,1" closed=true smooth=true :::` with points as fractions of the box (drawn with Insert, Freeform; points editable on the slide), or `d="M…Z"` for an outline made by Merge shapes (even-odd).
- Arrange attributes: `group=name` (objects with the same group are selected and moved together), `lock=true` (cannot be selected on the canvas).
- Only top-level objects are placed. Containers nested in a box (`::: note`, `::: card`) are ordinary content. Objects inside code fences are text.
- Editing the canvas rewrites only the opener line (or the image line) of the moved object. Everything else is untouched.
- Place as free box (Arrange menu, or right-click a block of the slide text; with nothing picked the Arrange menu lists the slide's blocks): any block of the slide text, in a layout placeholder too, a code block included; the block's lines move unchanged into a new `::: box #box-N x= y= w= h=` at the end of the slide, sized and positioned where the block was drawn (`align=` is added when the text was centred, right-aligned or justified). Nothing else in the slide changes. The slide's line endings are kept (CRLF stays CRLF). A block that shares its lines with a placed object, or with an unterminated comment, is not moved.
- Rulers and guides are view state: guides dragged out of the rulers (or added with Enter on a ruler, moved with the arrow keys, removed with Delete) snap objects while they move, are kept per open deck for the session, and are never written to the file.
- Marp shows boxes as ordinary content in reading order, without positioning.

### 3D models

`::: model` places a glTF model on a slide. It is a self-closing object like `::: media`; every edit rewrites only its own line.

| Attribute | Meaning |
|---|---|
| `src` | A `.glb`, or a `.gltf` with its data inside (`data:` addresses), copied into the note's `.asset/` folder. A `.gltf` that points at other files (a `.bin`, textures, a web address) and compressed models (Draco, Meshopt, KTX2) are refused when inserted. |
| `poster` | A PNG of the saved view, in `.asset/`. PowerPoint, PDF, PNG and GIF export, thumbnails and any computer without WebGL show this picture. Without it the object draws a neutral box with the file name. |
| `orbit=az,el,dist` | The saved camera: `az` degrees around the model (0 looks at its front), `el` degrees above the horizon (-89 to 89), `dist` as a multiple of the distance that frames the whole model (1 = framed, 0.5 = twice as close). Missing or malformed means `30,15,1`. |
| `autorotate=true` | Turns slowly while presenting until the viewer drags; never when the system asks for less motion. |
| `alt` | Description for screen readers; the file name is the default. |
| `x y w h rotate z opacity lock link` | As for every placed object. |

Folio writes `orbit=` and a new `poster=` when the person chooses *Use this view* (double-click the model, or Enter); the poster is drawn at twice the box size (at most 1920 px on the long side) with a transparent background. While editing or presenting the model is drawn live and can be turned with the mouse (wheel to zoom, Reset view); nothing is loaded from outside the note's `.asset/` folder.

## board-md

A short conformance spec and the test corpus: [board-spec.md](board-spec.md).

One fenced block named `board`. Each line is a shape or a connector. This is the inline form, where places and styles sit on the code lines; version 1 also has a split form, below.

````markdown
```board
// shapes: id: shape "Label" @x,y WxH {style}
api: component "Orders API" @400,100
db: cylinder "Orders DB" @640,100
user: actor "Customer"                   // no position: placed by auto layout
Order: class "Order" @60,420 [
  + id: UUID
  --
  + pay(): void
]
customer: table "customer" @560,420 [
  id uuid PK
  email text
]

// connectors: from -> to "label" {style}
// inside a quoted label: \" is a quote, \n a line break, \\ a backslash
user -> api "HTTPS"
api -> db "SQL" {route: curved}
Order ..|> Payable
Order *-- Line "1..*"
```
````

- Shapes: rect, rounded, ellipse, circle, diamond, triangle, hexagon, parallelogram, trapezoid, star, cloud, cylinder, document, note, callout, step, cube, cross, text; flowchart terminator, predefined, manual, delay, connector, offpage; UML class, interface, actor, usecase, package, component, lifeline, state, initial, final, activity, fork, frame; ER table; architecture server, queue, browser, mobile; BPMN task, event-start, event-intermediate, event-end, gateway (exclusive, an X), gateway-parallel (a +), gateway-inclusive (a circle); containers group, swimlane.
- BPMN needs no syntax of its own: a sequence flow is `->`, a message flow `..>`, an association `..`; a pool or lane is a `swimlane`, a data object a `document`, a data store a `cylinder`, an annotation a `note`. Events and gateways carry their label below them. In draw.io they keep their kind out and back, and events keep their outline there (thin, double, thick); gateways are drawn as plain rhombi, so their markers (X, +, circle) are lost there, a known limit.
- Connectors: `->` arrow, `-->` dashed arrow, `--` line, `..` dashed line, `<->` both ends, `-|>` inheritance, `..|>` realization, `*--` composition, `o--` aggregation, `..>` dependency, `->>` message (call), `-->>` return. Pick a side with `a.right -> b.left`.
- Sequence diagrams: a connector between two `lifeline` shapes is a message. Messages are drawn as horizontal arrows in the order of their code lines, top to bottom; lifelines with no position stand in a row in the order they first take part, and are drawn as long as their messages need. A call (any message that is not a return) to another lifeline starts an activation bar on the receiver; a return (`-->>`, `-->` or `..>`) ends the sender's latest bar; a message to itself is drawn as a loop. All of this is computed when drawing: the file holds only the lines, so reordering two message lines reorders the messages. The same message sent twice is not reported as a duplicate.
- Sequence fragments, activations and numbers: lines between the messages, in Mermaid's words, and in the board block only (never the view). Indentation is free; a trailing `// comment` is kept.
  - `autonumber` (or `autonumber 10`) numbers the messages from the next one on, in a circle at the start of each arrow.
  - `loop`, `alt`, `opt`, `par`, `break` or `critical`, with an optional quoted label (`loop "every minute"`), opens a fragment that `end` closes; fragments nest. `else "label"` (in `alt`), `and "label"` (in `par`) and `option "label"` (in `critical`) start another operand. The fragment is drawn as a frame around its messages (a tab with the kind and `[label]`, a dashed divider at each operand), across the lifelines they use.
  - `activate id` and `deactivate id` draw an activation bar on a lifeline from the message before the line to the message before the second one (an `activate` never closed runs to the end). A board with any of these lines draws only these bars; without them, bars follow calls and returns as described above.
  - An `end` with nothing open, a branch outside its fragment, or a fragment never closed is reported as a soft error and drawn as far as it goes. A message added later (`connect`) goes after the last line, so it falls outside the closed fragments (a fragment that was never closed also takes it). The op `sequence` sets all of this by message number (1 is the first message in code order): `{"op":"sequence","autonumber":true,"fragments":[{"kind":"alt","label":"found","from":2,"to":4,"branches":[{"label":"missing","at":4}]}],"activations":[{"id":"api","from":1,"to":3}]}`; each key given replaces that part, `fragments: []` clears; fragments may nest but not overlap; an optional `depth` (0 by default, as `get_board` returns it) says that an empty fragment at its parent's last slot was written inside it, not after it. A message removed leaves the lines where they were. `get_board` (full) returns the structure as read (`autonumber` is `{start, from}`, fragments carry `depth`); to write it back give `autonumber` as `true`, `false` or the start number, with `from` beside it. A label may hold a line break. Two bars on one lifeline may touch at a message. These lines are not merged per element: when you changed them and the file also changed on disk (or in a git merge), the board is not merged automatically and both versions are kept for you to choose, as with comments. A message removed by an op moves the lines that followed it to the message before, and undo restores them. A fragment may be empty (`from` one past `to`).
- Shape style: `fill`, `stroke`, `color`, `line: dashed|dotted`, `width`, `size`, `bold`, `align: left|right`.
- Connector style: `route: orthogonal|straight|curved`, `stroke`, `width`, `line`, `start`, `end` (arrow, open, triangle, diamond, diamondOpen, circle, none, and the ER crow's-foot ends one, onlyOne, zeroOne, many, oneMany, zeroMany: a bar is one, a circle zero, a fork many; `c -- o {start: onlyOne; end: zeroMany}`).
- Class and table bodies go between `[` and `]`; `--` separates class compartments; table rows are `name type KEY`.


### Version 1: meaning in the block, layout under it

A board file has up to three parts. The `board` block says **what** is on the board. A `<!-- board-view -->` comment right after the block says **where** things are drawn and how they look. A `## Notes` section holds comments and decisions. A Markdown viewer shows the block as code and hides the view, so the file reads well on GitHub.

````markdown
# Checkout

```board
start: terminator "Start"
cart: rect "Review cart" #critical {owner: web}
pay: rect "Pay" in backend
ok: diamond "Paid?"
backend: group "Backend"

start -> cart -> pay          // a chain: two connectors
pay -> ok, start              // fan-out: one source, two targets
ok.bottom -> cart "no" =retry // =id names a connector, so the view can style it
```

<!-- board-view
layout dagre 3.1.3 LR
start @40,60
cart @230,55 160x60 {fill: #e3e3e3}
pay @430,55 locked
retry {route: orthogonal} from=bottom to=left via 300,200
#critical {stroke: #1c1c1c; width: 2}
layer drafts hidden
-->

## Notes

- [pay] Should a failed payment retry automatically? (question)
- [ok, cart] Retries stay manual for 1.8. (decision)
````

### Mermaid and PlantUML boards

A `.board.md` file is a visual board when its first diagram block is ` ```board `. When the first block is ` ```mermaid ` or ` ```plantuml ` it is a text diagram instead: the block holds the diagram's own source, and the rest of the file (front matter, title, notes) is ordinary Markdown. Folio draws it beside the text (Mermaid with the bundled library; PlantUML with a renderer the person downloads first and Java) and exports SVG and PNG. The visual-board tools (`board_*`, `create_board`, the check's board lint) do not apply to these files; the MCP board tools say so. A new file's type is chosen when it is created, and the file name does not change. A Mermaid or PlantUML diagram can be converted to a visual board (button in the diagram bar; PlantUML goes through Mermaid and handles sequence, class, state, component and use-case diagrams only; other kinds are refused): replace the file, or keep it and create a copy `name (visual).board.md`. The conversion goes one way only (#465); constructs the board cannot draw are counted and left out.

A fourth type, **Excalidraw** (#465), is a drawing: the first block is ` ```excalidraw ` and holds the Excalidraw scene as JSON (`type`, `version`, `source`, `elements` one per line, `appState` with the background colour and grid, `files` with the images the elements use, as data URLs). Folio draws it with the Excalidraw editor, which loads the first time such a file opens, and exports SVG and PNG. Deleted elements are not kept. An unreadable block opens as an empty drawing. Like the text diagrams it has no board shapes: the MCP board tools refuse it and say so. A Mermaid or PlantUML diagram can be converted into one (copy or replace, never back): the same subset as the visual-board conversion is read (flowcharts, and PlantUML through Mermaid), laid out automatically and drawn as Excalidraw shapes (rectangles, ellipses, diamonds, frames), bound text and arrows; what cannot be drawn is counted and left out. Sequence diagrams are not offered this target (their messages would overlap without a lifeline layout): convert them to a visual board.

````markdown
# Order flow

```mermaid
flowchart LR
  a[Start] --> b{OK?}
```
````

- **Block (meaning).** `id: kind "Label"`, then any of `in container`, `#tags`, `{key: value; other: value}` data, and a class or table body in `[` `]`. Connectors: `a -> b "label"`, chains `a -> b -> c`, fan-out `a -> b, c`, ports `a.right`, and `=id`. A connector needs an `=id` before the view can style it; the editor adds `=e1`, `=e2`… when you style one. An `=id` on a line that draws several connectors is an error. A name used only by connectors is a shape of its own, drawn as a rectangle.
- **View (layout).** One line per element, by id: `id @x,y WxH {style} locked`; for connectors `id {style} from=port to=port via x,y …`. Also `#tag {style}` (style by tag, under the element's own), `layer name hidden locked` (a layer's state; see Layers), and `layout engine version direction`, which an explicit auto layout records. The order of the lines is the drawing order: front and back move one line.
- **Auto and pinned.** A shape with no view line is *auto*: it is placed when drawn and never written. Moving it, or running Auto layout, pins it (writes its line). An edit elsewhere never pins auto shapes.
- **Lock.** `locked` on a view line. A locked shape cannot be moved, resized or removed, by the canvas or by an assistant, until it is unlocked. An MCP write can pass `force: true` to change a locked shape on purpose; the canvas has no such override.
- **Layers.** A shape is on the layer named by its `layer` data key (`a: rect "A" {layer: drafts}`; letters, digits, `-` and `_`; one layer per shape). The view line `layer drafts hidden locked` (either word, both or none, an optional `// note`) sets what the layer does: a *hidden* layer is not drawn on the canvas or in the SVG and PNG images (its shapes, what is inside a hidden container, and their connectors; nothing is deleted, and the text exports and the source embedded in an image still hold them), a *locked* layer locks its shapes like `locked` on a shape (no move, resize or remove, by the canvas or an assistant, unless `force: true`). A layer with no line is shown and unlocked. The `layer` op (`{"op":"layer","name":"drafts","hidden":true,"locked":false}`; both false removes the line; `remove: true` also takes its shapes off, rewriting their data) writes only that line; the canvas has *Layers* entries in Arrange and a Layer field in the Format panel. A layer belongs to its page on a board with several pages.
- **Old inline boards.** `@x,y WxH {style}` on code lines (the form above) still reads and is written back the same way. Nothing is converted on open. *Separate layout* (in Arrange, or the Format panel) moves places and styles into a view section on request; undo puts the bytes back. Code lines have no place for waypoints, so giving a connector waypoints on an inline board separates its layout the same way (the connector gets an `=id`).
- **Waypoints and ends.** On the canvas, a selected connector shows its ends, its waypoints and a small + on each segment: drag a + to add a bend point, drag a point to move it, double-click it to remove it, *Clear bend points* in the inspector removes them all; drag an end onto another shape to reconnect it (the port is chosen again). Dragging the selected connector's own line does the same where it is taken (a plain click only selects). A dragged point lands on a guide when one is within a few pixels, else on the grid; Alt drags freely to the pixel. From the keyboard, B (or *Add bend point*) adds a bend point in the middle of the longest segment and the arrows move it; Shift+B moves focus to a bend point (each is a button in the Tab order of the selected connector): arrows move it by a grid step (Shift 50, Alt 1), Delete removes it, Escape returns to the canvas; *From* and *To* in the inspector reconnect an end. Drawings are in the Tab order too, and the arrows move them. Waypoints are the view's `via x,y …` and pass through the op `update_connector` (`via`, `null` clears; `new_from` / `new_to` reconnect an end).
- **Layout engines.** Auto layout runs one of `dagre` (layered, the default; it also sizes containers around their children), `elk` (ELK's layered algorithm from elkjs, pinned at 0.12.2: like dagre it lays containers out with what is in it, and it also counts connectors that cross a container; it is loaded on first use, and the record reads `layout elk 0.12.2 LR`), `tree` (each parent centred over its children, in connector order; with several parents the first wins), `org` (an org chart, always top down, recorded as `layout org 1 TB`: a boss over a row of reports; reports with none of their own hang in a column under the boss, indented), `radial` (the root in the middle, each level on a wider ring), `mindmap` (each root in the middle of its map, its branches split between the right and the left side by how many leaves they hold, each side a tidy tree growing outwards), `circle` (everyone on one ring), `grid` (rows in code order) or `route` (routing only: no shape moves and no `layout` line is written, but every connector forgets its `via` bend points, except those touching a locked shape (unless `force`), so the router draws it again). The other engines (not dagre, elk or route) place top-level shapes and containers; a container's children move with it. The op is `layout` with `engine`, `dir` (LR, RL, TB, BT) and `scope` (`all`, `auto` to place only shapes without a stored position (the auto state; a style-only view line leaves a shape auto): pinned shapes never move, and adding a shape moves no other; with `elk` the new shapes are placed among the pinned ones, using their places as hints for ELK's interactive layering and ordering, then shifted so the pinned ones sit where they are and pushed clear of them, because ELK keeps the order of the hints but not their coordinates; or `container` with `container: id`, which lays out only what is in that container, inside it, keeps the container's place and its size when it has one, and moves nothing else). `dirs: {containerId: dir}` gives a container its own direction (ELK only; dagre ignores it, and it is not recorded). `pin` keeps a shape where it is drawn now (writes its view line, no move) and `unpin` hands it back to auto layout. `add` and `move` take one of `below`, `above`, `left_of` or `right_of` (a shape id) with an optional `gap` (50) instead of `x` and `y` (the shape it is placed against must be pinned): the place is worked out when the op runs and written as an ordinary view line, so no new syntax. On the canvas the Layout menu shows the result first (Apply or Cancel, nothing is written until Apply). Except for `route`, `scope: auto` and `scope: container` (which record no engine), it writes `layout <engine> <version> <dir>` as the first view line (`route` records nothing and moves nothing); another engine name is refused. A locked shape neither moves nor resizes; what is in a locked container is laid out inside it.
- **Collapse.** `collapsed` on a container's view line (`g @0,0 400x200 collapsed`). The container is drawn 44 high (at most 180 wide) with a `+N` count of what it holds; its children are not drawn and keep their own lines, so expanding puts every shape back where it was and writes the same bytes as before. A connector to a hidden child ends at the collapsed container (bend points and ports are dropped while collapsed), and a connector between two shapes of the same collapsed container is not drawn. The op is `collapse` with `id` or `ids` and `collapsed: false` to expand; it refuses a shape that is not a container. The canvas inspector has Collapse and Expand. An inline board gets a view section the first time a container collapses (as with waypoints). Expanding a line that held only `collapsed` and a `//` comment keeps the comment. In an embed, a reference to a hidden shape marks its collapsed container.
- **Routing.** An orthogonal connector whose simple path would cross another shape (not its ends, not a container) is routed around it on a grid made from the shapes' sides, 12 px clear of them, with as few bends as it can. Nothing is written: the route is recomputed on each draw, and waypoints (`via`) still win.
- **Images and pen strokes.** Drawings live only in the view, drawn above the shapes in line order: `image id @x,y WxH "path"` (a picture inside the folder, by a path relative to the note: no address, no leading `/`, no `..` (also as `%2e`), no `%25`, `%5c` or `%2f` escape; png, jpg, gif, webp, svg or avif) and `pen id @x,y "M0,0 l4,2 6,1" {stroke: #333; width: 2}` (moves `M`/`m`, straight steps `L`/`l` and cubic curves `C`/`c`/`S`/`s`, numbers only; the canvas pen simplifies a freehand trace at the end of the stroke (Ramer–Douglas–Peucker, 0.6 px) and writes it as a Catmull-Rom curve in whole-number relative steps, `c` for the first segment and `s` for the rest, so a long stroke stays under 400 bytes and ids are `stroke-1`, `stroke-2`, …; older strokes written as `l` polylines open and are written back unchanged). Either may end with `locked`. Nothing connects to a drawing, and its id may not be a shape's or connector's. A line that does not fit these rules is kept as it is and not drawn. On the canvas, *Pen* draws (Esc stops), *Highlighter* draws a wide see-through stroke (a pen line with `{stroke: #9a9a9a; width: 14; opacity: 0.45}`: no new syntax, and an assistant can write the same style), *Eraser* removes every pen stroke the pointer passes over, in one undo step (a locked stroke stays; pictures are removed with Delete), The Draw tab keeps three pen presets (a content colour and a width) and the highlighter's look per viewer, never in the file; *Lasso* selects strokes, which then move together and take a new colour, width or opacity (`update_drawing`) or a new size (their path and place scaled); *Erase area* cuts a stroke and writes what is left as new strokes; *Ink to shape* also turns a rough open stroke into a clean line or arrow, written as an ordinary two-part pen stroke (`M0,0 l120,0 M101,-12 L120,0 L101,12`): none of this adds syntax. *Image* or dropping a picture saves it in `.asset/` and places it; a drawing is selected, moved and deleted like a shape. The ops are `draw` (`kind` image or pen), `update_drawing`, `erase` and `autoshape` (a closed pen stroke becomes the rect, ellipse, diamond or triangle that fits it best, with the stroke's colour and width, or the library `kind` you name; an open, tiny, odd or several-part stroke is refused, and so is a locked one unless `force`; the stroke goes and the shape is added in one undo step; nothing new is written in the file: the result is an ordinary shape; the canvas button *Autoshape* does it for the selected strokes). An inline board separates its layout when it gets its first drawing.
- **Custom shapes.** Kind `custom` with the data key `svg` naming a picture in the folder draws that SVG in the shape's box (`logo: custom "Logo" {svg: icons/logo.svg}`; default size 100x100, resizable, connectable, labelled like any shape). The path follows the rules of an image drawing (relative to the note, no address, no leading `/`, no `..`) and must end in `.svg`; anything else, a missing file or no `svg` draws a dashed frame. No new syntax: the ops `add` and `update` write it as data, and exports embed the picture like an image drawing. It is not in the shape library on the canvas yet. The canvas library has a "Custom shape from SVG" button that saves the picked file into the note's `.asset/` folder and adds the shape through one `add` op (no new syntax).
- **Conditional rules.** `when status = blocked {fill: #e3e3e3}` in the view (after the layout line, like `#tag {style}`; a trailing `// comment` is kept) styles every shape whose data matches. `when KEY OP VALUE`: KEY is a data key (the review `status` is one) or `connections` (how many connectors end at the shape, as the file has them, also while a container is collapsed); OP is `=`, `!=`, `>`, `<`, `>=` or `<=`; VALUE is a word or a "quoted text". `=` and `!=` ignore case and compare as numbers when both sides are numbers; the others need numbers. A shape without that data key never matches, not even `!=`; connectors are not matched. Tag rules and `when` rules apply in file order, later over earlier, and a shape's own style over both; removing the line restores the look, no code line changes. A line that does not fit is kept and reported as unreadable. A shape named `when` keeps `when @x,y`. No new ops: the line is text in the view.
- **Connector looks and label text (render only).** Apart from two view tokens (a fraction port and `labelat=`, read and written like `via`), nothing here changes how a board is read or written; a board that uses none of it draws as before. The canvas and the SVG and PNG exports (`renderBoardSvg`) draw the same; page embeds draw only the connector lines (fraction ports and label places apply, but no labels, jumps or flow).
  - *Line jumps and flow.* Connector style flags `jumps` and `flow` (`e1 {jumps; flow}`, or `jumps: true`). A connector with `jumps` hops (a small half circle, drawn on a right-angle crossing, away from corners) over the connectors drawn before it that it crosses; curved lines and diagonal segments do not hop. `flow` draws a travelling dash along the line (an animated `stroke-dashoffset`); it is still when the viewer asks for less motion (`prefers-reduced-motion`, and Settings, Reduce motion on the canvas), and an export has the animation rule only when a connector uses it. MCP: `update_connector` `style: {"jumps": true}`; the canvas inspector has *Line jumps* and *Flowing line*.
  - *Ports anywhere on a shape.* In the view only, `from=` and `to=` also take a point of the shape's box as two fractions, `from=0.25,1` (x then y, each 0 to 1 with at most three decimals; `0.5,0` is the top middle, `1,0.5` the right middle). The line leaves by the side nearest the point. Code ports stay `a.right`; a fraction port on an inline board moves the layout to a view section (as waypoints do). MCP: `fromPort` and `toPort` of `connect` and `update_connector` take a side or `"0.25,1"`; on the canvas, Alt while dropping a connector end puts the port where the pointer is.
  - *Start, middle and end labels.* The middle label is the connector's label. The start and end labels are the connector data keys `startLabel` and `endLabel` (`a -> b "mid" {startLabel: 1; endLabel: n}`), drawn near each end, off the line. They are plain data: `update_connector` `data`.
  - *Label place.* The view token `labelat=0.35` on a connector's view line (0 to 1, three decimals at most) puts its middle label that fraction of the way along the line instead of the middle; one `labelat=` token, after `via`. Drag the label of a selected connector on the canvas, or the op `update_connector` `labelAt` (`null` clears it; *Centre the label* in the inspector). `get_board` returns `labelAt` when set.
  - *Underline and italic.* The style flags `underline` and `italic` on a shape or (underline) a connector label (`{underline}`); set with `update`/`update_connector` `style`, or the inspector buttons.
  - *Inline Markdown in labels.* `**bold**`, `*italic*` or `_italic_`, `++underline++`, `` `code` `` and `[text](https://…)` (only `http`, `https` and `mailto` addresses become links; anything else stays as typed) are drawn in shape and connector labels. A label with none of these, or marks that do not close or open before a space (`2*3`, `x * y`, `a_b_c`), is drawn as plain text. `\*` keeps a mark literal (in a label that also has other Markdown; a label with only escapes is drawn as typed). On the canvas a link opens with Ctrl or Cmd-click; in an exported SVG it is an `<a>`. The label in the file stays as written.
  - *Placeholders.* `%key%` in a label (and in a `tooltip`) shows that data key of the shape or connector, and `%id%` its id; a key with no value stays as typed (`50%` is safe).
  - *Tooltips and hover.* The data key `tooltip` is the text a browser shows over the shape or connector (an SVG `<title>`; in exports too). On the canvas, resting the pointer on a shape that has data or notes also shows a small popover with its data and notes (never written).
- **Architecture rules.** `forbid #ui -> #data` or `forbid layer app -> layer data` in the view (a trailing `// comment` is kept) says that shapes on the left must not depend on shapes on the right; each side is a tag or a layer. A connector means its `from` depends on its `to` (`<->`, `--` and `..` count both ways). Every connector that breaks a rule is an `architecture-rule` error in `folio check` and `get_board_issues` (the canvas does not show it yet) (ids: the two shapes). Checked on the shapes as the file has them: a collapsed container or a hidden layer does not hide a breach; a shape's own tags and `layer`, not its container's. Nothing is drawn and there is no op or canvas editor: the line is text. A line that does not fit is kept and reported as unreadable; a shape named `forbid` keeps `forbid @x,y`.
- **Icons.** Kind `icon` with the data key `icon` names a glyph of a built-in pack (`db: icon "DB" {icon: database}`; default size 48x48, resizable, connectable, label below). Any other shape may carry the key (`{icon: cloud}`) and shows a small glyph in its top-left corner. Names are case-insensitive: user database cloud cube lock key shield mail bell home folder file search star heart check warning globe clock code flag (`list_shape_kinds` returns `icons`). An unknown name or none draws a dashed frame on an `icon` shape and nothing on other shapes. No new syntax; glyphs are 24x24 line paths in `board-icons.js` (drawn for Folio, no third-party set), drawn on the canvas and in standalone SVG exports with the shape's line style; hidden layers and redaction act on the shape as for any other.
- **Dot votes.** The data key `votes` (a whole number, 1 to 9999; `{votes: 3}`) on a shape counts the votes it got. No new syntax: it is drawn as a count pill on the shape's bottom edge (canvas and exports), the inspector's *Votes* field writes it (`set_data`; a value that is not a whole number from 0 to 9999 is refused, 0, null or empty clears it; a hand-written bad value counts as no votes), and `get_board` returns `ranking` when any scoped shape has votes (most first, ties by id; full detail only). The canvas *Ranking* button (a per-viewer choice, like the legend; never written) lists the shapes of the board as shown (a named view and hidden layers respected), most votes first; a row selects its shape.
- **Presenting.** The canvas *Present* button walks through the frames of the shown board (view, hidden layers and collapse applied) one at a time: Right/Space/PageDown next, Left/PageUp back, Esc or *End* stops; each step fits its frame. Order: frames whose data key `step` is a number first (lowest first), then the others top to bottom, left to right. A viewing mode only: no syntax, nothing is written. The *Ranking* panel pans the canvas to a row's shape when it is off screen.
- **Hand-drawn look.** Render only, no syntax and nothing is written to the file. The canvas *Sketch* button (a per-viewer choice, like the legend) wobbles outlines, connectors and pen strokes with one fixed-seed SVG turbulence filter (`SKETCH_FILTER`, `SKETCH_CSS` in board-render.js), so the same board always draws the same lines; the PNG/SVG export made from the canvas follows it (`renderBoardSvg` option `sketch`: the class `b-sketch` on the root, the filter and its rule inside the SVG). The filter region is in user space, so flat horizontal or vertical lines stay visible. Text and hit areas are not distorted; arrowheads on a connector wobble with its line.
- **Legend.** Derived, never written: one entry per look the board uses (a shape kind with its fill, stroke and line; a connector's line, ends and stroke), named by a tag all its members carry (usually the `#tag {style}` rule that gives the look), else a label all its connectors share, else the kind or the arrow. Text and containers are left out, and a board with one look has none. The canvas *Legend* button shows it (a per-viewer choice), and `get_board` returns it as `legend` (in full detail; the concise detail has none).
- **Guides and rulers.** `guides x 240 480 y 120` in the view is a set of guides: lines across the board at those x and y coordinates (whole numbers, at most 50 a side) that a moving shape's edge or centre snaps to within a few pixels. It is written once, after the `layout` line; two guides lines are read as one, and they become one line when the guides change. The op is `guides` with `x` and/or `y` lists: each side given replaces that side, `[]` clears it, and the line goes when both are empty. A merge adds a guide added on either side and drops one removed on one side. On the canvas, *Rulers* (a per-viewer choice) shows rulers along the top and left: drag from the top ruler for a horizontal guide or from the left one for a vertical guide, drag a guide to move it, and drag it back onto a ruler or double-click it to remove it. From the keyboard: Enter or Space on a ruler (a button) adds a guide across the middle of what is shown and focuses it; on a focused guide the arrows along its axis move it by a grid step (Shift 50, Alt 1), Delete removes it, Escape returns to the canvas; *Arrange > Guides* edits the whole set as text (`x 240 480 y 120`, empty removes all), as one `guides` op. Guides are not drawn in exported pictures. An inline board separates its layout when it gets guides.
- **Notes.** List items under a `## Notes` heading after the board: `- [ids] text (kind)`. The ids (shapes or named connectors, comma separated) are optional, and so is the kind: `question`, `task`, `decision`, `open` or `done` (none means a plain note). An `@name` in the text is the owner (a task's, usually). The canvas puts a count on each shape that has notes; the Format panel lists them (all of them for the board, a shape's own when it is selected), with *Resolve* and a field to add one; activating a note selects the shape or named connector it points at. The ops are `add_note` (`on`, `text`, `kind`, `owner`), `resolve_note` (`note`: its number, 1 for the first; `resolved: false` opens it again) and `remove_note`. A changed note rewrites only its own line, keeping its bullet and indent. A removed note loses its line. A new note goes after the note before it, or under a new `## Notes` heading at the end of the file when there is none. A note that points at an id not on the board is reported by `get_board_issues` (`note-missing-shape`).
- **Status.** A shape's review status is its data `status` (`{status: In review}`), and the board's status is `status` in the front matter (`board: { status: Approved }`). The values are `Draft`, `In review`, `Approved` and `Blocked`. The op is `set_status` (`id` or ids for shapes, none for the board; `null` clears it). It writes one data key, or one front-matter key; front matter is added when the file has none. The canvas draws a pill with the word on the shape's top edge, in greys like the rest of the interface (Draft outlined in dashes, In review grey, Approved solid, Blocked with a heavy outline), also in SVG and PNG exports. Other data values of `status` are ordinary data and get no pill.
- **Changes between versions.** Nothing is written. Shapes are compared by id: added, removed, moved (both versions placed), resized (a stored size), relabelled, status, and changed (kind, container, tags, data, body, style, lock, collapse). Connectors are compared by `=id`, or else by ends and operator in order: connected, disconnected, or changed (ends, label, operator, ports, style, data, waypoints). Notes are compared by text and anchors, and the board status is compared too. One move, one label change and one new connector are exactly three changes. On the canvas, *Show board changes since the last saved version* and *Show board changes since the last commit* (command palette) outline added shapes and connectors in green and changed ones in the accent colour, and draw removed shapes and old positions as dashed red boxes, with a one-line summary until it is closed. `diff_board_versions` gives the list and the summary to an assistant.
- **Front matter.** `board: { version: 1, direction: LR }` (also `status`, above). Unknown keys are kept with a warning. A higher `version` opens read-only.
- **Writing.** A change rewrites only what changed: renaming a shape changes its code line (spacing and `//` comments around the label stay), moving it changes its view line, opening a board writes nothing. Line endings (also mixed), unknown lines and view lines for shapes no longer in the code are kept as they are. A view section without its `-->` is drawn as far as it goes and closed by the next edit that writes anything (a note or the status included): a `-->` line is added at the end before anything else is written. As in HTML, the section ends at the first `-->` or `--!>`, so a style value cannot contain `--`.
- **Unsaved edits and a change on disk** merge per element and field (`mergeBoards`). The same field changed on both sides keeps the file's value and says which.
- **Images.** An SVG export carries the board source in `<metadata><folio:board xmlns:folio="https://folio.md/board">`, a PNG in an `iTXt` chunk with the key `folio-board`. Dropped on a board, either gives the board back. The SVG has `role="img"`, `<title>` and `<desc>`.
- **Mermaid.** Flowcharts import (pasted on the canvas or through `import_diagram`): shapes, labels, links, subgraphs as groups. Styling, classes and clicks are listed in a report, never silently lost. *Copy as Mermaid* exports (flowcharts only).
  - **Class diagrams** import as `class` and `interface` shapes (`<<interface>>`). Members, in a block or inline (`class A { +int x }`), become member lines, attributes above a `--` and methods below it. Generics `~T~` are written `<T>`. `namespace` becomes a `package`. Relations map to `-|>` (inheritance, pointing from the subclass), `..|>`, `*--`, `o--`, `->`, `..>`, `--` and `..`. Cardinalities are kept in the connector label, as `1 · holds · many`.
  - **ER diagrams** import as `table` shapes, whose attributes become `name: type PK` member lines. A relation becomes a connector: solid when identifying, dashed when not. Its cardinalities become the connector's crow's-foot ends (`||` onlyOne, `|o` zeroOne, `}|` oneMany, `}o` zeroMany), and the label stays as written; merged into a board, a re-import updates the ends of a connector it matches. Excalidraw has no crow's feet: an export draws them as plain arrows and says so.
  - **State diagrams**: `[*]` as a source becomes the scope's `initial` shape (`_start`, or `_start_<state>` inside a composite), and `[*]` as a target becomes its `final` shape (`_final` or `_final_<state>`). Each one appears only when used. A composite state becomes a group, `<<choice>>` a diamond, and `<<fork>>` or `<<join>>` a fork bar.
  - **Sequence diagrams**: participants and actors become `lifeline`s, and messages become `->>` and `-->>` connectors in code order. `loop`, `alt`/`else`, `opt`, `par`/`and`, `break` and `critical`/`option` become fragments, `activate`, `deactivate` and the `+`/`-` message marks become activate and deactivate lines, and `autonumber` is kept (its step is not). `rect` and `box` blocks and notes are reported, and their messages are kept. Fragments and activations go in only when the board has no messages yet (their message numbers are the import's); into a board that already has messages only the messages merge. Copy as Mermaid on a board of lifelines and messages writes a `sequenceDiagram` with all of this.
  - Source names that normalise to the same id (`a.b` and `n_a_b`) get distinct ids (`n_a_b`, `n_a_b_2`). Re-importing a class or ER diagram updates the member lines of shapes already on the board. A class or participant named only in a relation counts as implicit, the same as `b` in `a --> b`: merged into a board, it does not change a shape that is already there.
- **D2.** Pasting D2 on the canvas, or calling `import_diagram`, imports keys and labels (`api: "Orders API"`), `shape:` (rectangle, square, page, document, parallelogram, cylinder, queue, package, step, callout, person, diamond, oval, circle, hexagon, cloud, text, class, sql_table, stored_data), containers (`backend: { … }`, `backend.svc`; a reference inside a container is relative to it, as in D2), connections and chains (`->`, `<-`, `<->`, `--`, with a label after `:`; `style.stroke-dash` makes them dashed) and `direction:`. Styles, icons, classes, variables, layers and connections addressed by index are listed in the report. A name that is not a board id becomes one (`my node` → `my_node`); when two containers hold the same key, the second gets `_2`. Export (*Copy as D2*, `export_board` "d2") writes `direction:`, shapes in their containers (a label is left out when it equals the key), `{shape: …}` for kinds D2 has, and connections by path (`backend.svc -> db`); dashed lines get `style.stroke-dash: 3`, and other heads become arrows (warned).
- **Graphviz DOT.** `graph` or `digraph` (`strict` accepted): node statements with `label` and `shape` (box, rect, ellipse, circle, diamond, cylinder, note, folder, hexagon, parallelogram, trapezium, plaintext, component, star, triangle, point, record; a node without a shape is an ellipse, as in Graphviz), `node [...]` and `edge [...]` defaults, edges and chains (`->`, `--`), `style=dashed|dotted`, `dir=both|none|back`, `arrowhead=empty` (inheritance), `rankdir`, and `subgraph cluster_x { label=…; }` as a group with id `x`. HTML labels keep their text. Ports and other attributes are listed in the report. Export (*Copy as Graphviz DOT*, "dot") writes a `digraph` with `rankdir`, `subgraph "cluster_<id>"` for containers and the same attributes. A connector to a container is written to a node inside it with `lhead`/`ltail` and `compound=true`, and read back as a connector to the container; one to an empty container is left out (warned).
- **JSON Canvas.** A `.canvas` file (jsoncanvas.org 1.0, as Obsidian writes it), pasted or given to `import_diagram`, keeps places and sizes: text cards become rectangles labelled with their text (cut at 2000 characters), file cards documents (`{file: …}`), link cards browsers (`{link: …}`), groups containers (a card is in the smallest group whose rectangle holds it), edges connectors with their sides as ports, `fromEnd`/`toEnd` as heads and their label. Colours (presets 1–6 or hex) become the stroke. Card ids that are not board ids get a prefix (`8af3` → `n_8af3`). *JSON Canvas (.canvas)* in Export, and `export_board` "canvas", write every shape at its drawn place and size (auto shapes laid out first), groups first so they sit behind their cards, file and link data as file and link cards, and the other kinds as text cards (warned). Freehand drawings have no place in JSON Canvas and are warned too.
- **draw.io.** A `.drawio` file (plain or compressed pages), a bare `mxGraphModel` or a `.drawio.svg`, whether pasted, dropped on the canvas or given to `import_diagram`, keeps places and sizes. The first page is imported; other pages and extra layers are listed in the report. A compressed page that would expand past 20 MB is refused.
  - Vertices become shapes by their style: `rounded`, `ellipse` (`aspect=fixed` makes a circle), `rhombus`, `triangle`, `text`, `swimlane`, and `shape=` for hexagon, parallelogram, trapezoid, cylinder3, document, note, callout, step, cube, cross, process, manualInput, delay, umlActor, cloud, table, star, offPageConnector, umlLifeline, component, folder and the flowchart terminator, decision, document and database.
  - A shape whose kind draw.io does not have is drawn as a rectangle and listed in the report.
  - A vertex inside another is placed relative to it in draw.io, and becomes a shape in that container on the board.
  - HTML labels keep their text and line breaks.
  - `strokeColor` and `fillColor` become the shape's colours, and a `link` on an `object`/`UserObject` becomes `{link: …}`.
  - Edges become connectors with their label and edge-label children, `dashed`, the ends (`endArrow=none`, `startArrow`, `block` with `endFill=0` as inheritance, a hollow or filled `diamondThin` start as aggregation or composition, whose end arrow, if any, is listed in the report, the ER ends `ERone`, `ERmandOne`, `ERzeroToOne`, `ERmany`, `ERoneToMany`, `ERzeroToMany` as the matching crow's-foot ends, both ways) and `exitX`/`entryX` as ports. Orthogonal edges keep `route: orthogonal`, and `curved=1` gives `route: curved`. On a re-import every plain connector names both heads as drawn in draw.io, so an end changed there (a custom `{end: …}` swapped back to a classic arrow) replaces the board's instead of being kept.
  - An edge with a loose end is listed in the report.
  - Export:
    - *draw.io (.drawio)* in Export, and `export_board` "drawio", writes one uncompressed page with every shape at its drawn place, children relative to their container, a `folio=<kind>` style key (so a kind draw.io lacks comes back exactly), and links as `UserObject`.
    - *draw.io SVG (.drawio.svg)* and `export_board` "drawio_svg" write Folio's SVG of the board with the draw.io file in its `content` attribute: draw.io opens it to edit, and Folio reads its own board from it first.
    - Drawings are not exported, and the export warns about them.
- **Excalidraw.** A scene (`.excalidraw` JSON) keeps places and sizes on import:
  - rectangles (rounded when they have `roundness`), ellipses and diamonds with their bound text as the label;
  - free text as text shapes;
  - frames as containers (a shape's `frameId`);
  - arrows bound to two shapes as connectors, with their bound label; the heads come across: `triangle_outline` as inheritance, a diamond start as composition or aggregation (an end head beside it is listed in the report), and `dashed`/`dotted` lines; `elbowed` arrows become orthogonal;
  - freehand strokes, lines and unbound arrows as pen strokes in the drawing layer;
  - stroke and background colours other than the defaults.

  Images (drawn as empty rectangles), rotation, groups (they have no box) and dotted arrows (drawn dashed: a board connector is solid or dashed) are listed in the report.

  *Excalidraw (.excalidraw)* in Export, and `export_board` "excalidraw", write:
  - shapes with their label as bound text;
  - connectors as arrows bound at both ends, running border to border on the line between centres;
  - top-level containers as frames (a nested container becomes a rectangle, with a warning);
  - pen strokes as freedraw.

  Kinds Excalidraw lacks become rectangles, with a warning. A board of pen strokes alone can be exported too.
- **Terraform state (terraform.tfstate, JSON; import only).** Each resource becomes a shape labelled `type.name` (a data source is a `rounded` shape), tagged with its type (`#aws_vpc`), with data keys `type`, `provider`, `module`, `mode` (`data`) and `instances` (when a resource has several, one shape stands for all). Each address in an instance's `dependencies` becomes a connector `->` from the dependent resource to the one it needs (repeats are dropped). Dependencies that are not resources of the state (modules, outputs) are listed in the report. Detected as JSON with a `resources` list and a `terraform_version` or `serial`; `import_diagram` format `tfstate`; dropping a `.tfstate` file on the canvas. HCL (`.tf`) is not read. No new syntax: the result is an ordinary board.
- **BPMN 2.0 XML (.bpmn).** Import maps tasks (also user, service, script, manual, send, receive, business rule, call activity and sub-process) to `task`, start, intermediate (also boundary) and end events, exclusive (also event-based and complex), parallel and inclusive gateways, `dataObject`/`dataObjectReference` to `document`, `dataStoreReference` to `cylinder` and `textAnnotation` to `note`; participants and lanes become swimlanes (a node takes its lane as container); sequence flows become `->`, message flows `-->` and associations `..`, with their names as labels; the first diagram's `BPMNShape` bounds give places and sizes (shapes without bounds are laid out). A flow with a loose end is listed in the report. *BPMN 2.0 (.bpmn)* in Export, and `export_board` "bpmn", write one process: kinds as above (a kind BPMN lacks becomes a task, with a warning), swimlanes as lanes holding their shapes, solid connectors between flow objects as sequence flows (a connector to a data object, store or annotation is an association), dashed ones with an arrow head as message flows in a collaboration and dashed ones without as associations, and BPMN DI bounds and waypoints. Task subtypes, event definitions, pools beyond one process and drawings are not kept.
- **Style rules from MCP, templates.** `set_rules` (op `rules`) replaces the view's style rules as a whole list: `{tag: "critical", style}` writes `#critical {…}` and `{when: {key, op, value}, style}` writes `when key op value {…}` (a value with spaces is quoted). A rule line already in the file that the new list keeps stays byte for byte, a dropped one goes, a new one is written after the last rule line (else before the layers), so removing a rule restores the file; a board with only code gets a view section. `get_board_rules` lists the rules, the layers with their shapes and the `forbid` rules. `set_layer` is the `layer` op plus putting shapes on a layer (their `layer` data). `create_board` writes a starter board (`flowchart`, `c4-context`, `org-chart`, `mind-map`, `sequence`; one place in `board-templates.js`) with the same front matter `create_flow` writes. `find_shapes` with `scope: "folder"` searches every `.board.md` (all pages; at most 200 boards and 20 MB, results in pages of up to 200 with `offset`).
- **Redacted export.** `export_board` takes `redact`, a list of `labels` (shape labels and bodies become `kind n`, connector labels `[redacted]`, the title and description go), `data` (data keys and tags of shapes and connectors) and `notes` (the notes under the board). Ids are kept, so a connector keeps its ends; an svg then carries no board source and Structurizr leaves out the board's named views (its own `All` landscape stays); shapes on a hidden layer are left out before any writer runs (CSV rows, draw.io cells), as in the preview. Nothing is written to the board file; no new syntax.
- **Visio (.vsdx).** Drop a `.vsdx` on the canvas to merge its first page by id: each top-level shape with its own geometry becomes a shape (its `folio` User cell, when present, gives the kind; otherwise a rectangle), the text its label, and each connector glued to two shapes (Connect elements) a connector (an arrow end gives `->`, a line pattern other than solid makes it dashed, none a plain line); inches become pixels (96 per inch) and Visio's upward y is flipped. Shapes inside a group, masters without their own geometry and connectors with a loose end are listed in the report; containers, layers, styles and later pages are not read. *Visio (.vsdx)* in Export writes the shown page (named view and hidden layers applied) as the OPC zip (`[Content_Types].xml`, `visio/document.xml`, `visio/pages/pages.xml`, `page1.xml`): a shape per shape (a diamond drawn as one, the rest rectangles, kind in the `folio` User cell), a connector per connector with `Connect` glue; pen strokes and pictures are not written. Canvas only (not in `export_board`, which returns text); no new board syntax. Round trip: `test/formats.test.mjs`.
- **PowerPoint from frames.** *PowerPoint from frames (.pptx)* in the board's Export menu writes one 16:9 slide per frame of the walkthrough (same order as *Present*: `step` data first, then reading order; collapsed and hidden frames skipped), each an image of that frame as the canvas shows it (the named view and hidden layers applied, Sketch look as chosen), fitted and centred, the frame's label as the picture's alt text and the slide note. Shapes are not native PowerPoint objects and the board source is not embedded. Canvas only (no MCP tool); nothing is written to the board file, no new syntax.
- All six merge by id like Mermaid (drawings — Excalidraw freehand, or the pen strokes and pictures of a Folio SVG — are added once, by id): shapes with the same id keep their position and style, and a shape the import only names in a connection (`a --> b`, `a -> b` in DOT or D2) keeps its kind, label and container too. `import_diagram` detects the format when `format` is left out (JSON with `elements` is Excalidraw and with `nodes` JSON Canvas, then a BPMN `definitions` element, then `<mxfile`, `<mxGraphModel` or an SVG whose `content` holds one, then `graph {`, then a Mermaid header, then D2; when none matches, text Mermaid cannot read but D2 can, such as `a: Start` lines, is D2). Pasting on the canvas uses the strict detection only. A connector matched by its `=id` takes the import's ends, kind and label. In Mermaid, a node named inside a subgraph belongs to it even when it was first named outside any.
- **Pages.** One file may hold several boards. The first page is the file as above; each further page starts with `## Page: Name` (outside a code fence and the view comment) and holds its own `board` block, `<!-- board-view -->` and `## Notes`, up to the next such heading. A page is read and written as a board file of its own (front matter belongs to the first page), and the pages join back to the exact bytes they came from. On the canvas a file with two pages or more shows a tab for each (the first is *Page 1*); *Add page* in the arrange menu appends `## Page: Page N` with an empty block. Switching pages writes nothing and starts a new undo history for that page. Names must be unique to add a page; *Rename page* and *Delete page* (arrange menu, further pages only; the first page has no heading) change only that page's heading line or remove its section; a name two pages share is refused; a page is linked as `[[Board#Page name]]` (a shape or connector id on any page wins over a page name; the first page is `Page 1`; names ignore case and spacing, so two that differ only so count as one and tools refuse them; only a file with two pages or more has page names), and `![[Board#Page name]]` draws that page; opening such a link in the canvas switches to that page and selects the shape, connector or drawing (nothing is selected when a collapsed container, a view or a hidden layer leaves it out). The MCP tools `get_board`, `render_board`, `export_board` and `apply_board_ops` take an optional `page` (the first page when left out; `get_board` lists `pages`); the other board tools work on the first page. A write changes only that page's text (revisions are of the whole file), and a first page from a newer Folio makes every page read-only. `folio check` and `check_board_consistency` lint every page (line numbers are in the file) and accept links to any page's shapes or page names. Not a format change for a file with one page.
- **Checkpoints.** No format change: `checkpoint {path, name}` (MCP, `.board.md` only) saves the board's current text as a version carrying that name in the version history; reusing a name moves it. `restore_checkpoint {path, name}` writes that text back byte for byte (the text before is saved as a version first, so it can be undone). Both act on the whole file, every page, layers, rules and votes included; they need "Let AI edit notes".
- **MCP profiles.** No file format change: a profile is a named subset of the MCP tools, chosen by the connection, never stored in a note. `full` (default), `read-only` (tools that do not write) and `diagram-author` (the board tools, reading and searching notes, `create_note`, `get_format_guide`, `resolve_ref`, version reads, `checkpoint`, `restore_checkpoint`). Pick one with `?profile=NAME` on the HTTP URL, or `--profile NAME` / `FOLIO_MCP_PROFILE` on the stdio bridge. A profile only narrows what "Let AI edit notes" already allows; an unknown name is refused (HTTP 400, stdio exits).
- **Named views.** Several views over one board's code, set in the front matter:
  ```yaml
  board:
    version: 1
    views:
      backend: in:backend
      hot: tag:critical, -kind:cylinder
  ```
  Each view is `name: filter`, one per line (blank lines between them are fine). Filter terms are separated by commas: `tag:x`, `in:container` (that container and everything inside it), `kind:x`, `id:x` or a bare id. A shape is shown when it matches any term and no `-term`. A view with a term Folio cannot read shows nothing, never the whole board. The containers that hold a shown shape stay, and so do the connectors between shown shapes. A view uses the main view's places (one `board-view`). The arrange menu switches between views: other shapes are hidden, never removed. Images and pen strokes show only with all shapes. In MCP, `render_board` and `export_board` take `view`; an exported SVG of a view embeds no board source, so hidden shapes cannot be recovered from it. The `board:` block must use its block form to hold views.
- **Structurizr DSL (C4).** *Copy as Structurizr DSL* and `export_board` format `structurizr` read the board as a C4 model.
  - A shape's type comes from where it sits: a top-level shape is a software system, a shape inside one is a container, and a shape inside that is a component. The tag `person`, or the kind actor, makes a person, written at the top level. Other type tags are kept only where Structurizr allows that type. Where a tag or a place does not fit (for example a top-level `#component`, or a shape inside a component), the shape is written at a valid level and the export warns.
  - Member lines become the description. Data `technology` becomes the technology of a container or component. The tag `external` becomes the `External` tag. Ids are reduced to letters, digits and `_`, with a suffix when two ids would clash.
  - Connectors become relationships.
  - Each board view becomes a Structurizr view: `in:` one system gives a container view, `in:` one container gives a component view, and any other filter gives a landscape of the people and systems it shows. A view that shows neither is left out, with a warning. An `All` landscape is always written.
  - Positions, styles and waypoints are not carried over, and the export warns whenever a board has any.
- **CSV and TSV (one row per shape).** Dropping a `.csv` or `.tsv` file, or `import_diagram` with format `csv`, reads a table: the separator (comma, tab or `;`) is the one the first line has most of outside quotes, and quoted cells follow RFC 4180. A quoted cell keeps its text exactly; spaces around an unquoted cell are dropped. TSV is read only; the export writes CSV.
  - The columns Folio knows are `id` (or `key`), `label` (or `name`, `title`), `kind` (or `shape`, `type`), `parent` (or `manager`, `reports to`), `in` (or `group`, `container`, `lane`) and `tags` (split on spaces or `;`). Header names ignore case. Every other column becomes data, its header reduced to letters, digits, `_` and `-` (with `_` in front of a leading digit). A header named like a style key (`fill`, `color`, …) or like one of the columns above becomes `data_<name>`, so it stays data, and the report says so. Two headers that come out as the same data name get `_2`, `_3` …, and the report says so. At most 50 data columns are read. A value with `{`, `}`, `;` or a line break, which a data field cannot hold, is written with `(`, `)`, `,` and spaces, and reported; a label keeps its line breaks.
  - The `id` column is the identity: with no such column, the first column is, and the report says so. Importing into an existing board merges by it, so the same file twice changes nothing, and a changed row touches only that shape's line. A data column left empty in a row clears that key; data the file does not name stays. A row with no id or a repeated id is skipped and reported, and an unknown kind is drawn as a rectangle. A column the file does not have (kind, label, in, tags) leaves what the board has; a column it has, left empty in a row, clears it.
  - A `parent` column makes an org chart or tree: an arrow from each parent to its child, laid out top-down on a new board. A parent that is not a row is added as a shape, and so is a container named in `in`. On a merge, a changed parent replaces the old parent's plain arrow, and an empty one removes it, when that is the only plain arrow into the shape (with several, all stay).
  - *Export as CSV* and `export_board` format `csv` write `id,label,kind,in,tags` and the data keys, plus a `parent` column when the connectors are a plain tree (unlabelled `->` arrows, one into each shape, no loop). A data key named like a column Folio reads is written `data_<key>`, with `_2` when that name is taken. A value with spaces at either end is quoted, so it reads back the same. A connector the board already has from a row's parent (a labelled one too) is left as it is. A cell that starts with `=`, `+`, `-`, `@`, a tab or a return gets a `'` in front, so a spreadsheet does not run it as a formula; the import takes it off again. Other connectors, positions and member lines are not carried over, and the export warns.
- **Outline (mind map).** Pasting an indented Markdown list (two items at least, one under another) or a Mermaid `mindmap` on the canvas, or `import_diagram` with format `outline`, makes one rounded shape per item with an arrow from its parent; a new board is laid out with the `mindmap` engine. Ids come from the labels (`Book flights` → `Book_flights`; a Mermaid id before a wrapper such as `root((Mind map))` is kept), so a re-import updates the shapes and leaves kinds, containers and tags as the board has them. When an item has a new parent and the board has exactly one plain, unlabelled `->` arrow into it from another shape, that arrow goes; a root names no parent, so arrows into it stay. Mermaid's own syntax (`%%` comments, `:::` classes, icons, which are reported, and the wrappers) is read only in a `mindmap`; in a plain list, `f(x)`, `[ ] task` or `API :::x` stay labels.
  - `export_board` format `outline` writes the list back (`- ` items, two spaces per level): each shape under its first parent by a plain `->` arrow, roots in board order. Other connectors (dashed, two-headed, other ends), arrows outside that tree, connector labels and line breaks in labels are reported. The canvas Export menu has *Outline (.md)*.
- **SQL DDL (entity–relationship).** A `.sql` file, text that starts with `CREATE TABLE`, or format `sql` reads tables: each `CREATE TABLE` becomes a `table` shape with one member line per column, `name: type`, flagged `PK`, `FK` or `UK`. Inline and table-level `PRIMARY KEY`, `UNIQUE` and `REFERENCES`/`FOREIGN KEY` are read, and so is `ALTER TABLE … ADD [CONSTRAINT …] FOREIGN KEY`. Each foreign key is a connector from the table to the one it references, labelled `columns → referenced columns`. A referenced table that is not created is added empty and reported, and so are other constraints (`CHECK`, `EXCLUDE`), which are skipped.
  - *Export as SQL* and `export_board` format `sql` write a `CREATE TABLE` for each `table` shape from its member lines (`name: type PK`), with `UNIQUE` and `PRIMARY KEY`. A connector between two tables labelled `columns → referenced columns` becomes a `FOREIGN KEY` to those columns; with no referenced columns (or `→ key`), to the second table's primary key, when the counts match. A `UNIQUE` over several columns is reported on import, not drawn. Quoted names (`"my table"`, with spaces or dashes) are read, and member lines keep them quoted. A schema in front of a table name is dropped, and reported. `--` and block comments inside quotes are text. A member type that is not a plain SQL type (a name, words, a size) is written as `text`, with a warning, and comments stay on one line; any other connector between tables is written as a comment. Names that are not plain identifiers, or are SQL keywords, are quoted. Other shapes are left out, with a warning.
- **Accessibility lint.** `get_board_issues` and `folio check` (as warnings, which do not fail it) report `low-contrast-text` when a label is below 4.5:1 against what the canvas draws it on. For most shapes that is the shape's fill, including a frame's, package's or swimlane's header and a lifeline's head. Text shapes and the labels drawn below a shape (actor, server, phone, start and end states, fork) are measured against what is around them: the nearest container with a plain fill, else the board. A group's label is measured against its fill, and skipped when that fill cannot be measured. From 24px, or bold from 18.66px, at the size the canvas draws (a frame title is 12px bold), 3:1 is enough. `low-contrast-border` is reported when neither a shape's outline nor its fill reaches 3:1 against what is around it (for actors, start states and forks, the ink alone). `low-contrast-connector` is reported when a connector's colour is below 3:1 against the board. Shape opacity is blended in. Colours the board leaves to the theme are measured in both the light and the dark theme, and a finding in one theme only says which; an outline whose colours all come from the theme is the theme's own and is not checked. Only plain colours (`#rgb`, `#rrggbb`, `white`, `black`) are measured, and a broken style never stops the other checks. Meaning carried by colour alone is not checked yet.
- **Git and CI.**
  - `node bin/folio.mjs merge-driver --install`, run in a repository, registers a merge driver for `*.board.md` (in git config and `.gitattributes`). It merges per element, the way the sync engine does (`mergeBoards`), so concurrent edits to different shapes, connectors or notes merge with no conflict markers. When both sides change the same field, or both change the prose around the board, it falls back to git's line merge and git reports the conflict.
  - `node bin/folio.mjs check [folder] [--json]` exits 1 on board lint errors, on links to a missing document or to a shape or connector a board does not have, and on an exported SVG or PNG whose embedded board no longer matches the board it is named after. Warnings are printed but do not fail.
  - **Source paths.** A shape can name the code or files it stands for, as data: `orders: component "Orders" {src: services/orders}`. Several paths are separated by commas. A path is read from the top of the folder, or from the board's folder when it starts with `./` or `../`. `folio check` (as a warning) and the `check_board_consistency` MCP tool report a path that is gone (`missing-src`), one that changed after the board was last edited (`stale-src`), and one that leaves the folder (`src-outside`, not checked). In a git repository the times are commit times, with modification times for uncommitted changes, so a fresh clone still tells. Elsewhere they are modification times.
  - **`check_board_consistency`** (MCP) checks one board against its folder. It reports links that lead nowhere: from the board's prose, labels, member lines and data to a missing page, heading, sheet or another board's shape. It also reports links in other notes that name a shape this board does not have, and the source paths above.
- Renaming a shape id (`update` with `new_id`, `update_shape` in MCP) carries its connectors, the shapes inside it and the notes anchored to it. Its line keeps its place and comment.
- **Not in the format, on purpose.** No includes, macros, variables or loops: a board is data a reader can follow line by line.
## Charts

A chart is a fenced block named `chart`, the same in pages and slides (inside a box or as slide content). A sheet keeps
its own charts in its `<!-- sheet: {...} -->` comment instead (see sheet-md). Each line is
`key: value`; in a block, keys are case-insensitive (`xTitle` reads as `xtitle`) and unknown keys are ignored and kept.
In a sheet's JSON the keys are lowercase, exactly as listed here.

````markdown
```chart
type: combo
title: Revenue and margin
source: Budget.sheet.md
sheet: Costs
range: A1:E5
lines: Margin
secondary: true
labels: true
xtitle: Month
ytitle: Euro
y2title: Margin (%)
```
````

- `type`: `column` (default), `bar` (horizontal), `line`, `area`, `pie`, `donut`, `combo` (bars and lines in one chart), `scatter` (first series is x, second is y).
- Data: `source` (a sheet, written as in references), optional `sheet` and `range`; or `data:` followed by a Markdown table (always the last key). The first row names the series, the first column holds the categories; `by: rows` reads series from rows instead.
- `stacked: true` stacks bars (in a combo, the bar series): positive values pile up from zero, negative ones down from zero.
- `combo`: `lines:` names the series drawn as lines, comma-separated (default: the last series; names that match no series fall back to that default; a series whose name contains a comma cannot be named). `secondary: true` puts the line series on a second value axis on the right.
- `labels: true` writes each value on its bar or point; on a pie or donut the slice labels show values instead of percentages; on a scatter each point shows its category. A label is drawn only where it fits: beside a bar or point when there is room for it, inside a stacked segment only when the segment is large enough, and on a pie or donut only for slices above 4% of the total (as the percentages). In PowerPoint the labels are PowerPoint's own, placed by PowerPoint.
- Axis titles: `xtitle` (horizontal axis), `ytitle` (vertical axis), `y2title` (secondary axis of a combo). On a `bar` chart the horizontal axis holds the values, so `xtitle` names the values and `ytitle` the categories. Pies and donuts have no axes.
- Lossless: a block is drawn, never rewritten. The page chart bar (type, value labels) rewrites only the line of the key it changes, and adds a new key just before `data:`. Copy from a sheet writes the keys in the order above.
- Export to PowerPoint makes native charts: a donut is a doughnut chart, a combo is one chart with a bar group and a line group (the line group on a secondary axis when asked), and axis titles and value labels become PowerPoint's own. Blank cells stay gaps, and a pie or donut exports its first series, as Folio draws it. Importing a `.pptx` turns a doughnut chart into `type: donut`, and a scatter chart keeps its x values (first series column).
- Folio Sheets (the Univer grid) draws every key above in a sheet's charts (`src/sheets/ui/charts.js`, panel `src/sheets/ui/panels/chart.js`); `type: doughnut`, as earlier sheet files spelled it, reads as `donut`. Radar and funnel are Sheets-only types.
- Round-trip and drawing: `test/formats.test.mjs` (charts), `test/charts-ui.test.mjs`, `test/charts-pptx.test.mjs`.

## sheet-md

Each `## Heading` followed by a Markdown table is one sheet. Row 1 (the header row) is row 1, so `A1` is the first header cell.

```markdown
## Costs

| Item   | Q1   | Q2   | Total        |
| ------ | ---- | ---- | ------------ |
| Design | 1200 | 800  | =SUM(B2:C2)  |
| Total  | =SUM(B2:B2) | =SUM(C2:C2) | =SUM(D2:D2) |

<!-- sheet: {"cols":{"B":{"format":"currency"},"D":{"format":"currency","bold":true}}} -->
```

- A cell that starts with `=` is a formula, Excel syntax: `SUM`, `AVERAGE`, `IF`, `IFS`, `IFERROR`, `COUNTIF`, `SUMIF`, `VLOOKUP`, `HLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`, `ROUND`, `TEXTJOIN`, dates, finance and about 380 more. `$` locks a reference. Write a pipe inside a cell as `\|`.
- The optional `<!-- sheet: {...} -->` comment right after a table holds formatting: `cols` and `cells` with `format` (`number`, `integer`, `currency`, `usd`, `percent`, `date`, `text`), `bold`, `italic`, `align`, `width`; `view: "kanban"` and `kanbanBy` (column index) for the Kanban view; `charts`, a list of the sheet's own charts. Each is an object with `range` (required, cells of this same sheet, e.g. `"A1:G5"`) and the display keys of [Charts](#charts): `type`, `title`, `by`, `stacked`, `lines`, `secondary`, `labels`, `xtitle`, `ytitle`, `y2title` (booleans as JSON `true`; a key that is off is left out). A sheet chart has no `source`, `sheet` or `data`: it always reads its own range. *Copy for slides or pages* turns it into a ` ```chart ` block with `source` and `sheet` filled in.
- Values are not stored, only formulas. Through MCP, `get_sheet_values` returns the computed values.
- Text that would otherwise read as something else keeps one apostrophe in front, as in Excel and Google Sheets:
  `'42` is the text "42", `'TRUE` the text "TRUE", `'=A1` the text "=A1" (an apostrophe before plain text is just
  text: `'hello`). A line break inside a cell is `<br>`; a literal `<br>` is written `&lt;br>`; blanks at either end of
  a cell, which a Markdown table trims, are written as `&#32;` (or `&#9;` for a tab); `&lt;`, `&amp;` and `&#n;` are
  read as their characters, so an `&` that would start one is written `&amp;`.

#### sheet-md v2 (Folio Sheets)

The same file carries everything Folio Sheets edits; a file written by hand in the v1 style stays valid, and opening
it never rewrites it. Full reference: [docs/sheets/README.md](sheets/README.md).

- In the sheet comment, besides `cols`, `cells` and `rows`: `merges` (`["A5:C5"]`), `freeze` (`{"rows":1,"cols":0}`),
  `tab` (colour), `hidden`, `gridlines`, `zoom`, `validation` (`[{"range":"B2:B9","type":"list","formula1":"EU,US"}]`),
  `cf` (conditional formatting rules), `notes` (`{"F5":"Grand total"}`), `filter` (`{"range":"A1:F9"}`), `charts`
  (`[{"type":"column","range":"C1:D9","title":"…","at":{"x":420,"y":40,"w":480,"h":300}}]`), `slicers`, `buttons`,
  `protect` (`{"allow":["B2:B9"],"password":{…}}`), `encrypted` (AES-GCM boxes of encrypted ranges).
- Cell keys add `font`, `size`, `color`, `fill`, `underline`, `strike`, `valign`, `wrap`, `rotate`, `border`
  (`{"top":"thin #1f1f1f"}`), `numfmt` (any Excel pattern) and `data` (a rich data type: `{"type":"place","name":"Turin"}`).
- One `<!-- workbook: {…} -->` comment holds workbook settings: `names` (defined names), `scenarios`, `print`
  (page setup), `loads` (where query and pivot results were written), `scripts` (`{"hooks":true}`), `source` (the
  original .xlsx/.xlsm kept as an asset for export).
- Fenced blocks are part of the workbook: ```` ```fql Name ```` (queries and data models, [FQL](sheets/FQL.md)),
  ```` ```pivot Name ```` (`source:`, `rows:`, `columns:`, `values: sum(Total)`, `filter:`, `place:`),
  ```` ```script Name ```` ([Folio Script](sheets/SCRIPT.md)) and ```` ```python Name ````.
- A signed workbook ends with `<!-- signature: {…} -->`: RSA-SHA256 over the rest of the file, with the public key.
- Unknown keys and blocks are kept as written.

### Templates

A template is a page in `Templates/` (folders are categories). It can describe itself in a `template:` map at the top of its front matter (`description`, `category`, `icon`, `source`); that map is removed from pages made from it. When used, these variables are filled: `{{title}}` (the new page's name), `{{date}}`, `{{time}}`, `{{datetime}}`, `{{yesterday}}`, `{{tomorrow}}`, `{{weekday}}`, each with an optional moment.js format (`{{date:dddd D MMMM YYYY}}`), and `{{cursor}}` (where the caret goes). Other `{{…}}` text is left as written. The template's properties are merged into the page's.

## Projects

Not a document format: a project is an ordinary folder that holds `<folder>/.folio/project.json`, so a file manager shows it like any other folder. `{version: 1, name, instructions, created}` (`name` up to 120 characters, `instructions` up to 20000, `created` in ms); an unreadable file means a plain folder, wrong types fall back to defaults. Converting a folder writes the file; converting back removes only that file (and `.folio` when it is left empty). Notes never move. The tree marks project folders with a different icon. A conversation file may also hold `toolsOff` (names of tools switched off for that conversation only, up to 500; unknown names are dropped when read; branches copy it). A chat conversation may name a project (`project`: the folder's path, saved in `.folio/chat/<id>.json`); the project's name and instructions are added to that conversation's prompt. Round-trip: `test/projects.test.mjs` (convert, update, broken file, tree flag, convert back).

## Scheduled tasks

Not a document format: the chat's scheduled tasks live in `<folder>/.folio/tasks.json`, `{version: 1, tasks: [{id, title, prompt, every, last}]}` (`every` is `daily` or `weekly`, `last` the ms of its last start, `prompt` up to 4000 characters, at most 30 tasks). Wrong types fall back, an entry without a request is dropped, an unreadable file is an empty list. A task never starts by itself; it is due when it has not started today (daily) or in the last seven days (weekly), and its run is read-only. Round-trip: `test/chat-tasks.test.mjs`; in the app: `test/chat-tasks-ui.test.mjs`.

## Version history

Not a document format: versions live beside the documents in `<workspace>/.folio/history/` — `objects/ab/cdef….gz` (SHA-256 of the text, gzip) and `files/<sha1(path), 20 chars>.json` (`{path, origin?:{by,reason,t}, versions:[{id,t,size,words,delta,by,reason,name?,note?}]}`; `origin` is the oldest version's author and reason, kept when thinning drops that version, for the search window's Created by). Dot folders are ignored by the tree, search, tags and backlinks. Round-trip: `test/history.test.mjs` (snapshot, rename, retention, diff and revert) and the UI test (edit → version → name → restore).

### Template questions

In a template, `{{ask:Label}}` asks for a value when the template is used: `|people` writes the answer as `[[Name]]`, `|date` uses a date picker, `|long` a multi-line box. The same label is asked once. Round-trip: `test/formats.test.mjs` (template questions).

## Meeting notes

The meeting recorder writes a normal page in `Meetings/`, named `YYYY-MM-DD hh-mm Title.md`. Nothing in it needs Folio to read.

```markdown
---
type: meeting
title: "Weekly sync"
date: 2026-11-20T14:04:00.000Z
duration: 00:42:10
transcription: whisper-large-v3-turbo-int8
notes: qwen3-1.7b-q4km          # only when notes were written
worker_peak_mb: 2080            # measured on this computer during the recording
app_peak_mb: 2710
transcription_speed: 0.21       # seconds of work per second of audio
---

# Weekly sync

## Notes
### Summary
### Decisions
- Use Whisper for transcription (line 6)
### Action items
- [ ] Prepare the Windows build · owner: Marco · due: Friday 27 November (line 3)
### Open questions

## Transcript

**1** · 00:00:00 · Others: Good morning, let's start.
```

- Every transcript line has a number; every note cites the line it comes from. Folio keeps a point only when its quote is on that line, and keeps an owner or a date only when it is written on that line.
- `You` is the microphone, `Others` is the computer's sound. Microphone lines that repeat what Others said at the same moment (echo without headphones) are left out.
- Writing notes later never rewrites the person's edits: if the page changed, the notes are inserted above `## Transcript`.

## Reminders

A reminder is a date mention with `remind` in its brace group (see *Date with time, end, reminder* above). While Folio is open
it fires once at its time: a system notification (click it to open the page at that line) and a toast with **Open**.
Nothing can be sent while Folio is closed. At the next start, once the folder has been read, the reminders that came due
while it was closed (since the folder was last open, at most once each) are announced together: one system notification
(click it to open the first one) and a toast (**Open** for one, **Show** for several, which opens the sidebar section); they
stay listed as overdue. The moment up to which a folder's reminders were announced is kept in the settings file per folder
(`remindersSeen`); a folder opened for the first time announces nothing from the past.
The **Reminders** section of the sidebar lists every reminder of the folder, soonest first, with **Done** and **Dismiss**.
Done and Dismiss are kept in the app's settings file per folder, never in the page: the page keeps the reminder as written.
A reminder is known by its own text and its place among identical ones on the page, so editing the words around it keeps
its state, and changing its date, time or offset makes it a new reminder.

A front matter date (or date and time) gets a reminder from a sibling line named after it with `-remind`:

```yaml
due: 2026-12-05
due-remind: 1d
```

The value is `0` (at the date's time) or `N` (1 to 3 digits) followed by `m`, `h`, `d` or `w` (before it); a date without time reminds from
9:00 on its day, as in the page. The bell next to the date in the Properties panel writes the line right under the date
(None removes it); it is not listed as a property of its own, renaming or removing the date renames or removes it, and any
other value is an ordinary property. The sidebar lists it as “first heading · property”, opening the page at the front
matter. Other editors see an ordinary property.
