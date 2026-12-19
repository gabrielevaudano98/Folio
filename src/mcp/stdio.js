// Folio — stdio MCP bridge.
// Launched by Claude Desktop, Cursor, VS Code, Windsurf, Claude Code… with the Folio binary in
// `--mcp-stdio` (see boot.js), so the user needs no Node install.
// If Folio is running, every call is relayed to it (live highlights, undo, open note).
// If Folio is closed, it works directly on the last opened folder.
import fs from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer, runTool, TOOLS, profileFilter } from '../main/mcp-tools.js';
import { createNotes } from '../main/notes.js';
import { createHistory } from '../main/history.js';
import { assertUnlocked, isLockedPage, readLockedPages } from '../main/locks.js';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const bridgePath = arg('--bridge');
const rootOverride = arg('--root');

function readBridge() {
  try { return JSON.parse(fs.readFileSync(bridgePath, 'utf8')); } catch { return {}; }
}

async function relay(name, args, ctx) {
  const b = readBridge();
  // the bridge file is Folio's own, but only a port number and a plain token may reach the request
  const port = typeof b.port === 'number' || typeof b.port === 'string' ? Number(b.port) : NaN; // an object could throw while converting
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof b.token !== 'string' || !/^[\w-]{1,256}$/.test(b.token)) return null;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/tool`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${b.token}` },
      body: JSON.stringify({ name, args, client: ctx.client }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json();
    if (!body.ok) throw Object.assign(new Error(body.error), { fromApp: true });
    return { value: body.value };
  } catch (e) {
    if (e.fromApp) throw e;
    return null; // app not reachable: fall back to direct mode
  }
}

const notes = createNotes(() => rootOverride || readBridge().workspace);
const history = createHistory(() => rootOverride || readBridge().workspace);

const backend = {
  capabilities() {
    const b = readBridge();
    return { app: true, write: b.allowWrite !== false };
  },
  async call(name, args, ctx) {
    const r = await relay(name, args, ctx);
    if (r) return r.value;
    const tool = TOOLS.find((t) => t.name === name);
    if (readBridge().allowWrite === false && tool?.write) throw new Error('Folio is set to read-only for AI assistants.');
    // Folio is closed: the page locks come from its settings.json, next to the bridge file, keyed by the folder in use
    const lockedPages = bridgePath && tool?.write ? readLockedPages(path.join(path.dirname(bridgePath), 'settings.json')) : {};
    const workspace = rootOverride || readBridge().workspace;
    assertUnlocked(tool, args, { notes, lockedPages, workspace });
    return runTool(notes, name, args, {
      history,
      client: ctx?.client,
      isLocked: (rel) => isLockedPage(lockedPages, workspace, rel),
      onWrite: async (r) => {
        try {
          if (r.before != null) await history.snapshot(r.path, r.before, { reason: 'before-ai', force: true });
          await history.snapshot(r.path, r.after, { by: ctx?.client || 'AI', reason: 'ai', force: true });
        } catch {
          /* a history failure must not fail the write that already happened */
        }
      },
    });
  },
};

const profile = argv.includes('--profile') ? arg('--profile') : process.env.FOLIO_MCP_PROFILE || undefined; // a bare --profile is refused, not read as the default
try { if (!profile && argv.includes('--profile')) throw new Error('--profile needs a name.'); profileFilter(profile); } catch (e) { console.error(e.message); process.exit(2); }
const server = buildServer(backend, { profile });
await server.connect(new StdioServerTransport());
