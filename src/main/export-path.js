// Folio — where an export may be written. Exports go only where the person chose in the OS save dialog and only with the
// export's own file type (AGENTS.md, invariant 2). A name without that extension gets it (refused if that file already
// exists, since the dialog did not ask about it); any other extension is refused, so an export never replaces a note or
// another kind of file. Tested in test/export-path.test.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';

/** the path to write an export of type `ext` (e.g. 'pdf', 'drawio.svg') to, from the path the save dialog returned */
export async function exportPath(filePath, ext) {
  const want = `.${String(ext).toLowerCase()}`;
  if (filePath.toLowerCase().endsWith(want)) return filePath;
  if (path.extname(filePath)) throw new Error(`An export to ${String(ext).toUpperCase()} must be saved as a .${ext} file. Choose another name.`);
  const named = filePath + want;
  if (await fs.lstat(named).then(() => true, () => false)) throw new Error(`${path.basename(named)} already exists. Choose another name.`);
  return named;
}
