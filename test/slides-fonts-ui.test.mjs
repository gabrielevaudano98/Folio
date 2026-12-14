// Slides: Export to PowerPoint embeds the deck's own fonts where their licence allows, and says what it left out (#445).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { ttf } from './fonts-fixture.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-fonts-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), out = path.join(tmp, 'out');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud); fs.mkdirSync(out); fs.mkdirSync(path.join(ws, 'assets'), { recursive: true });
fs.writeFileSync(path.join(ws, 'assets', 'Brand-Regular.ttf'), ttf({ family: 'Brand' }));
fs.writeFileSync(path.join(ws, 'assets', 'Brand-Bold.ttf'), ttf({ family: 'Brand', weight: 700 }));
fs.writeFileSync(path.join(ws, 'assets', 'Locked-Regular.ttf'), ttf({ family: 'Locked', fsType: 2 }));
fs.writeFileSync(path.join(ws, 'Fonts.slides.md'), '---\nmarp: true\ntheme: folio\nbody-font: Brand\nfonts: assets/Brand-Regular.ttf, assets/Brand-Bold.ttf, assets/Locked-Regular.ttf\n---\n\n## Branded\n\nText in the brand font\n');
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47674 }));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const steps = [
  { size: [1500, 950], wait: 1200 },
  { js: 'document.querySelector(\'[data-file="Fonts.slides.md"]\').click();1', wait: 2200 },
  { js: "window.__folioRun('export-pptx');1", wait: 6000 },
  { js: "window.__folioToasts||[]", log: true, wait: 100 },
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const log = await new Promise((resolve) => {
  const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_EXPORT_DIR: out, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let l = ''; child.stdout.on('data', (d) => (l += d)); child.stderr.on('data', (d) => (l += d));
  const timer = setTimeout(() => child.kill(), 90000); child.on('exit', () => { clearTimeout(timer); resolve(l); });
});
const js = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
console.log('\nslides fonts (export to PowerPoint)');
assert.deepEqual(js.at(-1), [], log.slice(-1500));
const z = await JSZip.loadAsync(fs.readFileSync(path.join(out, 'Fonts.pptx')));
const files = Object.keys(z.files).filter((f) => /^ppt\/fonts\/font\d+\.fntdata$/.test(f));
assert.equal(files.length, 2, 'the two fonts that may be embedded are in the package');
const pres = await z.file('ppt/presentation.xml').async('string');
assert.match(pres, /<p:embeddedFont><p:font typeface="Brand"\/><p:regular r:id="[^"]+"\/><p:bold r:id="[^"]+"\/><\/p:embeddedFont>/);
assert.ok(!/Locked/.test(pres), 'a restricted-licence font is not embedded');
const eot = await z.file(files[0]).async('uint8array'); assert.equal(new DataView(eot.buffer, eot.byteOffset).getUint32(8, true), 0x00020001, 'an Embedded OpenType file');
console.log('  ✓ the exported package embeds the deck’s fonts and leaves out the restricted one');
const toasts = js.at(-2).join(' | '); assert.match(toasts, /Brand/); assert.match(toasts, /Locked-Regular\.ttf: the font’s licence does not allow embedding/);
console.log('  ✓ the export says what it embedded and what it left out, and why');
