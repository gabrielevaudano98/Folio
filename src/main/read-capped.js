// Folio — read a file through one handle, refusing it once more than `cap` bytes are read.
// A size check by path before reading misses a file that is swapped or grows in between; this checks what is read.
import fs from 'node:fs/promises';

/** the file's bytes; throws `tooBig` (a message) once more than `cap` bytes are read */
export async function readCapped(file, cap, tooBig) {
  const fh = await fs.open(file, 'r');
  try {
    const chunks = []; let total = 0;
    for (;;) {
      const chunk = Buffer.allocUnsafe(Math.min(1 << 20, cap + 1 - total));
      const { bytesRead } = await fh.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      chunks.push(chunk.subarray(0, bytesRead)); total += bytesRead;
      if (total > cap) throw new Error(tooBig);
    }
    return Buffer.concat(chunks, total);
  } finally { await fh.close(); }
}
