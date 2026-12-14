// Folio — boards written as Mermaid or PlantUML text (#424). A `.board.md` file keeps its name; what it holds is told by the
// first diagram block after the optional front matter: ```board (the visual board, board-md), ```mermaid, ```plantuml or
// ```excalidraw (an Excalidraw scene, #465: JSON, drawn by the lazy-loaded Excalidraw editor).
// The block is plain text, so the file stays readable, diffable and editable by an AI. Pure functions, no DOM.
export const DIAGRAM_KINDS = ['mermaid', 'plantuml']; // the text kinds; 'excalidraw' is a drawing, not text to convert
const FENCE = /^(`{3,}|~{3,})[ \t]*(board|mermaid|plantuml|excalidraw)\b[^\r\n]*\r?\n/gim;

/** is this offset inside an HTML comment (ended by --> or --!>) */
const inComment = (t, at) => { const before = t.slice(0, at); return before.lastIndexOf('<!--') > Math.max(before.lastIndexOf('-->'), before.lastIndexOf('--!>')); };

/** the kind of a board file's text: 'mermaid', 'plantuml', 'excalidraw', or null for a visual board (also for text with no block yet) */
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
  if (kind === 'excalidraw') return newExcalidrawDoc(title);
  const src = kind === 'plantuml' ? PLANTUML_START : MERMAID_START;
  const what = kind === 'plantuml' ? 'PlantUML' : 'Mermaid';
  return `# ${title}\n\nA ${what} diagram. The block is plain text: edit it here, or let your AI edit it. The picture is drawn from it.\n\n\`\`\`${kind}\n${src}\n\`\`\`\n`;
}

const EMPTY_SCENE = '{"type":"excalidraw","version":2,"source":"folio","elements":[],"appState":{},"files":{}}';
/** a new Excalidraw board file: the scene is JSON in the block, so the file stays diffable */
export const newExcalidrawDoc = (title) => `# ${title}\n\nAn Excalidraw drawing. The block holds the scene as JSON: draw in the editor, or let your AI edit it.\n\n\`\`\`excalidraw\n${EMPTY_SCENE}\n\`\`\`\n`;

/** the scene of an Excalidraw board file: { elements, appState, files, valid }; empty when the block is missing, and valid false when it is there but unreadable */
export function excalidrawScene(text) {
  const raw = diagramSource(text, 'excalidraw'); let o; try { o = JSON.parse(raw.trim() ? raw : EMPTY_SCENE); } catch { o = null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
  return { elements: Array.isArray(o.elements) ? o.elements : [], appState: o.appState && typeof o.appState === 'object' ? o.appState : {}, files: o.files && typeof o.files === 'object' ? o.files : {}, valid: Array.isArray(o.elements) }; // valid is false for a block that is there but not a scene: the editor must not write over it
}

/** a scene as the text kept in the block: one element per line, so a change shows in a diff as the elements that moved */
export function excalidrawText(scene) {
  const els = (scene.elements || []).filter((e) => !e.isDeleted).map((e) => '  ' + JSON.stringify(e));
  const rest = (k, v) => `${JSON.stringify(k)}:${JSON.stringify(v ?? {})}`;
  return `{"type":"excalidraw","version":2,"source":"folio",\n"elements":[${els.length ? '\n' + els.join(',\n') + '\n' : ''}],\n${rest('appState', scene.appState)},\n${rest('files', scene.files)}}`;
}
