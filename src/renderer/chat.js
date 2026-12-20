// Folio — chat mode surface: the conversation, approval cards, the composer and the Settings → AI group.
// Loaded on first use. All thinking happens in the main process (src/main/chat); this file only draws and sends.
import { createDictation } from './chat-dictation.js';
import { t as tr } from './i18n.js';
import { icons } from './icons.js';
import { splitHunks } from './ai-hunks.js';
import { chatReady } from './chat-route.js';
import { groupOf } from './chat-groups.js';
import { createArtifactPanel } from './chat-panel.js';

import { esc } from '../shared/escape.js';
const STEP = { queued: 'chat.step-queued', waiting: 'chat.step-waiting', run: 'chat.step-run', done: 'chat.step-done', error: 'chat.step-error', denied: 'chat.step-denied' };
const MADE = /^((create|write|edit|append|update|insert|replace|move|rename|apply|set|add|import|patch|fill|rewrite|clone|duplicate|reorder|generate)_|(restyle|remove)_object$)/; // a step that makes or changes a document
const ART_KIND = { note: 'chat.art-note', slides: 'chat.art-slides', board: 'chat.art-board', sheet: 'chat.art-sheet', image: 'chat.art-image', pdf: 'chat.art-pdf', file: 'chat.art-file' };
const ART_STATE = { created: 'chat.art-created', modified: 'chat.art-modified', moved: 'chat.art-moved', waiting: 'chat.art-waiting' };
const TYPE_ICON = { slides: 'slides', board: 'board', sheet: 'sheet' };
const kindOf = (p) => /\.slides\.md$/i.test(p) ? 'slides' : /\.board\.md$/i.test(p) ? 'board' : /\.sheet\.md$/i.test(p) ? 'sheet' : /\.(md|markdown|mdx|txt)$/i.test(p) ? 'note' : /\.(png|jpe?g|gif|webp|svg)$/i.test(p) ? 'image' : /\.pdf$/i.test(p) ? 'pdf' : 'file';
const GROUP = { pinned: 'chat.group-pinned', today: 'chat.group-today', yesterday: 'chat.group-yesterday', week: 'chat.group-week', month: 'chat.group-month', older: 'chat.group-older' };
const NOTE = /\.(md|markdown|mdx|txt)$/i;
/** a short line for a tool step: "edit note Plan.md", "move note a.md → b.md" */
export const stepLabel = (name, a = {}) => `${name.replace(/_/g, ' ')}${a.path || a.from || a.query ? ' ' + (a.path || a.from || a.query) : ''}${a.to ? ' → ' + a.to : ''}`;

