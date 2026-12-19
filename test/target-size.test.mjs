// WCAG 2.2 AA 2.5.8 (#520): the small shell controls keep a 24 x 24 px target. The picture stays small; the status bar
// buttons get a minimum height and the fold arrows a larger invisible hit area.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../src/renderer/styles.css', import.meta.url), 'utf8');
const rule = (sel) => css.split('\n').some((l) => l.includes(sel) && /min-height:\s*24px|inset:\s*-\d+px/.test(l));
console.log('\ntarget size');
for (const sel of ['.st-words', '.st-links', '.side-fold']) assert.ok(rule(sel), `${sel} has a 24px minimum height`);
for (const sel of ['.rich-callout-fold::before', '.rich-hfold::before', '.outline-fold::before']) assert.ok(rule(sel), `${sel} grows its hit area`);
assert.ok(/--statusbar-h:\s*(2[4-9]|[3-9]\d)px/.test(fs.readFileSync(new URL('../src/renderer/tokens.css', import.meta.url), 'utf8')), 'the status bar is at least 24px high');
console.log('  ✓ status bar buttons and fold arrows keep a 24px target');
