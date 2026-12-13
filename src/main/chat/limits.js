// Folio — the limits a provider reports for the person's own key (#434). Pure: tested in test/chat-limits.test.mjs.
// Only what a provider documents is read, from answers Folio already receives or from the one call it offers for a key:
//  - Anthropic and OpenAI (their own address) send rate-limit headers on every answer: requests and tokens left in the
//    current window and when it refills (platform.claude.com/docs/en/api/rate-limits, developers.openai.com/api/docs/guides/rate-limits);
//  - OpenRouter answers GET /api/v1/key with the key's credit limit and what is left (openrouter.ai/docs/api-reference/limits).
// Nothing else is known to be readable (Gemini, xAI, a ChatGPT plan, models on this computer, other servers): there nothing is shown,
// never a guess. A snapshot holds numbers and a time only: never a key, a header or an account detail.
const num = (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };

/** "6m0s", "1s", "20ms", "1.5s" (OpenAI) -> milliseconds, or null */
export function parseDuration(s) {
  const str = String(s ?? '').trim(); if (!str) return null;
  let ms = 0, used = 0;
  for (const m of str.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)) { ms += Number(m[1]) * { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]]; used += m[0].length; }
  return used === str.length && ms >= 0 ? Math.round(ms) : null;
}
const at = (iso) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? t : null; };

/** @param {string} provider  @param {(name:string)=>string|null} get header reader  @param {number} now
 *  @returns {{kind:'rate',provider:string,items:{id:string,limit:number,remaining:number,resetAt:number|null}[]}|null} */
export function fromHeaders(provider, get, now = Date.now()) {
  const items = [];
  const add = (id, limit, remaining, resetAt) => { if (limit != null && limit > 0 && remaining != null) items.push({ id, limit, remaining: Math.min(remaining, limit), resetAt }); };
  if (provider === 'anthropic') {
    for (const [id, k] of [['requests', 'requests'], ['tokens', 'tokens']]) add(id, num(get(`anthropic-ratelimit-${k}-limit`)), num(get(`anthropic-ratelimit-${k}-remaining`)), at(get(`anthropic-ratelimit-${k}-reset`)));
  } else if (provider === 'openai') {
    for (const id of ['requests', 'tokens']) { const d = parseDuration(get(`x-ratelimit-reset-${id}`)); add(id, num(get(`x-ratelimit-limit-${id}`)), num(get(`x-ratelimit-remaining-${id}`)), d == null ? null : now + d); }
  } else return null;
  return items.length ? { kind: 'rate', provider, items } : null;
}

/** OpenRouter's answer for a key; null when the key has no limit (nothing to show) */
export function fromKey(json) {
  const d = json?.data; const limit = num(d?.limit); const raw = d?.limit_remaining, rest = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN, left = Number.isFinite(rest) ? Math.max(0, rest) : null; // over the limit: nothing left, not nothing to show
  if (limit == null || left == null || limit <= 0) return null;
  return { kind: 'credit', provider: 'openrouter', limit, remaining: Math.min(left, limit), used: num(d?.usage), resets: typeof d?.limit_reset === 'string' ? d.limit_reset.slice(0, 20) : null };
}

/** the part of a limit that is nearest to running out: { id, limit, remaining, resetAt|null, low } */
export function tightest(l, now = Date.now()) {
  if (!l) return null;
  const items = l.kind === 'credit' ? [{ id: 'credit', limit: l.limit, remaining: l.remaining, resetAt: null }] : (l.items || []).filter((it) => !it.resetAt || it.resetAt > now); // a window that has refilled says nothing now
  let best = null;
  for (const it of items) { const f = it.remaining / it.limit; if (!best || f < best.f) best = { ...it, f }; }
  return best ? { id: best.id, limit: best.limit, remaining: best.remaining, resetAt: best.resetAt, low: best.f <= 0.1 } : null;
}
