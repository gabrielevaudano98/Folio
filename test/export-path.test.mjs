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
await assert.rejects(exportPath(path.join(dir, 'Deck'), 'gif'), /\.gif file/);
console.log('  ok another extension, or none, is refused (a note is never replaced)');
if (process.platform !== 'win32') {
  fs.writeFileSync(path.join(dir, 'Notes.md'), '# note'); fs.symlinkSync(path.join(dir, 'Notes.md'), path.join(dir, 'Trap.webm'));
  await assert.rejects(exportPath(path.join(dir, 'Trap.webm'), 'webm'), /\.webm file/);
  fs.symlinkSync(path.join(dir, 'Missing.md'), path.join(dir, 'Dangling.pdf'));
  await assert.rejects(exportPath(path.join(dir, 'Dangling.pdf'), 'pdf'), /\.pdf file/);
  fs.writeFileSync(path.join(dir, 'Real.webm'), ''); fs.symlinkSync(path.join(dir, 'Real.webm'), path.join(dir, 'Ok.webm'));
  assert.equal(await exportPath(path.join(dir, 'Ok.webm'), 'webm'), path.join(dir, 'Ok.webm'));
  assert.equal(fs.readFileSync(path.join(dir, 'Notes.md'), 'utf8'), '# note');
  console.log('  ok a link is checked by where it leads');
}
