// Refreshes test/timings.json from the FOLIO_TIMINGS lines a CI run's test shards print (see test/run.mjs).
//   node scripts/test-timings.mjs            the latest successful CI run on main
//   node scripts/test-timings.mjs 123456789  that run
// Needs the GitHub CLI (`gh`), signed in. Steps the run did not report keep their old time; steps test/run.mjs no longer lists are dropped. Run from the repository root.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const repo = process.env.GITHUB_REPOSITORY || execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim().replace(/^.*github\.com[:/]/, '').replace(/\.git$/, '');
const run = process.argv[2] || gh(`repos/${repo}/actions/workflows/ci.yml/runs?branch=main&status=success&per_page=1`, '--jq', '.workflow_runs[0].id').trim();
const jobs = JSON.parse(gh(`repos/${repo}/actions/runs/${run}/jobs?per_page=100`)).jobs.filter((j) => /Shard/.test(j.name));
if (!jobs.length) throw new Error(`run ${run} has no test shards`);

const file = new URL('../test/timings.json', import.meta.url);
let old = {};
try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const fresh = {};
for (const j of jobs) {
  const line = gh(`repos/${repo}/actions/jobs/${j.id}/logs`).split('\n').find((l) => l.includes('FOLIO_TIMINGS {'));
  if (line) Object.assign(fresh, JSON.parse(line.slice(line.indexOf('{'))));
}
const all = { ...old, ...fresh };
// Keep only steps test/run.mjs still lists.
const listed = fs.readFileSync(new URL('../test/run.mjs', import.meta.url), 'utf8');
const merged = Object.fromEntries(Object.keys(all).sort().filter((k) => listed.includes(`'${k.split(' ')[0]}'`)).map((k) => [k, all[k]]));
fs.writeFileSync(file, JSON.stringify(merged, null, 2) + '\n');
console.log(`${Object.keys(fresh).length} timings from run ${run}; test/timings.json has ${Object.keys(merged).length} steps`);
