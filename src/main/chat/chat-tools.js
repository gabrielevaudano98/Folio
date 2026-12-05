// Folio — the tools only the chat has. Everything else comes from the MCP tool table (src/main/mcp-tools.js).
import { z } from 'zod';

const rw = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const CHAT_TOOLS = [
  { name: 'create_folder', title: 'Create folder', write: true, annotations: rw,
    description: 'Create a folder (and any missing parent folders) inside the workspace.',
    input: { path: z.string().describe('Relative folder path, e.g. "projects/2027"') } },
  { name: 'delete_path', title: 'Delete', write: true, annotations: { ...rw, destructiveHint: true },
    description: 'Move a note or a whole folder to the Trash. The person is always asked first. Prefer this over emptying a note.',
    input: { path: z.string(), reason: z.string().optional().describe('Why, shown to the person') } },
  { name: 'remember', title: 'Remember', write: true, annotations: rw,
    description: 'Keep one short line in the folder\'s memory note (FOLIO-memory.md) so that later chats know it: a lasting preference, decision or convention the person stated. Not for passing details or secrets.',
    input: { text: z.string().describe('One short line') } },
  { name: 'propose_plan', title: 'Propose a plan', write: false, annotations: { readOnlyHint: true, openWorldHint: false },
    description: 'Before a large reorganisation (many notes moved, merged, renamed or rewritten), list the steps and let the person approve all of them or pick some. Nothing changes until they answer; the result names the approved steps. Then do only those.',
    input: { steps: z.array(z.object({ title: z.string().describe('One short action'), detail: z.string().optional() })).min(1).max(20) } },
];

/** deps: { mkdir(rel), trash(rel) -> {token}, onTrashed?(rel, token), remember(text) } */
export async function runChatTool(name, a, deps) {
  if (name === 'create_folder') { await deps.mkdir(a.path); return `Created folder ${a.path}`; }
  if (name === 'delete_path') { const r = await deps.trash(a.path); await deps.onTrashed?.(a.path, r.token); return `Moved ${a.path} to the Trash`; }
  if (name === 'remember') { await deps.remember(a.text); return 'Remembered.'; }
  throw new Error(`Unknown tool ${name}`);
}
