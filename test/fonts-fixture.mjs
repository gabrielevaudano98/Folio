// A synthetic TrueType font (head, name and OS/2 tables only) for the font-embedding tests (#445).
export function ttf({ family = 'Brand', fsType = 0, italic = false, weight = 400, flavor = '\0\x01\0\0' } = {}) {
  const name = Buffer.alloc(6 + 12 * 3 + 2 * (family.length * 2 + 'Italic'.length + 'Regular'.length + 2) + 16); name.writeUInt16BE(0, 0); name.writeUInt16BE(3, 2); name.writeUInt16BE(6 + 36, 4);
  let at = 6 + 36; const put = (i, id, s) => { const b = Buffer.from(s, 'utf16le').swap16(); name.writeUInt16BE(3, 6 + i * 12); name.writeUInt16BE(1, 6 + i * 12 + 2); name.writeUInt16BE(0x409, 6 + i * 12 + 4); name.writeUInt16BE(id, 6 + i * 12 + 6); name.writeUInt16BE(b.length, 6 + i * 12 + 8); name.writeUInt16BE(at - (6 + 36), 6 + i * 12 + 10); b.copy(name, at); at += b.length; };
  put(0, 1, family); put(1, 2, italic ? 'Italic' : 'Regular'); put(2, 4, `${family} ${italic ? 'Italic' : 'Regular'}`);
  const nameT = name.subarray(0, at);
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(1, 0); os2.writeUInt16BE(weight, 4); os2.writeUInt16BE(fsType, 8); os2.writeUInt16BE(italic ? 1 : 0, 62); os2.fill(7, 32, 42); os2.writeUInt32BE(0xabcd, 42);
  const head = Buffer.alloc(54); head.writeUInt32BE(0x1234abcd, 8);
  const tabs = [['OS/2', os2], ['head', head], ['name', nameT]];
  const dirLen = 12 + tabs.length * 16; const pad = (n) => (n + 3) & ~3;
  let off = dirLen; const out = Buffer.alloc(dirLen + tabs.reduce((a, [, b]) => a + pad(b.length), 0)); out.write(flavor, 0, 'latin1'); out.writeUInt16BE(tabs.length, 4);
  tabs.forEach(([t, b], i) => { out.write(t, 12 + i * 16, 'latin1'); out.writeUInt32BE(off, 12 + i * 16 + 8); out.writeUInt32BE(b.length, 12 + i * 16 + 12); b.copy(out, off); off += pad(b.length); });
  return new Uint8Array(out);
}
