// Folio — the artifact panel of the chat: a note, deck, board or sheet a step made, read beside the conversation with its saved versions.
// Read only: nothing here writes; "Open in Folio" hands the document to the editor.
import { t as tr } from './i18n.js';
import { icons } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KINDS = /\.(md|markdown|mdx|txt)$/i;
/** a short label for a saved version: when it was saved, and its name if the person gave one */
export const versionLabel = (v, now = Date.now()) => {
  const d = new Date(v.t), same = new Date(now).toDateString() === d.toDateString();
  const when = same ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return v.name ? `${when} · ${v.name}` : when;
};
/** only a note renders as Markdown; a deck, board or sheet shows its text as it is on disk */
export const isRenderable = (p) => KINDS.test(p) && !/\.(slides|board|sheet)\.md$/i.test(p);

export function createArtifactPanel({ folio, host, render, openNote, toast }) {
  const el = document.createElement('aside'); el.className = 'chat-panel'; el.hidden = true; el.setAttribute('aria-label', tr('chat.panel'));
  el.innerHTML = `<header class="chat-panel-head"><span class="chat-panel-name" id="chat-panel-name"></span>
    <select class="chat-panel-ver" id="chat-panel-ver" aria-label="${esc(tr('chat.panel-versions'))}"></select>
    <button class="btn" type="button" id="chat-panel-open">${esc(tr('chat.panel-open'))}</button>
    <button class="icon-btn" type="button" id="chat-panel-close" aria-label="${esc(tr('chat.panel-close'))}" data-tip="${esc(tr('chat.panel-close'))}">${icons.close}</button></header>
    <div class="chat-panel-body prose" id="chat-panel-body" tabindex="0"></div>`;
  host.appendChild(el);
  const $ = (s) => el.querySelector(s), body = $('#chat-panel-body'), ver = $('#chat-panel-ver');
  let path = '', seq = 0, versions = [];
  let opener = null; // the card that opened the panel: focus goes back to it
  const draw = async (text, my) => {
    if (isRenderable(path)) { const r = await render(); if (my !== seq) return; body.classList.add('prose'); body.innerHTML = r(text); }
    else { body.classList.remove('prose'); body.textContent = text.length > 40000 ? text.slice(0, 40000) + '\n…' : text; }
    body.scrollTop = 0;
  };
  async function load(id) {
    const my = ++seq;
    try {
      const text = id ? await folio.historyGet(path, id) : await folio.read(path);
      if (my !== seq) return; await draw(String(text?.text ?? text ?? ''), my);
    } catch (e) { if (my === seq) { body.textContent = ''; toast(e.message, { kind: 'error' }); } }
  }
  async function show(p, from = null) {
    const my = ++seq; opener = from; path = p; $('#chat-panel-name').textContent = p.split('/').pop(); $('#chat-panel-name').title = p;
    el.hidden = false; host.dataset.panel = 'true'; body.textContent = '';
    try { versions = (await folio.historyList(p)) || []; } catch { versions = []; }
    if (my !== seq) return; // another document was chosen, or the panel was closed, meanwhile
    ver.innerHTML = `<option value="">${esc(tr('chat.panel-current'))}</option>` + versions.map((v) => `<option value="${esc(v.id)}">${esc(versionLabel(v))}</option>`).join('');
    ver.disabled = !versions.length;
    await load('');
    if (my === seq) body.focus(); // the keyboard follows the person into the document; Esc closes it
  }
  function close() { if (el.hidden) return false; seq++; el.hidden = true; delete host.dataset.panel; return true; }
  ver.addEventListener('change', () => load(ver.value));
  $('#chat-panel-open').addEventListener('click', () => openNote(path));
  $('#chat-panel-close').addEventListener('click', () => { close(); (opener?.isConnected ? opener : host.querySelector('.chat-artifact-open[data-open]'))?.focus(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); $('#chat-panel-close').click(); } });
  return { show, close, get open() { return !el.hidden; }, get path() { return path; } };
}
