// Refreshes the generated block of docs/MEMORY.md: version, open pull requests and open issues per milestone.
// Deterministic, no AI, no secrets beyond the workflow's own GITHUB_TOKEN. Decisions stay hand-written.
// Usage: GITHUB_TOKEN=... node scripts/memory-sync.mjs owner/repo   (without a token it only reads public data)
import { readFileSync, writeFileSync } from 'node:fs';

const repo = process.argv[2] || process.env.GITHUB_REPOSITORY;
if (!repo) throw new Error('usage: memory-sync.mjs owner/repo');
const file = new URL('../docs/MEMORY.md', import.meta.url);
const START = '<!-- auto:start -->';
const END = '<!-- auto:end -->';

const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'folio-memory-sync' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const get = async (path) => {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`https://api.github.com/repos/${repo}/${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const rows = await res.json();
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
};
// Titles come from the network and anyone can write them: keep letters, digits and plain punctuation only, so a title
// can never add HTML, a comment end marker, a link or any other Markdown to the file.
const clean = (t) => String(t).replace(/[^\p{L}\p{N} .,:;()/#+&'?!-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
// Branch names are restricted by GitHub, but are cleaned the same way.
const branch = (t) => String(t).replace(/[^\w./-]+/g, '').slice(0, 80);

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const prs = await get('pulls?state=open');
const issues = (await get('issues?state=open')).filter((i) => !i.pull_request);

const byMilestone = new Map();
for (const i of issues) {
  const m = i.milestone ? i.milestone.title : 'No milestone';
  if (!byMilestone.has(m)) byMilestone.set(m, []);
  byMilestone.get(m).push(i);
}

const lines = [`\`main\` is at ${version}.`, '', '**Open pull requests**', ''];
if (!prs.length) lines.push('- none');
for (const p of prs) lines.push(`- #${p.number} ${clean(p.title)} (\`${branch(p.head.ref)}\`${p.draft ? ', draft' : ''})`);
for (const [m, list] of [...byMilestone].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
  lines.push('', `**Open issues, milestone ${m}**`, '');
  for (const i of list.sort((a, b) => a.number - b.number)) {
    const flag = i.labels.some((l) => l.name === 'needs-person') ? ' (needs a person)' : '';
    lines.push(`- #${i.number} ${clean(i.title)}${flag}`);
  }
}

const text = readFileSync(file, 'utf8');
const a = text.indexOf(START);
const b = text.indexOf(END);
if (a < 0 || b < a) throw new Error('markers missing in docs/MEMORY.md');
const next = `${text.slice(0, a + START.length)}\n${lines.join('\n')}\n${text.slice(b)}`;
if (next !== text) writeFileSync(file, next);
console.log(next === text ? 'MEMORY.md already current' : 'MEMORY.md updated');
