// Folio — the chat's token and cost meter. Pure: tested in test/chat-context.test.mjs.
// A provider reports `input` (tokens that were not served from its cache), `output`, `cacheRead` and `cacheWrite`.
// Folio knows no price list (prices change and differ per model and plan): the cost appears only when the person has
// entered the price per million tokens for the model in Settings → AI.
export const empty = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const n = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
export const add = (a = {}, b = {}) => ({ input: n(a.input) + n(b.input), output: n(a.output) + n(b.output), cacheRead: n(a.cacheRead) + n(b.cacheRead), cacheWrite: n(a.cacheWrite) + n(b.cacheWrite) });

/** @param {{input?:number,output?:number,cacheRead?:number,cacheWrite?:number}} u
 *  @param {{input?:number,output?:number,cacheRead?:number,cacheWrite?:number}|undefined} price per million tokens, in the person's currency
 *  @returns {number|null} null when no price is known */
export function cost(u, price) {
  if (!price || !Number.isFinite(price.input) || !Number.isFinite(price.output)) return null;
  const p = (v, fallback) => (Number.isFinite(v) && v >= 0 ? v : fallback);
  return (n(u.input) * price.input + n(u.output) * price.output + n(u.cacheRead) * p(price.cacheRead, price.input) + n(u.cacheWrite) * p(price.cacheWrite, price.input)) / 1e6;
}
/**
 * Cost of a chat that may have used several models: `by` is { "provider/model": usage }, `prices` { "provider/model": price }.
 * null as soon as one model used has no price, so a partial sum is never shown as the total.
 */
export function costBy(by, prices) {
  const keys = Object.keys(by || {}); if (!keys.length) return null;
  let sum = 0;
  for (const k of keys) { const c = cost(by[k], prices?.[k]); if (c == null) return null; sum += c; }
  return sum;
}
/** keeps a price from the settings window to numbers that make sense, or null to clear it */
export function cleanPrice(p) {
  if (!p) return null;
  const out = {};
  for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) { if (p[k] === '' || p[k] == null) continue; const v = Number(p[k]); if (!Number.isFinite(v) || v < 0 || v > 1e6) throw new Error('A price is a number of zero or more per million tokens.'); out[k] = v; }
  return out.input != null && out.output != null ? out : null;
}
