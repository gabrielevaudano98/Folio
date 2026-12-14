// Folio painter test: the format painter copies fill and corners from one box to the next object you select, in the real app.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-painter-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47597 }));
const lines = "[...document.querySelectorAll('.cm-line')].map((l) => l.textContent).filter((t) => t.startsWith(':::') && /x=/.test(t))";
const key = (k, extra = '') => `document.querySelector('.sl-stage').dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',${extra}bubbles:true,cancelable:true}));1`;
const fire = "window.__fire=(t,x,y)=>{const tg=t=='mousemove'||t=='mouseup'?document:document.elementFromPoint(x,y);tg.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:t=='mouseup'?0:1,view:window}))};";
const P = `document.querySelector('[data-sl="paint"]')`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click()", wait: 900 },
  { js: "document.querySelector('.sl-thumb:last-child').click()", wait: 900 },
  { js: `${fire}const r=document.querySelector('.sl-frame .sl-obj[data-id=dot]').getBoundingClientRect();const c=[r.x+r.width/2,r.y+r.height/2];__fire('mousedown',...c);__fire('mouseup',...c);1`, wait: 500 },
  { js: `document.querySelectorAll('[data-sl="paint"]').length`, log: true, wait: 50 },
  { js: `${P}.click(); if (${P}.getAttribute('aria-pressed') !== 'true') ${P}.click(); 1`, wait: 400 }, // the synthetic press-release above makes the canvas swallow one click
  { js: `[${P}.getAttribute('aria-pressed'), document.querySelectorAll('.sl-obj.is-selected').length].join('|')`, log: true, wait: 100 },
  { js: `${fire}const r2=document.querySelector('.sl-frame .sl-obj[data-id=claim]').getBoundingClientRect();const c2=[r2.x+r2.width/2,r2.y+r2.height/2];__fire('mousedown',...c2);__fire('mouseup',...c2);1`, wait: 900 },
  { js: lines, log: true, wait: 100 },
  { js: `${P}.getAttribute('aria-pressed')`, log: true, wait: 100 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('exit', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\npainter');
  assert.equal(logs.length, 5, out.slice(-2000));
  const [count, armed, objs, after, errors] = logs;
  assert.deepEqual(errors, []);
  assert.equal(armed, 'true|1', JSON.stringify(logs).slice(0, 600)); console.log('  ✓ the button arms the painter when one object is selected');
  const claim = objs.find((l) => /#claim/.test(l)); const dot = objs.find((l) => /#dot/.test(l));
  assert.ok(/fill=#111/.test(claim) && !/radius=12/.test(claim), JSON.stringify(objs));
  assert.ok(/x=80 y=200 w=520 h=240/.test(claim), 'position and size stay its own'); assert.ok(/fill=#111/.test(dot), 'the source is unchanged');
  console.log('  ✓ selecting another object paints it with the first one\'s look (the fill; its corners are cleared); position and size stay its own');
  assert.equal(after, 'false'); console.log('  ✓ the painter disarms after one use');
});
