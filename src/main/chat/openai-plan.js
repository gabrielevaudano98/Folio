// Folio — "Sign in with ChatGPT" for chat mode: using the person's own ChatGPT Plus or Pro plan instead of an API key.
// Allowed by OpenAI for open-source and locally hosted apps through its documented flow (decision and sources in
// docs/explanation/chat-mode.md, "Subscriptions"): OAuth with PKCE in the person's browser, a public client that registers
// itself (no secret, no partner key), a loopback callback on 127.0.0.1, tokens kept locally under the person's control, and
// requests to the public Responses API (never to chatgpt.com's backend-api). This module is the sign-in, the refresh and the
// token store. It is a preview feature of OpenAI's; it has been tested against fakes only (a person with a Plus or Pro plan
// must try it against the real service, see docs/STATUS.md).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { writeAtomic } from '../atomic.js';

export const PLAN = {
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  resource: 'https://api.openai.com/v1',
  registration: 'dynamic_agent_client', // the first-time registration entry point, never saved as the client id
  scopes: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  need: 'chatgpt.tokens.use.direct', // a valid ID token alone does not allow plan use: this scope must be granted
  callbackPath: '/auth/callback',
  waitMs: 5 * 60 * 1000,
  refreshAheadMs: 2 * 60 * 1000,
};

/** refresh answers that mean the grant is over (not a network failure): the person is signed out */
const TERMINAL = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']);
const b64url = (buf) => Buffer.from(buf).toString('base64url');
export const newPkce = () => { const verifier = b64url(crypto.randomBytes(32)); return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) }; };
/** an opaque, stable id for this installation: not an email or a user id (OpenAI's rule) */
export const newHostId = () => `urn:uuid:${crypto.randomUUID()}`;

export function authorizeUrl({ clientId, redirectUri, state, nonce, challenge, hostId, nameHint }) {
  const u = new URL(PLAN.authorize);
  const q = { client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: PLAN.scopes, resource: PLAN.resource, state, nonce, code_challenge: challenge, code_challenge_method: 'S256', ext_agent_host_id: hostId };
  if (clientId === PLAN.registration) q.agent_name_hint = nameHint; // sent when registering, left out when signing in again
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return u.toString();
}

/** only OpenAI's own error code and text reach the person: never a token, never the request */
async function tokenCall(fetchImpl, form) {
  let res;
  try { res = await fetchImpl(PLAN.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(form).toString(), redirect: 'error' }); }
  catch (e) { throw new PlanError(`Could not reach OpenAI: ${e.cause?.code || e.message}`); }
  let j = null; try { j = await res.json(); } catch { /* not json */ }
  if (!res.ok || !j?.access_token) {
    const code = typeof j?.error === 'string' ? j.error : '';
    throw new PlanError(TERMINAL.has(code) ? 'The sign-in expired. Sign in with ChatGPT again.' : `OpenAI refused the sign-in${code ? ` (${code.slice(0, 60)})` : ` (HTTP ${res.status})`}.`, code);
  }
  return j;
}
export class PlanError extends Error { constructor(msg, code = '') { super(msg); this.code = code; } }

const toTokens = (j, clientId, prev, now, { signIn = false } = {}) => {
  // a sign-in must show the plan scope; a renewal need not repeat it (the grant is unchanged), but one that names scopes without it is refused
  const scopes = String(j.scope || '').split(/\s+/);
  if ((signIn || j.scope) && !scopes.includes(PLAN.need)) throw new PlanError('You signed in, but ChatGPT plan use was not switched on. Sign in again and allow Folio to use your plan.', 'plan_not_enabled');
  return { access: j.access_token, refresh: j.refresh_token || prev?.refresh || '', expiresAt: now + Math.max(60, Number(j.expires_in) || 3600) * 1000, clientId };
};

/**
 * One sign-in: starts a listener on 127.0.0.1 (random port), opens the person's browser, waits for OpenAI to call back with a
 * code (state checked), exchanges it. Resolves with the tokens; rejects on a refusal, a timeout or a cancel.
 * The ID token OpenAI returns is not used for anything and is never stored: Folio has no account of its own to match it to, and
 * plan use is decided by the granted scope in the token response, not by who the ID token says the person is.
 * @param {{fetchImpl:typeof fetch, openExternal:(url:string)=>void, hostId:string, clientId?:string, nameHint?:string, now?:()=>number, waitMs?:number, signal?:AbortSignal}} o
 */
