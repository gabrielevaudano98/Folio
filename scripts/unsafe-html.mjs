// Finds ${…} interpolations that reach innerHTML / insertAdjacentHTML / outerHTML without an escape.
// Used by test/innerhtml-safe.test.mjs. Conservative: anything it cannot prove safe is reported.
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';

const ESC_FNS = new Set(['esc', 'Number', 'parseInt', 'parseFloat', 'encodeURIComponent', 'keyLabel', 'fmtSize', 'num', 'n']);
// Text helpers: only as safe as their arguments (the {name} values of tr() are inserted raw).
const TEXT_FNS = new Set(['tr', 'tl', 't', 'L', 'ic']);
const NUMERIC_NAMES = /^(i|j|k|n|idx|index|ix|count|step|steps|w|h|x|y|z|tk|uid|pageIdx|cur|popAt|sel)$/;
const NUM_FNS = /^(Math|Number)\./;

function name(n) {
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'MemberExpression' && !n.computed) return `${name(n.object)}.${n.property.name}`;
  return '';
}
function returned(fn) {
  if (fn.body.type !== 'BlockStatement') return [fn.body];
  const out = [];
  (function walk(n) { if (!n || typeof n.type !== 'string') return; if (n.type === 'ReturnStatement' && n.argument) out.push(n.argument); if (/Function/.test(n.type) && n !== fn) return; for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v.type === 'string') walk(v); } })(fn.body);
  return out;
}
export function isSafe(n) {
  switch (n.type) {
    case 'Literal': return true;
    case 'TemplateLiteral': return n.expressions.every(isSafe);
    case 'ConditionalExpression': return isSafe(n.consequent) && isSafe(n.alternate);
    case 'LogicalExpression': return isSafe(n.left) && isSafe(n.right);
    case 'BinaryExpression': return isSafe(n.left) && isSafe(n.right);
    case 'UnaryExpression': return true;
    case 'UpdateExpression': return true;
    case 'TaggedTemplateExpression': return false;
    case 'AwaitExpression': return false;
    case 'ArrayExpression': return n.elements.every((e) => e && isSafe(e));
    case 'Identifier': return NUMERIC_NAMES.test(n.name) || n.name === 'undefined';
    case 'MemberExpression': { const s = name(n); return /\.length$/.test(s) || /^icons\./.test(s) || /^host\.icons\./.test(s) || /^opts\.icons\./.test(s) || /^S\.icons\./.test(s) || (n.computed && /^icons$/.test(name(n.object))); }
    case 'CallExpression': {
      const c = n.callee, s = name(c);
      if (ESC_FNS.has(s) || NUM_FNS.test(s) || s === 'CSS.escape') return true;
      if (TEXT_FNS.has(s)) return n.arguments.every((a) => a.type !== 'SpreadElement' && isSafe(a));
      if (c.type === 'MemberExpression' && c.property.name === 'join') return isSafe(c.object) && n.arguments.every(isSafe);
      if (c.type === 'MemberExpression' && /^(map|flatMap)$/.test(c.property.name)) { const f = n.arguments[0]; return !!f && /Function/.test(f.type) && returned(f).every(isSafe); }
      if (c.type === 'MemberExpression' && /^(filter|slice|reverse|sort|concat)$/.test(c.property.name)) return isSafe(c.object) && (c.property.name === 'concat' ? n.arguments.every(isSafe) : true);
      return false;
    }
    default: return false;
  }
}
const prop = (m) => (m.computed ? (m.property.type === 'Literal' ? String(m.property.value) : '') : m.property.name);
const HTML_SINK = (n) => (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && /^(innerHTML|outerHTML)$/.test(prop(n.left)) && n.right)
  || (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && prop(n.callee) === 'insertAdjacentHTML' && n.arguments[1]);

export function unsafeHtml(root = 'src') {
  const out = [];
  const files = [];
  const walkDir = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.posix.join(d.replace(/\\/g, '/'), f.name); if (f.isDirectory()) walkDir(p); else if (/\.js$/.test(f.name)) files.push(p); } };
  walkDir(root);
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    let ast; try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true }); } catch (e) { out.push({ file, expr: `cannot parse: ${e.message}`, line: 1 }); continue; }
    (function walk(n) {
      if (!n || typeof n.type !== 'string') return;
      const rhs = HTML_SINK(n);
      if (rhs) collect(rhs, file, src, out);
      for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v.type === 'string') walk(v); }
    })(ast);
  }
  return out;
}
function collect(n, file, src, out) {
  if (n.type === 'TemplateLiteral') { for (const e of n.expressions) { if (!isSafe(e)) out.push({ file, expr: src.slice(e.start, e.end).replace(/\s+/g, ' ').slice(0, 90), line: src.slice(0, e.start).split('\n').length }); } return; }
  if (n.type === 'BinaryExpression' && n.operator === '+') { collect(n.left, file, src, out); collect(n.right, file, src, out); return; }
  if (n.type === 'Literal') return;
  if (!isSafe(n)) out.push({ file, expr: src.slice(n.start, n.end).replace(/\s+/g, ' ').slice(0, 90), line: src.slice(0, n.start).split('\n').length });
}
