// Folio slides format bar test: the format bar of the slides editor shows only while an object is selected (#515), in the real app.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-fmtbar-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47597 }));
const lines = "[...document.querySelectorAll('.cm-line')].map((l) => l.textContent).filter((t) => t.startsWith(':::') && /x=/.test(t))";
const fire = "window.__fire=(t,x,y)=>{const tg=t=='mousemove'||t=='mouseup'?document:document.elementFromPoint(x,y);tg.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:t=='mouseup'?0:1,view:window}))};";
const bar = `(()=>{const f=document.querySelector('.sl-fmtbar');return getComputedStyle(f).display})()`;
const steps = [
  { size: [820, 600], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click()", wait: 900 },
  { js: "document.querySelector('.sl-thumb:last-child').click()", wait: 900 },
  { js: bar, log: true, wait: 100 },
  { js: "Math.round(100 * document.querySelector('.sl-stage').getBoundingClientRect().height / innerHeight)", log: true, wait: 100 },
  { js: `${fire}const r=document.querySelector('.sl-frame .sl-obj[data-id=dot]').getBoundingClientRect();const c=[r.x+r.width/2,r.y+r.height/2];__fire('mousedown',...c);__fire('mouseup',...c);1`, wait: 500 },
  { js: bar, log: true, wait: 100 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('exit', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nslides format bar');
  assert.equal(logs.length, 4, out.slice(-2000));
  const [idle, pct, shown, errors] = logs;
  assert.deepEqual(errors, []);
  assert.equal(idle, 'none'); console.log('  ✓ nothing selected: the format bar takes no space');
  assert.ok(pct >= 30, `slide area ${pct}% of the window`); console.log(`  ✓ slide area is ${pct}% of a 820x600 window`);
  assert.notEqual(shown, 'none'); console.log('  ✓ selecting an object brings the format bar back');
});
