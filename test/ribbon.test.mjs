// The shared ribbon component, pure parts (docs/RIBBON-STUDY.md 3.7, 3.8, 6): layout steps, defaults, lazy markup, limits (R6).
import assert from 'node:assert/strict';
import { collapseSteps, RIBBON_DEFAULTS, SIZE_ORDER } from '../src/renderer/ribbon.js';
import { TABS, buildRibbon } from '../src/renderer/page-ribbon.js';
import { assignKeyTips, TAB_KEYS } from '../src/renderer/ribbon-keytips.js';

console.log('\nribbon (pure)');
// R11: one level at a time (medium, small, popup), by rank, rightmost first on ties; the first group never shrinks to a pop-up
const g = [{ rank: 9 }, { rank: 3 }, { rank: 2 }, { rank: 2 }, { rank: 1 }];
assert.deepEqual(collapseSteps(g).filter(([, s]) => s === 'medium').map(([i]) => i), [4, 3, 2, 1]);
assert.deepEqual(collapseSteps(g).map(([, s]) => s), ['medium', 'medium', 'medium', 'medium', 'small', 'small', 'small', 'small', 'popup', 'popup', 'popup', 'popup']);
assert.ok(collapseSteps(g).every(([i]) => i > 0));
console.log('  ✓ groups shrink one layout level at a time, lowest rank first, rightmost first on ties');
// R12: a group of one control never becomes a pop-up; `sizes` limits the layouts a group may take
const s = collapseSteps([{ rank: 5 }, { rank: 1, single: true }, { rank: 2, sizes: ['large', 'popup'] }]);
assert.deepEqual(s, [[1, 'medium'], [1, 'small'], [2, 'popup']]);
assert.deepEqual(SIZE_ORDER, ['large', 'medium', 'small', 'popup']);
console.log('  ✓ a single-control group never becomes a pop-up and a group keeps to its allowed sizes');
// the maintainer's open questions are one value each
assert.deepEqual(Object.keys(RIBBON_DEFAULTS).sort(), ['allowDuplicates', 'contextualAccent', 'doubleClickMode', 'keytipsMac', 'startTab']);
assert.equal(RIBBON_DEFAULTS.keytipsMac, false); assert.equal(RIBBON_DEFAULTS.startTab, 'home'); assert.equal(RIBBON_DEFAULTS.contextualAccent, 'tone');
console.log('  ✓ the study\'s proposed defaults are single constants');
// R6 (tabs only: Pages' Insert tab has 8 groups today, the Pages epic #482 brings it to 7)
assert.ok(TABS.filter((t) => !t.contextual).length <= 8);
console.log('  ✓ Pages keeps to 8 core tabs');
// R25: only the tab row and templates at build; no panel content, one tabpanel and one toolbar per tab
const html = buildRibbon({ icons: {}, keyLabel: (k) => k, styleOptions: '' });
assert.equal((html.match(/role="tabpanel"/g) || []).length, TABS.length);
assert.equal((html.match(/<template data-tpl=/g) || []).length, TABS.length);
assert.ok(/role="tabpanel"[^>]*hidden><\/div><template/.test(html), 'panels start empty');
assert.ok(/role="toolbar" aria-labelledby="rb-tab-home"/.test(html));
console.log('  ✓ panels are built from templates on first use, each a tabpanel with a labelled toolbar');

// #482: the Word-style tabs and the page commands that live on them (app commands are `cmd:<id>` of the palette registry)
assert.deepEqual(TABS.filter((t) => !t.contextual).map((t) => t.id), ['home', 'insert', 'layout', 'references', 'review', 'view']);
const cmds = new Set(TABS.flatMap((t) => t.groups.flatMap((gr) => (gr.items || []).flat(3).map((b) => b.cmd))));
for (const c of ['ins:toc', 'footnote', 'cmd:history', 'cmd:ask-ai', 'cmd:write-ai', 'cmd:page-info', 'cmd:lock-page', 'cmd:export-pdf', 'cmd:export-docx', 'cmd:mode-split', 'cmd:toggle-sidebar']) assert.ok(cmds.has(c), `${c} is on the Pages ribbon`);
console.log('  ✓ Pages has References and the page commands (history, AI, export, modes, lock) on its tabs');

// R20-R23: KeyTips are unique, explicit ones win, J/Y/Z never start a command tip, labels give the letters
{
  const m = assignKeyTips([{ id: 'a', label: 'Bold' }, { id: 'b', label: 'Bullets' }, { id: 'c', label: 'Format painter' }, { id: 'd', label: 'Zoom' }, { id: 'e', label: 'Justify' }, { id: 'f', label: 'X', keytip: 'b' }]);
  assert.equal(new Set(m.values()).size, 6, 'tips are unique');
  assert.equal(m.get('f'), 'B', 'an explicit tip wins and is upper-cased');
  assert.equal(m.get('a'), 'L', 'the first letter is taken, so the next consonant');
  assert.equal(m.get('c'), 'F'); assert.ok(![...m.values()].some((t) => 'JYZ'.includes(t[0])), 'J, Y and Z never start a tip');
  assert.equal(TAB_KEYS.home, 'H'); assert.equal(TAB_KEYS.insert, 'N');
  console.log('  ✓ KeyTips: unique, explicit first, Office letters for tabs, no J, Y or Z at the start');
}
