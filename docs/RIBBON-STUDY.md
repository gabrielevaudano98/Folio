# Ribbon design study (#480, #481, #482, #483, #484)

Status: proposal of 18 December 2026, **awaiting maintainer approval on #480**. No ribbon code changes until the rules in
section 4 are approved. Sources: the code on `main` (grep), the Office and W3C documents linked below, and the issues.
"Existing" means a Folio function or control that runs today; **new** means the ribbon needs code that does not exist;
**not yet** means Folio cannot do it at all (the button is left out, never shown disabled forever).

## 1. Findings

### 1.1 How Office ribbons behave

- **Size of the surface.** At most seven core tabs, most programs four or fewer; at most seven groups per tab, three to
  five commands per group; no tab with only a few commands; Home is where people spend most time
  ([Windows UX guide, Ribbons](https://learn.microsoft.com/en-ie/Windows/Win32/uxguide/cmd-ribbons)).
- **Control sizes.** Commands are sized by frequency, not uniformly: 32 px icons for the most used labelled commands,
  first in their group and the last to shrink; group labels are one word, sentence case, no gerunds except
  "Editing"/"Proofing" (same guide).
- **Scaling.** Each group has up to three layouts plus a pop-up; the ribbon shows the largest valid combination that
  fits; a single-button group never becomes a pop-up (same guide). Large = big icon and up to two label lines, Medium =
  small icon and one line, Small = icon only, Collapsed = drop-down; by default groups shrink **right to left, one step
  at a time, cyclically**; a collapsed group opens showing its largest layout
  ([Ribbon layout and resizing](https://learn.microsoft.com/en-us/previous-versions/ff701790(v=vs.110))).
- **Contextual tabs.** Only for an object type with many commands (otherwise disable commands on a normal tab); shown at
  the end of the tab row with a distinct colour per tab set; auto-selected when an object is inserted or double-clicked;
  if the active contextual tab disappears, Home becomes active (UX guide, and
  [Displaying contextual tabs](https://learn.microsoft.com/en-us/windows/win32/windowsribbon/ribbon-contextualtabs)).
- **Galleries and live preview.** Use a gallery when choices are visual and apply in one click; in-ribbon only if
  frequent and at least three choices fit; **preview applied and reverted within 500 ms**; dismissing a drop-down
  gallery changes nothing (UX guide).
- **Split buttons, menus, dialog launchers.** Split button = most common variant directly, variants that need input in
  the menu, distinct tooltips for both halves; prefer plain buttons, toggles and galleries over menu buttons; a dialog
  launcher only opens a dialog holding the group's less frequent settings, never runs a command (UX guide).
- **Minimised state.** Show the full ribbon on first run; persist minimised/expanded across runs; **do not** persist the
  last tab: start on Home (UX guide).
- **KeyTips.** Every tab and command has one. Home = H, other tabs take their first letter (Insert = N by convention);
  unique within a tab, may repeat across tabs; frequent commands one letter, rare ones two; pop-up groups use Z + a
  letter; J, Y and Z are reserved for contextual tabs, unassigned items and pop-ups (UX guide).
- **Keyboard.** Alt shows KeyTips and focuses the active tab, Alt again cancels; letters drill down; Left/Right change
  tab; Tab/Shift+Tab move through commands; Ctrl+Left/Right jump between groups; Ctrl+F1 collapses/restores; Alt+Q
  opens Search ("Tell me"); Esc closes a menu, then hides KeyTips and returns focus to the document; F6 cycles regions
  ([Use the keyboard to work with the ribbon](https://support.microsoft.com/en-US/Accessibility/windows/use-the-keyboard-to-work-with-the-ribbon)).
- **macOS.** Office for Mac has KeyTips, **off by default**, started with Option (or Shift+Option) chosen in
  Preferences > Accessibility ([Office Watch, 2026](https://office-watch.com/2026/office-for-mac-keytips/)).
- **Simplified ribbon.** The web apps default to a one-line ribbon; what does not fit goes into a "More options" (…)
  menu, related commands hide behind a caret, Search finds the rest; an arrow switches to the classic ribbon
  ([Simplified ribbon in Word for the web](https://support.microsoft.com/en-us/word/using-the-simplified-ribbon-in-word-for-the-web)).
- **LibreOffice** offers the same idea as "Notebookbar" variants: Tabbed, Tabbed compact, Groupedbar compact,
  Contextual single (one line that changes with the selection)
  ([LibreOffice help](https://help.libreoffice.org/latest/sv/text/shared/01/notebook_bar.html)).

### 1.2 Accessibility patterns (W3C APG)

- **Toolbar:** one Tab stop; Left/Right move between controls (wrap optional), Home/End optional; roving tabindex;
  `aria-label` or `aria-labelledby`; disabled controls are normally skipped but may stay focusable for discoverability;
  menu buttons are fine inside; a control that needs Left/Right itself (a text field) goes last
  ([Toolbar pattern](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/)).
- **Tabs:** `tablist`/`tab`/`tabpanel`, `aria-selected`, `aria-controls`, roving tabindex
  ([Tabs pattern](https://w3.org/WAI/ARIA/apg/patterns/tabs/)).

### 1.3 Open-source options

| Option | Licence | What it is | Verdict |
|---|---|---|---|
| Fluent UI React (`@fluentui/react-toolbar`) | MIT | React toolbar; the package README calls it work in progress, not for production; no ribbon component in Fluent 2 ([npm](https://www.npmjs.com/package/@fluentui/react-toolbar)) | **Do not reuse.** React dependency in a vanilla renderer; take only the interaction ideas. |
| Univer `@univerjs/ui` | Apache-2.0, peer deps React and rxjs ([package.json](https://cdn.jsdelivr.net/npm/@univerjs/ui@0.20.1/package.json)) | Univer's own ribbon/menu service, already in our Sheets bundle | **Do not reuse for the ribbon.** Folio draws its own Sheets ribbon today; Univer's would bring a second visual language and React into the shell. Keep calling Univer commands. |
| ONLYOFFICE web-apps | AGPL-3.0 ([GitHub](https://github.com/ONLYOFFICE/web-apps)) | Full office toolbars | Licence-compatible but a large legacy codebase tied to its own framework; **reference only**. |
| LibreOffice Notebookbar | MPL-2.0 | VCL/GTK `.ui` layouts | Native toolkit, nothing to lift; **reference for variants only**. |
| Folio `page-ribbon.js` + `ribbon-tabs.js` | AGPL-3.0 (ours) | Data-driven ribbon already used by Pages and Sheets | **Evolve this.** |

Verdict: no dependency. We evolve our own component, which is about 330 + 42 lines today.

## 2. Folio today (code survey)

- **Two implementations.** `src/renderer/page-ribbon.js` is data-driven (`TABS` → groups → columns → buttons, each
  with a `data-cmd`), used by Pages (`rich.js`) and Sheets (`sheets/ui/surface.js` with `sheets/ui/ribbon.js`). It has
  compact/full modes, a contextual Table tab (`setTable`), combos (font, size, number format), a style gallery without
  live preview, and a **binary** collapse: groups fold whole into a flyout in `rank` order (default rank = right first;
  the first group never folds). `src/renderer/ribbon-tabs.js` is different: it puts a tab strip over the existing
  Slides/Board toolbars and hides controls by CSS selector; the controls are mostly text buttons that open menus.
- **Two icon styles.** Folio icons are 16 px, 1.5 stroke (`src/renderer/icons.js`); Sheets uses generated Lucide icons,
  24 px, 1.75 stroke (`src/sheets/ui/icons.js`, ISC). Slides/Board buttons are mostly text.
- **Commands.** The palette list is `COMMANDS` in `src/renderer/app.js` (`{ id, title, key, run }`). Pages ribbon runs
  rich.js commands, `ins:` insert ids and `app:` ids routed by `onCommand`; Sheets runs 119 `x:` ids from
  `sheets/ui/commands.js` (every id in the Sheets ribbon resolves); Slides and Board run listeners on `data-sl` /
  `data-b` controls and menu items built inline with `ctx.showMenu`. #229 (1.11) will move metadata into
  `src/shared/commands.js`.
- **No KeyTips, no ribbon search, no live preview, no medium/small layouts, no lazy panels** (all panels are built at
  open). Tab choice is remembered per surface in `ribbon-tabs.js`; Pages always opens on Home.
- **Tests:** `test/ribbon-tabs-ui.test.mjs`, `test/sheets-ui.test.mjs`, i18n label checks (`ribbonLabels()`).

## 3. Shared component spec (#480)

### 3.1 Files and ownership

- `src/renderer/ribbon.js` (new, from `page-ribbon.js`): render, layout/collapse, modes, contextual tabs, keyboard.
- `src/renderer/ribbon-keytips.js` (new): KeyTip assignment (pure) and overlay.
- `src/renderer/ribbon-search.js` (new): one `searchCommands(query, scope)` used by the ribbon search box **and** the
  palette's `>` mode, so ranking lives in one place.
- Ribbon **definitions** stay per editor and pure data: `page-ribbon.js` (Pages, keeps its name to limit churn),
  `sheets/ui/ribbon.js`, new `slides-ribbon.js`, new `board-ribbon.js`. `ribbon-tabs.js` is deleted when Slides and
  Board have migrated. Each new file gets a row in `docs/reference/source-map.md`.

### 3.2 Data model

```js
// a tab
{ id: 'home', label: 'Home', keytip: 'H', groups: [...], contextual?: { set: 'table', when: (sel) => bool } }
// a group
{ id: 'font', label: 'Font', rank: 3, launcher?: 'cmd-id', sizes?: ['large', 'medium', 'small'], items: [...] }
// an item (control); `cmd` is the only link to behaviour
{ type: 'button' | 'split' | 'menu' | 'toggle' | 'gallery' | 'combo' | 'colour' | 'separator',
  cmd: 'bold', label?: 'Bold', icon?: 'bold', key?: 'Mod+B', keytip?: '1', size: 'large' | 'medium' | 'small',
  priority?: 1..3, menu?: () => items, options?: [...], tip?: 'longer text' }
```

`label`, `key` and `icon` are optional on the item: the component asks a **command source** first (3.6), so they are
written once per id.

### 3.3 Control types

| Type | Sizes | Behaviour | ARIA |
|---|---|---|---|
| Button | L / M / S | Runs `cmd`. L = 20 px icon over a label of up to two lines; M = 16 px icon + one-line label; S = 16 px icon only, label in tooltip and `aria-label`. | `button` |
| Toggle | L / M / S | Like a button; shows state from `state(cmd).pressed`. | `button` + `aria-pressed` |
| Split button | L / M | Left part runs the default (or last used) variant; caret opens the variants. Two tooltips. | wrapper `group`; `button` + `button aria-haspopup="menu" aria-expanded` |
| Menu button | L / M / S | Opens a menu (reuses `ctx.showMenu` look). | `button aria-haspopup="menu"` |
| Gallery | in-ribbon (one row, at least 3 tiles) or drop-down (grid) | Tiles show the result; hover/focus = live preview (3.12); click/Enter applies; a "More" chevron opens the full grid. | `listbox` + `option aria-selected`; drop-down via `button aria-haspopup="listbox"` |
| Dialog launcher | 12 px corner button in the group label row | Opens the group's dialog/pane with its less frequent settings; never runs a command. | `button` labelled "{Group} options" |
| Combo (font, size, number format, zoom) | fixed width | Typing filters, Enter applies, Esc restores (current `wireCombos`). Always last in its row (APG). | `combobox` + `listbox` |
| Colour | M / S split | Left part applies the last colour; caret opens the swatch grid of the editor's palette + "Automatic". | split button; swatches are `option`s with names |
| Separator | — | Visual only, between item clusters inside a group. | `separator` |

### 3.4 Groups

- A group is a `role="group"` with `aria-label` = its label; the visible label sits under the group in `--text-xs`.
- `rank`: lower ranks shrink first (default: right to left). The first group of Home never collapses.
- `sizes` lists the layouts the group supports. Default for a group with large items: `large → medium → small → popup`.
  A group with one item never becomes a pop-up (it stays a large or medium button).
- `launcher` names a command that opens the related dialog or pane (e.g. Pages Font → none; Slides Font → Format pane).

### 3.5 Contextual tabs

```js
ribbon.registerContextual({ id: 'table', set: 'table', label: 'Table', keytip: 'JT', groups, when: (selection) => bool })
ribbon.setContext(selectionInfo)   // called by the editor on selection change (rAF-batched)
```

- Shown after the core tabs, grouped under a small set caption when a set has two tabs (e.g. Slides Table: Design and
  Layout). Not more than two contextual tabs per set.
- Auto-selected only when the object is **inserted** or **double-clicked**; a plain click shows the tab without
  switching. When the context ends while a contextual tab is active, the last core tab becomes active (Office returns
  to Home; Folio returns to where the person was, see open question 3).
- "Accent" in a grey-only system (AGENTS.md invariant 5): a set gets a **tone**, not a hue: `--rb-ctx-tone-1..3`, three
  grey steps defined in `tokens.css` (light and dark), used for the tab's top rule and a soft panel wash. Two sets
  visible at once take different tones.

### 3.6 Command source and the #229 manifest

```js
createRibbon(host, { tabs, source })
source = { label(id), key(id), icon(id), run(id, el, value), state(id) /* { disabled, pressed, value, hidden } */ }
```

- Today each editor passes a small adapter over what it has (rich.js `run`, `sheets/ui/commands.js`, Slides/Board
  handler maps). When #229 lands, a `manifestSource` reads `label`/`keys` from `COMMAND_MANIFEST` and `run` from the
  registry; ribbon definitions do not change, they only drop their now-redundant `label`/`key` fields.
- Until then, a test checks that an id present both in a ribbon and in `COMMANDS` has the same shortcut (catches drift
  such as the `replace` key mismatch #229 describes).

### 3.7 Layout, collapse and overflow

Measured once per tab per layout step and cached; recomputed on resize (ResizeObserver, one rAF).

```
steps = for each group sorted by rank (ties: rightmost first), its next smaller layout, round-robin:
        [g5:medium, g4:medium, g5:small, g4:small, g3:medium, ..., g5:popup, g4:popup, ...]
apply largest layouts; while panelWidth > available and steps left: apply next step
if still too wide (no permitted step left): trailing groups move into one "More" (…) overflow button at the end
```

- A pop-up group shows its **largest** layout in a flyout under its button (today's `.rb-flyout`), Esc closes it and
  returns focus to the group button.
- Growing back reverses the same order. No step may change the order of groups or items.

### 3.8 Display modes and remembered state

| Mode | What shows | How to enter |
|---|---|---|
| Classic (full) | Tab row + 3-row panel (height 92 px incl. labels) | caret at the panel's lower right, palette `ribbon-full` |
| Simplified (compact) | One 36 px row per tab, same groups as small/medium layouts, plus overflow (…) | same caret, palette `ribbon-compact` |
| Tabs only (folded) | Tab row only; clicking a tab opens the panel as an overlay that closes after a command or Esc | double-click a tab, Mod+F1 (Ctrl+F1 in Office), fold button |

- Pinned = classic or simplified, docked. The pin button in an overlay re-docks it.
- Remembered per editor kind in `localStorage` (`folio.ribbon.<editor>.mode`); not in the document (invariant 1).
- Simplified uses the **same definitions**: an item with `priority: 1` shows in the row, 2 shows if room, 3 goes to the
  group's caret menu. No separate compact list to keep in step (today's `COMPACT` arrays are retired).

### 3.9 KeyTips

- Windows/Linux: pressing and releasing **Alt alone** (no other key in between, not AltGr, not Ctrl+Alt) shows tab
  KeyTips and focuses the active tab. macOS: off by default; when enabled in Settings, Option alone (open question 1).
- Typing a tab's KeyTip selects it and shows the KeyTips of its controls; a control's KeyTip runs it (menus and
  galleries open and show their own KeyTips); a pop-up group's `Z…` KeyTip opens it.
- Backspace goes up one level; Esc goes up a level, then hides KeyTips and returns focus to the document; any click,
  window blur or tab switch hides them.
- Assignment (pure function, tested): explicit `keytip` wins; tabs use Office letters where they exist (H, N, G, P, S,
  M, A, R, W, K); contextual tabs J + letter; commands: first letter of the label, then the first letter of the second
  word, then a distinctive consonant, then two letters; Quick Access buttons 1–9; unique within a tab; J/Y/Z never start
  a command KeyTip.
- Badges: 16 px high, `--text-xs`, `--color-ink` on `--color-surface` with a 1 px `--color-rule-strong` border,
  positioned under the control's centre; no motion except a `--dur-micro` fade, off under reduced motion.

### 3.10 Keyboard model and ARIA

| Element | Role / attributes | Keys |
|---|---|---|
| Tab row | `tablist` with `aria-label` "{Editor} ribbon" | Left/Right (wrap), Home/End, Enter/Space selects, Down enters the panel |
| Tab | `tab`, `aria-selected`, `aria-controls`, roving tabindex | — |
| Panel | `tabpanel` + inner `toolbar` (`aria-labelledby` the tab) | one Tab stop; Left/Right move between controls across groups; Ctrl+Left/Right jump to the first control of the previous/next group; Home/End; Up returns to the tab |
| Disabled control | `aria-disabled="true"`, stays focusable | never runs; tooltip says why when known |
| Menus / galleries | `menu` / `listbox` | Down/Enter opens, arrows move, Enter applies, Esc closes to the opener |
| Search box | `combobox` + `listbox` | Alt+Q (Win/Linux) focuses it; Down/Up, Enter runs, Esc clears then returns to the document |

- F6 order inside an editor: document → ribbon (active tab) → status bar/panes. Esc from anywhere in the ribbon returns
  focus to the document caret/selection it came from.
- Every control has an accessible name; tooltips show label + shortcut (`keyLabel`) and, when different, the KeyTip.

### 3.11 Command search

- A search box at the right end of the tab row (collapses to an icon button under 900 px). Scope: the active editor's
  ribbon items (including contextual ones that apply now) **plus** `COMMANDS`.
- Each result shows the label, its path ("Home › Font"), its shortcut, and is disabled if `state(cmd).disabled`.
  Enter runs it; Mod+Enter (or the arrow) reveals it in the ribbon (selects the tab and focuses the control).
- The palette's `>` mode calls the same `searchCommands` with scope "all"; one ranking function, one fuzzy matcher.

### 3.12 Live preview

- Galleries may pass `preview(value)` / `endPreview()` in the source. Hover or keyboard focus for 150 ms starts a
  preview; leaving, Esc or closing ends it; click/Enter applies through `run` (one undo step).
- A preview is a **view-only** change (a CSS class or a transient render): it never touches the document text, the undo
  stack, dirty state or autosave (invariant 1). It must apply and revert within 500 ms, or the gallery has no preview.

### 3.13 Lazy render and performance budget

- At open only the tab row, the active panel and the trailing region are built; other panels are built on first
  select. KeyTips and search read the **data**, not the DOM, so they work for unbuilt panels.
- `state()` sync is rAF-batched and touches only the built, visible panel plus contextual-tab visibility.
- Budget (mid laptop, measured in the UI test with `performance.now()`): ribbon build at open ≤ 8 ms scripting; tab
  switch ≤ 16 ms including the first build of that panel; resize fit ≤ 4 ms per frame; selection sync ≤ 2 ms; no
  forced layout per item (widths read once per step). Sheets keeps its targets (open < 4 s, recalc < 1 s).

### 3.14 Visual identity (grey only, not a clone)

- Only `tokens.css` values; new tokens: `--rb-height-classic`, `--rb-height-compact`, `--rb-ctx-tone-1..3`,
  `--rb-gap-group`. Light and dark from the same tokens.
- What makes it Folio: **no boxes and no vertical rules between groups**, groups separated by space and a label in
  `--color-ink-3`, sentence case, no uppercase tracked labels; one icon family (Folio 16 px, 1.5 stroke; the Lucide
  set in Sheets is redrawn or replaced on the same grid); large buttons scale the same glyph to 20 px rather than a
  second drawing; the active tab is an ink underline (as today), contextual tabs a tone rule on top; hover = `--color-hover`,
  pressed = `--color-accent-soft`; motion only on panel switch (`--dur-micro` cross-fade) and flyouts
  (`--dur-short`), none under `prefers-reduced-motion` / `data-motion="reduce"`.
- A persistent **trailing region** at the right of the tab row, the same in every editor: Search, then the editor's
  primary outputs (Export split button; Present in Slides and Board). It replaces Office's File tab and Share button.

### 3.15 Strings

All labels, tips, group and tab names via i18next (`rib`, `slides`, `board`, Sheets `L`), Italian and English; the
i18n test walks every ribbon definition (generalising `ribbonLabels()`).

### 3.16 As built in step 1 (`src/renderer/ribbon.js`)

- API: `buildRibbon({ icons, keyLabel, tabs, compact, label, trailing, styleTiles, styleOptions })` returns the markup;
  `wireRibbon(el, { run, modeKey, defaultMode, onModeChange, onPanelBuilt, focusDocument, describe })` returns
  `{ mode, setMode, select, setContext, setTable, setState, fit, build, openOverlay, closeOverlay }`. Pages
  (`page-ribbon.js`) and Sheets (`sheets/ui/ribbon.js`) pass their own definitions; `createRibbon(host, ...)` of 3.6
  stays a later convenience over these two calls.
- Modes: `full`, `compact` and `tabs` (3.8), remembered under the editor's `modeKey`. Panels are `<template>`s built on
  first selection (`onPanelBuilt` lets the editor sync state); `ribbon:build` on the element builds all of them (tests).
- Layout: `collapseSteps` (pure) orders the steps; groups take `data-size` medium, small or pop-up, then the trailing
  groups go to the overflow button. A group may set `sizes`; a one-control group never becomes a pop-up.
- Keyboard: roving tabindex per panel (`role=toolbar`), Left/Right, Ctrl+Left/Right, Home/End, Up to the tab, Esc to
  `focusDocument`; Mod+F1 and double-click on a tab fold to tabs only. `aria-disabled` controls stay focusable and inert.
- KeyTips are built (`ribbon-keytips.js`, wired in `wireRibbon`): Alt alone, tab letters from `TAB_KEYS`, control tips from `assignKeyTips`.
- Open questions: `RIBBON_DEFAULTS` holds the proposed answers, one value each. Not yet built: command search, live
  preview, `registerContextual` (steps 2 and 3); `setContext` from #552 is the contextual-tab mechanism meanwhile.

## 4. Behaviour rules

Each rule is written to be checked by a test (U = unit test on data/pure functions, UI = Electron UI test).

- **R1** Every editor ribbon is built by `createRibbon`; `ribbon-tabs.js` and editor-specific ribbon DOM are gone. (U, grep)
- **R2** Every command reachable today from an editor's toolbar, menus, format bar or panes is reachable from its ribbon or the trailing region; a per-editor inventory list in the test fails if one is missing. (U)
- **R3** Every item has a non-empty accessible name; every tooltip shows the label and, if the command has a shortcut, the platform shortcut. (UI)
- **R4** Every label, tip, group and tab name has Italian and English strings. (U, i18n test)
- **R5** An id present both in a ribbon definition and in `COMMANDS` has the same shortcut in both. (U)
- **R6** At most 8 core tabs per editor (Office's 7, plus Sheets' Automate), at most 7 groups per tab; a group has at least 2 items unless it is a gallery or a single large command. (U)
- **R7** The tab row is a `tablist`; exactly one tab has `tabindex=0` and `aria-selected=true`; Left/Right/Home/End move it; Down enters the panel. (UI)
- **R8** A panel is one Tab stop; Left/Right move between controls across groups, Ctrl+Left/Right jump group, Esc returns focus to the document. (UI)
- **R9** Disabled controls have `aria-disabled="true"`, stay focusable and do nothing when activated. (UI)
- **R10** Toggles reflect the editor state within one frame of a selection or document change (`aria-pressed`). (UI)
- **R11** Shrinking the window applies layout steps in rank order, right to left on ties, one step at a time; widening reverses them; order of groups and items never changes. (UI at 1600/1200/900/700 px)
- **R12** A single-item group never becomes a pop-up; the first group of Home never collapses. (U/UI)
- **R13** A pop-up group opens a flyout with its largest layout; Esc closes it and focuses its button. (UI)
- **R14** When no permitted layout step is left (R12 groups keep their smallest allowed layout) and it still does not fit, trailing groups go into one overflow (…) button. (UI at 520 px)
- **R15** Classic, simplified and tabs-only modes use the same definitions; switching mode keeps the selected tab. (UI)
- **R16** The mode is remembered per editor kind across restarts; the document file is never written by any ribbon action that is not an editing command. (UI)
- **R17** A document opens on Home (unless the maintainer chooses otherwise, open question 3). (UI)
- **R18** Tabs-only mode: clicking a tab shows the panel as an overlay; running a command or Esc closes it; Mod+F1 and double-click on a tab toggle tabs-only. (UI)
- **R19** Contextual tabs appear only while `when(selection)` is true, after the core tabs, with a set tone; they become active only on insert or double-click; when they disappear while active, the previous core tab becomes active. (UI)
- **R20** Bare Alt (Win/Linux) shows tab KeyTips; Alt+key combinations, AltGr and Ctrl+Alt never do; macOS only when enabled. (UI)
- **R21** KeyTips are unique within a tab level, never start with J/Y/Z for commands, and every visible control has one. (U)
- **R22** Typing KeyTips selects tab → runs or opens the control; Backspace goes up, Esc goes up then exits to the document; click/blur hides KeyTips. (UI)
- **R23** Alt+Q (Win/Linux) focuses ribbon search; results include ribbon items of the active editor and `COMMANDS`, show path and shortcut, mark disabled ones; Enter runs; the palette `>` mode returns the same ranking for the same query. (U + UI)
- **R24** A gallery whose preview applies and reverts within 500 ms has live preview; a gallery that cannot meet that budget ships without preview. Where preview exists it starts after 150 ms of hover/focus, reverts on leave/Esc, never changes document text, undo stack or dirty flag; applying is one undo step. (UI)
- **R25** Only the active panel is in the DOM at open; another panel is built on first selection; KeyTips and search work for unbuilt panels. (UI)
- **R26** Performance: build ≤ 8 ms, tab switch ≤ 16 ms, fit ≤ 4 ms per frame (median of 5 runs in CI, with a 2× margin to avoid flaky failures). (UI)
- **R27** Colours, radii, fonts and motion come only from `tokens.css` (chroma 0); no emoji glyphs (the fold `⌃` text glyph is replaced by an icon); motion is off under reduced motion. (U lint on CSS + UI)
- **R28** Light and dark screenshots of each editor's ribbon (classic, simplified, one contextual tab) are attached to each editor PR. (manual, PR checklist)
- **R29** Split buttons: the main part runs the default (or last used) variant, the caret opens the variants; both parts have distinct names. (UI)
- **R30** Commands Folio cannot do are not shown; there is no permanently disabled placeholder. (U: every `cmd` resolves in its source)

## 5. Per editor

Notation for existing handles: `sl:x` = control `[data-sl="x"]` in `slides.js`; `sl-menu:x/Item` = item of that
control's menu; `sl-fmt:x` = format bar control (`data-at`, `data-tx`, `data-al`, `data-tx-span`); `b:x` = `[data-b="x"]`
in `board.js`; `b-menu`, `b-insp:x` (inspector field), `b-ctx` (canvas context menu); `cmd:x` = `COMMANDS` id in
`app.js`; Pages ids are rich.js commands, `ins:x` (inserts.js) and `app:x`; Sheets ids are `x:` in
`sheets/ui/commands.js`. Shortcuts are listed only where they exist today.

### 5.1 Slides (#481) — PowerPoint layout

Core tabs (KeyTip): Home H, Insert N, Design G, Transitions K, Animations A, Slide Show S, Review R, View W.
Trailing: Search, Export (split: `sl:export` menu: PPTX, PDF, PNG, GIF, MP4, WebM; plus `cmd:export-handouts`,
`cmd:export-notes`), Present (split: `sl:present`; menu `sl:present-menu`). Quick Access: Undo/Redo (`sl:undo`, `sl:redo`).

| Tab | Group | Commands → handle |
|---|---|---|
| Home | Clipboard | Paste / Cut / Copy: canvas keyboard handlers exist, ribbon buttons **new** wiring; Format painter `sl:paint` (toggle); Animation painter lives in Animations |
| Home | Slides | New slide (split: default layout / `sl:add` layout menu); Layout gallery (from `data-sl-layout` select; **new** gallery with live preview); Duplicate, Hide, Section (thumbnail menu items, existing) |
| Home | Font | Font, Size (`sl-fmt:font`, `sl-fmt:size`), Bold/Italic/Underline/Strike (`sl-fmt:bold`…), Highlight, Text colour (`sl-fmt:span-color`), Text effect gallery (`sl-fmt:fx`: outline, glow, shadow, gradient); Grow/Shrink font **new** (size ±1 step) |
| Home | Paragraph | Bullets, Numbering (`sl-fmt:bullet`, `ordered`), Align left/centre/right (`sl-fmt:al`), Vertical align (`sl-fmt:valign`), Style (`sl-fmt:style`), Link (`sl-fmt:link`), Shrink on overflow (`data-at-fit`) |
| Home | Drawing | Shapes gallery (`sl-menu:insert/Shape`), Arrange menu (`sl:arrange`: align, distribute, order, group, lock), Fill, Outline (`sl-fmt:fill`, `sl-fmt:line`); Quick styles gallery **new**; launcher → Format pane (`data-sl-format`) |
| Home | Editing | Find and replace (`sl-menu:review/Find and replace`), Selection pane (`data-sl-layers`) |
| Insert | Slides | New slide, Reuse slides (`sl-menu:review/Insert slides from another deck`), Synced copy, Building block (`sl:add` menu) |
| Insert | Tables | Table (`sl-menu:insert/Table`) |
| Insert | Images | Picture, Photo album, Photo album grid, Screenshot (`sl-menu:insert/…`) |
| Insert | Illustrations | Shape, Icon, SmartArt, 3D model, Chart from a sheet (`sl-menu:insert/…`) |
| Insert | Links and embeds | Zoom to a slide, Summary zoom, Action button, Link, Live value, Embed from another document (`sl-menu:insert/…`, `sl-fmt:link`) |
| Insert | Text | Text box `sl:box`, WordArt (`sl-fmt:fx`), Slide numbers (`data-sl-paginate`); Header and footer: **partial** (front matter only, picker **new**) |
| Insert | Symbols, Media | Equation, Code; Video or audio, Screen recording (`sl-menu:insert/…`) |
| Design | Themes | Theme gallery with live preview (from `data-sl-theme`; gallery **new**) |
| Design | Customise | Slide size (`data-sl-size`), Deck title (`data-sl-title`), Background (Format pane, existing), Master slide (master insert in `slides.js`, existing) |
| Design | Designer | Design ideas (`data-sl-design` toggle), Ideas (`data-sl-ideas` toggle) |
| Transitions | Transition | Gallery of the 27 `TRANSITIONS` (`slides-motion.js`), Effect options (direction variants), live preview = **new** (thumbnail plays the effect) |
| Transitions | Timing | Duration, Advance after N s, Apply to all (`slides-anim-pane.js`: `setDirective`, `applyAll`); Sound **not yet** |
| Animations | Animation | Effects gallery (`EFFECTS`: entrance, emphasis, exit, motion path), Effect options |
| Animations | Advanced | Animation pane (`data-sl-anim`), Trigger (click / with / after), Animation painter `sl:paint-anim` |
| Animations | Timing | Duration, Delay, Reorder earlier/later (pane functions, ribbon wiring **new**) |
| Slide Show | Start | From beginning, From this slide, Custom shows (`sl:present-menu`) |
| Slide Show | Set up | Presenter view, Rehearse timings (`sl:present-menu`), Hide slide (thumbnail menu); loop/kiosk exist per SLIDES-STUDY, handle to locate during the PR |
| Review | Proofing | Check accessibility (`sl-menu:review`), spelling **not yet** for slides |
| Review | Comments | Comments, Add comment (`sl-menu:review`) |
| Review | Compare | Compare deck (`sl-menu:review`), Version history (`cmd:history`) |
| View | Views | Normal, Sorter, Outline (`.sl-views` radios) |
| View | Show | Rulers, Grid, Format pane, Selection pane (`data-sl-rulers`, `data-sl-grid`, `data-sl-format`, `data-sl-layers`) |
| View | Zoom | Zoom in/out/fit: **new** in the ribbon (verify existing canvas zoom during the PR) |

Contextual tabs (set tone in brackets): **Shape Format** JD when a box/shape is selected (font, fill, line, effects,
arrange — the format bar `sl-fmtbar` moves here and disappears as a separate bar); **Picture Format** JP (Format pane
actions: replace, crop, crop to shape, corrections, remove background `slides-matting.js`, compress pictures `data-fa="compress"`); **Table** JT (`slides-tables.js`: rows/columns; merged cells and per-cell fill **not yet**); **Ink** JI
while the pen is active (`slides-ink.js`: pen, ink to shape; pen width fixed); **Chart** JC (open source sheet; style
gallery **new**).

### 5.2 Pages (#482) — Word layout

Core tabs: Home H, Insert N, Layout P, References S, Review R, View W. Trailing: Search, Export (split: `cmd:export`
dialog; menu `cmd:export-pdf`, `cmd:export-docx`, `cmd:export-html`, `cmd:export-md`). Quick Access: Undo/Redo.
Existing items keep their shortcuts from `page-ribbon.js`.

| Tab | Group | Commands → handle |
|---|---|---|
| Home | Clipboard | Paste (split; menu: Paste as plain text `cmd:paste-plain`), Cut, Copy (**new** buttons over native editing commands), Format painter `painter` (Mod+Alt+C) |
| Home | Font | `bold` Mod+B, `italic` Mod+I, `underline` Mod+U, `strike` Mod+Shift+S, `code` Mod+E, `superscript`, `subscript`, `highlight` Mod+Shift+H, `colour`, `clear` (existing) |
| Home | Paragraph | `bullet`, `ordered`, `task` Mod+L, `outdent`, `indent`, `alignLeft/Center/Right/Justify`, `quote` (existing) |
| Home | Styles | Style gallery (`STYLE_TILES`: Normal, H1–H3, Quote) with live preview **new**; Turn into menu (the bubble's `TURN` list, existing) |
| Home | Editing | `find` Mod+F, `replace` Mod+H, `selectAll` Mod+A |
| Insert | Pages | `ins:page`, `ins:page-break` Mod+Alt+Enter, `ins:breadcrumb`, `addProperty` |
| Insert | Tables | `tableGrid` (grid menu), `ins:database-table`, `ins:database-board` |
| Insert | Media | `ins:image`, `ins:video`, `ins:audio`, `ins:pdf`, `ins:file`, `ins:bookmark`, `ins:web-embed` |
| Insert | Blocks | `ins:callout`, `ins:toggle`, `ins:code`, `ins:divider`, `ins:mermaid`, `ins:chart`, `ins:synced`, `slash` (All blocks, `/`) |
| Insert | Links | `ins:link` Mod+Shift+K, `link` Mod+K, `ins:embed`, `ins:value`; Mentions: date `ins:today`/`ins:tomorrow`, `ins:status`, `emoji`; person mentions **not yet** |
| Insert | Symbols | `blockMath`, `inlineMath` Mod+Shift+M, `hiddenComment` |
| Insert | Templates | `app:template` Mod+Alt+T, `app:template-button`, `app:daily-note` Mod+Alt+D |
| Layout | Page | Width narrow/normal/wide (`width:*`), Appearance (font, small text, full width, cover: `openPageAppearance` in `app.js`; ribbon id **new** `app:appearance`), Page properties (`cmd:page-info`), Lock page (`cmd:lock-page`) |
| Layout | Columns | `ins:columns-2..5` |
| Layout | Breaks | `ins:page-break` |
| References | Contents | `ins:toc`, `ins:toggle-h2`, Outline `app:outline` Mod+Shift+O |
| References | Notes | `footnote` Mod+Alt+F, `hiddenComment`; citations and bibliography **not yet** |
| Review | Proofing | `app:spellcheck` (toggle), `counts` Mod+Shift+C, link health (`app:link-health`) |
| Review | Comments | `comment` Mod+Alt+M, `reviewPane` (toggle), `resolveAll` |
| Review | Tracking | `suggest` (Suggesting toggle, critic markup), `acceptChange`, `rejectChange`, Accept all / Reject all (`cmd:accept-all`, `cmd:reject-all`) |
| Review | AI | Ask AI (`cmd:ask-ai`), AI Writer `cmd:write-ai` Mod+J |
| Review | History | Version history (`cmd:history`), Name version (`cmd:name-version`) |
| View | Modes | Edit / Split / Preview (`cmd:mode-edit`, `mode-split`, `mode-preview`) |
| View | Focus | `app:focus` Mod+Shift+Enter, `typewriter` |
| View | Show | `app:outline`, `foldAll`, `unfoldAll`, sidebar (`cmd:toggle-sidebar`) |
| View | Zoom | `zoomOut` Mod+-, `zoomReset` Mod+0, `zoomIn` Mod+= |

Contextual: **Table** JT (today's tab, unchanged content: rows/columns, delete, move, column alignment, sort, open as
sheet); **Picture** JP when an image node is selected (alt text, width, alignment, replace, open file: **new**, the image
node view has no commands today); **Code** JC in a code block (language: the existing `.rich-code-lang` select; copy:
existing node tool; wrap: existing toggle; the ribbon wiring is **new**).

### 5.3 Sheets (#483) — Excel layout

Sheets already has most of Excel's command surface on the shared component (every `x:` id resolves). Work is migration
and contextual tabs, not new commands. Core tabs: Home H, Insert N, Page Layout P, Formulas M, Data A, Review R,
View W, Automate X (Folio letter). Trailing: Search, Export (split: `x:exportXlsx`; menu `x:exportCsv`, `x:pdf`).

| Tab | Group | Commands (all existing unless marked) |
|---|---|---|
| Home | Clipboard | `x:paste` (split) Mod+V, `x:cut`, `x:copy`, `x:painter` |
| Home | Font | `x:font`, `x:size`, `x:grow`, `x:shrink`, `x:bold`…`x:strike`, borders, fill, font colour |
| Home | Alignment | `x:vtop/vmiddle/vbottom`, `x:rotate`, `x:left/center/right`, indent, `x:wrap`, merge |
| Home | Number | `x:numfmt` combo (12 formats + More), `x:currency`, `x:percent`, `x:comma`, `x:decMore/decLess`; launcher → number format panel |
| Home | Styles | `x:cf`, `x:asTable`, `x:cellStyles` (galleries with live preview **new**) |
| Home | Cells, Editing | `x:insertMenu`, `x:deleteMenu`, `x:formatMenu`; `x:autosum` Alt+=, `x:fillMenu`, `x:clear`, `x:sortFilter`; Find and select **verify** |
| Insert | Tables, Charts, Illustrations | `x:pivot`, `x:asTable`; `x:chart:column/bar/line/pie/area/scatter`, `x:chart:more`; `x:image`; shapes, icons, sparklines, text box **not yet** |
| Insert | Filters, Controls, Links | `x:slicer`, `x:timeline`; `x:checkbox`, `x:dropdown`, `x:button`, `x:form`, `x:entity`; `x:link` Mod+K, `x:note` Shift+F2 |
| Page Layout | Page setup, Scale, Options, Output | `x:margins`, `x:orientation`, `x:paper`, `x:printArea`, `x:fit`, `x:printGrid`, `x:printHeadings`, `x:pageSetup`, `x:pdf`, `x:print` Mod+P; themes and page breaks **not yet** |
| Formulas | Library | `x:insertFn` Shift+F3, `x:autosum`, `x:fn:*` menus (LAMBDA and LET are in `x:fn:logical`, from `functions.js`) |
| Formulas | Names, Auditing, Calculation | `x:names`, `x:defineName`, `x:useName`; `x:precedents`, `x:dependents`, `x:showFormulas` Mod+\`, `x:errors`; `x:calcNow` F9, `x:calcMode`; watch window, evaluate formula **not yet** |
| Data | Get, Sort and filter, Tools, Forecast | `x:importFile`, `x:getData`, `x:queries`, `x:refreshAll`, `x:connections`, `x:model`; `x:sortAz/Za`, `x:sortCustom`, `x:filter` Mod+Shift+L; `x:textToCols`, `x:dedupe`, `x:validation`; `x:whatif`, `x:simulate`, `x:python`; group/outline, subtotal **not yet** |
| Review | Notes, Protect, Changes | `x:note`, `x:notesShow`; `x:protectSheet`, `x:protectRange`, `x:encrypt`, `x:sign`, `x:verify`; `x:history`, `x:compare`, `x:audit`; spelling, accessibility **not yet** |
| View | Show, Zoom, Window | `x:gridlines`, `x:formulaBar`; `x:zoomOut`, `x:zoom100`, `x:zoomIn`, `x:zoomSel`; `x:freeze` (menu); split, custom views **not yet** |
| Automate | Scripts, Functions, Extensions | `x:scripts`, `x:runMacro` Alt+F8, `x:newScript`, `x:udf`, `x:extensions` (#264); templates/presets (#246) join as a gallery here when that lands |

Note: `x:python` sits in Data › Analysis and in Automate; R6/R12 allow one duplicate only if both are intended — open
question 5. Contextual: **Chart** JC when a chart float is selected (type, data range, style gallery, move/size; from
`charts.js` and `x:chart:more` panel; style gallery **new**); **Table** JT inside a formatted table (styles gallery,
header/total row, filter button, convert to range: **new** wiring over Univer table commands, verify availability);
**Picture** JP when an image float is selected (`floats.js`: replace, size, alt text, order: **new**). The Sheets icon
set is redrawn to Folio's 16 px grid (or kept with a 1.5 stroke on 16 px) in the same PR.

### 5.4 Board (#484) — Visio layout

Core tabs: Home H, Insert N, Layout G (Visio's Design), Draw D, Data A, Review R, View W. Present and Export go to the
trailing region (Present `b:present` toggle; Export split with `b:export` menu: PNG, SVG, PPTX, Copy PNG, Copy
Mermaid, Canvas, Visio `.vsdx`, Excalidraw). Quick Access: Undo/Redo (`b:undo` Mod+Z, `b:redo` Mod+Shift+Z).

| Tab | Group | Commands → handle |
|---|---|---|
| Home | Clipboard | Paste, Copy Mod+C, Duplicate Mod+D (`b-ctx`), Cut **new** |
| Home | Text | Bold, Italic, Underline, Align left/centre/right (`b-insp`); font family and size **not yet** |
| Home | Shape | Fill, Line, Solid/Dashed/Dotted, line width 1–3 pt (`b-insp`); shape style gallery over board themes **new** |
| Home | Connector | Straight / Curved / Right angles, Start and end markers, Reverse, Clear waypoints (`b-insp`) |
| Home | Arrange | Bring to front, Send to back, Lock/Unlock Mod+Shift+L, Pin (`b-menu:arrange`, `b-ctx`) |
| Home | Editing | Select all, Edit label Enter, Delete (`b-ctx`), Find shape (sidebar search, existing) |
| Insert | Shapes | Stencil gallery from `LIBRARY`: General, Flowchart, UML, BPMN, Entity relation, Architecture, Containers, with search; Custom shape `b:custom-shape`; cloud vendor stencils (AWS/Azure/GCP) **not yet** |
| Insert | Media | Image `b:image`; Icons (`board-icons.js`, exposure to verify) |
| Insert | From text | Import Mermaid, D2, Graphviz, CSV, SQL, Terraform state, draw.io, BPMN, Visio, Excalidraw: parsers exist (`FORMAT_READERS`, `importDiagram`) but only by drag and drop; an Import menu is **new** wiring. PlantUML is separate: `plantumlToMermaid` (`board-plantuml.js`) runs only when a board is created from Mermaid/PlantUML (`board-mermaid.js`); the Import menu must call the converter, show its report and merge through the Mermaid path (supported subset only; activity, mind map and Gantt stay unsupported). Any import must preserve sequence fragments or list each dropped one in the import report (today `mergeOpsFromMermaid` skips the sequence op when the board already has messages) |
| Insert | Notes | Add note (`b-insp`) |
| Layout | Auto-layout | Left to right, Top to bottom, Right to left, Bottom to top, ELK, Tree, Org, Radial, Mind map, Circle, Grid, New shapes only, Route connectors (`b:layout` menu, with preview) |
| Layout | Align | Align left/centre/right/top/middle/bottom, Distribute horizontally/vertically (`b-menu:arrange`) |
| Layout | Structure | Guides, Layers, Separate layout, Layout contents (`b-menu:arrange`, `b-ctx`) |
| Draw | Ink | Pen, Highlighter, Eraser (`b:pen`, `b:highlighter`, `b:eraser`), Ink to shape (`b:autoshape`) |
| Data | Fields | Data, Tags, Status, Votes (`b-insp`) |
| Data | Show | Legend `b:legend`, Ranking `b:ranking` (toggles) |
| Data | Check | Lint and Redacted export: logic exists (`board-lint.js`, `board-redact.js`) but only through MCP; ribbon UI **new**; linking shapes to sheet data **not yet** |
| Review | Notes | Add note, Resolve note (`b-insp`) |
| Review | Changes | Changes since version (`cmd:board-changes-version`), since last commit (`cmd:board-changes-commit`), Version history (`cmd:history`; replay is in the history view) |
| View | Zoom | Zoom out, Fit, Zoom in (`b:zoom-out`, `b:fit`, `b:zoom-in`) |
| View | Show | Minimap, Rulers, Sketch look (`b:minimap`, `b:rulers`, `b:sketch`); snap grid **verify** |
| View | Pages and views | Views, View all, Add/Rename/Delete page (`b-menu:arrange`) |

Contextual: **Shape Format** JF when shapes are selected (type, fill, line, text, position and size: the inspector's
fields; the inspector stays as the detailed pane, the launcher opens it); **Connector** JC when a connector is selected
(route style, markers, reverse, label, waypoints); **Text** JX while editing a label (bold, italic, underline, align).

## 6. Implementation plan (PR-sized)

1. **Component core** (#480): `ribbon.js` from `page-ribbon.js` with the data model, command source, L/M/S layouts,
   step collapse + overflow, modes, lazy panels, tokens, icon for the fold glyph. Pages and Sheets switch to it with no
   visible change beyond layouts. Tests: R1, R3–R16, R25–R27 on Pages. (~1 PR, medium)
2. **Keyboard, KeyTips, search** (#480): `ribbon-keytips.js`, `ribbon-search.js`, palette `>` mode on the shared
   search. Tests R7–R9, R20–R23. (~1 PR)
3. **Contextual tabs + live preview** (#480): `registerContextual`, tones, gallery preview contract; Pages Table tab
   moves onto it; style gallery preview. Tests R19, R24, R29. Docs: `docs/reference/` page for the component. Closes #480.
4. **Pages** (#482): full definitions of 5.2, Picture and Code contextual tabs, Export split. Closes #482.
5. **Sheets** (#483): migrate definitions, contextual Chart/Table/Picture, icon redraw, perf check on the big workbook
   fixture. Closes #483.
6. **Slides** (#481): `slides-ribbon.js`, format bar folded into Shape Format, galleries (layouts, themes, transitions,
   effects), remove `ribbon-tabs.js` usage. Closes #481.
7. **Board** (#484): `board-ribbon.js`, Import menu, Lint/Redact UI, contextual tabs; delete `ribbon-tabs.js` and its
   test (replaced). Closes #484.

Each editor PR: inventory test (R2), i18n, light/dark screenshots, `docs/reference/source-map.md` rows, MEMORY.md line
if a rule changed. When #229 lands (1.11), a follow-up swaps adapters for `manifestSource` and removes duplicated
labels/keys from definitions; nothing in this plan blocks on it.

### Test plan

- **Import** (Board PR): merging a PlantUML/Mermaid sequence into a board that already has messages keeps the fragments or reports each dropped one.
- **Unit** (`node`): KeyTip assignment uniqueness and reserved letters; collapse step order for synthetic widths; every
  `cmd` resolves in its source; i18n coverage; shortcut agreement with `COMMANDS`; search ranking equality with the
  palette; inventory per editor.
- **UI** (Electron harness): one file `test/ribbon-ui.test.mjs` for the component on a page (tabs, keyboard, modes,
  collapse at fixed widths, KeyTips, search, contextual Table, preview not dirtying the file for galleries that have preview, timings) and one short
  step block per editor in its existing UI test (contextual tab appears on selection, a few commands run).
- **Manual**: Windows Alt behaviour with the hidden title bar; macOS Option KeyTips; screen reader smoke test (NVDA,
  VoiceOver) on one editor.

### Risks

- **Alt on Windows/Linux.** The window uses `titleBarStyle: 'hidden'`; a bare Alt may still reach the native menu or
  the system menu. Needs a check on real Windows hardware before PR 2 merges.
- **AltGr on Italian keyboards** sends Ctrl+Alt on Windows; R20 must hold or people typing `@`, `#`, `[` see KeyTips.
- **Live preview in Slides/Sheets** may not revert in 500 ms on heavy decks or big ranges; then the gallery ships
  without preview (R24 allows it).
- **Lazy panels vs tests** that query hidden controls: existing UI tests (`ribbon-tabs-ui`, `sheets-ui`) must select the
  tab first.
- **Scope creep.** Commands marked **not yet** are out of scope for the ribbon epics; each gets its own issue only if
  the maintainer wants it.
- **Command drift until #229.** Mitigated by R5 and adapters.

## 7. Open questions for the maintainer

1. KeyTips on macOS: off by default with an opt-in setting using Option, as Office for Mac does — OK?
2. Simplified (one-row) ribbon as the default for all four editors, as Pages today, or classic by default?
3. On opening a document: always start on Home (Office rule), or reopen the last tab used in that editor kind
   (Slides/Board today)?
4. Contextual tab "accent": grey tones only (proposed, invariant 5), or allow one hue just for contextual tabs?
5. Duplicates across tabs (e.g. Python in Data and Automate, Footnote in Insert and References): allow when Office
   does the same, or one place per command?
6. Commands marked **not yet** (e.g. slide transition sounds, Sheets sparklines, person mentions): leave out of these
   epics, or open issues for them now?
