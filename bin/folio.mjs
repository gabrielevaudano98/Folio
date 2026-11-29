#!/usr/bin/env node
// Folio on the command line, for git and CI (no window): `folio check [folder] [--json]` and
// `folio merge-driver <base> <ours> <theirs> [path]` (or `folio merge-driver --install` in a repository).
const [cmd, ...args] = process.argv.slice(2);
const usage = 'usage: folio check [folder] [--json]\n       folio merge-driver <base> <ours> <theirs> [path]\n       folio merge-driver --install\n';
let code = 2;
if (cmd === 'check') code = await (await import('../src/main/folio-check.js')).runCheck(args);
else if (cmd === 'merge-driver') code = await (await import('../src/main/merge-driver.js')).runMergeDriver(args);
else process.stderr.write(usage);
process.exitCode = code;
