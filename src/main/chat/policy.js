// Folio — what the chat may do on its own. Pure: tested in test/chat.test.mjs.
//   classify(tool, args, ctx) -> { decision: 'auto' | 'ask' | 'deny', reason, remember }
// 'remember' says the person may allow this kind of step for the rest of the chat; a delete never can be remembered.
// Paths outside the folder, hidden paths and other file types are not decided here: notes.resolve() refuses them for
// every tool, whatever the person approves.

/** @param {{name:string,write?:boolean,annotations?:{destructiveHint?:boolean}}} tool
 *  @param {{mode?:'auto'|'manual', allowWrite:boolean, exists:(p:string)=>Promise<boolean>, moves:number, allowOverwrites:boolean}} ctx */
export async function classify(tool, args, ctx) {
  if (tool.remoteTool) return remote(tool, args, ctx);
  if (tool.network) return internet(tool, args, ctx);
  if (!tool.write) return { decision: 'auto' };
  if (!ctx.allowWrite) return { decision: 'deny', reason: 'Folio is set to read-only for AI. Turn on "Let AI edit notes" to let the chat change files.' };
  const v = await automatic(tool, args, ctx);
  // manual mode (#435): every change is approved one by one; what already asks keeps its own reason and limits
  if (ctx.mode !== 'manual') return v;
  return v.decision === 'auto' ? { ...v, decision: 'ask', reason: 'Change your notes', remember: false } : v.decision === 'ask' ? { ...v, remember: false } : v; // a grant for the chat must not outlive manual mode
}

async function automatic(tool, args, ctx) {
  switch (tool.name) {
    case 'delete_path': return { decision: 'ask', reason: 'Move to the Trash', remember: false };
    case 'restore_version': case 'restore_checkpoint': return ctx.allowOverwrites ? { decision: 'auto' } : { decision: 'ask', reason: 'Replace the note with an older version', remember: true };
    case 'write_note': {
      if (!(await ctx.exists(args.path))) return { decision: 'auto', create: true }; // creating: the agent runs it as an exclusive create, so a note that appears meanwhile is never replaced
      return ctx.allowOverwrites ? { decision: 'auto' } : { decision: 'ask', reason: 'Replace the whole note', remember: true };
    }
    case 'replace_section': return ctx.allowOverwrites ? { decision: 'auto' } : { decision: 'ask', reason: 'Replace a section', remember: true };
    case 'move_note': if (await ctx.isDir?.(args.from)) return { decision: 'ask', reason: 'Move a whole folder', remember: false };
      return ctx.moves >= 2 ? { decision: 'ask', reason: 'Move several files in one go', remember: false } : { decision: 'auto' };
    case 'remove_object': return { decision: 'ask', reason: `Remove object ${String(args.id).slice(0, 60)} from slide ${String(args.slide).slice(0, 20)}`, remember: false };
    case 'apply_design_idea': return ctx.allowOverwrites ? { decision: 'auto' } : { decision: 'ask', reason: `Apply design idea ${String(args?.idea).slice(0, 60)} to slide ${String(args?.slide).slice(0, 20)}`, remember: true };
    default: return { decision: 'auto' };
  }
}

/** a tool of a remote MCP server (#504 phase 7): every call asks; the person may allow that server for the rest of the chat, never in manual mode */
function remote(tool, args, ctx) {
  const grant = `mcp:${tool.server}`;
  if (ctx.grants?.[grant] && ctx.mode !== 'manual') return { decision: 'auto' };
  const shown = (() => { try { return JSON.stringify(args ?? {}); } catch { return ''; } })().replace(/\s+/g, ' ');
  return { decision: 'ask', reason: `Ask the remote server “${String(tool.serverName).slice(0, 60)}” to run ${String(tool.remote).slice(0, 60)} ${shown.length > 200 ? shown.slice(0, 200) + '…' : shown}`.trim(), remember: ctx.mode !== 'manual', grant };
}

/** the internet (#433): off until the person turns it on, then every step asks. Reading may be allowed for the rest of the chat; a download or an image never. */
function internet(tool, args, ctx) {
  if (!ctx.web) return { decision: 'deny', reason: 'The internet is off. The person can turn it on from the + menu of the chat.' };
  if (tool.write && !ctx.allowWrite) return { decision: 'deny', reason: 'Folio is set to read-only for AI. Turn on "Let AI edit notes" to let the chat change files.' };
  const clip = (x, n) => ((s) => (s.length > n ? `${s.slice(0, n)}… (cut: ${s.length} characters in all)` : s))(String(x ?? '').replace(/\s+/g, ' '));
  switch (tool.name) {
    case 'web_search': case 'web_fetch': {
      if (ctx.webGranted && ctx.mode !== 'manual') return { decision: 'auto' };
      return { decision: 'ask', reason: tool.name === 'web_search' ? `Search the web for “${clip(args?.query, 80)}”` : `Read the page ${clip(args?.url, 200)}`, remember: ctx.mode !== 'manual', grant: 'web' };
    }
    case 'download_file': return { decision: 'ask', reason: `Download ${clip(args?.url, 200)} into ${clip(args?.path, 80)}`, remember: false };
    case 'generate_image': return { decision: 'ask', reason: `Make an image with OpenAI (may cost money): “${clip(args?.prompt, 300)}”`, remember: false };
    default: return { decision: 'deny', reason: 'Unknown step.' };
  }
}
