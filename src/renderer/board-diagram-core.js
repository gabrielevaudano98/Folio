// Folio — boards written as Mermaid or PlantUML text (#424). A `.board.md` file keeps its name; what it holds is told by the
// first diagram block after the optional front matter: ```board (the visual board, board-md), ```mermaid or ```plantuml.
// The block is plain text, so the file stays readable, diffable and editable by an AI. Pure functions, no DOM.
export const DIAGRAM_KINDS = ['mermaid', 'plantuml'];
const FENCE = /^(`{3,}|~{3,})[ \t]*(board|mermaid|plantuml)\b[^\r\n]*\r?\n/gim;

/** is this offset inside an HTML comment (ended by --> or --!>) */
const inComment = (t, at) => { const before = t.slice(0, at); return before.lastIndexOf('<!--') > Math.max(before.lastIndexOf('-->'), before.lastIndexOf('--!>')); };

/** the kind of a board file's text: 'mermaid', 'plantuml', or null for a visual board (also for text with no block yet) */
export function diagramKind(text) {
  const t = String(text ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '');
  for (const m of t.matchAll(FENCE)) {
    if (inComment(t, m.index)) continue; // a fence inside a comment is not a diagram
    return m[2].toLowerCase() !== 'board' ? m[2].toLowerCase() : null;
  }
  return null;
}

/** where the first block of this kind sits: { start, end, source } (offsets of the source text between the fences), or null */
function blockOf(text, kind) {
  const open = new RegExp(`^(\`{3,}|~{3,})[ \\t]*${kind}\\b[^\\n]*\\r?\\n`, 'gim');
  let m = null; for (const x of text.matchAll(open)) { if (!inComment(text, x.index)) { m = x; break; } } // the same block diagramKind saw
  if (!m) return null;
  const start = m.index + m[0].length, fence = m[1];
  const close = new RegExp(`^${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`, 'm');
  const rest = text.slice(start), c = close.exec(rest);
  const end = c ? start + c.index : text.length;
  return { start, end, source: text.slice(start, end).replace(/\r?\n$/, '') };
}
export const diagramSource = (text, kind = diagramKind(text)) => (kind && blockOf(String(text), kind)?.source) || '';

/** the text with the diagram block's source replaced (everything else kept byte for byte) */
export function withDiagramSource(text, source, kind = diagramKind(text)) {
  text = String(text); const b = kind && blockOf(text, kind);
  if (!b || source === b.source) return text; // nothing changed: the file stays byte for byte
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const body = String(source).replace(/\r?\n/g, nl).replace(/(\r?\n)*$/, '');
  return text.slice(0, b.start) + (body ? body + nl : '') + text.slice(b.end);
}

const MERMAID_START = 'flowchart LR\n  start([Start]) --> idea[Write the idea]\n  idea --> ok{Clear?}\n  ok -->|yes| done([Share])\n  ok -->|no| idea';
const PLANTUML_START = '@startuml\nAlice -> Bob: Hello\nBob --> Alice: Hi\n@enduml';
/** a new board file of this kind ('board' for the visual one is made by the app) */
export function newDiagramDoc(kind, title) {
  const src = kind === 'plantuml' ? PLANTUML_START : MERMAID_START;
  const what = kind === 'plantuml' ? 'PlantUML' : 'Mermaid';
  return `# ${title}\n\nA ${what} diagram. The block is plain text: edit it here, or let your AI edit it. The picture is drawn from it.\n\n\`\`\`${kind}\n${src}\n\`\`\`\n`;
}
