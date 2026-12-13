// Folio — AI Writer, the surface: the action menu, the panel under the text (progress, the preview with the change marked,
// Accept / Try again / Discard), the Explain popover, and the request's life (one at a time, Esc aborts). It knows nothing
// about editors or saving: an adapter (write-ai-rich.js, write-ai-code.js) finds and writes the text, and the app decides
// what saving means (`applied`). The pure part is write-ai.js; the model call is in main/chat/writer.js.
import { ACTIONS, TONES, LANGS, actionOf, normalizeRequest, resultOf, previewItems, cleanResult } from './write-ai.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * deps: { folio, tr, locale(), adapter(): adapter|null, context(): {path, title, workspace, uiLang}, refusal(actionId): Promise<null|'setup'|'off'|'locked'|'recording'>,
 *         toast(text, {kind, action}), openSetup(), menu(items, at), ask({title,label,action}): Promise<string|null>, applied(): Promise<void> }
 */
export function createWriterUI(d) {
  const { tr } = d;
  let seq = 0, cur = null, pop = null, epoch = 0; // epoch: raised when the page changes, so a request that is still starting knows to stop
  const label = (id) => tr(`writer.act-${id}`);
  const langName = (code) => { try { return new Intl.DisplayNames([d.locale()], { type: 'language' }).of(code) || code; } catch { return code; } };

  d.folio.writer.onEvent((ev) => {
    if (!cur || ev.id !== cur.id) { if (pop && ev.id === pop.id) onPop(ev); return; }
    if (ev.type === 'text') { cur.text += ev.text; paintStream(); }
    else if (ev.type === 'done') done(ev);
    else if (ev.type === 'error') fail(ev.message);
    else if (ev.type === 'stopped') { if (cur.state === 'working') close(); } // stopped from outside (the folder changed): the preview goes
  });

  /* ---------- the panel under the text ---------- */
  function panel() {
    const root = el('div', 'writer-panel'); root.setAttribute('role', 'group'); root.setAttribute('aria-label', tr('writer.title')); root.tabIndex = -1; root.contentEditable = 'false';
    const head = el('div', 'writer-head'); const title = el('span', 'writer-name'); const status = el('span', 'writer-status'); head.append(title, status);
    const body = el('div', 'writer-body');
    const foot = el('div', 'writer-foot');
    const accept = el('button', 'btn btn-primary writer-accept'); accept.type = 'button'; accept.append(tr('writer.accept'), el('kbd', null, 'Enter'));
    const retry = el('button', 'btn writer-retry', tr('writer.retry')); retry.type = 'button';
    const discard = el('button', 'btn btn-quiet writer-discard'); discard.type = 'button'; discard.append(tr('writer.discard'), el('kbd', null, 'Esc'));
    foot.append(accept, retry, discard);
    const live = el('div', 'visually-hidden'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    root.append(head, body, foot, live);
    accept.onclick = () => accepted(); retry.onclick = () => again(); discard.onclick = () => discarded();
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); discarded(); }
      else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'BUTTON' && cur?.state === 'ready') { e.preventDefault(); accepted(); }
    });
    return { root, title, status, body, accept, retry, discard, live };
  }
  const say = (s) => { if (cur) cur.ui.live.textContent = s; };
  const setState = (s) => { cur.state = s; cur.ui.root.dataset.state = s; const u = cur.ui; u.accept.hidden = s !== 'ready'; u.retry.hidden = s === 'working'; };

  let paintRaf = 0;
  function paintStream() { if (paintRaf) return; paintRaf = requestAnimationFrame(() => { paintRaf = 0; if (cur?.state === 'working') { cur.ui.body.textContent = cur.text; } }); }

  function drawPreview(before, after) {
    const body = cur.ui.body; body.textContent = '';
    const items = previewItems(before, after); const hunks = items.filter((i) => i.type === 'hunk');
    if (!hunks.length) { body.append(el('p', 'writer-none', tr('writer.no-change'))); return 0; }
    const line = (cls, sign, parts, text) => {
      const row = el('div', `writer-line ${cls}`); row.append(el('span', 's', sign)); const t = el('span', 't');
      if (parts) for (const p of parts) t.append(p.changed ? el('b', 'chg', p.text) : document.createTextNode(p.text)); else t.textContent = text;
      row.append(t); body.append(row);
    };
    items.forEach((it, i) => {
      const rows = (s) => s.replace(/\n$/, '').split('\n');
      if (it.type === 'same') { const ls = rows(it.text); const keep = i === 0 ? ls.slice(-2) : ls.slice(0, 2); if (ls.length > keep.length) body.append(el('div', 'writer-gap', '…')); for (const l of keep) line('same', '', null, l); return; }
      if (it.oldParts) { line('del', '−', it.oldParts); line('add', '+', it.newParts); return; }
      for (const l of it.old ? rows(it.old) : []) line('del', '−', null, l);
      for (const l of it.new ? rows(it.new) : []) line('add', '+', null, l);
    });
    return hunks.length;
  }

  /* ---------- starting, finishing, stopping ---------- */
  async function start(actionId, arg = {}) {
    if (cur || pop) { (cur?.ui.root || pop.root).focus(); return; } // one request at a time
    const a = actionOf(actionId); if (!a) return;
    const adapter = d.adapter(); if (!adapter) return d.toast(tr('writer.pages-only'));
    const path0 = d.context().path, epoch0 = epoch; // what this request is for: the page, the view's editor and the epoch must still be these after the wait
    const why = await d.refusal(actionId);
    if (epoch !== epoch0 || d.adapter() !== adapter || d.context().path !== path0) return; // another page or view meanwhile: this request is no longer wanted, and no text of the old page is captured
    if (why) return d.toast(tr(`writer.refuse-${why}`), why === 'setup' ? { action: [tr('writer.setup'), () => d.openSetup()] } : { kind: 'error' });
    if (cur || pop) return;
    const target = adapter.capture(actionId);
    if (!target) return d.toast(tr('writer.nothing'));
    if (target.tooLong) return d.toast(tr('writer.too-long', { n: 12000 }), { kind: 'error' });
    const ctx = d.context();
    let req;
    try { req = normalizeRequest({ action: actionId, text: target.text, before: target.before, after: target.after, title: ctx.title, uiLang: ctx.uiLang, ...arg }); }
    catch (e) { return d.toast(e.message, { kind: 'error' }); }
    if (!a.writes) return explain(adapter, req, ctx);
    cur = { req, adapter, ctx, ui: panel(), id: 0, text: '', state: 'working', insert: !!target.insert, result: null };
    cur.ui.title.textContent = labelFor(req);
    adapter.mount(cur.ui.root);
    run();
    cur.ui.root.focus({ preventScroll: true });
    cur.ui.root.scrollIntoView?.({ block: 'nearest' });
  }
  const labelFor = (req) => (req.action === 'tone' ? `${label('tone')}: ${tr(`writer.tone-${req.tone}`)}` : req.action === 'translate' ? `${label('translate')}: ${langName(req.lang)}` : label(req.action));

  async function run() {
    const c = cur; c.id = ++seq; c.text = ''; c.result = null;
    c.ui.body.textContent = ''; c.ui.status.textContent = tr('writer.working'); setState('working'); say(tr('writer.working'));
    try { await d.folio.writer.start({ id: c.id, path: c.ctx.path, workspace: c.ctx.workspace, request: c.req }); }
    catch (e) { if (cur === c) fail(e.message); }
  }
  function done(ev) {
    const c = cur; const out = cleanResult(ev.text, c.req.text);
    if (!out) return fail(tr('writer.empty'));
    c.result = resultOf(c.req, ev.text); c.cut = !!ev.cut;
    const n = drawPreview(c.result.before, c.result.after);
    if (c.cut) { c.ui.status.textContent = tr('writer.cut'); setState('cut'); c.ui.body.prepend(el('p', 'writer-note', tr('writer.cut'))); say(tr('writer.cut')); c.ui.retry.focus(); return; }
    if (!n) { c.ui.status.textContent = tr('writer.no-change'); setState('cut'); say(tr('writer.no-change')); c.ui.retry.focus(); return; }
    c.ui.status.textContent = tr('writer.changes', { n });
    setState('ready'); say(`${tr('writer.changes', { n })}. ${tr('writer.keys')}`); c.ui.accept.focus();
  }
  function fail(message) {
    if (!cur) return; cur.ui.body.textContent = ''; cur.ui.body.append(el('p', 'writer-error', message)); cur.ui.status.textContent = '';
    setState('error'); say(message); cur.ui.retry.focus();
  }
  function again() { if (cur && cur.state !== 'working') run(); }
  function close() {
    const c = cur; if (!c) return; cur = null;
    cancelAnimationFrame(paintRaf); paintRaf = 0; c.adapter.unmount(); c.adapter.focus();
  }
  function discarded() {
    const c = cur; if (!c) return;
    if (c.state === 'working') d.folio.writer.stop(c.id).catch(() => {});
    close();
  }
  async function accepted() {
    const c = cur; if (!c || c.state !== 'ready') return;
    const why = await d.refusal(c.req.action); // "Let AI edit notes" or the lock may have changed while the preview was open
    if (cur !== c) return;
    if (d.adapter() !== c.adapter || d.context().path !== c.ctx.path) { cur = null; cancelAnimationFrame(paintRaf); c.adapter.unmount(); return d.toast(tr('writer.stale'), { kind: 'error' }); } // the view or the page changed during the wait: the answer is not written into an editor that is not shown
    if (why && why !== 'recording') { close(); return d.toast(tr(`writer.refuse-${why}`), { kind: 'error' }); }
    if (!c.adapter.check()) { close(); return d.toast(tr('writer.stale'), { kind: 'error' }); }
    const ok = c.adapter.apply(c.result.write, { insert: c.insert });
    if (!ok) { close(); return d.toast(tr('writer.stale'), { kind: 'error' }); }
    cur = null; cancelAnimationFrame(paintRaf); c.adapter.unmount();
    try { await d.applied(c.result); } catch (e) { d.toast(e.message, { kind: 'error' }); }
    c.adapter.focus();
  }

  /* ---------- Explain: a popover, never a write ---------- */
  function explain(adapter, req, ctx) {
    closePop();
    const root = el('div', 'writer-pop'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', tr('writer.act-explain')); root.tabIndex = -1;
    const head = el('div', 'writer-head'); head.append(el('span', 'writer-name', tr('writer.act-explain')));
    const close = el('button', 'btn btn-quiet writer-discard'); close.type = 'button'; close.append(tr('writer.close'), el('kbd', null, 'Esc'));
    const body = el('div', 'writer-body writer-explain', tr('writer.working')); const live = el('div', 'visually-hidden'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    root.append(head, body, close, live); document.body.append(root);
    const rect = adapter.rect() || { left: 80, right: 400, top: 120, bottom: 140 };
    pop = { id: ++seq, root, body, live, adapter, text: '', rect, raf: 0 };
    place(pop);
    const p = pop; const stop = () => { d.folio.writer.stop(p.id).catch(() => {}); closePop(); adapter.focus(); };
    close.onclick = stop; root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); } });
    root.focus({ preventScroll: true });
    d.folio.writer.start({ id: p.id, path: ctx.path, workspace: ctx.workspace, request: req }).catch((e) => { if (pop === p) show(p, e.message, true); });
  }
  /** puts the popover next to the text and inside the window: below it when the answer fits there, else above it, else on the
   *  side with more room; its height is capped to that room and the body scrolls. Called again whenever the text grows. */
  function place(p) {
    const { root, rect: r } = p; const m = 8;
    root.style.left = `${Math.max(m, Math.min(r.left, innerWidth - root.offsetWidth - m))}px`;
    root.style.maxBlockSize = ''; const h = root.offsetHeight - p.body.clientHeight + p.body.scrollHeight; // the height the answer would have with no cap
    const below = innerHeight - (r.bottom + m) - m, above = r.top - m - m;
    const useBelow = h <= below || below >= above;
    const room = Math.max(96, Math.min(innerHeight - 2 * m, useBelow ? below : above));
    root.style.maxBlockSize = `${room}px`;
    const height = Math.min(h, room);
    root.style.top = `${Math.max(m, Math.min(useBelow ? r.bottom + m : r.top - m - height, innerHeight - m - height))}px`;
  }
  const show = (p, text, announce) => { p.body.textContent = text; if (announce) p.live.textContent = text; if (!p.raf) p.raf = requestAnimationFrame(() => { p.raf = 0; if (pop === p) place(p); }); };
  function onPop(ev) {
    if (ev.type === 'text') { pop.text += ev.text; show(pop, pop.text, false); }
    else if (ev.type === 'done') show(pop, ev.text.trim() || tr('writer.empty'), true);
    else if (ev.type === 'error') show(pop, ev.message, true);
    else if (ev.type === 'stopped') closePop();
  }
  addEventListener('resize', () => { if (pop) { pop.rect = pop.adapter.rect() || pop.rect; place(pop); } }); // the window changed size: the popover is placed again inside it
  function closePop() { if (pop) { cancelAnimationFrame(pop.raf); pop.root.remove(); pop = null; } }

  /* ---------- the menu ---------- */
  async function menu(at, only = null) {
    if (cur || pop) { (cur?.ui.root || pop.root).focus(); return; }
    const adapter = d.adapter(); if (!adapter) return d.toast(tr('writer.pages-only'));
    const why = await d.refusal('explain');
    if (why === 'setup') return d.toast(tr('writer.refuse-setup'), { action: [tr('writer.setup'), () => d.openSetup()] });
    const writeWhy = await d.refusal('rewrite');
    const pos = at || (adapter.rect() ? { x: adapter.rect().left, y: adapter.rect().bottom + 6 } : undefined);
    const items = [{ head: tr('writer.title') }];
    if (writeWhy) items.push({ head: tr(`writer.refuse-${writeWhy}`) });
    for (const a of ACTIONS) {
      if (only && !only.includes(a.id)) continue;
      const off = a.writes && !!writeWhy;
      if (a.arg === 'tone') items.push({ label: `${label('tone')}…`, disabled: off, run: () => d.menu([{ head: label('tone') }, ...TONES.map((t) => ({ label: tr(`writer.tone-${t}`), run: () => start('tone', { tone: t }) }))], pos) });
      else if (a.arg === 'lang') items.push({ label: `${label('translate')}…`, disabled: off, run: () => d.menu([{ head: tr('writer.translate-to') }, ...LANGS.map(([c]) => ({ label: langName(c), run: () => start('translate', { lang: c }) }))], pos) });
      else if (a.arg === 'instruction') items.push({ label: label('custom'), disabled: off, run: () => instruct() });
      else items.push({ label: label(a.id), disabled: off, run: () => start(a.id) });
    }
    d.menu(items, pos);
  }
  async function instruct() {
    const ins = await d.ask({ title: tr('writer.title'), label: tr('writer.instruction-label'), action: tr('writer.run') });
    if (ins) start('custom', { instruction: ins });
  }

  return {
    /** from the bubble, the palette or Mod+J: pick an action; with an id, run it at once (the / menu) */
    open(actionId = null, { at = null } = {}) { if (!actionId) return menu(at); if (actionId === 'custom') return instruct(); return start(actionId); },
    busy: () => !!cur,
    cancel() { epoch++; discarded(); closePop(); },
    /** the page changed under the preview (another tab, a reload): the preview goes, nothing is written */
    drop() { epoch++; if (cur) { if (cur.state === 'working') d.folio.writer.stop(cur.id).catch(() => {}); const c = cur; cur = null; c.adapter.unmount(); } if (pop) d.folio.writer.stop(pop.id).catch(() => {}); closePop(); },
  };
}
