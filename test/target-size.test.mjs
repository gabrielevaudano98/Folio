// WCAG 2.2 AA 2.5.8 (#520): the small shell controls keep a 24 x 24 px target. The picture stays small; the status bar
// buttons get a minimum height and the fold arrows a larger invisible hit area.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../src/renderer/styles.css', import.meta.url), 'utf8');
const lines = css.split('\n');
const minH = (sel) => lines.some((l) => l.includes(sel) && /min-height:\s*24px/.test(l));
const grows = (sel) => lines.some((l) => l.includes(sel) && /inset:\s*-([4-9]|\d\d)px/.test(l)); // 16px box + 2 x 4px = 24px
console.log('\ntarget size');
for (const sel of ['.st-words', '.st-links', '.side-fold']) assert.ok(minH(sel), `${sel} has a 24px minimum height`);
for (const sel of ['.rich-callout-fold::before', '.rich-hfold::before', '.outline-fold::before']) assert.ok(grows(sel), `${sel} grows its hit area`);
assert.ok(/--statusbar-h:\s*(2[4-9]|[3-9]\d)px/.test(fs.readFileSync(new URL('../src/renderer/tokens.css', import.meta.url), 'utf8')), 'the status bar is at least 24px high');
assert.ok(lines.some((l) => l.startsWith('.st-zoom-btn {') && /height:\s*24px/.test(l)), 'the zoom buttons are 24px high');
console.log('  ✓ status bar buttons and fold arrows keep a 24px target');
