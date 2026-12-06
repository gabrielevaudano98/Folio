// Folio — where an export may be written. Exports go only where the person chose in the OS save dialog and only with the
// export's own file type (AGENTS.md, invariant 2). A name with another extension, or none, is refused (the dialog adds the
// extension on Windows and macOS), and so is a link that leads to a file of another type: an export never replaces a
// note or another kind of file. Tested in test/export-path.test.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';

/** the path to write an export of type `ext` (e.g. 'pdf', 'drawio.svg') to, from the path the save dialog returned */
export async function exportPath(filePath, ext) {
  const want = `.${String(ext).toLowerCase()}`;
  const wrong = () => new Error(`An export to ${String(ext).toUpperCase()} must be saved as a .${ext} file. Choose another name.`);
  if (!filePath.toLowerCase().endsWith(want)) throw wrong();
  const l = await fs.lstat(filePath).catch(() => null);
  if (l?.isSymbolicLink()) { // the file really written is the link's target: it must be of the same type
    const real = await fs.realpath(filePath).catch(async () => path.resolve(path.dirname(filePath), await fs.readlink(filePath)));
    if (!real.toLowerCase().endsWith(want)) throw wrong();
  }
  return filePath;
}
