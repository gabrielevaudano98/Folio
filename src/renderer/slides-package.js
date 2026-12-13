// Folio — opening an untrusted template package (.potx .potm .otp .odp) safely.
// The file is data: limits on size, entries and expansion (zip bombs), no path that leaves the package, and a report of
// what is not imported. Macros (vbaProject.bin, ODF Basic and scripts) and embedded objects are never read, let alone run.
import JSZip from 'jszip';

export const LIMITS = { entries: 4000, entryBytes: 64 * 1024 * 1024, totalBytes: 400 * 1024 * 1024, ratio: 200 };
/** a full deck may carry long videos: bigger parts, same shape checks */
export const DECK_LIMITS = { entries: 20000, entryBytes: 512 * 1024 * 1024, totalBytes: 1536 * 1024 * 1024, ratio: 1000 };

/** a zip read with limits; throws a plain message when the package is unsafe */
// JSZip checks the real size of a part against its header when it is read, so a header that lies makes the read fail
export async function loadPackage(buf, limits = LIMITS) {
  const size = buf.byteLength ?? buf.length ?? 0;
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files);
  if (names.length > limits.entries) throw new Error('This template has too many parts to import safely.');
  let total = 0;
  for (const n of names) {
    if (/^(\/|[a-z]:)|(^|\/)\.\.(\/|$)|\\|\0/i.test(zip.files[n].unsafeOriginalName || n)) throw new Error('This template has a part with an unsafe path, so it was not imported.');
    const e = zip.files[n]; if (e.dir) continue;
    const u = e._data?.uncompressedSize;
    if (typeof u !== 'number') throw new Error('This template has a part whose size cannot be checked, so it was not imported.');
    if (u > limits.entryBytes) throw new Error('A part of this template is too large to import safely.');
    total += u;
  }
  if (total > limits.totalBytes || (size && total / size > limits.ratio && total > 20 * 1024 * 1024)) throw new Error('This template expands to too much data (possible zip bomb), so it was not imported.');
  return zip;
}

/** things a package carries that Folio never imports or runs, as lines for the report */
export async function scanPackage(zip, kind) {
  const names = Object.keys(zip.files), report = [];
  const has = (re) => names.filter((n) => re.test(n));
  if (kind === 'pptx') {
    if (has(/vbaProject\.bin$/i).length || has(/\.bin$/i).some((n) => /vba/i.test(n))) report.push('Macros were found and ignored. Folio never runs them.');
    // an embedded object is one a slide points to as an OLE object or package (a chart's own workbook is not)
    let ole = false;
    for (const n of has(/^ppt\/(slides|slideLayouts|slideMasters)\/_rels\/.*\.rels$/)) if (/relationships\/(oleObject|package)"/.test(await zip.file(n).async('string'))) { ole = true; break; }
    if (ole || has(/^ppt\/embeddings\/oleObject/i).length) report.push('Embedded objects (OLE) were left out.');
    if (has(/^ppt\/(activeX|ctrlProps)\//i).length) report.push('ActiveX controls were left out.');
  } else {
    if (has(/^(Basic|Scripts)\//i).length) report.push('Macros were found and ignored. Folio never runs them.');
    if (has(/^Object \d+\/|^ObjectReplacements\//i).length) report.push('Embedded objects were left out.');
  }
  return report;
}