export async function signIn({ fetchImpl, openExternal, hostId, clientId = '', nameHint = 'Folio', now = Date.now, waitMs = PLAN.waitMs, signal }) {
  if (signal?.aborted) throw new PlanError('The sign-in was cancelled.', 'cancelled'); // cancelled before it began: nothing is opened
  const { verifier, challenge } = newPkce(); const state = b64url(crypto.randomBytes(16)), nonce = b64url(crypto.randomBytes(16));
  let finish; const done = new Promise((res, rej) => { finish = { res, rej }; });
  const server = http.createServer((req, res) => {
    let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch { res.writeHead(400).end(); return; } // a malformed request line never throws out of the listener
    if (u.pathname !== PLAN.callbackPath || req.method !== 'GET' || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) { res.writeHead(404).end(); return; }
    const page = (msg) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(`<!doctype html><meta charset="utf-8"><title>Folio</title><p style="font:16px system-ui;margin:3rem auto;max-width:28rem">${msg}</p>`); };
    if (u.searchParams.get('state') !== state) { page('This sign-in was not started by Folio. You can close this tab.'); return; } // a stray or forged callback is ignored: the real one may still come
    const err = u.searchParams.get('error'), code = u.searchParams.get('code'), issuedId = u.searchParams.get('client_id') || '';
    if (clientId && issuedId && issuedId !== clientId) { page('Something went wrong. You can close this tab.'); finish.rej(new PlanError('OpenAI answered for a different registration than the one Folio signed in with. Try again.')); return; } // never mix two registrations
    if (err) { page('Sign-in was not completed. You can close this tab and return to Folio.'); finish.rej(new PlanError(err === 'access_denied' ? 'You did not allow Folio to use your ChatGPT plan.' : `OpenAI stopped the sign-in (${err.slice(0, 60)}).`, err)); return; }
    if (!code) { page('Something went wrong. You can close this tab.'); finish.rej(new PlanError('OpenAI did not send a code.')); return; }
    page('You are signed in. You can close this tab and return to Folio.');
    finish.res({ code, issued: issuedId });
  });
  await new Promise((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', res); });
  if (signal?.aborted) { server.close(); throw new PlanError('The sign-in was cancelled.', 'cancelled'); } // cancelled while the listener was starting
  const timer = setTimeout(() => finish.rej(new PlanError('The sign-in took too long. Try again.', 'timeout')), waitMs);
  const onAbort = () => finish.rej(new PlanError('The sign-in was cancelled.', 'cancelled'));
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const redirectUri = `http://127.0.0.1:${server.address().port}${PLAN.callbackPath}`;
    openExternal(authorizeUrl({ clientId: clientId || PLAN.registration, redirectUri, state, nonce, challenge, hostId, nameHint }));
    const { code, issued } = await done;
    const id = clientId || issued; // the first sign-in returns the client id to keep; later ones reuse it
    if (!id || id === PLAN.registration) throw new PlanError('OpenAI did not register Folio. Try again.');
    if (signal?.aborted) throw new PlanError('The sign-in was cancelled.', 'cancelled');
    const j = await tokenCall(fetchImpl, { grant_type: 'authorization_code', client_id: id, code, code_verifier: verifier, redirect_uri: redirectUri, resource: PLAN.resource });
    if (signal?.aborted) throw new PlanError('The sign-in was cancelled.', 'cancelled'); // cancelled while the code was being exchanged: nothing is kept
    return toTokens(j, id, null, now(), { signIn: true });
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); server.close(); server.closeAllConnections?.(); }
}

export async function refresh({ fetchImpl, tokens, now = Date.now }) {
  if (!tokens?.refresh || !tokens.clientId) throw new PlanError('Sign in with ChatGPT again.', 'invalid_grant');
  const j = await tokenCall(fetchImpl, { grant_type: 'refresh_token', refresh_token: tokens.refresh, client_id: tokens.clientId, resource: PLAN.resource }); // no scope: the grant stays as it was
  return toTokens(j, tokens.clientId, tokens, now());
}

