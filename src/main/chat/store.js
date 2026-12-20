// Folio — chat conversations on disk: <folder>/.folio/chat/<id>.json, written atomically, beside version history.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import fss from 'node:fs';
import { writeAtomic } from '../atomic.js';

/** one page of the archive from store.list(): pinned first, then newest activity; archived ones apart; `q` searches titles and text */
export function pageOf(all, { q = '', archived = false, offset = 0, limit = 30 } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  const mine = all.filter((c) => c.archived === !!archived && (!needle || c.text.includes(needle)));
  mine.sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
  const o = Math.max(0, Number(offset) | 0), n = Math.min(100, Math.max(1, Number(limit) | 0 || 30));
  return { items: mine.slice(o, o + n).map(({ text, ...c }) => c), total: mine.length, archivedCount: all.filter((c) => c.archived).length };
}
const ID = /^[a-z0-9-]{8,40}$/;
export function createChatStore(getRoot) {
  const dirOf = (r) => { if (!r) throw new Error('No folder is open.'); return path.join(path.resolve(r), '.folio', 'chat'); };
  const dir = () => dirOf(getRoot());
  /** .folio and .folio/chat must be real folders inside the workspace: a link there would send chats elsewhere */
  const plain = (r) => { for (const p of [path.join(path.resolve(r), '.folio'), dirOf(r)]) { const l = fss.lstatSync(p, { throwIfNoEntry: false }); if (l?.isSymbolicLink()) throw new Error('The .folio folder is a link, so Folio will not store chats there.'); } };
  const file = (id, r) => { if (!ID.test(id)) throw new Error('Bad conversation id.'); return path.join(dirOf(r ?? getRoot()), id + '.json'); };
  // a conversation belongs to the folder it was made or opened in: a late save after a folder switch never lands in the new folder
  const own = (c) => { Object.defineProperty(c, '_root', { value: getRoot(), enumerable: false, writable: true }); return c; };
  const cache = new Map(); // file → { key, summary }
  const patching = new Map();
    const patchNow = async (id, p, r) => {
      plain(r); const f = file(id, r);
      let raw; // opened without following a link, so a link in place of the file is refused rather than read or changed
      try { const fh = await fs.open(f, fss.constants.O_RDONLY | (fss.constants.O_NOFOLLOW || 0)); try { raw = await fh.readFile('utf8'); } finally { await fh.close(); } } catch (e) { throw e.code === 'ELOOP' ? new Error('That conversation file is a link, so Folio will not change it.') : e; }
      const c = JSON.parse(raw); if (!Array.isArray(c.messages)) throw new Error('That conversation could not be read.');
      if (typeof p.title === 'string') c.title = p.title.replace(/\s+/g, ' ').trim().slice(0, 120);
      if (typeof p.pinned === 'boolean') { if (p.pinned) c.pinned = true; else delete c.pinned; }
      if (typeof p.archived === 'boolean') { if (p.archived) c.archived = true; else delete c.archived; }
      await writeAtomic(f, JSON.stringify(c), { mode: 0o600 });
      return c;
    };
 // id → the change in flight
  const store = {
    /** the chat folder, after checking that .folio is a real folder (turn undo files live beside the conversations) */
    folder() {
      const r = getRoot();
      if (!r) return null;
      plain(r);
      return dirOf(r);
    },
    create() {
      return own({ id: crypto.randomUUID(), title: '', created: Date.now(), updated: Date.now(), grants: {}, messages: [] });
    },
    async save(conv) {
      if (!conv.messages.length) return;
      if (!conv.title) {
        const first = conv.messages.find((m) => m.role === 'user');
        conv.title = (first?.text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      }
      conv.updated = Date.now();
      const r = conv._root ?? getRoot();
      plain(r);
      await fs.mkdir(dirOf(r), { recursive: true });
      await writeAtomic(file(conv.id, r), JSON.stringify(conv), { mode: 0o600 });
    },
    async load(id) {
      try {
        plain(getRoot());
        const c = JSON.parse(await fs.readFile(file(id), 'utf8'));
        if (!Array.isArray(c.messages)) return null;
        c.grants = {};
        return own(c);
      } catch {
        return null;
      }
    }, // a stored grant is never trusted: permissions are given in the app, per session
    /**
     * Every conversation, newest activity first, as a summary (id, title, dates, a one-line preview, pinned, archived). Files are
     * read once and kept by size and time stamp, so a long archive is not parsed again on every call. `text` is what search looks in.
     */
    async list() {
      let names;
      try {
        plain(getRoot());
        names = await fs.readdir(dir());
      } catch {
        return [];
      }
      const out = [],
        seen = new Set();
      for (const n of names.filter((x) => x.endsWith('.json'))) {
        const f = path.join(dir(), n);
        seen.add(f);
        try {
          const fh = await fs.open(f, fss.constants.O_RDONLY | (fss.constants.O_NOFOLLOW || 0));
          let st, raw; // one handle: the size and time stamp are those of the bytes read
          try {
            st = await fh.stat();
            const key0 = `${st.size}:${st.mtimeMs}`,
              hit0 = cache.get(f);
            if (hit0 && hit0.key === key0) {
              out.push(hit0.sum);
              continue;
            }
            raw = await fh.readFile('utf8');
          } finally {
            await fh.close();
          }
          const key = `${st.size}:${st.mtimeMs}`;
          const c = JSON.parse(raw);
          if (!Array.isArray(c.messages)) continue;
          const talk = c.messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text);
          const last = talk.at(-1)?.text || '';
          const sum = {
            id: c.id,
            title: c.title || '',
            created: c.created || c.updated || 0,
            updated: c.updated || 0,
            usage: c.usage || null,
            pinned: c.pinned === true,
            archived: c.archived === true,
            project: typeof c.project === 'string' ? c.project : '',
            count: talk.length,
            preview: last.replace(/\s+/g, ' ').trim().slice(0, 140),
            text: `${c.title || ''}\n${c.project || ''}\n${talk.map((m) => m.text).join('\n')}`.slice(0, 100000).toLowerCase(),
          };
          cache.set(f, { key, sum });
          out.push(sum);
        } catch {
          /* damaged file: skipped */
        }
      }
      for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k); // also drops entries of a workspace that was left
      return out.sort((a, b) => b.updated - a.updated);
    },
    /** rename, pin or archive a stored conversation without changing its last-activity time */
    patch(id, p) {
      const root = getRoot(),
        run = (patching.get(id) || Promise.resolve()).catch(() => {}).then(() => patchNow(id, p, root));
      patching.set(id, run);
      return run.finally(() => {
        if (patching.get(id) === run) patching.delete(id);
      });
    }, // one change at a time per conversation, so pin then archive keep both
    async remove(id) {
      const r = getRoot();
      plain(r);
      const u = path.join(dirOf(r), 'undo');
      const ul = await fs.lstat(u).catch((e) => {
        if (e.code === 'ENOENT') return null;
        throw e;
      }); // only "not there" counts as absent
      if (ul && !ul.isDirectory()) throw new Error('The undo folder is a link, so Folio will not delete inside it.'); // checked before anything is removed
      const fd = path.join(dirOf(r), 'files'),
        fl = await fs.lstat(fd).catch((e) => {
          if (e.code === 'ENOENT') return null;
          throw e;
        });
      if (fl && !fl.isDirectory()) throw new Error('The files folder is a link, so Folio will not delete inside it.');
      const jf = file(id, r);
      /* throws on a bad id before anything is removed */ await fs.rm(path.join(fd, id), { recursive: true, force: true });
      await fs.rm(jf, { force: true }); // its attached files first: if they cannot go, the conversation stays and can be deleted again
      await fs.rm(path.join(u, id + '.json'), { force: true });
    },
  };
  return store;
}
