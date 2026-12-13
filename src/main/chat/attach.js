// Folio — media attached to a chat message (#457): images, PDFs, audio and video, only the kinds the chosen provider takes.
// The bytes live beside the conversation (<folder>/.folio/chat/files/<conversation>/<id>), the message keeps only a small reference.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const MB = 1024 * 1024;
export const ATTACH = { count: 5, total: 18 * MB, bytes: { image: 5 * MB, pdf: 10 * MB, audio: 15 * MB, video: 15 * MB }, recent: 3 };

/** extension → [kind, mime]; the type the person's file claims is not trusted */
const TYPES = {
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], gif: ['image', 'image/gif'], webp: ['image', 'image/webp'],
  pdf: ['pdf', 'application/pdf'],
  mp3: ['audio', 'audio/mp3'], wav: ['audio', 'audio/wav'], aac: ['audio', 'audio/aac'], flac: ['audio', 'audio/flac'], ogg: ['audio', 'audio/ogg'], m4a: ['audio', 'audio/aac'],
  mp4: ['video', 'video/mp4'], mov: ['video', 'video/mov'], webm: ['video', 'video/webm'], mpeg: ['video', 'video/mpeg'], mpg: ['video', 'video/mpeg'], avi: ['video', 'video/avi'],
};
export const typeOf = (name) => TYPES[String(name || '').split('.').pop().toLowerCase()] || null;

/** what each provider documents as input; a model that cannot read a kind answers with its own error. Models on this computer take none. */
export function kindsFor(provider, { customServer = false } = {}) {
  if (provider === 'anthropic') return ['image', 'pdf'];
  if (provider === 'openai') return customServer ? ['image'] : ['image', 'pdf'];
  if (provider === 'google') return ['image', 'pdf', 'audio', 'video'];
  if (provider === 'openrouter') return ['image', 'pdf'];
  if (provider === 'xai' || provider === 'openai-plan') return ['image'];
  return [];
}

/** the bytes must be what the name says, for the kinds that have a signature */
function looksRight(kind, mime, b) {
  const at = (s, o = 0) => b.subarray(o, o + s.length).toString('latin1') === s;
  if (kind === 'pdf') return at('%PDF');
  if (mime === 'image/png') return at('\x89PNG');
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (mime === 'image/gif') return at('GIF8');
  if (mime === 'image/webp') return at('RIFF') && at('WEBP', 8);
  return b.length > 0;
}

/** raw `[{name, data(base64)}]` from the window → checked entries `{name, kind, mime, bytes}`; throws a plain sentence */
export function check(raw, accepts) {
  if (!Array.isArray(raw) || !raw.length) return [];
  if (raw.length > ATTACH.count) throw new Error(`At most ${ATTACH.count} files can be attached to one message.`);
  let total = 0; const out = [];
  for (const f of raw) {
    const name = String(f?.name || '').replace(/[\u0000-\u001f\\/]/g, '_').slice(-120) || 'file';
    const t = typeOf(name); if (!t) throw new Error(`"${name}" is not a kind of file the chat can read (images, PDF, audio, video).`);
    const [kind, mime] = t;
    if (!accepts.includes(kind)) throw new Error(accepts.length ? `This model cannot read ${kind === 'pdf' ? 'PDF files' : kind + ' files'}. It takes: ${accepts.join(', ')}. Choose another model or remove "${name}".` : 'This model cannot read attached files. Choose another model or remove them.');
    if (typeof f.data !== 'string') throw new Error(`"${name}" could not be read.`);
    const bytes = Buffer.from(f.data, 'base64');
    if (bytes.length > ATTACH.bytes[kind]) throw new Error(`"${name}" is larger than ${ATTACH.bytes[kind] / MB} MB, the limit for ${kind === 'pdf' ? 'PDF files' : kind + ' files'}.`);
    if (!looksRight(kind, mime, bytes)) throw new Error(`"${name}" is not a valid ${kind === 'pdf' ? 'PDF' : kind} file.`);
    total += bytes.length; if (total > ATTACH.total) throw new Error(`The files together are larger than ${ATTACH.total / MB} MB.`);
    out.push({ name, kind, mime, bytes });
  }
  return out;
}

export function createAttachments(chatDir) {
  const where = (conv) => path.join(chatDir(), 'files', conv);
  return {
    /** writes the checked files of a conversation; returns the references kept in the message */
    async save(conv, list) {
      const dir = where(conv); const refs = [];
      if (list.length) await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      for (const f of list) { const id = crypto.randomUUID(); await fs.writeFile(path.join(dir, id), f.bytes, { mode: 0o600 }); refs.push({ id, name: f.name, kind: f.kind, mime: f.mime, size: f.bytes.length }); }
      return refs;
    },
    /** `media` for the newest few messages that have files and a note for older ones, so a long chat does not resend every image on every step */
    async load(conv, messages, accepts) {
      const withFiles = messages.map((m, i) => (m.role === 'user' && m.files?.length ? i : -1)).filter((i) => i >= 0);
      const recent = new Set(withFiles.slice(-ATTACH.recent));
      const out = messages.slice();
      for (const i of withFiles) {
        const m = messages[i]; const notes = []; const media = [];
        for (const f of m.files) {
          if (!recent.has(i)) { notes.push(`[earlier attachment "${f.name}": not sent again]`); continue; }
          if (!accepts.includes(f.kind)) { notes.push(`[attachment "${f.name}": this model cannot read ${f.kind} files]`); continue; }
          try { const b = await fs.readFile(path.join(where(conv), String(f.id).replace(/[^a-f0-9-]/g, ''))); media.push({ kind: f.kind, mime: f.mime, name: f.name, data: b.toString('base64') }); }
          catch { notes.push(`[attachment "${f.name}": the file is no longer there]`); }
        }
        out[i] = { ...m, ...(notes.length ? { text: `${m.text}\n\n${notes.join('\n')}` } : {}), ...(media.length ? { media } : {}) };
      }
      return out;
    },
    remove: (conv) => fs.rm(where(conv), { recursive: true, force: true }),
  };
}