/** tokens encrypted by the operating system, in one owner-only file; with no real keychain nothing is stored */
export function createPlanStore({ file, safeStorage }) {
  const usable = () => !!safeStorage?.isEncryptionAvailable?.() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
  return {
    available: usable,
    async load() {
      let text; try { text = await fs.readFile(file(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      try { return JSON.parse(safeStorage.decryptString(Buffer.from(JSON.parse(text).v, 'base64'))); } catch { return null; } // another user, a reset keychain or a damaged file: signed out
    },
    async save(tokens) {
      if (!usable()) throw new PlanError('This computer has no secure place to keep a sign-in (no keychain or keyring), so Folio will not store it.');
      await fs.mkdir(file().replace(/[\\/][^\\/]*$/, ''), { recursive: true });
      await writeAtomic(file(), JSON.stringify({ v: safeStorage.encryptString(JSON.stringify(tokens)).toString('base64') }), { mode: 0o600 });
    },
    /** signing out removes the tokens and keeps the issued client id (not a secret), so the next sign-in reuses the registration */
    async clear() {
      const t = await this.load().catch(() => null);
      if (t?.clientId && usable()) { try { return await this.save({ clientId: t.clientId }); } catch { /* fall through: the tokens must go even if the id cannot be kept */ } }
      return fs.rm(file(), { force: true });
    },
  };
}

/**
 * What the chat uses: a valid access token (renewed when it is about to expire, one renewal at a time), sign in, sign out.
 * Every write of the token file goes through one queue and carries the "generation" it began in; Sign out starts a new
 * generation, so a renewal or sign-in that was already running can never put the tokens back after the person signed out.
 */
export function createPlanAuth({ store, fetchImpl, openExternal, hostId, now = Date.now, waitMs }) {
  let renewing = null, signing = null, ctrl = null, gen = 0, queue = Promise.resolve();
  const later = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
  const saveIn = (g, tokens) => later(async () => { if (g !== gen) throw new PlanError('You signed out.', 'signed_out'); await store.save(tokens); });
  return {
    available: store.available,
    async signedIn() { return !!(await store.load().catch(() => null))?.access; },
    async token() {
      const g = gen; const t = await store.load();
      if (!t?.access) throw new PlanError('Sign in with ChatGPT in Settings → AI.', 'signed_out');
      if (t.expiresAt - now() > PLAN.refreshAheadMs) return t.access;
      if (!renewing) {
        const p = (async () => {
          const cur = await store.load(); // read again: another renewal or a sign-out may have happened since
          if (!cur?.access) throw new PlanError('Sign in with ChatGPT in Settings → AI.', 'signed_out');
          if (cur.expiresAt - now() > PLAN.refreshAheadMs) return cur;
          try { const n = await refresh({ fetchImpl, tokens: cur, now }); await saveIn(g, n); return n; }
          catch (e) { if (TERMINAL.has(e.code) && g === gen) await later(() => store.clear()); throw e; } // the grant is gone: signed out rather than failing for ever
        })();
        renewing = p; p.then(() => {}, () => {}).then(() => { if (renewing === p) renewing = null; }); // only the renewal that owns the slot frees it
      }
      return (await renewing).access;
    },
    /** one sign-in at a time, only ever started by the person's click; reuses the client id saved by an earlier sign-in */
    signIn() {
      signing ||= (async () => {
        const g = gen; ctrl = new AbortController();
        try { const prev = await store.load().catch(() => null); const t = await signIn({ fetchImpl, openExternal, hostId: hostId(), clientId: prev?.clientId || '', now, waitMs, signal: ctrl.signal }); await saveIn(g, t); }
        finally { signing = null; ctrl = null; }
      })();
      return signing;
    },
    /** ends a sign-in that is waiting for the browser */
    cancelSignIn() { ctrl?.abort(); },
    async signOut() { gen++; ctrl?.abort(); renewing = null; await later(() => store.clear()); },
  };
}