/** 12400 -> "12.4k": tokens in the meter */
export const tokens = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n || 0));
/** the text after an @ that the person is typing at the caret, or null */
export const mentionAt = (value, caret) => { const m = /(?:^|\s)@([^\s@"]{0,100})$/.exec(value.slice(0, caret)); return m ? { prefix: m[1], from: caret - m[1].length - 1 } : null; };

export function createChat({ folio, host, toast, openSettings, openNote, setLayout, getLayout, prompt, confirm }) {
  const root = host;
  root.innerHTML = `
    <header class="chat-head">
      <div class="chat-id"><span class="chat-folder" id="chat-folder"></span><span class="chat-model" id="chat-model"></span><span class="chat-meter" id="chat-meter" hidden></span></div>
      <div class="chat-actions">
        <button class="icon-btn" type="button" id="chat-history" aria-haspopup="menu" aria-label="${esc(tr('chat.conversations'))}" data-tip="${esc(tr('chat.conversations'))}">${icons.more}</button>
        <button class="icon-btn" type="button" id="chat-new" aria-label="${esc(tr('chat.new'))}" data-tip="${esc(tr('chat.new'))}">${icons.plus}</button>
        <button class="icon-btn" type="button" id="chat-layout" aria-label="${esc(tr('chat.minimise'))}" data-tip="${esc(tr('chat.minimise'))}"></button>
      </div>
    </header>
    <div class="chat-notice" id="chat-notice" hidden></div>
    <div class="chat-scroll" id="chat-scroll"><div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-relevant="additions"></div></div>
    <form class="chat-composer" id="chat-form">
      <div class="chat-box">
        <div class="chat-chips" id="chat-chips" hidden></div>
        <textarea id="chat-input" rows="1" placeholder="${esc(tr('chat.placeholder'))}" aria-label="${esc(tr('chat.message'))}" spellcheck="true"></textarea>
        <div class="chat-bar">
          <button class="icon-btn chat-plus" type="button" id="chat-plus" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(tr('chat.add-context'))}" data-tip="${esc(tr('chat.add-context'))}">${icons.plus}</button>
          <div class="chat-sel" id="chat-sel"></div>
          <div class="chat-limit" id="chat-limit" role="status" hidden></div>
          <button class="icon-btn chat-mic" type="button" id="chat-mic" aria-pressed="false" aria-label="${esc(tr('chat.dictate'))}" data-tip="${esc(tr('chat.dictate'))}">${icons.mic}</button>
          <button class="chat-send" type="submit" id="chat-send" aria-label="${esc(tr('chat.send'))}" data-tip="${esc(tr('chat.send'))}">${icons.arrowUp}</button>
          <button class="chat-send chat-stop" type="button" id="chat-stop" aria-label="${esc(tr('chat.stop'))}" data-tip="${esc(tr('chat.stop'))}" hidden><span aria-hidden="true"></span></button>
        </div>
        <div class="chat-plus-menu" id="chat-plus-menu" role="menu" hidden>
          <button type="button" role="menuitem" data-plus="open">${esc(tr('chat.add-open'))}</button>
          <button type="button" role="menuitem" data-plus="note">${esc(tr('chat.add-note'))}</button>
          <button type="button" role="menuitem" data-plus="file" id="chat-plus-file">${esc(tr('chat.add-file'))}</button>
          <button type="button" role="menuitem" data-plus="instr">${esc(tr('chat.add-instr'))}</button>
          <div id="chat-plus-projects" role="group" aria-label="${esc(tr('chat.project-h'))}" hidden></div>
          <div id="chat-plus-artifacts" role="group" aria-label="${esc(tr('chat.proj-art-h'))}" hidden></div>
          <div id="chat-plus-tasks" role="group" aria-label="${esc(tr('chat.tasks-h'))}"></div>
          <details id="chat-plus-tools" class="chat-plus-tools"><summary id="chat-plus-tools-sum"></summary><div class="chat-plus-tools-list" id="chat-plus-tools-list"></div></details>
          <button type="button" role="menuitemcheckbox" aria-checked="false" data-plus="web" id="chat-plus-web"></button>
        </div>
      </div>
      <input type="file" id="chat-file" multiple hidden>
      <div class="chat-mention" id="chat-mention" role="listbox" aria-label="${esc(tr('chat.mention-label'))}" hidden></div>
    </form>
    <button class="chat-jump" type="button" id="chat-jump" hidden>${icons.arrowDown}<span>${esc(tr('chat.to-bottom'))}</span></button>`;
  const $ = (s) => root.querySelector(s);
  const log = $('#chat-log'),
    scroll = $('#chat-scroll'),
    input = $('#chat-input');
  const drafts = new Map(); // conversation id ('' for a new chat) → { text, top }: what was typed and where it was scrolled to
  const chips = [],
    media = [];
  let sel = {};
  let convInstr = '',
    convProject = null,
    chipPick = false;
  const convOff = new Set(); // what the next message carries: { open } or { path }, and the instructions of this conversation
  let turnSeq = 0,
    showing = Promise.resolve(),
    st = null,
    convId = null,
    changes = {},
    busy = false,
    bubble = null,
    bubbleText = '',
    renderMd = null,
    raf = 0;

  let pinned = true; // the person is at the bottom: new text scrolls into view; otherwise a button offers the way down
  const jump = $('#chat-jump');
  const toBottom = () => {
    scroll.scrollTop = scroll.scrollHeight;
    pinned = true;
    jump.hidden = true;
  };
  scroll.addEventListener('scroll', () => {
    pinned = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
    if (pinned) jump.hidden = true;
  });
  jump.addEventListener('click', () => {
    toBottom();
    input.focus();
  });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (pinned) scroll.scrollTop = scroll.scrollHeight;
      else if (busy) jump.hidden = false;
    }).observe(log); // markdown, images and cards grow after they are added
    new ResizeObserver(() => {
      root.style.setProperty('--chat-composer-h', `${$('#chat-form').offsetHeight}px`);
      if (pinned) scroll.scrollTop = scroll.scrollHeight;
    }).observe($('#chat-form'));
  }
  const flagEmpty = () => {
    root.dataset.empty = String(!!log.querySelector('.chat-empty'));
  };
  if (typeof MutationObserver === 'function') new MutationObserver(flagEmpty).observe(log, { childList: true });
  const md = async () => (renderMd ||= (await import('./markdown.js')).render);
  const panel = createArtifactPanel({ folio, host: root, render: md, openNote, toast });
  const wantPanel = () => getLayout() === 'full' && window.innerWidth >= 1100; // beside the conversation when there is room; otherwise the document opens in the editor
  const stick = () => () => {
    if (pinned) scroll.scrollTop = scroll.scrollHeight;
  };
  const add = (html, cls) => {
    const keep = stick();
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    log.appendChild(d);
    keep();
    return d;
  };

  /* ---------- messages ---------- */
  const userBubble = (text, index, files) => {
    const el = add(
      esc(text).replace(/\n/g, '<br>') +
        (files?.length
          ? `<div class="chat-user-files">${files.map((f) => `<span class="chat-user-file" data-kind="${esc(f.kind)}">${esc(f.name)}</span>`).join('')}</div>`
          : ''),
      'chat-msg chat-user',
    );
    if (index != null) el.dataset.index = String(index);
    el.dataset.text = text;
    return el;
  };
  /** Edit (every message of the person) and Retry (the last one), shown only while no answer is running */
  function turnActions() {
    log.querySelectorAll('.chat-turn-actions').forEach((e) => e.remove());
    answerActions();
    if (busy) return;
    const users = [...log.querySelectorAll('.chat-user[data-index]')];
    const last = users[users.length - 1];
    for (const u of users) {
      const row = document.createElement('div');
      row.className = 'chat-turn-actions';
      row.innerHTML = `<button class="chat-link" type="button" data-edit="${esc(u.dataset.index)}">${esc(tr('chat.edit'))}</button>${u === last ? `<button class="chat-link" type="button" data-retry="${esc(u.dataset.index)}">${esc(tr('chat.retry'))}</button>` : ''}`;
      u.after(row);
    }
  }
  /* ---------- an answer's actions, the code copy buttons, and the error card ---------- */
  const copy = async (text, btn) => {
    try {
      await folio.copy(text);
    } catch {
      toast(tr('chat.copy-failed'), { kind: 'error' });
      return;
    }
    if (!btn) return;
    const was = btn.innerHTML;
    btn.dataset.done = 'true';
    btn.innerHTML = btn.classList.contains('chat-ai-act') ? esc(tr('chat.copied')) : `${icons.check}<span>${esc(tr('chat.copied'))}</span>`;
    btn.setAttribute('aria-label', tr('chat.copied'));
    setTimeout(() => {
      if (btn.isConnected) {
        btn.innerHTML = was;
        delete btn.dataset.done;
        if (btn.dataset.label) btn.setAttribute('aria-label', btn.dataset.label);
      }
    }, 1500);
  };
  const plain = (el) => {
    const hide = [...el.querySelectorAll('.chat-code-copy')];
    hide.forEach((b) => (b.hidden = true));
    const t = el.innerText.replace(/\n{3,}/g, '\n\n').trim();
    hide.forEach((b) => (b.hidden = false));
    return t;
  }; // the rendered answer keeps its line breaks, list items and table rows
  function codeCopy(el) {
    el.querySelectorAll('pre').forEach((pre) => {
      if (pre.parentElement?.classList.contains('chat-code')) return;
      const wrap = document.createElement('div');
      wrap.className = 'chat-code';
      pre.replaceWith(wrap);
      wrap.append(pre);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chat-code-copy';
      b.dataset.label = tr('chat.copy-code');
      b.setAttribute('aria-label', b.dataset.label);
      b.innerHTML = icons.copy;
      wrap.append(b);
    });
  }
  /** Copy (Markdown or text), Regenerate (the last answer) and Save as note, under every finished answer; revealed on hover or focus */
  function answerActions() {
    log.querySelectorAll('.chat-ai-actions').forEach((e) => e.remove());
    if (busy) return;
    const answers = [...log.querySelectorAll('.chat-ai[data-md]')];
    const lastUser = [...log.querySelectorAll('.chat-user[data-index]')].pop();
    for (const a of answers) {
      const latest = a === answers[answers.length - 1] && !!lastUser && !!(lastUser.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
      const row = document.createElement('div');
      row.className = 'chat-ai-actions';
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', tr('chat.answer-actions'));
      const btn = (k, label) => `<button class="chat-link chat-ai-act" type="button" data-ai-act="${k}" data-label="${esc(label)}">${esc(label)}</button>`;
      row.innerHTML =
        btn('md', tr('chat.copy-md')) +
        btn('text', tr('chat.copy-text')) +
        (latest ? btn('regen', tr('chat.regenerate')) : '') +
        btn('note', tr('chat.save-note')) +
        btn('branch', tr('chat.branch'));
      a.after(row);
    }
  }
  async function saveAsNote(md) {
    const first =
      (md.split('\n').find((l) => l.trim()) || 'Chat')
        .replace(/^[#>*\s-]+/, '')
        .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || 'Chat';
    let err;
    for (let n = 1; n <= 20; n++) {
      // a name that is taken: the next one
      try {
        const p = await folio.create(`${first}${n > 1 ? ' ' + n : ''}.md`, md.endsWith('\n') ? md : md + '\n');
        toast(tr('chat.saved-note', { path: p }));
        openNote(p);
        return;
      } catch (e) {
        err = e;
        if (!/exist/i.test(e.message)) break;
      }
    }
    toast(err.message, { kind: 'error' });
  }
  const PROBLEM = (ev) =>
    /context|too long|too many tokens|maximum.*token|token limit/i.test(ev.message || '') && (!ev.status || ev.status === 400 || ev.status === 413)
      ? 'context'
      : ev.kind === 'network'
        ? 'network'
        : ev.status === 401 || ev.status === 403
          ? 'auth'
          : ev.status === 429
            ? 'rate'
            : 'generic';
  /** a failed answer: what happened and who said so, the raw detail folded away, and the way out (Retry, Change model, AI settings) */
  function errorCard(message, ev = {}) {
    log.querySelectorAll('.chat-errcard').forEach((c) => c.remove());
    const kind = PROBLEM({ ...ev, message }),
      provider = ev.provider || (st ? st.providers?.[chosen().provider]?.label : '') || tr('chat.err-provider'),
      status = ev.status;
    const title =
      kind === 'generic' ? (status ? tr('chat.err-status', { provider, status }) : tr('chat.err-generic')) : tr(`chat.err-${kind}`, { provider, status });
    const hint = kind === 'generic' ? '' : tr(`chat.err-${kind}-hint`);
    const el = add(
      `<span class="chat-errcard-ic" aria-hidden="true">${icons.alert}</span><div class="chat-errcard-body"><p class="chat-errcard-title">${esc(title)}</p>${hint ? `<p class="chat-errcard-hint">${esc(hint)}</p>` : ''}` +
        `<details class="chat-errcard-detail"><summary>${esc(tr('chat.err-detail'))}</summary><pre>${esc(message)}</pre></details>` +
        `<div class="chat-errcard-btns"><button class="btn" type="button" data-err="retry">${esc(tr('chat.retry'))}</button><button class="btn" type="button" data-err="model">${esc(tr('chat.err-model'))}</button>${kind === 'auth' ? `<button class="btn" type="button" data-err="settings">${esc(tr('chat.err-settings'))}</button>` : ''}</div></div>`,
      'chat-errcard',
    );
    el.setAttribute('role', 'alert');
    el.dataset.kind = kind;
    if (status) el.dataset.status = String(status);
    if (ev.fromSend) el.dataset.fromSend = 'true';
    return el;
  }
  function errorAction(act, card) {
    if (act === 'settings') return openSettings('chat');
    if (act === 'model') {
      openPick();
      return;
    }
    if (busy) return;
    const u = [...log.querySelectorAll('.chat-user[data-index]')].pop();
    card.remove();
    if (card.dataset.fromSend || !u) {
      input.focus();
      if (input.value.trim()) $('#chat-form').requestSubmit();
      return;
    } // the message never left: it is back in the box
    send(u.dataset.text || '', { index: Number(u.dataset.index) });
  }
  const changedRow = (index, n) => {
    const old = log.querySelector(`.chat-changed[data-turn="${index}"]`);
    if (!n) {
      old?.remove();
      log.querySelector(`.chat-review[data-turn="${index}"]`)?.remove();
      reviews.delete(index);
      return;
    }
    const open = old?.querySelector('[data-review-turn]')?.getAttribute('aria-expanded') === 'true';
    const d = old || document.createElement('div');
    d.className = 'chat-changed';
    d.dataset.turn = String(index);
    d.innerHTML = `<span>${esc(tr('chat.changed', { n }))}</span><button class="chat-link" type="button" data-review-turn="${index}" aria-expanded="${open}">${esc(tr('chat.review'))}</button><button class="chat-link" type="button" data-undo-turn="${index}">${esc(tr('chat.undo-turn'))}</button>`;
    if (!old) log.appendChild(d);
  };
  /* ---------- review, change by change (the same hunks and buttons as the review sheet on the work surface) ---------- */
  let view = 0; // bumped whenever another conversation is drawn: an answer meant for the old one is dropped
  const reviews = new Map(); // turn index -> Map(path -> Map(hunk id -> hunk)): what each button was drawn for
  const hunkRows = (before, after, path, index) => {
    const { items, count } = splitHunks(before, after);
    const hunks = new Map();
    let a = 1,
      b = 1,
      html = '';
    const lines = (t) => t.replace(/\r?\n$/, '').split(/\r?\n/);
    const row = (cls, n, sign, l) =>
      `<div class="diff-line ${cls}"><span class="n">${n}</span><span class="s">${sign}</span><span class="t">${esc(l) || ' '}</span></div>`;
    const gap = '<div class="diff-gap">' + esc(tr('app.unchanged-lines-hidden')) + '</div>';
    items.forEach((it, k) => {
      if (it.type === 'same') {
        // two unchanged lines either side of a change; a longer run is shortened
        const ls = lines(it.text),
          n = ls.length,
          head = items[k - 1]?.type === 'hunk',
          tail = items[k + 1]?.type === 'hunk';
        const first = head ? 2 : 0,
          last = tail ? 2 : 0; // lines after the change above, lines before the change below
        if (first + last >= n) ls.forEach((l, i) => (html += row('', a + i, '', l)));
        else {
          ls.slice(0, first).forEach((l, i) => (html += row('', a + i, '', l)));
          html += gap;
          ls.slice(n - last).forEach((l, i) => (html += row('', a + n - last + i, '', l)));
        }
        a += n;
        b += n;
        return;
      }
      hunks.set(it.id, it);
      const del = it.old ? lines(it.old) : [],
        add = it.new ? lines(it.new) : [];
      const label = tr('app.hunk-label', { i: it.id + 1, n: count }),
        at = `data-turn="${index}" data-path="${esc(path)}" data-hunk="${it.id}"`;
      html +=
        `<div class="diff-hunk" role="group" aria-label="${esc(label)}">${del.map((l, i) => row('del', a + i, '−', l)).join('')}${add.map((l, i) => row('add', b + i, '+', l)).join('')}` +
        `<div class="diff-hunk-actions"><button class="btn" type="button" data-review-act="reject" ${at}>${esc(tr('app.hunk-reject'))}</button><button class="btn" type="button" data-review-act="accept" ${at}>${esc(tr('app.hunk-accept'))}</button></div></div>`;
      a += del.length;
      b += add.length;
    });
    return { html, hunks };
  };
  async function paintReview(index, focus) {
    const v = view;
    const r = await folio.chat.review(index);
    const el = log.querySelector(`.chat-review[data-turn="${index}"]`);
    if (!el || v !== view) return r;
    const kept = new Map();
    let html = '';
    for (const f of r.files) {
      const { html: rows, hunks } = hunkRows(f.before, f.after, f.path, index);
      kept.set(f.path, hunks);
      html += `<div class="chat-review-file"><button class="chat-link" type="button" data-open="${esc(f.path)}">${esc(f.path)}</button><div class="diff">${rows}</div></div>`;
    }
    reviews.set(index, kept);
    el.innerHTML =
      (html || `<p class="chat-review-note">${esc(tr('chat.review-settled'))}</p>`) +
      (r.left.length ? `<p class="chat-review-note">${esc(tr('chat.review-left', { paths: r.left.slice(0, 3).join(', ') }))}</p>` : '');
    if (focus) (el.querySelector('[data-review-act]') || log.querySelector(`[data-review-turn="${index}"]`) || el.querySelector('[data-open]'))?.focus(); // after the last change, focus stays on the step's Review button
    return r;
  }
  async function toggleReview(btn) {
    const index = Number(btn.dataset.reviewTurn);
    const row = btn.closest('.chat-changed');
    let el = log.querySelector(`.chat-review[data-turn="${index}"]`);
    if (el) {
      el.remove();
      reviews.delete(index);
      btn.setAttribute('aria-expanded', 'false');
      return;
    }
    el = document.createElement('div');
    el.className = 'chat-review';
    el.dataset.turn = String(index);
    row.after(el);
    btn.setAttribute('aria-expanded', 'true');
    try {
      await paintReview(index, true);
    } catch (er) {
      el.remove();
      btn.setAttribute('aria-expanded', 'false');
      toast(er.message, { kind: 'error' });
    }
  }
  async function settleChange(btn) {
    const index = Number(btn.dataset.turn),
      path = btn.dataset.path,
      id = Number(btn.dataset.hunk);
    const h = reviews.get(index)?.get(path)?.get(id);
    if (!h) return;
    const v = view;
    const panel = btn.closest('.chat-review');
    const all = [...panel.querySelectorAll('[data-review-act]')];
    all.forEach((b) => (b.disabled = true));
    try {
      const r = await folio.chat.reviewSettle(index, path, id, btn.dataset.reviewAct, { old: h.old, new: h.new });
      if (v !== view) return; // another conversation is on screen now
      if (r.stale) toast(tr('chat.review-stale'));
      else {
        changes = r.changes || {};
        host.dispatchEvent(new CustomEvent('folio:tree-dirty'));
      }
      await paintReview(index, true);
      if (v !== view) return;
      if (!r.stale) {
        const left = changes[index] || 0;
        const refocus = !panel.querySelector('[data-review-act]') && log.querySelector(`[data-review-turn="${index}"]`) === document.activeElement;
        changedRow(index, left);
        if (!left) input.focus();
        else if (refocus) log.querySelector(`[data-review-turn="${index}"]`)?.focus();
      } // the row and its buttons are gone: focus goes back to the composer
    } catch (er) {
      all.forEach((b) => (b.disabled = false));
      toast(er.message, { kind: 'error' });
    }
  }
  /** what the provider says about the limits of the key (#434): one discreet line, only when the provider reports it */
  let shownLimit = null,
    limitTimer = 0;
  const RESETS = new Set(['daily', 'weekly', 'monthly']);
  function paintLimit(l) {
    const el = $('#chat-limit');
    el.classList.remove('is-low');
    clearTimeout(limitTimer);
    shownLimit = null;
    if (!l || !l.limit || (l.kind === 'rate' && l.resetAt && l.resetAt <= Date.now())) {
      el.hidden = true;
      el.textContent = '';
      delete el.dataset.used;
      return;
    }
    shownLimit = l;
    const num = (n) => (l.id === 'credit' ? (n < 100 ? n.toFixed(2) : String(Math.round(n))) : tokens(n));
    const text =
      l.id === 'credit'
        ? tr('chat.limit-credit', { left: num(l.remaining), limit: num(l.limit) })
        : tr('chat.limit-rate', { what: tr(`chat.limit-${l.id}`), left: num(l.remaining), limit: num(l.limit) });
    const used = Math.max(0, Math.min(100, Math.round((1 - l.remaining / l.limit) * 100)));
    el.innerHTML = `<span class="chat-limit-bar" aria-hidden="true"><i style="width:${used}%"></i></span><span class="chat-limit-text"></span>`;
    el.querySelector('.chat-limit-text').textContent = text;
    el.dataset.used = String(used);
    const secs = l.resetAt ? Math.max(0, Math.round((l.resetAt - Date.now()) / 1000)) : null;
    el.title = [
      tr('chat.limit-used', { used: num(Math.max(0, l.limit - l.remaining)) }),
      secs != null
        ? tr('chat.limit-reset', { when: secs < 90 ? `${secs} s` : `${Math.round(secs / 60)} min` })
        : RESETS.has(l.resets)
          ? tr(`chat.limit-resets-${l.resets}`)
          : '',
      l.low ? tr('chat.limit-low') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    el.classList.toggle('is-low', !!l.low);
    el.hidden = false;
    if (l.kind === 'rate' && l.resetAt) limitTimer = setTimeout(() => paintLimit(l), Math.min(l.resetAt - Date.now() + 50, 2 ** 31 - 1)); // gone when the window refills
  }
  function paintMeter(total, cost, limit) {
    paintLimit(limit);
    const m = $('#chat-meter');
    if (!total || !(total.input + total.output + total.cacheRead + total.cacheWrite)) {
      m.hidden = true;
      return;
    }
    const prompt = total.input + total.cacheRead + total.cacheWrite;
    m.hidden = false;
    m.textContent =
      tr('chat.meter', { input: tokens(prompt), output: tokens(total.output) }) +
      (cost != null ? ' · ' + tr('chat.meter-cost', { cost: cost < 1 ? cost.toFixed(3) : cost.toFixed(2) }) : '');
    m.title = tr('chat.meter-title', { fresh: total.input, read: total.cacheRead, write: total.cacheWrite, output: total.output });
  }
  function assistantBubble() {
    bubble = add('', 'chat-msg chat-ai prose');
    bubbleText = '';
    return bubble;
  }
  async function paintBubble(el, text) {
    const r = await md();
    el.innerHTML = r(text);
    el.dataset.md = text;
    codeCopy(el);
    if (!busy) answerActions();
    el.querySelectorAll('a').forEach((a) => {
      a.setAttribute('rel', 'noopener');
      if (!a.dataset.wikilink) a.setAttribute('tabindex', '0');
    });
  }
  async function flush() {
    cancelAnimationFrame(raf);
    raf = 0;
    const el = bubble,
      text = bubbleText;
    if (el) {
      const keep = stick();
      await paintBubble(el, text);
      keep();
    }
  }
  function stream(delta) {
    if (!bubble) assistantBubble();
    bubbleText += delta;
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        flush();
      });
  }
  const stepEl = (id) => log.querySelector(`.chat-step[data-id="${CSS.escape(id)}"]`);
  function step(ev) {
    flush();
    bubble = null;
    let el = stepEl(ev.id);
    if (!el) {
      const keep = stick();
      el = document.createElement('div');
      el.className = 'chat-step';
      el.dataset.id = ev.id;
      log.appendChild(el);
      keep();
    }
    el.dataset.status = ev.status;
    const p = ev.args?.path || ev.args?.to || ev.args?.from;
    const open =
      p && NOTE.test(p) && ev.status === 'done' && ev.name !== 'delete_path'
        ? `<button class="chat-link" type="button" data-open="${esc(ev.args.to || p)}">${esc(tr('chat.open'))}</button>`
        : '';
    const detail = ev.status === 'error' || ev.status === 'denied' ? ` <span class="chat-step-detail">${esc(ev.detail || '')}</span>` : '';
    const keepTok = el.querySelector('[data-restore]')?.outerHTML || '';
    const skip = ev.status === 'queued' ? `<button class="chat-link" type="button" data-skip="${esc(ev.id)}">${esc(tr('chat.skip'))}</button>` : '';
    el.innerHTML = `<span class="chat-step-dot" aria-hidden="true"></span><span class="chat-step-line"><span class="sr-only">${esc(tr(STEP[ev.status] || 'chat.step-error'))}: </span>${esc(stepLabel(ev.name, ev.args))}${detail}</span>${open}${skip}${keepTok}`;
    artifactCard(ev, el);
  }
  /** the card under a step that made or changed a document: icon, name, type, state and a few lines; a click opens it beside the chat */
  async function artifactCard(ev, el) {
    const p = ev.name === 'move_note' ? ev.args?.to : ev.args?.path; // only a move has a destination: `to` of other tools is a link target
    const old = log.querySelector(`.chat-artifact[data-for="${CSS.escape(ev.id)}"]`);
    if (
      !p ||
      typeof p !== 'string' ||
      ev.name === 'create_folder' ||
      !/\.[A-Za-z0-9]+$/.test(p) ||
      !MADE.test(ev.name || '') ||
      !['done', 'waiting'].includes(ev.status)
    ) {
      old?.remove();
      return;
    }
    const kind = kindOf(p),
      name = p.split('/').pop(),
      state =
        ev.status === 'waiting'
          ? 'waiting'
          : /^create_|^clone_|^duplicate_|^import_|^generate_/.test(ev.name)
            ? 'created'
            : /^(move_note|rename_note)$/.test(ev.name)
              ? 'moved'
              : 'modified';
    const card = old || document.createElement('div');
    card.className = 'chat-artifact';
    card.dataset.for = ev.id;
    card.dataset.kind = kind;
    card.dataset.state = state;
    const label = `${tr(ART_KIND[kind])} · ${tr(ART_STATE[state])}`;
    card.innerHTML =
      `<button class="chat-artifact-open" type="button" data-open="${esc(p)}" aria-label="${esc(tr('chat.art-open', { name, label }))}"><span class="chat-artifact-ic" aria-hidden="true">${icons[TYPE_ICON[kind]] || icons.doc}</span>` +
      `<span class="chat-artifact-text"><span class="chat-artifact-name">${esc(name)}</span><span class="chat-artifact-sub">${esc(label)}</span><span class="chat-artifact-prev" aria-hidden="true"></span></span></button>`;
    if (!old) el.after(card);
    if (state === 'waiting' || !['note', 'slides', 'board', 'sheet'].includes(kind)) return;
    const v = view;
    try {
      const r = await folio.chat.preview(p);
      if (v !== view || !card.isConnected) return;
      const prev = card.querySelector('.chat-artifact-prev');
      if (!prev || !r.lines?.length) return;
      for (const l of r.lines) {
        const s = document.createElement('span');
        s.textContent = l;
        prev.appendChild(s);
      } // text only: a preview never carries markup, a link or a picture
    } catch {
      /* the card is still useful without lines */
    }
  }
  function planCard(ev, el) {
    const steps = ev.args?.steps || [];
    const card = document.createElement('div');
    card.className = 'chat-approve chat-plan';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', tr('chat.plan'));
    card.innerHTML = `<p class="chat-approve-title">${esc(tr('chat.plan'))}</p><ol class="chat-plan-steps">${steps.map((x, i) => `<li><label><input type="checkbox" data-step="${i}" checked> <span>${esc(x.title)}</span></label>${x.detail ? `<p class="chat-approve-why">${esc(x.detail)}</p>` : ''}</li>`).join('')}</ol>
      <div class="chat-approve-btns"><button class="btn" type="button" data-plan="go">${esc(tr('chat.plan-go'))}</button><button class="btn btn-quiet" type="button" data-plan="no">${esc(tr('chat.deny'))}</button></div>`;
    el.after(card);
    card.querySelector('[data-plan="no"]').focus({ preventScroll: false });
    card.onclick = async (e) => {
      const b = e.target.closest('[data-plan]');
      if (!b) return;
      const picked = b.dataset.plan === 'go' ? [...card.querySelectorAll('[data-step]')].filter((c) => c.checked).map((c) => Number(c.dataset.step)) : [];
      card.remove();
      input.focus();
      try {
        await folio.chat.approve(ev.id, picked.length ? picked : 'deny');
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
    };
    scroll.scrollTop = scroll.scrollHeight;
  }
  function approval(ev) {
    const el = stepEl(ev.id) || (step({ ...ev, status: 'waiting' }), stepEl(ev.id));
    if (ev.plan) return planCard(ev, el);
    const card = document.createElement('div');
    card.className = 'chat-approve';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', tr('chat.approval'));
    const target = [ev.args?.path, ev.args?.from && `${ev.args.from} → ${ev.args.to}`].filter(Boolean).join(', ');
    card.innerHTML = `<p class="chat-approve-title">${esc(ev.reason || '')}</p><p class="chat-approve-target">${esc(target)}</p>${ev.args?.reason ? `<p class="chat-approve-why">${esc(ev.args.reason)}</p>` : ''}
      <div class="chat-approve-btns"><button class="btn" type="button" data-answer="once">${esc(tr('chat.allow-once'))}</button>${ev.remember ? `<button class="btn" type="button" data-answer="chat">${esc(tr(ev.grant === 'web' ? 'chat.allow-web' : 'chat.allow-chat'))}</button>` : ''}<button class="btn btn-quiet" type="button" data-answer="deny">${esc(tr('chat.deny'))}</button></div>`;
    el.after(card);
    card.querySelector('[data-answer="deny"]').focus({ preventScroll: false }); // a stray Enter declines, never approves
    card.onclick = async (e) => {
      const b = e.target.closest('[data-answer]');
      if (!b) return;
      card.remove();
      (log.querySelector('.chat-approve [data-answer]') || input).focus();
      try {
        await folio.chat.approve(ev.id, b.dataset.answer);
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
    };
    scroll.scrollTop = scroll.scrollHeight;
  }
  const line = (text, cls = 'chat-sys') => add(esc(text), cls);

  function onEvent(ev) {
    if (ev.type === 'start') {
      convId = ev.convId;
      turnSeq++;
      log.querySelectorAll('.chat-errcard').forEach((c) => c.remove());
      setBusy(true);
      if (ev.text != null && !log.querySelector(`.chat-user[data-index="${ev.index}"]`)) {
        log.querySelector('.chat-empty')?.remove();
        log.querySelectorAll('.chat-turn-actions').forEach((e) => e.remove());
        bubble = null;
        userBubble(ev.text, ev.index);
      } // a turn started from outside the composer (Ask AI on a selection) shows its message
      return;
    }
    if (ev.convId !== convId) return;
    if (ev.type === 'text') stream(ev.delta);
    else if (ev.type === 'tool') step(ev);
    else if (ev.type === 'approval') approval(ev);
    else if (ev.type === 'trashed') {
      const el = stepEl(ev.id);
      if (el && !el.querySelector('[data-restore]'))
        el.insertAdjacentHTML('beforeend', `<button class="chat-link" type="button" data-restore="${esc(ev.token)}">${esc(tr('chat.restore'))}</button>`);
    } else if (ev.type === 'notice') line(ev.message);
    else if (ev.type === 'context') {
      flush();
      bubble = null;
      if (ev.notes.length)
        line(
          tr('chat.context', { paths: ev.notes.map((n) => n.path).join(', ') }) + (ev.tokens ? ' · ' + tr('chat.context-size', { n: tokens(ev.tokens) }) : ''),
        );
      if (ev.unresolved.length) line(tr('chat.unresolved', { names: ev.unresolved.join(', ') }));
      if (ev.skipped?.length) line(tr('chat.skipped', { names: ev.skipped.join(', ') }));
    } else if (ev.type === 'changed') {
      changes[ev.index] = ev.files.length;
      changedRow(ev.index, ev.files.length);
    } else if (ev.type === 'error') {
      flush();
      bubble = null;
      errorCard(ev.message, ev);
    } else if (ev.type === 'limit') paintLimit(ev.limit);
    else if (ev.type === 'done') {
      flush();
      bubble = null;
      paintMeter(ev.total, ev.cost, ev.limit);
    } else if (ev.type === 'idle') {
      log.querySelectorAll('.chat-approve').forEach((c) => c.remove());
      log.querySelectorAll('.chat-artifact[data-state="waiting"]').forEach((c) => c.remove());
      flush();
      bubble = null;
      turnSeq++;
      setBusy(false);
      turnActions();
      if (!pinned) jump.hidden = false;
      refresh();
      folio.chat.current().then(
        (c) => {
          if (c && c.id === convId) paintMeter(c.total, c.cost, c.limit);
        },
        () => {},
      );
    } // a failed step still used tokens
  }
  folio.chat.onEvent(onEvent);

  /* ---------- history of a stored conversation ---------- */
  async function showConversation(c) {
    const was = convId,
      next = c?.id || null;
    if (was !== next) drafts.set(was || '', { text: input.value, top: scroll.scrollTop });
    const mine = ++view;
    panel.close();
    log.innerHTML = '';
    bubble = null;
    convId = c?.id || null;
    convInstr = c?.instructions || '';
    convOff.clear();
    for (const n of c?.toolsOff || []) convOff.add(n);
    convProject = c?.project || null;
    sel = { ...(c?.select || {}) };
    if (was !== next) {
      chips.length = 0;
      clearMedia();
    }
    paintChips();
    paintSel();
    changes = c?.changes || {};
    paintMeter(c?.total, c?.cost, c?.limit);
    const comeBack = () => {
      if (was === next || mine !== view) return;
      const d = drafts.get(next || '');
      input.value = d?.text || '';
      grow();
      if (d && next) scroll.scrollTop = d.top;
    }; // the draft and the place in the conversation come back
    if (!c) {
      empty();
      return comeBack();
    }
    const results = new Map();
    for (const m of c.messages) if (m.role === 'tool') for (const r of m.results) results.set(r.id, r);
    let turn = -1;
    for (const [i, m] of c.messages.entries()) {
      if (m.role === 'user') {
        if (turn >= 0) changedRow(turn, changes[turn]);
        turn = i;
        userBubble(m.text, i, m.files);
      } else if (m.role === 'assistant') {
        if (m.text) {
          await paintBubble(assistantBubble(), m.text);
          bubble = null;
        }
        for (const call of m.toolCalls || []) {
          const r = results.get(call.id);
          step({
            id: call.id,
            name: call.name,
            args: call.args,
            status: !r ? 'error' : r.isError ? (/^(Not allowed|The person declined|The person skipped)/.test(r.text) ? 'denied' : 'error') : 'done',
            detail: r?.isError ? r.text.slice(0, 160) : '',
          });
        }
      }
    }
    if (turn >= 0) changedRow(turn, changes[turn]);
    bubble = null;
    turnActions();
    scroll.scrollTop = scroll.scrollHeight;
    comeBack();
  }
  function empty() {
    const ok = ready();
    const planSetup = !!st?.providers?.[st.config.provider]?.plan;
    log.innerHTML = ok
      ? `<div class="chat-empty"><h2>${esc(tr('chat.empty-title'))}</h2><p>${esc(tr('chat.empty-body'))}</p>
      <ul class="chat-ideas">${['chat.idea-1', 'chat.idea-2', 'chat.idea-3'].map((k) => `<li><button type="button" class="chat-idea" data-idea="${esc(tr(k))}">${esc(tr(k))}</button></li>`).join('')}</ul></div>`
      : `<div class="chat-empty"><h2>${esc(planSetup ? tr('chat.setup-title-plan') : tr('chat.setup-title'))}</h2><p>${esc(planSetup ? (st.plan?.signedIn ? tr('chat.setup-plan-model') : tr('chat.setup-plan')) : tr('chat.setup-body', { provider: st?.providers?.[st.config.provider]?.label || '' }))}</p><button class="btn btn-primary" type="button" data-settings>${esc(planSetup ? (st.plan?.signedIn ? tr('chat.plan-model') : tr('chat.plan-open')) : tr('chat.add-key'))}</button><p class="chat-privacy">${esc(tr('chat.privacy'))}</p></div>`;
  }
  const ready = () => {
    if (!st) return false;
    if (!sel.provider) return chatReady(st);
    const c = chosen();
    return !!c.model && !!st.usable?.[c.provider];
  }; // the conversation's own choice counts, not only the default of Settings

  /* ---------- state ---------- */
  function paintLayoutBtn() {
    const full = getLayout() === 'full';
    const b = $('#chat-layout');
    b.innerHTML = full ? icons.sidebar : icons.focus;
    const label = tr(full ? 'chat.minimise' : 'chat.expand');
    b.setAttribute('aria-label', label);
    b.dataset.tip = label;
    paintSide();
    if (!wantPanel()) panel.close();
  }
  async function refresh() {
    const seq = turnSeq;
    let next;
    try {
      next = await folio.chat.state();
    } catch (e) {
      toast(e.message, { kind: 'error' });
      return;
    }
    st = next;
    const fresh = seq === turnSeq; // a turn that started or ended while the state was read owns the buttons
    $('#chat-folder').textContent = host.dataset.folder || '';
    paintSel();
    if (!convId) paintLimit(st.limit && st.limit.provider === chosen().provider ? st.limit : null);
    const n = $('#chat-notice');
    n.hidden = st.allowWrite;
    if (!st.allowWrite)
      n.innerHTML = `<span>${esc(tr('chat.read-only'))}</span><button class="btn btn-quiet" type="button" data-allow>${esc(tr('chat.allow-edits'))}</button>`;
    if (fresh) setBusy(st.busy);
    paintLayoutBtn();
    sideReload();
    if (!log.children.length || log.querySelector('.chat-empty')) empty();
    input.disabled = !ready();
  }
  function setBusy(b) {
    busy = b;
    $('#chat-send').hidden = b;
    $('#chat-stop').hidden = !b;
    root.dataset.busy = String(b);
    if (b) turnActions();
  }

  /** `again`: { index, text? } resends from the person's message at that position (Retry, or Edit with new text) */
  async function send(text, again) {
    text = text.trim();
    if (!text || busy) return;
    if (!ready()) {
      openSettings();
      return;
    }
    log.querySelector('.chat-empty')?.remove();
    let oldFiles = '';
    if (again) {
      const old = log.querySelector(`.chat-user[data-index="${again.index}"]`);
      if (old) {
        oldFiles = old.querySelector('.chat-user-files')?.outerHTML || '';
        while (old.nextSibling) old.nextSibling.remove();
        old.remove();
      }
      for (const k of Object.keys(changes)) if (Number(k) >= again.index) delete changes[k];
    }
    log.querySelectorAll('.chat-turn-actions').forEach((e) => e.remove());
    const el = userBubble(text, undefined, again ? undefined : media.map((x) => ({ name: x.file.name, kind: x.kind })));
    if (oldFiles) el.insertAdjacentHTML('beforeend', oldFiles); // Retry and Edit send the files of the message again
    if (!again) {
      input.value = '';
      grow();
      drafts.delete(convId || '');
    }
    bubble = null;
    closeMention();
    const submitted = again ? [] : media.slice();
    try {
      const sent = again
        ? null
        : {
            files: await Promise.all(submitted.map(async (x) => ({ name: x.file.name, data: await b64(x.file) }))),
            attach: chips.filter((x) => x.path).map((x) => x.path),
            openNote: chips.some((x) => x.open),
            instructions: convInstr,
            toolsOff: [...convOff],
            project: convProject ? convProject.path : '',
            select: sel,
          };
      const r = again
        ? await folio.chat.resend(again.index, again.text, { select: sel, toolsOff: [...convOff], project: convProject ? convProject.path : '' })
        : await folio.chat.send(text, sent);
      if (!again) {
        chips.length = 0;
        for (const x of submitted) {
          const k = media.indexOf(x);
          if (k >= 0) media.splice(k, 1);
          if (x.url) URL.revokeObjectURL(x.url);
        }
        paintChips();
      }
      convId = r.id;
      el.dataset.index = String(r.index);
    } catch (e) {
      if (again) {
        try {
          await showConversation(await folio.chat.current());
        } catch {
          /* the card below stands */
        }
      } // the log is redrawn first, so the card is drawn after it
      errorCard(e.message, again ? {} : { fromSend: true });
      if (!again) {
        el.remove();
        input.value = text;
        grow();
      } // an Edit or Retry that was refused: the conversation above is as it was
      refresh()
        .then(() => setBusy(!!st?.busy))
        .catch(() => setBusy(false))
        .then(turnActions); // the turn may already be running: ask, don't assume; Edit and Retry come back when it is not
    }
  }
  function editInline(index) {
    const u = log.querySelector(`.chat-user[data-index="${index}"]`);
    if (!u || busy) return;
    log.querySelectorAll('.chat-turn-actions').forEach((e) => e.remove());
    u.innerHTML = `<textarea class="chat-edit" rows="3" aria-label="${esc(tr('chat.message'))}">${esc(u.dataset.text)}</textarea><div class="chat-edit-btns"><button class="btn btn-primary" type="button" data-edit-send>${esc(tr('chat.edit-send'))}</button><button class="btn btn-quiet" type="button" data-edit-cancel>${esc(tr('chat.cancel'))}</button></div>`;
    const ta = u.querySelector('textarea');
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    u.querySelector('[data-edit-cancel]').onclick = () => {
      u.innerHTML = esc(u.dataset.text).replace(/\n/g, '<br>');
      turnActions();
    };
    u.querySelector('[data-edit-send]').onclick = () => send(ta.value, { index: Number(index), text: ta.value.trim() });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') u.querySelector('[data-edit-cancel]').click();
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        u.querySelector('[data-edit-send]').click();
      }
    });
  }

  /* ---------- model, provider, effort and mode of this conversation (#431, #435) ---------- */
  const selEl = $('#chat-sel');
  /** what the next message uses: this conversation's choice, else the default of Settings */
  function chosen() {
    const provider = sel.provider || st.config.provider,
      model = sel.model || st.config.models[provider] || '';
    const effortOk =
      st.effort.providers.includes(provider) && !(provider === 'openai' && st.config.openaiBase) && new RegExp(st.effort.pattern, 'i').test(model);
    return { provider, model, effortOk, effort: effortOk ? sel.effort || '' : '', mode: sel.mode || 'auto' };
  }
  /* one pill with the model; its menu has the search, providers, models, effort and mode (#504, phase 3) */
  selEl.innerHTML = `<button class="chat-pick" type="button" id="chat-pick" aria-haspopup="dialog" aria-expanded="false"></button><div class="chat-pick-menu" id="chat-pick-menu" role="dialog" aria-label="${esc(tr('chat.sel-model'))}" hidden><input class="input" type="search" id="chat-pick-q" placeholder="${esc(tr('chat.pick-search'))}" aria-label="${esc(tr('chat.pick-search'))}" autocomplete="off" spellcheck="false"><div class="chat-pick-body" id="chat-pick-body"></div></div>`;
  const pickBtn = $('#chat-pick'),
    pickMenu = $('#chat-pick-menu'),
    pickQ = $('#chat-pick-q'),
    pickBody = $('#chat-pick-body');
  const closePick = (focus) => {
    if (pickMenu.hidden) return;
    pickMenu.hidden = true;
    pickBtn.setAttribute('aria-expanded', 'false');
    if (focus) pickBtn.focus();
  };
  function openPick() {
    if (!st) return;
    pickMenu.hidden = false;
    pickBtn.setAttribute('aria-expanded', 'true');
    pickQ.value = '';
    paintPick();
    pickQ.focus();
  }
  function paintPick() {
    const c = chosen(),
      f = pickQ.value.trim().toLowerCase();
    const provs = Object.keys(st.providers).filter((id) => st.usable[id] || id === c.provider);
    const models = [...new Set([...(st.providers[c.provider].models || []), st.config.models[c.provider], c.model].filter(Boolean))].filter(
      (m) => !f || m.toLowerCase().includes(f),
    );
    const item = (attr, value, label, on) =>
      `<button type="button" role="radio" aria-checked="${on}" ${attr}="${esc(value)}" data-sel="${attr.slice(5)}" data-value="${esc(value)}"><span class="chat-pick-check" aria-hidden="true">${on ? icons.check : ''}</span><span class="chat-pick-label">${esc(label)}</span></button>`;
    const seg = (k, name, opts) =>
      `<div class="chat-pick-seg" role="radiogroup" aria-label="${esc(name)}">${opts.map(([v, label, on, tip]) => `<button type="button" role="radio" aria-checked="${on}" data-sel="${k}" data-value="${esc(v)}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(label)}</button>`).join('')}</div>`;
    pickBody.innerHTML =
      (provs.length
        ? `<p class="chat-pick-h">${esc(tr('chat.sel-provider'))}</p><div role="radiogroup" aria-label="${esc(tr('chat.sel-provider'))}">${provs.map((id) => item('data-provider', id, st.providers[id].label + (st.usable[id] ? '' : ' ✕'), id === c.provider)).join('')}</div>`
        : '') +
      `<p class="chat-pick-h">${esc(tr('chat.sel-model'))}</p><div class="chat-pick-models" role="radiogroup" aria-label="${esc(tr('chat.sel-model'))}">${models.length ? models.map((m) => item('data-model', m, m, m === c.model)).join('') : `<p class="chat-menu-empty">${esc(tr(f ? 'chat.pick-none' : 'chat.no-model'))}</p>`}</div>` +
      (c.effortOk
        ? `<p class="chat-pick-h">${esc(tr('chat.sel-effort'))}</p>${seg('effort', tr('chat.sel-effort'), [
            ['', tr('chat.eff-default'), !c.effort],
            ['low', tr('chat.eff-low'), c.effort === 'low'],
            ['medium', tr('chat.eff-medium'), c.effort === 'medium'],
            ['high', tr('chat.eff-high'), c.effort === 'high'],
          ])}`
        : '') +
      `<p class="chat-pick-h">${esc(tr('chat.sel-mode'))}</p>${seg('mode', tr('chat.sel-mode'), [
        ['auto', tr('chat.mode-auto'), c.mode === 'auto', tr('chat.mode-auto-tip')],
        ['manual', tr('chat.mode-manual'), c.mode === 'manual', tr('chat.mode-manual-tip')],
      ])}`;
  }
  function paintSel() {
    if (!st) {
      pickBtn.textContent = '';
      pickBtn.disabled = true;
      return;
    }
    const c = chosen();
    pickBtn.disabled = false;
    const label = `${st.providers[c.provider].label} · ${c.model || tr('chat.no-model')}`;
    pickBtn.innerHTML = `<span class="chat-pick-name">${esc(c.model || tr('chat.no-model'))}</span>${c.mode === 'manual' ? `<span class="chat-pick-tag">${esc(tr('chat.mode-manual'))}</span>` : ''}<span class="chat-pick-caret" aria-hidden="true">${icons.chevronDown}</span>`;
    pickBtn.setAttribute('aria-label', `${tr('chat.sel-model')}: ${label}`);
    pickBtn.dataset.tip = label;
    $('#chat-model').textContent = label;
    if (!pickMenu.hidden) paintPick();
    if (shownLimit && shownLimit.provider !== c.provider) paintLimit(null); // a limit belongs to the provider that reported it
  }
  pickBtn.addEventListener('click', () => (pickMenu.hidden ? openPick() : closePick(true)));
  pickQ.addEventListener('input', paintPick);
  selEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePick(true);
    }
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!pickMenu.hidden && !selEl.contains(e.target)) closePick();
    },
    true,
  );
  pickMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel]');
    if (!b) return;
    const k = b.dataset.sel,
      v = b.dataset.value;
    if (k === 'provider') sel = { ...sel, provider: v, model: '', effort: '' };
    else sel = { ...sel, [k]: v };
    paintSel();
    input.disabled = !ready();
    if (k === 'model') closePick(true);
    else pickBody.querySelector(`[data-sel="${k}"][data-value="${CSS.escape(v)}"]`)?.focus();
  });

  /* ---------- context chips and the + menu ---------- */
  const chipsEl = $('#chat-chips'),
    plus = $('#chat-plus'),
    plusMenu = $('#chat-plus-menu');
  function paintChips() {
    const all = [
      ...chips.map((c, i) => ({ i, label: c.open ? tr('chat.chip-open') : c.path, kind: c.open ? 'open' : 'note' })),
      ...(convInstr ? [{ i: -1, label: tr('chat.chip-instr'), kind: 'instr' }] : []),
      ...(convProject ? [{ i: -2, label: tr('chat.chip-project', { name: convProject.name }), kind: 'project' }] : []),
    ];
    chipsEl.hidden = !all.length && !media.length;
    chipsEl.innerHTML =
      media
        .map(
          (m, i) =>
            `<span class="chat-chip" data-kind="file">${m.url ? `<img class="chat-chip-thumb" src="${esc(m.url)}" alt="">` : ''}<span class="chat-chip-name" title="${esc(m.file.name)}">${esc(m.file.name)}</span><button type="button" class="chat-chip-x" data-media="${i}" aria-label="${esc(tr('chat.chip-remove', { name: m.file.name }))}">×</button></span>`,
        )
        .join('') +
      all
        .map(
          (c) =>
            `<span class="chat-chip" data-kind="${c.kind}"><span class="chat-chip-name" title="${esc(c.label)}">${esc(c.label)}</span><button type="button" class="chat-chip-x" data-chip="${c.i}" aria-label="${esc(tr('chat.chip-remove', { name: c.label }))}">×</button></span>`,
        )
        .join('');
  }
  chipsEl.addEventListener('click', (e) => {
    const m = e.target.closest('[data-media]');
    if (m) {
      const x = media.splice(Number(m.dataset.media), 1)[0];
      if (x?.url) URL.revokeObjectURL(x.url);
      paintChips();
      input.focus();
      return;
    }
    const b = e.target.closest('[data-chip]');
    if (!b) return;
    const i = Number(b.dataset.chip);
    if (i === -2) convProject = null;
    else if (i < 0) convInstr = '';
    else chips.splice(i, 1);
    paintChips();
    input.focus();
  });

  /* ---------- attached files (#457): only the kinds the chosen model takes ---------- */
  const EXT = {
    image: 'png jpg jpeg gif webp',
    pdf: 'pdf',
    audio: 'mp3 wav aac flac ogg m4a',
    video: 'mp4 mov webm mpeg mpg avi',
    text: 'txt md csv json log',
  };
  const mediaKind = (name) => {
    const x = String(name).split('.').pop().toLowerCase();
    return Object.keys(EXT).find((k) => EXT[k].split(' ').includes(x)) || null;
  };
  const accepted = () => st?.providers?.[chosen().provider]?.attach || [];
  const b64 = (f) =>
    new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1] || '');
      r.onerror = () => no(new Error(tr('chat.file-unreadable', { name: f.name })));
      r.readAsDataURL(f);
    });
  function clearMedia() {
    for (const x of media.splice(0)) if (x.url) URL.revokeObjectURL(x.url);
  }
  const MB = 1024 * 1024,
    MAX = { image: 5, pdf: 10, audio: 15, video: 15, text: 0.5 }; // the same limits as the main process, checked before a big file is read
  function addFiles(list) {
    const ok = accepted();
    for (const file of list) {
      const kind = mediaKind(file.name);
      if (media.length >= 5) {
        toast(tr('chat.files-max'));
        break;
      }
      if (!kind) {
        toast(tr('chat.file-kind', { name: file.name }), { kind: 'error' });
        continue;
      }
      if (!ok.includes(kind)) {
        toast(ok.length ? tr('chat.file-model', { name: file.name, kinds: ok.map((k) => tr(`chat.kind-${k}`)).join(', ') }) : tr('chat.file-none'), {
          kind: 'error',
        });
        continue;
      }
      if (file.size > MAX[kind] * MB) {
        toast(tr('chat.file-big', { name: file.name, mb: MAX[kind] }), { kind: 'error' });
        continue;
      }
      if (media.reduce((n, x) => n + x.file.size, file.size) > 18 * MB) {
        toast(tr('chat.file-total'), { kind: 'error' });
        continue;
      }
      media.push({ file, kind, url: kind === 'image' ? URL.createObjectURL(file) : '' });
    }
    paintChips();
  }
  const fileEl = $('#chat-file');
  fileEl.addEventListener('change', () => {
    addFiles([...fileEl.files]);
    fileEl.value = '';
    input.focus();
  });
  const form = $('#chat-form');
  const NOTE_DRAG = 'application/x-folio-note';
  form.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files') || e.dataTransfer?.types?.includes(NOTE_DRAG)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      form.classList.add('is-drop');
    }
  });
  form.addEventListener('dragleave', (e) => {
    if (!form.contains(e.relatedTarget)) form.classList.remove('is-drop');
  });
  form.addEventListener('drop', (e) => {
    form.classList.remove('is-drop');
    const note = e.dataTransfer?.getData(NOTE_DRAG); // a page dragged from the tree becomes a context chip, like one picked with @
    if (note && !e.dataTransfer.files?.length) {
      e.preventDefault();
      if (chips.some((x) => x.path === note)) return;
      if (chips.length >= 5) {
        toast(tr('chat.chips-max'));
        return;
      }
      chips.push({ path: note });
      paintChips();
      input.focus();
      return;
    }
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    addFiles([...e.dataTransfer.files]);
  });
  input.addEventListener('paste', (e) => {
    const fs = [...(e.clipboardData?.files || [])];
    if (fs.length) {
      e.preventDefault();
      addFiles(fs);
    }
  });
  /* ---------- dictation: spoken words land in the message box; sending stays the person's own act, so a spoken request runs through the same tools and approvals as a typed one ---------- */
  const micBtn = $('#chat-mic');
  const dictation = createDictation({
    api: folio.captions,
    onText: (text) => {
      const v = input.value;
      input.value = v + (v && !/\s$/.test(v) ? ' ' : '') + text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.setSelectionRange(input.value.length, input.value.length);
    },
    onPhase: (p) => {
      micBtn.setAttribute('aria-pressed', String(p !== 'off'));
      micBtn.setAttribute('aria-busy', String(p === 'starting'));
      micBtn.dataset.phase = p;
      const l = tr(p !== 'off' ? 'chat.dictate-stop' : 'chat.dictate');
      micBtn.setAttribute('aria-label', l);
      micBtn.dataset.tip = l;
    },
    onNotice: (n) => {
      if (n.kind === 'not-installed')
        toast(tr('chat.dictate-not-installed', { size: `${Math.round((n.bytes || 0) / 2 ** 20)} MB` }), {
          action: [tr('captions.open-settings'), () => openSettings('features')],
        });
      else
        toast(
          n.kind === 'unsupported'
            ? tr('chat.dictate-unsupported')
            : n.kind === 'meeting'
              ? tr('chat.dictate-meeting')
              : n.kind === 'mic'
                ? tr('chat.dictate-mic', { err: n.err })
                : n.text || tr('chat.dictate-error'),
          { kind: 'error' },
        );
    },
  });
  micBtn.addEventListener('click', () => {
    dictation.toggle();
    input.focus();
  });
  const closePlus = () => {
    plusMenu.hidden = true;
    plus.setAttribute('aria-expanded', 'false');
  };
  let webBusy = false,
    projSeq = 0;
  /** the workspace's projects in the + menu: choosing one binds this conversation to it (its instructions join the prompt) */
  async function paintProjects() {
    const box = $('#chat-plus-projects'),
      mine = ++projSeq;
    let list = [];
    try {
      list = await folio.chat.projects();
    } catch {
      /* the menu works without it */
    }
    if (mine !== projSeq) return;
    box.hidden = !list.length;
    box.innerHTML = list.length
      ? `<p class="chat-pick-h">${esc(tr('chat.project-h'))}</p>` +
        list
          .map(
            (p) =>
              `<button type="button" role="menuitemradio" aria-checked="${convProject?.path === p.path}" data-plus="project" data-path="${esc(p.path)}" data-name="${esc(p.name)}">${esc(p.name)}</button>`,
          )
          .join('')
      : '';
  }
  /** tools for this conversation only, in the + menu: the ones switched off in Settings are not listed; the choice is saved with the conversation */
  function paintTools() {
    const list = (st?.tools || []).filter((t) => !(st.config.toolsOff || []).includes(t.name)),
      box = $('#chat-plus-tools-list'),
      sum = $('#chat-plus-tools-sum');
    const off = list.filter((t) => convOff.has(t.name)).length;
    sum.textContent = off ? tr('chat.ctools-some', { n: off }) : tr('chat.ctools-all');
    box.innerHTML = list
      .map(
        (t) =>
          `<label class="chat-ctool"><input type="checkbox" data-ctool="${esc(t.name)}" ${convOff.has(t.name) ? '' : 'checked'}> <span>${esc(t.title)}</span></label>`,
      )
      .join('');
  }
  /** the documents this conversation's project has produced, in the + menu: a click opens one */
  let artSeq = 0;
  async function paintArtifacts() {
    const box = $('#chat-plus-artifacts'),
      mine = ++artSeq,
      want = convProject?.path;
    let list = [];
    if (convProject)
      try {
        list = await folio.chat.projectArtifacts(convProject.path);
      } catch {
        /* the menu works without it */
      }
    if (mine !== artSeq || want !== convProject?.path) return; // another project was chosen while this one loaded
    box.hidden = !list.length;
    box.innerHTML = list.length
      ? `<p class="chat-pick-h">${esc(tr('chat.proj-art-h'))}</p>` +
        list
          .map((a) => `<button type="button" role="menuitem" data-plus="art-open" data-path="${esc(a.path)}" title="${esc(a.path)}">${esc(a.name)}</button>`)
          .join('')
      : '';
  }
  /** scheduled tasks in the + menu: a task is started by the person (it is read-only), "due" says it has not run today or this week */
  let taskSeq = 0,
    dueTold = false; // said once per window, not on every visit
  async function paintTasks() {
    const box = $('#chat-plus-tasks'),
      mine = ++taskSeq;
    let list = [];
    try {
      list = await folio.chat.tasks();
    } catch {
      /* the menu works without it */
    }
    if (mine !== taskSeq) return;
    box.innerHTML =
      `<p class="chat-pick-h">${esc(tr('chat.tasks-h'))}</p>` +
      list
        .map(
          (t) =>
            `<span class="chat-task"><button type="button" role="menuitem" data-plus="task-run" data-id="${esc(t.id)}">${esc(t.title)} <span class="chat-task-when">${esc(tr(t.every === 'weekly' ? 'chat.task-weekly' : 'chat.task-daily'))}${t.due ? ' · ' + esc(tr('chat.task-due')) : ''}</span></button><button type="button" class="icon-btn" role="menuitem" data-plus="task-del" data-id="${esc(t.id)}" aria-label="${esc(tr('chat.task-remove', { name: t.title }))}" data-tip="${esc(tr('chat.task-remove', { name: t.title }))}">${icons.trash}</button></span>`,
        )
        .join('') +
      `<button type="button" role="menuitem" data-plus="task-new" data-every="daily">${esc(tr('chat.task-new-daily'))}</button><button type="button" role="menuitem" data-plus="task-new" data-every="weekly">${esc(tr('chat.task-new-weekly'))}</button>`;
    return list;
  }
  async function runTask(id) {
    await showing.catch(() => {});
    if (busy) {
      toast(tr('chat.ask-busy'), { kind: 'error' });
      return;
    }
    try {
      await folio.chat.newChat();
      await showConversation(null);
      setBusy(true);
      await folio.chat.taskRun(id);
    } catch (e) {
      const seq = turnSeq;
      toast(e.message, { kind: 'error' });
      setBusy(false);
      refresh()
        .catch(() => {})
        .then(() => {
          if (seq === turnSeq) turnActions();
        });
    }
  }
  const paintWeb = () => {
    const on = !!st?.config?.web,
      b = $('#chat-plus-web');
    b.setAttribute('aria-checked', String(on));
    b.textContent = tr(on ? 'chat.web-menu-on' : 'chat.web-menu-off');
  };
  plus.addEventListener('click', () => {
    paintWeb();
    paintTools();
    paintArtifacts();
    paintProjects();
    paintTasks();
    $('#chat-plus-file').hidden = !accepted().length;
    const show = plusMenu.hidden;
    plusMenu.hidden = !show;
    plus.setAttribute('aria-expanded', String(show));
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!plusMenu.hidden && !plusMenu.contains(e.target) && !plus.contains(e.target)) closePlus();
    },
    true,
  );
  plusMenu.addEventListener('change', (e) => {
    const b = e.target.closest('[data-ctool]');
    if (!b) return;
    if (b.checked) convOff.delete(b.dataset.ctool);
    else convOff.add(b.dataset.ctool);
    const off = [...$('#chat-plus-tools-list').querySelectorAll('[data-ctool]')].filter((x) => !x.checked).length;
    $('#chat-plus-tools-sum').textContent = off ? tr('chat.ctools-some', { n: off }) : tr('chat.ctools-all');
  });
  plusMenu.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-plus]');
    if (!b) return;
    closePlus();
    const a = b.dataset.plus;
    if (a === 'web') {
      if (webBusy) return;
      webBusy = true;
      try {
        await folio.chat.config({ web: !st.config.web });
        await refresh();
        plus.focus();
        toast(tr(st.config.web ? 'chat.web-on' : 'chat.web-off'));
      } catch (er) {
        toast(er.message, { kind: 'error' });
      } finally {
        webBusy = false;
      }
      return;
    }
    if (a === 'file') {
      fileEl.click();
      return;
    }
    if (a === 'art-open') {
      openNote(b.dataset.path);
      return;
    }
    if (a === 'task-run') {
      input.focus();
      await runTask(b.dataset.id);
      return;
    }
    if (a === 'task-del') {
      const name = b.closest('.chat-task')?.querySelector('[data-plus=task-run]')?.firstChild?.textContent.trim() || '';
      if (!(await confirm({ title: tr('chat.task-remove', { name }), body: tr('chat.task-remove-body'), action: tr('chat.delete'), danger: true }))) return;
      try {
        await folio.chat.taskRemove(b.dataset.id);
        toast(tr('chat.task-removed'));
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
      return;
    }
    if (a === 'task-new') {
      const t = await prompt({
        title: tr(b.dataset.every === 'weekly' ? 'chat.task-new-weekly' : 'chat.task-new-daily'),
        label: tr('chat.task-label'),
        value: '',
        hint: tr('chat.task-hint'),
        action: tr('chat.save'),
        validate: false,
      });
      if (!t?.trim()) return;
      try {
        await folio.chat.taskSave({ prompt: t, every: b.dataset.every });
        toast(tr('chat.task-saved'));
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
      return;
    }
    if (a === 'project') {
      convProject = convProject?.path === b.dataset.path ? null : { path: b.dataset.path, name: b.dataset.name };
      paintChips();
      input.focus();
      return;
    }
    if (a === 'open') {
      if (!chips.some((x) => x.open) && chips.length < 5) chips.push({ open: true });
      else if (!chips.some((x) => x.open)) toast(tr('chat.chips-max'));
      paintChips();
      input.focus();
    } else if (a === 'note') {
      const at = input.selectionStart ?? input.value.length,
        ins = at && !/\s/.test(input.value[at - 1]) ? ' @' : '@';
      input.value = input.value.slice(0, at) + ins + input.value.slice(at);
      const pos = at + ins.length;
      input.focus();
      input.setSelectionRange(pos, pos);
      await suggest();
      chipPick = !pop.hidden;
    } else if (a === 'instr') {
      const t = await prompt({
        title: tr('chat.add-instr'),
        label: tr('chat.instr-label'),
        value: convInstr,
        hint: tr('chat.instr-hint'),
        action: tr('chat.save'),
        allowEmpty: true,
        validate: false,
      });
      if (t == null) return;
      convInstr = t.trim().slice(0, 2000);
      paintChips();
      input.focus();
    }
  });

  /* ---------- @ suggestions in the composer ---------- */
  const pop = $('#chat-mention');
  let popItems = [],
    popAt = 0,
    popSeq = 0,
    popFrom = 0;
  function closeMention() {
    chipPick = false;
    pop.hidden = true;
    popItems = [];
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
  }
  function paintMention() {
    pop.innerHTML = popItems
      .map((p, i) => `<button type="button" role="option" id="chat-mention-${i}" data-mention="${i}" aria-selected="${i === popAt}">${esc(p)}</button>`)
      .join('');
    input.setAttribute('aria-activedescendant', `chat-mention-${popAt}`);
  }
  async function suggest() {
    const at = mentionAt(input.value, input.selectionStart ?? input.value.length);
    const seq = ++popSeq;
    if (!at) return closeMention();
    let list = [];
    try {
      list = await folio.chat.mentions(at.prefix);
    } catch {
      /* no suggestions */
    }
    if (seq !== popSeq || !list.length) return seq === popSeq ? closeMention() : undefined;
    popItems = list;
    popAt = 0;
    popFrom = at.from;
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    paintMention();
  }
  function pickMention(i) {
    const p = popItems[i];
    if (p == null) return;
    const caret = input.selectionStart ?? input.value.length;
    if (chipPick) {
      input.value = input.value.slice(0, popFrom) + input.value.slice(caret);
      input.setSelectionRange(popFrom, popFrom);
      closeMention();
      if (!chips.some((x) => x.path === p) && chips.length < 5) chips.push({ path: p });
      else if (chips.length >= 5) toast(tr('chat.chips-max'));
      paintChips();
      grow();
      input.focus();
      return;
    }
    const ins = /\s/.test(p) ? `@"${p}" ` : `@${p} `;
    input.value = input.value.slice(0, popFrom) + ins + input.value.slice(caret);
    const pos = popFrom + ins.length;
    input.setSelectionRange(pos, pos);
    closeMention();
    grow();
    input.focus();
  }
  pop.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the caret in the composer
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mention]');
    if (b) pickMention(Number(b.dataset.mention));
  });
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'chat-mention');
  const grow = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 200) + 'px';
    input.style.overflowY = input.scrollHeight > 200 ? 'auto' : 'hidden';
  };
  input.addEventListener('input', () => {
    grow();
    suggest();
  });
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement !== input) closeMention();
    }, 120),
  );
  input.addEventListener('keydown', (e) => {
    if (!pop.hidden && popItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        popAt = (popAt + (e.key === 'ArrowDown' ? 1 : popItems.length - 1)) % popItems.length;
        paintMention();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        e.preventDefault();
        pickMention(popAt);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMention();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(input.value);
    }
  });
  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    send(input.value);
  });
  $('#chat-stop').onclick = () => folio.chat.stop().catch(() => {});
  $('#chat-layout').onclick = () => setLayout(getLayout() === 'full' ? 'dock' : 'full');
  $('#chat-new').onclick = async () => {
    try {
      await folio.chat.newChat();
      await showConversation(null);
      await refresh();
      input.focus();
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
  };
  /* ---------- the archive: search, pin, rename, archive, delete; loaded in pages ---------- */
  const PAGE = 30;
  const when = (t) => {
    const d = new Date(t),
      now = new Date();
    return d.toDateString() === now.toDateString()
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  function closeArchive() {
    const m = document.querySelector('.chat-archive:not(.chat-side-list)');
    if (!m) return;
    m.remove();
    document.removeEventListener('pointerdown', m._close, true);
  }
  /** the list of conversations: search, tabs, pages of 30 and the row actions. In the popover (narrow window) and in the sidebar (full screen) alike; `side` adds the day groups. Returns { reload }. */
  function mountArchive(m, side) {
    m.innerHTML = `<div class="chat-archive-head">${side ? `<button class="btn chat-side-new" type="button" id="chat-side-new">${icons.plus}<span>${esc(tr('chat.new'))}</span></button>` : ''}<input class="input" type="search" id="chat-q" placeholder="${esc(tr('chat.search'))}" aria-label="${esc(tr('chat.search'))}" autocomplete="off" spellcheck="false">
      <div class="chat-archive-tabs" role="tablist"><button type="button" role="tab" data-tab="active" aria-selected="true">${esc(tr('chat.tab-active'))}</button><button type="button" role="tab" data-tab="archived" aria-selected="false">${esc(tr('chat.tab-archived'))}</button></div></div>
      <div class="chat-archive-list" role="list"></div><button class="btn btn-quiet chat-archive-more" type="button" hidden>${esc(tr('chat.load-more'))}</button>`;
    const list = m.querySelector('.chat-archive-list'),
      more = m.querySelector('.chat-archive-more'),
      q = m.querySelector('#chat-q');
    let tab = 'active',
      offset = 0,
      gen = 0,
      timer = 0,
      lastGroup = '';
    const row = (c) => `<div class="chat-archive-row" role="listitem" data-id="${esc(c.id)}" ${c.id === convId ? 'aria-current="true"' : ''}>
        <button type="button" class="chat-archive-open" data-conv="${esc(c.id)}"><span class="chat-archive-title">${c.pinned ? `<span class="chat-archive-pin" aria-label="${esc(tr('chat.pinned'))}">${icons.pin || '★'}</span>` : ''}<span class="chat-archive-name">${esc(c.title || tr('chat.untitled'))}</span>${c.projectName ? `<span class="chat-archive-proj" title="${esc(c.project)}">${esc(c.projectName)}</span>` : ''}</span>
          <span class="chat-archive-meta">${esc(when(c.updated))}${c.preview ? ' · ' + esc(c.preview) : ''}</span></button>
        <span class="chat-archive-acts"><button class="icon-btn" type="button" data-act="pin" aria-pressed="${c.pinned}" aria-label="${esc(tr(c.pinned ? 'chat.unpin' : 'chat.pin'))}" data-tip="${esc(tr(c.pinned ? 'chat.unpin' : 'chat.pin'))}">★</button>
          <button class="icon-btn" type="button" data-act="rename" aria-label="${esc(tr('chat.rename'))}" data-tip="${esc(tr('chat.rename'))}">✎</button>
          <button class="icon-btn" type="button" data-act="archive" aria-label="${esc(tr(c.archived ? 'chat.restore' : 'chat.archive'))}" data-tip="${esc(tr(c.archived ? 'chat.restore' : 'chat.archive'))}">${c.archived ? '↩' : '▤'}</button>
          <button class="icon-btn" type="button" data-act="delete" aria-label="${esc(tr('chat.delete'))}" data-tip="${esc(tr('chat.delete'))}">${icons.close}</button></span></div>`;
    const byId = new Map();
    async function load(reset, keep = 0) {
      const my = ++gen;
      if (reset) {
        offset = 0;
        lastGroup = '';
        list.innerHTML = '';
        byId.clear();
      }
      let r;
      try {
        r = await folio.chat.list({ q: q.value, archived: tab === 'archived', offset, limit: Math.max(PAGE, keep) });
      } catch (e) {
        toast(e.message, { kind: 'error' });
        return;
      }
      if (my !== gen) return; // a newer search or tab is on its way
      const grouped = side && tab === 'active' && !q.value.trim();
      let html = '';
      for (const c of r.items) {
        byId.set(c.id, c);
        if (grouped) {
          const g = groupOf(c);
          if (g !== lastGroup) {
            html += `<p class="chat-side-group" role="presentation" data-group="${g}">${esc(tr(GROUP[g]))}</p>`;
            lastGroup = g;
          }
        }
        html += row(c);
      }
      list.insertAdjacentHTML('beforeend', html);
      offset += r.items.length;
      more.hidden = offset >= r.total;
      if (!r.total)
        list.innerHTML = `<p class="chat-menu-empty">${esc(tr(q.value.trim() ? 'chat.no-match' : tab === 'archived' ? 'chat.no-archived' : 'chat.no-conversations'))}</p>`;
      m.querySelector('[data-tab=archived]').textContent = `${tr('chat.tab-archived')}${r.archivedCount ? ` (${r.archivedCount})` : ''}`;
    }
    q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => load(true), 200);
    });
    more.onclick = () => load(false);
    m.querySelector('.chat-archive-tabs').onclick = (ev) => {
      const b = ev.target.closest('[data-tab]');
      if (!b) return;
      tab = b.dataset.tab;
      m.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      load(true);
    };
    m.querySelector('#chat-side-new')?.addEventListener('click', () => $('#chat-new').click());
    m.onclick = async (ev) => {
      const rowEl = ev.target.closest('.chat-archive-row');
      if (!rowEl) return;
      const id = rowEl.dataset.id,
        c = byId.get(id);
      const act = ev.target.closest('[data-act]')?.dataset.act;
      try {
        if (!act) {
          if (ev.target.closest('[data-conv]')) {
            if (!side) closeArchive();
            await showConversation(await folio.chat.open(id));
            await refresh();
            if (side) input.focus();
          }
          return;
        }
        if (act === 'pin') await folio.chat.pin(id, !c.pinned);
        else if (act === 'archive') await folio.chat.archive(id, !c.archived);
        else if (act === 'rename') {
          const to = await prompt({ title: tr('chat.rename'), label: tr('chat.name'), value: c.title, action: tr('chat.rename') });
          if (to == null) return;
          await folio.chat.rename(id, to);
        } else if (act === 'delete') {
          if (
            !(await confirm({
              title: tr('chat.delete-title'),
              body: tr('chat.delete-body', { title: c.title || tr('chat.untitled') }),
              action: tr('chat.delete'),
              danger: true,
            }))
          )
            return;
          await folio.chat.delete(id);
          if (convId === id) await showConversation(null);
        }
        await refresh();
        await load(true);
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
    };
    load(true);
    return { reload: () => load(true, offset), focus: () => q.focus() };
  }
  $('#chat-history').onclick = () => {
    if (document.querySelector('.chat-archive:not(.chat-side-list)')) return closeArchive();
    const m = document.createElement('div');
    m.className = 'chat-archive';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', tr('chat.conversations'));
    root.appendChild(m);
    const close = (ev) => {
      if (!m.contains(ev.target) && ev.target.closest?.('#chat-history, #sheet-prompt') == null) closeArchive();
    };
    m._close = close;
    setTimeout(() => document.addEventListener('pointerdown', close, true));
    m.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        closeArchive();
        $('#chat-history').focus();
      }
    });
    mountArchive(m, false).focus();
  };
  /* the sidebar: the same list, always there while the chat has the whole window and room for it */
  let side = null;
  const wantSide = () => getLayout() === 'full' && window.innerWidth >= 860;
  function paintSide() {
    const on = wantSide();
    root.dataset.side = String(on);
    $('#chat-history').hidden = on;
    if (on) {
      closeArchive();
      if (!side) {
        const m = document.createElement('nav');
        m.className = 'chat-archive chat-side-list';
        m.setAttribute('aria-label', tr('chat.conversations'));
        root.prepend(m);
        side = { el: m, ...mountArchive(m, true) };
      }
    } else if (side) {
      if (side.el.contains(document.activeElement)) input.focus();
      side.el.remove();
      side = null;
    }
  }
  let sideTimer = 0;
  const sideReload = () => {
    if (!side) return;
    clearTimeout(sideTimer);
    sideTimer = setTimeout(() => side?.reload(), 150);
  };
  window.addEventListener('resize', () => {
    if (wantSide() !== !!side) paintSide();
    if (!wantPanel()) panel.close();
  });
  const focusSearch = () => {
    if (side) {
      side.focus();
      return true;
    }
    return false;
  };
  root.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey) return;
    if (e.shiftKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      $('#chat-new').click();
    } else if (!e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!focusSearch()) {
        const pop = document.querySelector('.chat-archive:not(.chat-side-list) #chat-q');
        if (pop) pop.focus();
        else $('#chat-history').click();
      }
    }
  });
  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-settings]')) openSettings('chat');
    else if (t.closest('[data-allow]')) {
      try {
        await folio.setSettings({ allowWrite: true });
        await refresh();
        host.dispatchEvent(new CustomEvent('folio:allow-write'));
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
    } else if (t.closest('[data-idea]')) {
      input.value = t.closest('[data-idea]').dataset.idea;
      grow();
      input.focus();
    } else if (t.closest('[data-skip]')) {
      const b = t.closest('[data-skip]');
      b.disabled = true;
      folio.chat.skip(b.dataset.skip).catch(() => {});
    } else if (t.closest('[data-edit]')) editInline(t.closest('[data-edit]').dataset.edit);
    else if (t.closest('[data-err]')) errorAction(t.closest('[data-err]').dataset.err, t.closest('.chat-errcard'));
    else if (t.closest('.chat-code-copy')) {
      const b = t.closest('.chat-code-copy');
      copy(b.parentElement.querySelector('pre').textContent, b);
    } else if (t.closest('[data-ai-act]')) {
      const b = t.closest('[data-ai-act]'),
        a = b.closest('.chat-ai-actions').previousElementSibling,
        k = b.dataset.aiAct;
      if (k === 'md') copy(a.dataset.md, b);
      else if (k === 'text') copy(plain(a), b);
      else if (k === 'note') saveAsNote(a.dataset.md);
      else if (k === 'branch') {
        let u = a;
        while (u && !u.matches('.chat-user[data-index]')) u = u.previousElementSibling;
        if (u && !busy)
          folio.chat.fork(Number(u.dataset.index)).then(
            async (c) => {
              await showConversation(c);
              refresh().catch(() => {});
              toast(tr('chat.branched'));
            },
            (e) => toast(e.message, { kind: 'error' }),
          );
      } else if (k === 'regen') {
        const u = [...log.querySelectorAll('.chat-user[data-index]')].pop();
        if (u && !busy) send(u.dataset.text || '', { index: Number(u.dataset.index) });
      }
    } else if (t.closest('[data-retry]')) {
      const i = Number(t.closest('[data-retry]').dataset.retry);
      send(log.querySelector(`.chat-user[data-index="${i}"]`)?.dataset.text || '', { index: i });
    } else if (t.closest('[data-review-turn]')) toggleReview(t.closest('[data-review-turn]'));
    else if (t.closest('[data-review-act]')) settleChange(t.closest('[data-review-act]'));
    else if (t.closest('[data-undo-turn]')) {
      const b = t.closest('[data-undo-turn]');
      const i = Number(b.dataset.undoTurn);
      b.disabled = true;
      try {
        const r = await folio.chat.undoTurn(i);
        changes = r.changes || {};
        changedRow(i, changes[i] || 0);
        const left = r.conflicts.length + r.tooBig.length + r.failed.length;
        toast(
          left
            ? tr('chat.undone-partly', {
                done: r.restored.length + r.removed.length,
                left,
                paths: [...r.conflicts, ...r.tooBig, ...r.failed.map((f) => f.path)].slice(0, 3).join(', '),
              })
            : tr('chat.undone', { n: r.restored.length + r.removed.length }),
          left ? { kind: 'error' } : undefined,
        );
        host.dispatchEvent(new CustomEvent('folio:tree-dirty'));
      } catch (er) {
        b.disabled = false;
        toast(er.message, { kind: 'error' });
      }
    } else if (t.closest('.chat-artifact-open') && wantPanel() && ['note', 'slides', 'board', 'sheet'].includes(kindOf(t.closest('[data-open]').dataset.open)))
      panel.show(t.closest('[data-open]').dataset.open, t.closest('.chat-artifact-open'));
    else if (t.closest('[data-open]')) openNote(t.closest('[data-open]').dataset.open);
    else if (t.closest('[data-restore]')) {
      const b = t.closest('[data-restore]');
      b.disabled = true;
      try {
        const rel = await folio.untrash(b.dataset.restore);
        b.outerHTML = `<span class="chat-step-detail">${esc(tr('chat.restored', { path: rel }))}</span>`;
        host.dispatchEvent(new CustomEvent('folio:tree-dirty'));
      } catch (er) {
        b.disabled = false;
        toast(er.message, { kind: 'error' });
      }
    }
  });

  return {
    show() {
      return (showing = showing
        .catch(() => {})
        .then(async () => {
          await refresh();
          const cur = await folio.chat.current().catch(() => null);
          if (cur && cur.id !== convId) await showConversation(cur);
          else if (!convId && !log.children.length) empty();
          if (!input.disabled) input.focus();
          folio.chat
            .tasks()
            .then((l) => {
              const n = l.filter((t) => t.due).length;
              if (n && !dueTold) {
                dueTold = true;
                toast(tr('chat.tasks-due', { n }));
              }
            })
            .catch(() => {});
        }));
    },
    refresh,
    paintLayoutBtn,
    /** Ask AI on a selection: the chat agent works on it in the current conversation (or a new one). Resolves true when the turn started. */
    async ask(p) {
      await showing.catch(() => {}); // a conversation still being loaded by the switch to Chat finishes first, so it cannot replace this one
      await refresh();
      if (busy) {
        toast(tr('chat.ask-busy'), { kind: 'error' });
        return false;
      }
      try {
        const keep = { ...sel },
          keepOff = [...convOff],
          was = convId; // choices made in the composer and not yet sent
        if (p.fresh) {
          await folio.chat.newChat();
          await showConversation(null);
        } else {
          await showConversation(await folio.chat.current().catch(() => null));
          if (convId === was) {
            sel = keep;
            paintSel();
            convOff.clear();
            for (const n of keepOff) convOff.add(n);
          }
        }
        setBusy(true); // the stop button is there while the provider starts and the context is prepared
        await folio.chat.ask({
          path: p.path,
          instruction: p.instruction,
          selection: p.selection,
          line: p.line,
          fresh: !!p.fresh,
          workspace: p.workspace,
          select: p.fresh ? undefined : sel,
          toolsOff: p.fresh ? undefined : keepOff,
        }); // a new conversation starts from the defaults, not from this one's choice
        return true;
      } catch (e) {
        const seq = turnSeq;
        toast(e.message, { kind: 'error' });
        setBusy(false);
        refresh()
          .catch(() => {})
          .then(() => {
            if (seq === turnSeq) turnActions();
          });
        return false;
      } // refresh() leaves the buttons to a turn that started meanwhile
    },
    reset() {
      dictation.stop();
      chips.length = 0;
      clearMedia();
      convInstr = '';
      convOff.clear();
      sel = {};
      paintSel();
      paintChips();
      drafts.clear();
      closeArchive();
      panel.close();
      side?.el.remove();
      side = null;
      view++;
      convId = null;
      log.innerHTML = '';
      empty();
    },
  };
}

