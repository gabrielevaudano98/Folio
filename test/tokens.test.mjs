// Design invariant 5: the interface never uses the --content-* colours; only rules that style page content may
// (each selector of a comma list on its own, so one content selector cannot carry interface ones).
import fs from 'node:fs'; import assert from 'node:assert/strict';
const css = fs.readFileSync(new URL('../src/renderer/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const CONTENT = /data-color|data-bg|callout-c-|cover-g\d|slash-swatch|\.(?:rich|md)-(?:tag|field|status)(?![\w-])|\.critic-|\.rich-chip\.is-date(?![\w-])|\.wikilink-date(?![\w-])/; // whole class names only // date chips are page content (overdue dates red, as in Notion)
const bad = [];
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (/var\(--content-/.test(m[2]) && !m[1].split(',').every((sel) => CONTENT.test(sel))) bad.push(m[1].trim().replace(/\s+/g, ' '));
}
assert.deepEqual(bad, [], 'interface rules use --content-* colours:\n' + bad.join('\n'));
console.log('\ntokens\n  ✓ --content-* colours appear only in rules that style page content');

// The ribbon must never fade while typing (the / menu or a field in the page used to hide it).
assert.ok(!/\.is-typing[^{},]*\.ribbon(?![\w-])/.test(css), 'the ribbon must stay visible while typing');
console.log('  ✓ the ribbon is not hidden while typing');

// Type sizes and large z-indexes come from tokens.css (text resizes with the system; layers have one scale).
// Exceptions: slide content (`.slide …`, the author's pixels) and local stacking inside a component (z-index 1 to 9).
const FILES = ['styles.css', 'home.css'];
const loose = [];
for (const f of FILES) {
  const src = fs.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((x) => x.trim()).filter((x) => !/^\.slide(?![\w-])/.test(x));
    if (sels.length && (/font-size:\s*[\d.]+px/.test(m[2]) || /z-index:\s*-?\d{2,}/.test(m[2]))) loose.push(f + ': ' + sels.join(', ').replace(/\s+/g, ' '));
  }
}
assert.deepEqual(loose, [], 'literal px font-size or z-index (use --text-* / --z-* tokens):\n' + loose.join('\n'));
console.log('  ✓ font sizes and z-indexes use the tokens');

// CodeMirror rules win by specificity, not by !important (a theme or CodeMirror update must stay easy).
const cmImportant = [];
for (const f of FILES) {
  const src = fs.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/\.cm-/.test(m[1]) && /!important/.test(m[2])) cmImportant.push(f + ': ' + m[1].trim().replace(/\s+/g, ' '));
  }
}
assert.deepEqual(cmImportant, [], '!important on CodeMirror selectors:\n' + cmImportant.join('\n'));
console.log('  ✓ CodeMirror styles do not use !important');
