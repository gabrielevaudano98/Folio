// Folio — projects in the tree (#504 phase 5) in the real window: the folder menu converts a folder to a project (own icon),
// the settings sheet edits name and instructions, and converting back removes only the project file. Notes never move.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nprojects in the tree (in the app)');
const w = workspace('project-ui', 47861);
fs.mkdirSync(`${w.ws}/Alpha`); fs.writeFileSync(`${w.ws}/Alpha/Plan.md`, '# Plan\n');
const menu = (dir) => `document.querySelector('[data-dir="${dir}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 120 }));`;
const pick = (re) => `[...document.querySelectorAll('#menu .menu-item')].find((e) => ${re}.test(e.textContent)).click(); true`;
const isProj = "!!document.querySelector('[data-dir=\"Alpha\"] .glyph.is-project')";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  log(isProj),
  step(`${menu('Alpha')} ${pick('/onvert to project|Converti in progetto/')}`, 800),
  log(isProj),
  step(`${menu('Alpha')} ${pick('/Project settings|Impostazioni del progetto/')}`, 500),
  step("document.querySelector('#proj-name').value='Alpha plan'; document.querySelector('#proj-instr').value='Use Italian.'; document.querySelector('.prompt-form').requestSubmit()", 600),
  log("folio.projectGet('Alpha')"),
  step(`${menu('Alpha')} ${pick('/onvert back|Riporta a cartella/')}`, 500),
  step("document.querySelector('#sheet-prompt [data-yes]').click()", 800),
  log(isProj),
  errors,
], {}, 90000);
const j = r.js;
fs.rmSync(w.tmp, { recursive: true, force: true });
assert.equal(j[0], false, 'a plain folder has the folder icon');
assert.equal(j[1], true, 'converted: the project icon');
assert.equal(j[2].name, 'Alpha plan'); assert.equal(j[2].instructions, 'Use Italian.');
assert.equal(j[3], false, 'converted back: the folder icon');
console.log('  ✓ convert, settings, convert back');
console.log('projects in the tree (in the app): all passed');
