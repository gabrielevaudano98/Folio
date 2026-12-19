// No new dead code (#564): every export of src is read by another file of src, test or scripts. The two below are the entry
// points of the `folio` command line (reached by name from the binary), so nothing in the repository imports them.
import assert from 'node:assert/strict';
import { deadExports } from '../scripts/dead-exports.mjs';

const ENTRY_POINTS = ['src/main/folio-check.js:runCheck', 'src/main/merge-driver.js:runMergeDriver'];
const dead = deadExports().filter((x) => !ENTRY_POINTS.includes(x));
assert.deepEqual(dead, [], `exports that nothing reads (delete them, or list a real entry point in this test):\n${dead.join('\n')}`);
console.log('  ✓ no export of src is left unread');
