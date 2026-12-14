// Folio — PlantUML text to Mermaid text (#465), so a PlantUML board can become a visual board through the Mermaid importer.
// A small, declared subset: sequence, class, state, and component / use-case diagrams (drawn as a flowchart). Every line
// that does not translate is listed in report, one entry each, and left out. Activity, mind map, Gantt, skinparam, and
// layout hints are not handled. Pure functions, no DOM.
import { diagramSource } from './board-diagram-core.js';

const unquote = (s) => String(s ?? '').trim().replace(/^"([\s\S]*)"$/, '$1');
const idOf = (raw) => { const v = unquote(raw).replace(/^[[(:]+|[\]):]+$/g, '').trim(); return /^[A-Za-z_][\w]*$/.test(v) ? v : 'n_' + (v.replace(/[^\w]/g, '_') || 'x'); };
const labelOf = (raw) => unquote(raw).replace(/^[[(:]+|[\]):]+$/g, '').trim();
// block comments /' ... '/ are blanked out but keep their newlines, so line numbers stay right
const clean = (src) => String(src).replace(/\/'[\s\S]*?'\//g, (c) => c.replace(/[^\n]/g, '')).split(/\r?\n/).map((l, i) => ({ n: i + 1, s: l.replace(/^\s*'.*$/, '').trim() })).filter((x) => x.s && !/^@(startuml|enduml)\b/i.test(x.s) && !/^\/'[\s\S]*'\/$/.test(x.s));

/** which diagram the PlantUML text is, or null when it is none of the handled ones */
export function plantumlKind(src) {
  // classify the text without comments, so a commented-out declaration decides nothing
  const t = clean(src).map((x) => x.s).join('\n');
  if (/^\s*(abstract\s+)?(class|interface|enum|annotation)\b/m.test(t) || /\s(<\||\|>)(--|\.\.)|(--|\.\.)(\|>|<\|)|\s\*--|--\*\s|\so--|--o\s/m.test(t)) return 'class';
  if (/^\[\*\]\s*[-.]|[->.]\s*\[\*\]\s*(:.*)?$/m.test(t) || /^\s*state\b/m.test(t)) return 'state';
  // activity, mind map, Gantt and the like are not handled: refuse them before the arrow detectors take them for something else
  if (/\(\*\)|^\s*((start|stop|repeat|fork)\s*$|partition\b|swimlane\b|while\s*\(|if\s*\(|mindmap\b|gantt\b|wbs\b|salt\b)|^\s*:[^:\n]*;\s*$|^\s*(-+>|\*+)\s.*;?\s*$/m.test(t) && !/^\s*(participant|alt|loop)\b/m.test(t)) return null;
  const flowSigns = /^\s*(component|node|cloud|folder|frame|package|rectangle|artifact|usecase)\b|^\s*\[[^\]]+\]\s*(\.\.|--|->|\.|as\b)|^\s*\([^)]+\)\s*(\.\.|--|->|as\b)|^\s*:[^:\n]+:\s*(\.\.|--|->|as\b)/m.test(t);
  if (flowSigns) return 'flow';
  if (/\S+\s*(-+>|<-+)\s*\S+/m.test(t)) return 'sequence'; // participants, actors, databases and plain message arrows
  return null;
}

function sequence(lines, out, report) {
  out.push('sequenceDiagram'); const par = [];
  for (let k = 0; k < lines.length; k++) {
    const { n, s } = lines[k]; let m;
    if ((m = /^title\s+(.+)$/i.exec(s))) out.push(`  title ${m[1]}`);
    else if ((m = /^(participant|actor|boundary|control|entity|database|collections|queue)\s+(.+?)(?:\s+as\s+(\S+))?$/i.exec(s))) {
      const long = m[3] ? unquote(m[2]) : '', id = idOf(m[3] || m[2]);
      out.push(`  ${/^actor$/i.test(m[1]) ? 'actor' : 'participant'} ${id}${long ? ` as ${long}` : labelOf(m[2]) !== id ? ` as ${labelOf(m[2])}` : ''}`);
    } else if ((m = /^(?:"([^"]+)"|(\S+?))\s*(<?--?>>?|<<?--?)\s*(?:"([^"]+)"|(\S+?))\s*(?::\s*(.*))?$/.exec(s)) && /-/.test(m[3])) {
      const a = idOf(m[1] ?? m[2]), b = idOf(m[4] ?? m[5]), dashed = m[3].includes('--'), back = m[3].startsWith('<');
      out.push(`  ${back ? b : a}${dashed ? '-->>' : '->>'}${back ? a : b}: ${m[6] ?? ''}`.replace(/: $/, ':'));
    } else if ((m = /^(alt|else|opt|loop|par|break|critical|end)\b\s*(.*)$/i.exec(s)) && !/^end\s+note/i.test(s)) {
      const w = m[1].toLowerCase();
      if (w === 'par') { par.push('par'); out.push(`  par ${m[2]}`.trimEnd()); }
      else if (w === 'alt' || w === 'opt' || w === 'loop' || w === 'break' || w === 'critical') { par.push(w); out.push(`  ${w} ${m[2]}`.trimEnd()); }
      else if (w === 'else') out.push(`  ${par[par.length - 1] === 'par' ? 'and' : 'else'} ${m[2]}`.trimEnd());
      else { par.pop(); out.push('  end'); }
    } else if ((m = /^(?:r?note)\s+(over|left of|right of)\s+([^:]+?)(?:\s*:\s*(.*))?$/i.exec(s))) {
      let text = m[3];
      if (text == null) { const body = []; while (k + 1 < lines.length && !/^end\s*r?note/i.test(lines[k + 1].s)) body.push(lines[++k].s);
        if (k + 1 < lines.length) k++; else report.push({ line: n, text: s, reason: 'the note has no "end note"' }); text = body.join('<br/>'); }
      out.push(`  Note ${m[1].toLowerCase()} ${m[2].split(',').map(idOf).join(',')}: ${text}`);
    } else report.push({ line: n, text: s, reason: 'not part of the supported PlantUML sequence subset' });
  }
}

const REL = /^(?:"([^"]+)"|(\S+?))\s+(?:"([^"]*)"\s+)?(<\|--|--\|>|\*--|--\*|o--|--o|<\|\.\.|\.\.\|>|-->|<--|\.\.>|<\.\.|--|\.\.)\s+(?:"([^"]*)"\s+)?(?:"([^"]+)"|(\S+?))\s*(?::\s*(.*))?$/;
function klass(lines, out, report) {
  out.push('classDiagram'); let depth = 0;
  for (const { n, s } of lines) {
    let m;
    if (depth > 0) { if (s === '}') { depth--; out.push('  }'); } else if (/^--$|^\.\.$|^==/.test(s)) continue; else out.push(`    ${s.replace(/\{(static|abstract)\}\s*/gi, '')}`); continue; }
    if ((m = /^(?:abstract\s+class|abstract|class|interface|enum|annotation)\s+(?:"([^"]+)"\s+as\s+(\S+)|(\S+?))\s*(<<[^>]*>>)?\s*(\{)?$/i.exec(s))) {
      const id = idOf(m[2] || m[3]), kind = /^(interface|enum|abstract)/i.exec(s)?.[1]?.toLowerCase();
      if (m[1]) report.push({ line: n, text: s, reason: `the display name "${m[1]}" is not carried over (the class is called ${id})` });
      if (m[4]) report.push({ line: n, text: s, reason: `the stereotype ${m[4]} is not carried over` });
      if (m[5]) { depth++; out.push(`  class ${id} {`); if (kind) out.push(`    <<${kind}>>`); } else { out.push(`  class ${id}`); if (kind) out.push(`  <<${kind}>> ${id}`); }
    } else if ((m = REL.exec(s))) {
      const a = idOf(m[1] ?? m[2]), b = idOf(m[6] ?? m[7]);
      out.push(`  ${a} ${m[3] ? `"${m[3]}" ` : ''}${m[4]} ${m[5] ? `"${m[5]}" ` : ''}${b}${m[8] ? ` : ${m[8]}` : ''}`);
    } else if ((m = /^(\S+?)\s*:\s*(.+)$/.exec(s))) out.push(`  ${idOf(m[1])} : ${m[2].replace(/\{(static|abstract)\}\s*/gi, '')}`);
    else report.push({ line: n, text: s, reason: 'not part of the supported PlantUML class subset' });
  }
}

function state(lines, out, report) {
  out.push('stateDiagram-v2'); let depth = 0;
  for (const { n, s } of lines) {
    let m;
    if ((m = /^state\s+"([^"]+)"\s+as\s+(\S+)\s*(\{)?$/i.exec(s))) { out.push(`  state "${m[1]}" as ${idOf(m[2])}${m[3] ? ' {' : ''}`); if (m[3]) depth++; }
    else if ((m = /^state\s+(\S+?)\s*(<<\w+>>)?\s*(\{)?$/i.exec(s))) { out.push(`  state ${idOf(m[1])}${m[2] ? ` ${m[2]}` : ''}${m[3] ? ' {' : ''}`); if (m[3]) depth++; }
    else if (s === '}' && depth > 0) { depth--; out.push('  }'); }
    else if ((m = /^(\[\*\]|\S+?)\s*-+(?:\[[^\]]*\])?-*>\s*(\[\*\]|\S+?)\s*(?::\s*(.*))?$/.exec(s))) out.push(`  ${m[1] === '[*]' ? m[1] : idOf(m[1])} --> ${m[2] === '[*]' ? m[2] : idOf(m[2])}${m[3] ? `: ${m[3]}` : ''}`);
    else if ((m = /^(\S+?)\s*:\s*(.+)$/.exec(s))) out.push(`  ${idOf(m[1])} : ${m[2]}`);
    else report.push({ line: n, text: s, reason: 'not part of the supported PlantUML state subset' });
  }
}

/** components, nodes, databases, use cases and actors with arrows between them, drawn as a flowchart */
function flow(lines, out, report) {
  out.push('flowchart LR');
  // one id per distinct source name; names that normalise to the same id get a numbered one, so no two components merge
  // 'end' is reserved in Mermaid (the importer renames it), so no node may take it
  const aliases = new Map(), names = new Map(), used = new Set(['end']);
  const node = (raw, as) => {
    const label = labelOf(raw), key = as ? unquote(as) : label;
    // an explicit alias is looked up first; a display name only answers a plain reference
    const known = as ? aliases.get(key) : aliases.get(key) ?? names.get(key);
    if (known) return known;
    let id = idOf(key), k = 1;
    while (used.has(id)) id = `${idOf(key)}_${++k}`;
    used.add(id); (as ? aliases : names).set(key, id);
    if (as && !names.has(label)) names.set(label, id);
    out.push(`  ${id}["${label.replace(/"/g, "'")}"]`);
    return id;
  };
  const END = String.raw`("[^"]+"|\[[^\]]+\]|\([^)]+\)|:[^:]+:|[\w.]+)`;
  for (const { n, s } of lines) {
    let m;
    if ((m = /^(?:component|node|cloud|database|folder|frame|package|rectangle|artifact|usecase|actor|queue|interface)\s+(\[[^\]]+\]|"[^"]+"|\S+?)(?:\s+as\s+(\S+))?\s*(\{?)$/i.exec(s))) {
      node(m[1], m[2]);
      if (m[3]) report.push({ line: n, text: s, reason: 'the container is not drawn; its members are placed flat' });
    }
    else if ((m = new RegExp(`^${END}\\s+as\\s+(\\S+)$`).exec(s)) && /^[[(:"]/.test(m[1])) node(m[1], m[2]);
    else if ((m = new RegExp(`^${END}\\s*(-+>|\\.+>|-+|\\.+)\\s*${END}\\s*(?::\\s*(.*))?$`).exec(s))) {
      const a = node(m[1], null), b = node(m[3], null), dotted = m[2].startsWith('.');
      out.push(`  ${a} ${dotted ? (m[2].endsWith('>') ? '-.->' : '-.-') : (m[2].endsWith('>') ? '-->' : '---')}${m[4] ? `|${m[4].replace(/\|/g, '/')}|` : ''} ${b}`);
    } else if (s === '}') continue; // a package or node block: its members are drawn flat
    else report.push({ line: n, text: s, reason: 'not part of the supported PlantUML component and use-case subset' });
  }
}

/** PlantUML source text → { text, report, kind }; text is Mermaid, or '' when the diagram is not one of the handled kinds */
export function plantumlToMermaid(src) {
  const kind = plantumlKind(src), report = [], out = [];
  if (!kind) return { text: '', report: [{ line: 1, text: '', reason: 'only sequence, class, state, component and use-case diagrams can be converted' }], kind: null };
  ({ sequence, class: klass, state, flow })[kind](clean(src), out, report);
  return { text: out.join('\n'), report, kind };
}

/** the source of the first PlantUML block of a board file (what plantumlToMermaid reads) */
export const plantumlSource = (fileText) => diagramSource(fileText, 'plantuml');
