// Folio — title and description of a web bookmark, fetched only when the person asks (block menu → Get title and
// description). The page is read here, in the main process, as text: nothing from it reaches the app window except two
// short strings (invariant 4). https only, public addresses only (every redirect checked), 1 MB, 10 seconds, no cookies.
import { assertPublicHost } from './netguard.js';

const MAX = 1024 * 1024;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m));
const tidy = (s, max) => decode(String(s || '')).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** { title, description } from the start of an HTML page (Open Graph first, then <title> and meta description) */
export function pageMeta(html) {
  const head = String(html || '').slice(0, 200000);
  const meta = (re) => { for (const m of head.matchAll(/<meta\b[^>]*>/gi)) { const t = m[0]; if (re.test(t)) { const c = /\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i.exec(t); if (c) return c[2] ?? c[3]; } } return ''; };
  const title = meta(/\bproperty\s*=\s*["']og:title["']/i) || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] || meta(/\bname\s*=\s*["']twitter:title["']/i);
  const description = meta(/\bproperty\s*=\s*["']og:description["']/i) || meta(/\bname\s*=\s*["']description["']/i) || meta(/\bname\s*=\s*["']twitter:description["']/i);
  return { title: tidy(title, 120), description: tidy(description, 200) };
}

/** fetch(url) -> { title, description }; `fetcher` is a fetch without the app's cookies (an in-memory session) */
export async function fetchBookmark(url, { fetcher, lookup } = {}) {
  let target = new URL(String(url)); let res;
  const signal = AbortSignal.timeout(10000);
  for (let hop = 0; ; hop++) {
    if (hop > 5) throw new Error('Too many redirects.');
    if (target.protocol !== 'https:') throw new Error('Only https:// pages are read.');
    await assertPublicHost(target.hostname, lookup);
    res = await fetcher(target.href, { redirect: 'manual', signal, headers: { accept: 'text/html' } });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!next) break;
    target = new URL(next, target);
  }
  if (!res.ok) throw new Error(`The site answered ${res.status}.`);
  if (!/text\/html|application\/xhtml/i.test(res.headers.get('content-type') || '')) throw new Error('That address is not a web page.');
  const reader = res.body?.getReader(); const parts = []; let size = 0;
  if (reader) for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; parts.push(Buffer.from(value)); if (size > MAX) { await reader.cancel().catch(() => {}); break; } }
  return pageMeta(Buffer.concat(parts).toString('utf8'));
}
