// Folio — exports keep their own file type: they can never replace a note or another kind of file.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { exportPath } from '../src/main/export-path.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-export-path-'));
console.log('\nexport paths');
assert.equal(await exportPath(path.join(dir, 'Deck.mp4'), 'mp4'), path.join(dir, 'Deck.mp4'));
assert.equal(await exportPath(path.join(dir, 'Deck.PDF'), 'pdf'), path.join(dir, 'Deck.PDF'), 'case does not matter');
assert.equal(await exportPath(path.join(dir, 'Board.drawio.svg'), 'drawio.svg'), path.join(dir, 'Board.drawio.svg'), 'a double extension');
console.log('  ok the right extension is kept');
await assert.rejects(exportPath(path.join(dir, 'Notes.md'), 'webm'), /must be saved as a \.webm file/);
await assert.rejects(exportPath(path.join(dir, 'Deck.svg'), 'drawio.svg'), /drawio\.svg/);
console.log('  ok another extension is refused (a note is never replaced)');
assert.equal(await exportPath(path.join(dir, 'Deck'), 'gif'), path.join(dir, 'Deck.gif'));
fs.writeFileSync(path.join(dir, 'Taken.gif'), 'x');
await assert.rejects(exportPath(path.join(dir, 'Taken'), 'gif'), /already exists/);
console.log('  ok a name without an extension gets it, unless that file exists');