/* ---------- Settings → AI chat: models on this computer ---------- */
const gbOf = (b) => (b / 2 ** 30).toFixed(1);
async function renderLocal(el, { folio, st, confirm, reload }) {
  const L = await folio.chat.local.state();
  const busy = L.models.some((m) => ['queued', 'downloading', 'verifying', 'unpacking'].includes(m.state));
  const row = (m) => {
    const rec = m.id === L.recommended, chosen = m.id === L.chosen && m.state === 'ready';
    const fit = m.fit === 'slow' ? tr('chatlocal.slow') : '';
    const action =
      m.state === 'ready'
        ? `<button class="btn ${chosen ? '' : 'btn-primary'}" type="button" data-use="${esc(m.id)}" ${chosen ? 'disabled' : ''}>${esc(chosen ? tr('chatlocal.in-use') : tr('chatlocal.use'))}</button><button class="btn" type="button" data-rm="${esc(m.id)}">${esc(tr('chatlocal.remove'))}</button>`
        : ['queued', 'downloading', 'verifying', 'unpacking'].includes(m.state)
          ? `<button class="btn" type="button" data-cancel>${esc(tr('chatlocal.cancel'))}</button>`
          : m.fit === 'no'
            ? `<span class="row-sub">${esc(tr('chatlocal.too-big'))}</span>`
            : `<button class="btn ${rec ? 'btn-primary' : ''}" type="button" data-get="${esc(m.id)}">${esc(tr('chatlocal.get', { size: gbOf(m.bytes) }))}</button>`;
    const pct = m.state === 'downloading' && m.done ? ` · ${Math.round((m.done / m.bytes) * 100)}%` : ''; // a number the code computed, then escaped like everything else
    return `<div class="row"><div class="row-main"><span class="row-title">${esc(m.name)}${rec ? ` <span class="chip">${esc(tr('chatlocal.recommended'))}</span>` : ''}</span>
      <span class="row-sub">${esc(m.note)} ${esc(tr('chatlocal.needs', { ram: m.ramGB, license: m.license }))} ${esc(fit)}${esc(pct)}</span></div>${action}</div>`;
  };
  el.innerHTML = `<h3>${esc(tr('chat.settings-title'))}</h3><p class="group-note">${esc(tr('chat.settings-note'))}</p><div class="rows">
    <div class="row"><div class="row-main"><label class="row-title" for="cs-provider">${esc(tr('chat.provider'))}</label></div>
      <select class="select" id="cs-provider">${Object.entries(st.providers).map(([id, v]) => `<option value="${id}" ${id === st.config.provider ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    <div class="row"><div class="row-main"><span class="row-title">${esc(tr('chatlocal.your-computer'))}</span><span class="row-sub">${esc(tr('chatlocal.facts', { cores: L.facts.cores, ram: L.facts.ramGB, disk: L.facts.freeDiskGB ?? '?' }))}</span></div></div>
    ${L.models.map(row).join('') || `<div class="row"><span class="row-sub">${esc(tr('chatlocal.none'))}</span></div>`}
    <div class="row"><div class="row-main"><span class="row-sub" id="cs-status" role="status" aria-live="polite"></span></div></div></div>
    <p class="group-note">${esc(tr('chatlocal.privacy'))}</p>`;
  const say = (m, bad) => { const s = el.querySelector('#cs-status'); s.textContent = m; s.dataset.bad = String(!!bad); };
  const guard = async (fn) => { try { await fn(); } catch (e) { say(e.message, true); } };
  el.querySelector('#cs-provider').onchange = (e) => guard(async () => { await folio.chat.config({ provider: e.target.value }); await reload(); });
  el.querySelectorAll('[data-get]').forEach((b) => b.addEventListener('click', () => guard(async () => {
    const m = L.models.find((x) => x.id === b.dataset.get);
    if (!(await confirm({ title: tr('chatlocal.confirm-title', { name: m.name, size: gbOf(m.bytes) }), body: tr('chatlocal.confirm', { license: m.license }), action: tr('chatlocal.download') }))) return; // consent: nothing is downloaded without this
    say(tr('chatlocal.downloading')); folio.chat.local.install(m.id, true).then(reload, (e) => say(e.message, true));
    setTimeout(reload, 800);
  })));
  el.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => guard(async () => { await folio.chat.local.choose(b.dataset.use); await reload(); })));
  el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => guard(async () => { await folio.chat.local.remove(b.dataset.rm); await reload(); })));
  el.querySelector('[data-cancel]')?.addEventListener('click', () => guard(async () => { await folio.chat.local.cancel(); await reload(); }));
  if (busy && el.isConnected) setTimeout(() => { if (el.isConnected && el.querySelector('[data-cancel]')) reload(); }, 1500); // progress while a download runs
}

/* ---------- Settings → AI chat: the ChatGPT plan ---------- */
async function renderPlan(el, { folio, st, reload }) {
  const c = st.config, p = c.provider, signed = st.plan?.signedIn;
  el.innerHTML = `<h3>${esc(tr('chat.settings-title'))}</h3><p class="group-note">${esc(tr('chat.settings-note'))}</p><div class="rows">
    <div class="row"><div class="row-main"><label class="row-title" for="cs-provider">${esc(tr('chat.provider'))}</label></div>
      <select class="select" id="cs-provider">${Object.entries(st.providers).map(([id, v]) => `<option value="${id}" ${id === p ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    <div class="row"><div class="row-main"><span class="row-title">${esc(tr('chatplan.account'))}</span><span class="row-sub" id="cs-plan-sub">${esc(signed ? tr('chatplan.signed-in') : st.plan?.secure ? tr('chatplan.signed-out') : tr('chat.no-keychain'))}</span></div>
      ${signed ? `<button class="btn" type="button" id="cs-plan-out">${esc(tr('chatplan.sign-out'))}</button>` : `<button class="btn btn-primary" type="button" id="cs-plan-in" ${st.plan?.secure ? '' : 'disabled'}>${esc(tr('chatplan.sign-in'))}</button>`}</div>
    ${signed ? `<div class="row"><div class="row-main"><label class="row-title" for="cs-model-pick">${esc(tr('chat.model'))}</label><span class="row-sub">${esc(tr('chatplan.model-help'))}</span><span class="row-sub" id="cs-model-err" role="status" aria-live="polite" data-bad="true"></span></div>
      <select class="select" id="cs-model-pick" style="width:14rem"></select>
      <input class="input" id="cs-model" value="${esc(c.models[p])}" placeholder="${esc(tr('chatplan.model-other'))}" aria-label="${esc(tr('chatplan.model-other'))}" autocomplete="off" spellcheck="false" style="width:14rem" hidden></div>` : ''}
    <div class="row"><div class="row-main"><span class="row-sub" id="cs-status" role="status" aria-live="polite"></span></div>${signed ? `<button class="btn" type="button" id="cs-test">${esc(tr('chat.test'))}</button>` : ''}</div></div>
    <p class="group-note">${esc(tr('chatplan.terms'))}</p><p class="group-note">${esc(tr('chat.privacy'))}</p>`;
  const say = (m, bad) => { const s = el.querySelector('#cs-status'); s.textContent = m; s.dataset.bad = String(!!bad); };
  const guard = async (fn) => { try { await fn(); } catch (e) { say(e.message, true); } };
  el.querySelector('#cs-provider').onchange = (e) => guard(async () => { await folio.chat.config({ provider: e.target.value }); await reload(); });
  el.querySelector('#cs-plan-in')?.addEventListener('click', (e) => { // only the person's click starts a sign-in; while it waits the same button cancels it
    const b = e.currentTarget;
    if (b.dataset.waiting) { folio.chat.planCancel().catch(() => {}); return; }
    b.dataset.waiting = '1'; b.textContent = tr('chatplan.cancel'); say(tr('chatplan.waiting'));
    guard(async () => { try { await folio.chat.planSignIn(); } finally { delete b.dataset.waiting; } await reload(); }).then(() => { if (b.isConnected && !b.dataset.waiting) b.textContent = tr('chatplan.sign-in'); });
  });
  el.querySelector('#cs-plan-out')?.addEventListener('click', () => guard(async () => { await folio.chat.planSignOut(); await reload(); }));
  const pick = el.querySelector('#cs-model-pick'), free = el.querySelector('#cs-model'), OTHER = '__other__';
  const save = (v) => guard(async () => { await folio.chat.config({ model: v }); say(tr('chat.saved')); });
  // the select always has the known ids and "Other…"; the real list replaces them when it arrives, and the saved model is always one of the options
  const fill = (list) => {
    if (!pick) return; const cur = free.value.trim(); const ids = [...new Set([...(cur ? [cur] : []), ...list])];
    pick.innerHTML = `<option value="" ${cur ? '' : 'selected'} disabled>${esc(tr('chat.plan-model'))}</option>${ids.map((m) => `<option value="${esc(m)}" ${m === cur ? 'selected' : ''}>${esc(m)}</option>`).join('')}<option value="${OTHER}">${esc(tr('chatplan.model-other'))}</option>`;
  };
  fill(st.providers[p]?.models || []);
  pick?.addEventListener('change', () => { if (pick.value === OTHER) { free.hidden = false; free.focus(); return; } free.hidden = true; free.value = pick.value; save(pick.value); });
  free?.addEventListener('change', () => { if (!free.value.trim()) { free.value = pick.value && pick.value !== OTHER ? pick.value : ''; return; } { fill([...pick.options].map((o) => o.value).filter((v) => v && v !== OTHER)); save(free.value); } });
  el.querySelector('#cs-test')?.addEventListener('click', () => guard(async () => { say(tr('chat.testing')); await folio.chat.test(); say(tr('chat.test-ok')); }));
  const err = el.querySelector('#cs-model-err'); // the list belongs to this panel: a slow answer after a provider switch is dropped
  const showErr = (m) => { if (err?.isConnected) { err.textContent = m || ''; } };
  if (signed) folio.chat.planModels().then((r) => { if (!pick?.isConnected) return; fill(r.models || []); showErr(r.error ? `${r.error} ${tr('chatplan.model-fallback')}` : ''); }, (e) => showErr(`${e.message} ${tr('chatplan.model-fallback')}`));
}

/* ---------- Settings → AI chat ---------- */
/** Settings → AI → Tools (#504 phase 7): every tool the chat can use, each one on or off; an off tool is not offered and is refused */
async function renderTools(el, { folio }) {
  const st = await folio.chat.state(), known = new Set(st.tools.map((t) => t.name)), off = new Set((st.config.toolsOff || []).filter((n) => known.has(n))); // a name that no longer exists is not counted
  const rows = st.tools
    .map(
      (t) =>
        `<label class="row chat-tool" data-name="${esc(t.name)}"><span class="row-main"><span class="row-title">${esc(t.title)}</span><span class="row-sub">${esc(t.name)}${t.write ? ' · ' + esc(tr('chat.tool-writes')) : ''}${t.network ? ' · ' + esc(tr('chat.tool-internet')) : ''}</span></span><input type="checkbox" data-tool="${esc(t.name)}" ${off.has(t.name) ? '' : 'checked'}></label>`,
    )
    .join('');
  el.innerHTML = `<h3>${esc(tr('chat.tools-h'))}</h3><p class="group-note">${esc(tr('chat.tools-note'))}</p>
    <details class="chat-tools"><summary id="cs-tools-sum"></summary><input class="input" id="cs-tools-find" type="search" placeholder="${esc(tr('chat.tools-find'))}" aria-label="${esc(tr('chat.tools-find'))}" autocomplete="off"><div class="rows chat-tools-list">${rows}</div></details>`;
  const sum = el.querySelector('#cs-tools-sum'), paint = () => { sum.textContent = tr('chat.tools-count', { on: st.tools.length - off.size, all: st.tools.length }); };
  paint();
  el.querySelector('#cs-tools-find').oninput = (e) => { const q = e.target.value.trim().toLowerCase(); for (const r of el.querySelectorAll('.chat-tool')) r.hidden = !!q && !r.textContent.toLowerCase().includes(q); };
  el.onchange = async (e) => {
    const b = e.target.closest('[data-tool]'); if (!b) return;
    if (b.checked) off.delete(b.dataset.tool); else off.add(b.dataset.tool);
    try { await folio.chat.config({ toolsOff: [...off] }); paint(); } catch { b.checked = !b.checked; if (b.checked) off.delete(b.dataset.tool); else off.add(b.dataset.tool); }
  };
}

/** Settings → AI → Remote servers (#504 phase 7): MCP servers on the internet (https only); nothing starts on this computer */
async function renderServers(el, { folio, confirm, changed }) {
  const list = await folio.chat.mcp();
  const say = (m, bad) => { const s = el.querySelector('#cs-mcp-status'); s.textContent = m; s.dataset.bad = String(!!bad); };
  const rows = list
    .map(
      (
        s,
      ) => `<div class="row chat-server" data-id="${esc(s.id)}"><div class="row-main"><span class="row-title">${esc(s.name)}</span><span class="row-sub">${esc(s.url)} · ${esc(!s.enabled ? tr('chat.mcp-off') : s.connected ? tr('chat.mcp-connected', { n: s.tools }) : s.error || tr('chat.mcp-connecting'))}</span></div>
    <label class="chat-server-on"><input type="checkbox" data-mcp-on aria-label="${esc(tr('chat.mcp-on-for', { name: s.name }))}" ${s.enabled ? 'checked' : ''}> ${esc(tr('chat.mcp-on'))}</label>${s.enabled && !s.connected ? `<button class="btn" type="button" data-mcp-retry>${esc(tr('chat.mcp-retry'))}</button>` : ''}
    <button class="btn" type="button" data-mcp-token-open aria-expanded="false" aria-label="${esc(tr(s.token ? 'chat.mcp-token-change-for' : 'chat.mcp-token-add-for', { name: s.name }))}">${esc(tr(s.token ? 'chat.mcp-token-change' : 'chat.mcp-token-add'))}</button>
    <button class="icon-btn" type="button" data-mcp-del aria-label="${esc(tr('chat.mcp-remove', { name: s.name }))}" data-tip="${esc(tr('chat.mcp-remove', { name: s.name }))}">${icons.trash}</button></div>
    <form class="chat-server-token" data-for="${esc(s.id)}" hidden><label class="row-sub" for="cs-tok-${esc(s.id)}">${esc(tr('chat.mcp-token-label', { name: s.name }))}</label><input class="input" id="cs-tok-${esc(s.id)}" type="password" autocomplete="off" spellcheck="false" data-mcp-token><button class="btn" type="submit">${esc(tr('chat.save'))}</button>${s.token ? `<button class="btn" type="button" data-mcp-token-clear>${esc(tr('chat.mcp-token-clear'))}</button>` : ''}</form>`,
    )
    .join('');
  el.innerHTML = `<h3>${esc(tr('chat.mcp-h'))}</h3><p class="group-note">${esc(tr('chat.mcp-note'))}</p><div class="rows">${rows}
    <div class="row"><div class="row-main"><label class="row-title" for="cs-mcp-url">${esc(tr('chat.mcp-add-h'))}</label><span class="row-sub" id="cs-mcp-status" role="status" aria-live="polite"></span></div>
      <input class="input" id="cs-mcp-name" placeholder="${esc(tr('chat.mcp-name'))}" aria-label="${esc(tr('chat.mcp-name'))}" autocomplete="off" style="width:9rem"><input class="input" id="cs-mcp-url" placeholder="https://…" autocomplete="off" spellcheck="false" style="width:14rem">
      <button class="btn" type="button" id="cs-mcp-add">${esc(tr('chat.mcp-add'))}</button></div></div>`;
  const run = async (fn, again) => { try { await fn(); await changed(); if (again) el.querySelector(again)?.focus(); } catch (e) { say(e.message, true); } }; // the list is drawn again: focus returns to the same control
  el.querySelector('#cs-mcp-add').onclick = () => run(async () => {
    const url = el.querySelector('#cs-mcp-url').value.trim(), name = el.querySelector('#cs-mcp-name').value.trim(); let host = url;
    try { host = new URL(url).hostname; } catch { /* the main process says what is wrong */ }
    if (!(await confirm({ title: tr('chat.mcp-confirm-title', { host }), body: tr('chat.mcp-confirm-body'), action: tr('chat.mcp-add') }))) return;
    await folio.chat.mcpAdd({ name, url });
  }, '#cs-mcp-url');
  el.onsubmit = (e) => { const f = e.target.closest('.chat-server-token'); if (!f) return; e.preventDefault(); const id = f.dataset.for, field = f.querySelector('[data-mcp-token]'), v = field.value; field.value = ''; // the secret leaves the page as soon as it is sent
    run(() => folio.chat.mcpToken(id, v), `[data-id="${id}"] [data-mcp-token-open]`); };
  el.onclick = (e) => { const f = e.target.closest('.chat-server-token');
    if (f && e.target.closest('[data-mcp-token-clear]')) { const id = f.dataset.for; run(() => folio.chat.mcpToken(id, ''), `[data-id="${id}"] [data-mcp-token-open]`); return; }
    const row = e.target.closest('.chat-server'); if (!row) return; const id = row.dataset.id;
    if (e.target.closest('[data-mcp-token-open]')) {
      const form = el.querySelector(`.chat-server-token[data-for="${id}"]`),
        btn = e.target.closest('[data-mcp-token-open]');
      form.hidden = !form.hidden;
      btn.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) form.querySelector('[data-mcp-token]').focus();
      return;
    }
    if (e.target.closest('[data-mcp-retry]')) run(() => folio.chat.mcpRefresh(id), `[data-id="${id}"] [data-mcp-retry]`); else if (e.target.closest('[data-mcp-del]')) run(() => folio.chat.mcpRemove(id), '#cs-mcp-url'); };
  el.onchange = (e) => { const b = e.target.closest('[data-mcp-on]'); if (b) { const id = b.closest('.chat-server').dataset.id; run(() => folio.chat.mcpToggle(id, b.checked), `[data-id="${id}"] [data-mcp-on]`); } };
}

export async function renderSettings(host, { folio, toast, confirm }) {
  const el = document.createElement('div'), serversEl = document.createElement('div'), toolsEl = document.createElement('div'); host.replaceChildren(el, serversEl, toolsEl);
  const tools = () => renderTools(toolsEl, { folio }).catch(() => {});
  const servers = () => renderServers(serversEl, { folio, confirm, changed: async () => { await servers(); await tools(); } }).catch(() => {});
  servers().then(tools); // the list first: asking for it connects the servers, so the tools below are there
  const load = async () => {
    const st = await folio.chat.state(); const c = st.config; const p = c.provider; const prov = st.providers[p]; const key = st.keys[p];
    if (prov.local) return renderLocal(el, { folio, st, confirm, reload: load });
    if (prov.plan) return renderPlan(el, { folio, st, reload: load });
    el.innerHTML = `<h3>${esc(tr('chat.settings-title'))}</h3><p class="group-note">${esc(tr('chat.settings-note'))}</p><div class="rows">
      <div class="row"><div class="row-main"><label class="row-title" for="cs-provider">${esc(tr('chat.provider'))}</label></div>
        <select class="select" id="cs-provider">${Object.entries(st.providers)
          .map(([id, v]) => `<option value="${id}" ${id === p ? 'selected' : ''}>${esc(v.label)}</option>`)
          .join('')}</select></div>
      <div class="row"><div class="row-main"><label class="row-title" for="cs-model">${esc(tr('chat.model'))}</label><span class="row-sub">${esc(tr('chat.model-help'))}</span></div>
        <input class="input" id="cs-model" list="cs-models" value="${esc(c.models[p])}" autocomplete="off" spellcheck="false" style="width:14rem"><datalist id="cs-models">${prov.models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>
      ${
        prov.custom
          ? `<div class="row"><div class="row-main"><label class="row-title" for="cs-base">${esc(tr('chat.endpoint'))}</label><span class="row-sub">${esc(tr('chat.endpoint-help'))}</span></div>
        <input class="input" id="cs-base" value="${esc(c.openaiBase)}" placeholder="https://api.openai.com/v1" autocomplete="off" spellcheck="false" style="width:14rem"></div>`
          : ''
      }
      <div class="row"><div class="row-main"><span class="row-title">${esc(tr('chat.price'))}</span><span class="row-sub">${esc(tr('chat.price-help'))}</span></div>
        ${[
          ['in', 'input', 'chat.price-in'],
          ['out', 'output', 'chat.price-out'],
          ['cr', 'cacheRead', 'chat.price-cache-read'],
          ['cw', 'cacheWrite', 'chat.price-cache-write'],
        ]
          .map(
            ([id, k, label]) =>
              `<input class="input" id="cs-price-${id}" type="number" min="0" step="any" inputmode="decimal" value="${esc(st.price?.[k] ?? '')}" placeholder="${esc(tr(label))}" aria-label="${esc(tr('chat.price') + ': ' + tr(label))}" style="width:5.5rem">`,
          )
          .join('')}</div>
      <div class="row"><div class="row-main"><label class="row-title" for="cs-key">${esc(tr('chat.key'))}</label><span class="row-sub" id="cs-key-sub">${esc(key ? tr('chat.key-saved', { last4: key.last4 }) : st.keychain ? tr('chat.key-none') : tr('chat.no-keychain'))}</span></div>
        <input class="input" id="cs-key" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(key ? '••••••••' : 'sk-…')}" style="width:14rem" ${st.keychain ? '' : 'disabled'}></div>
      <div class="row"><div class="row-main"><span class="row-sub" id="cs-status" role="status" aria-live="polite"></span></div>
        <button class="btn" type="button" id="cs-save" ${st.keychain ? '' : 'disabled'}>${esc(tr('chat.save-key'))}</button>
        ${key ? `<button class="btn" type="button" id="cs-remove">${esc(tr('chat.remove-key'))}</button>` : ''}
        <button class="btn" type="button" id="cs-test">${esc(tr('chat.test'))}</button></div></div>
      <p class="group-note">${esc(tr('chat.privacy'))}</p>`;
    const say = (m, bad) => { const s = el.querySelector('#cs-status'); s.textContent = m; s.dataset.bad = String(!!bad); };
    const guard = async (fn) => { try { await fn(); } catch (e) { say(e.message, true); } };
    el.querySelector('#cs-provider').onchange = (e) => guard(async () => { await folio.chat.config({ provider: e.target.value }); await load(); });
    el.querySelector('#cs-model').onchange = (e) => guard(async () => { await folio.chat.config({ model: e.target.value }); say(tr('chat.saved')); });
    const savePrice = () => guard(async () => {
      const v = (id) => el.querySelector('#cs-price-' + id).value; const i = v('in'), o = v('out');
      if (!['in', 'out', 'cr', 'cw'].some((k) => v(k) !== '')) { await folio.chat.config({ price: null }); return say(tr('chat.saved')); } // clear only when every field is empty
      if (i === '' || o === '') return say(tr('chat.price-both'), true); // a price needs input and output; the cache prices are optional
      await folio.chat.config({ price: { input: i, output: o, cacheRead: v('cr'), cacheWrite: v('cw') } }); say(tr('chat.saved'));
    });
    for (const id of ['in', 'out', 'cr', 'cw']) el.querySelector('#cs-price-' + id).onchange = savePrice;
    el.querySelector('#cs-base')?.addEventListener('change', (e) => guard(async () => { await folio.chat.config({ openaiBase: e.target.value.trim() }); say(tr('chat.saved')); }));
    el.querySelector('#cs-save').onclick = () => guard(async () => { const k = el.querySelector('#cs-key').value; await folio.chat.keySet(p, k); await load(); el.querySelector('#cs-status').textContent = tr('chat.saved'); });
    el.querySelector('#cs-remove')?.addEventListener('click', () => guard(async () => { await folio.chat.keyRemove(p); await load(); }));
    el.querySelector('#cs-test').onclick = () => guard(async () => { say(tr('chat.testing')); await folio.chat.test(); say(tr('chat.test-ok')); });
  };
  await load();
}
