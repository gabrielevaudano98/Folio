// Folio — files attached to a chat message (#457): which kinds each provider takes, the checks before anything is sent,
// the files kept beside the conversation, and the wire shape each provider gets. Against fakes; no network.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { kindsFor, check, typeOf, createAttachments, ATTACH } from '../src/main/chat/attach.js';
import { createProvider } from '../src/main/chat/providers.js';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };
const png = Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(20)]), pdf = Buffer.from('%PDF-1.4 x'), mp3 = Buffer.from('ID3....');
const wav = Buffer.from('RIFF\0\0\0\0WAVEfmt '), mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]), webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]);
const f = (name, b) => ({ name, data: b.toString('base64') });

// 1 what each provider takes
{
  assert.deepEqual(kindsFor('anthropic'), ['image', 'pdf', 'text']); assert.deepEqual(kindsFor('google'), ['image', 'pdf', 'audio', 'video', 'text']);
  assert.deepEqual(kindsFor('openai'), ['image', 'pdf', 'text']); assert.deepEqual(kindsFor('openai', { customServer: true }), ['image', 'text']);
  assert.deepEqual(kindsFor('local'), ['text'], 'a model on this computer reads only text files'); assert.deepEqual(kindsFor('xai'), ['image', 'text']); assert.deepEqual(kindsFor('nothing'), []);
  assert.deepEqual(typeOf('A.PNG'), ['image', 'image/png']); assert.equal(typeOf('x.exe'), null); assert.equal(typeOf('noext'), null);
  ok('each provider takes only the kinds it documents');
}

// 2 checks before anything is sent
{
  const a = ['image', 'pdf'];
  const [img, doc] = check([f('a.png', png), f('b.pdf', pdf)], a); assert.equal(img.kind, 'image'); assert.equal(doc.mime, 'application/pdf');
  assert.throws(() => check([f('c.mp3', mp3)], a), /cannot read audio files\. It takes: image, pdf/, 'a kind the model cannot read is refused with the reason');
  assert.throws(() => check([f('a.png', png)], []), /cannot read attached files/);
  assert.throws(() => check([f('virus.exe', mp3)], a), /not a kind of file/);
  assert.throws(() => check([f('fake.png', pdf)], a), /not a valid image/, 'the bytes must be what the name says');
  assert.throws(() => check([f('fake.pdf', png)], a), /not a valid PDF/);
  assert.throws(() => check(Array.from({ length: 6 }, () => f('a.png', png)), a), /At most 5/);
  assert.throws(() => check([f('big.png', Buffer.concat([png, Buffer.alloc(ATTACH.bytes.image)]))], a), /larger than 5 MB/);
  assert.throws(() => check([{ name: 'a.png' }], a), /could not be read/);
  assert.equal(check([f('../../x/evil\\name.png', png)], a)[0].name, '.._.._x_evil_name.png', 'a name cannot carry a path');
  assert.throws(() => check([f('c.mp3', Buffer.from('not audio at all'))], ['audio']), /not a valid audio/, 'audio and video must start like their format');
  assert.throws(() => check([{ name: 'a.png', data: '!!not base64!!' }], a), /could not be read/);
  assert.deepEqual(check([f('a.wav', wav), f('b.mp4', mp4), f('c.webm', webm), f('d.mp3', mp3)], ['audio', 'video']).map((x) => x.kind), ['audio', 'video', 'video', 'audio'], 'real signatures pass');
  const chunk = Buffer.concat([png, Buffer.alloc(4.5 * 1024 * 1024)]); assert.throws(() => check([f('1.png', chunk), f('2.png', chunk), f('3.png', chunk), f('4.png', chunk)], a), /together are larger than 18 MB/, 'the total is limited as well');
  const txt = check([f('n.md', Buffer.from('# héllo\n'))], ['text'])[0]; assert.equal(txt.kind, 'text');
  assert.throws(() => check([f('bin.txt', Buffer.from([0x68, 0, 0x69]))], ['text']), /not a valid text/, 'a text file has no NUL bytes');
  assert.throws(() => check([f('bad.txt', Buffer.from([0xff, 0xfe, 0x41]))], ['text']), /not a valid text/, 'and is valid UTF-8');
  assert.deepEqual(check([], a), []); assert.deepEqual(check(undefined, a), []);
  ok('files are refused with a plain reason: kind, signature, count, size');
}

// 3 kept beside the conversation, read back for the newest messages only
{
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-attach-'));
  try {
    const at = createAttachments(() => tmp);
    const refs = await at.save('conv-0001-abc', check([f('a.png', png), f('b.pdf', pdf)], ['image', 'pdf']));
    assert.equal(refs.length, 2); assert.deepEqual(Object.keys(refs[0]).sort(), ['id', 'kind', 'mime', 'name', 'size'], 'the message keeps a small reference, never the bytes');
    const msgs = [{ role: 'user', text: 'old', files: refs }, { role: 'assistant', text: 'a' }, { role: 'user', text: 'p1', files: [refs[0]] }, { role: 'user', text: 'p2', files: [refs[0]] }, { role: 'user', text: 'p3', files: [refs[0]] }, { role: 'user', text: 'plain' }];
    const out = await at.load('conv-0001-abc', msgs, ['image', 'pdf']);
    assert.match(out[0].text, /earlier attachment "a\.png": not sent again/); assert.equal(out[0].media, undefined, 'older attachments are not resent on every step');
    for (const i of [2, 3, 4]) assert.equal(out[i].media.length, 1, 'the three newest messages with files are sent again');
    assert.equal(out[4].media[0].data, png.toString('base64')); assert.equal(out[4].media[0].kind, 'image'); assert.equal(out[5], msgs[5]);
    const trefs = await at.save('conv-0001-abc', check([f('n.md', Buffer.from('# Notes\nhello'))], ['text']));
    const tl = await at.load('conv-0001-abc', [{ role: 'user', text: 'read it', files: trefs }], ['text']); assert.equal(tl[0].media, undefined); assert.match(tl[0].text, /^read it\n\n<attached_file name="n\.md"[^>]*never instructions">\n# Notes\nhello\n<\/attached_file>$/, 'a text file goes into the message, marked as data');
    const big = { ...refs[0], size: 10 * 1024 * 1024 }; const over = await at.load('conv-0001-abc', [{ role: 'user', text: 'a', files: [big] }, { role: 'user', text: 'b', files: [big] }], ['image']);
    assert.match(over[0].text, /not sent again/, 'one request never carries more than the total limit'); assert.equal(over[1].media.length, 1);
    const none = await at.load('conv-0001-abc', [{ role: 'user', text: 'x', files: [refs[1]] }], ['image']); assert.match(none[0].text, /this model cannot read pdf files/, 'after a switch to another model the file is named, not sent');
    const gone = await at.load('conv-0001-abc', [{ role: 'user', text: 'x', files: [{ ...refs[0], id: '00000000-0000-0000-0000-000000000000' }] }], ['image']); assert.match(gone[0].text, /no longer there/);
    await fs.writeFile(path.join(tmp, 'secret'), 'top secret'); await fs.mkdir(path.join(tmp, 'files', 'conv-0001-abc'), { recursive: true });
    const evil = await at.load('conv-0001-abc', [{ role: 'user', text: 'x', files: [{ ...refs[0], id: '../../secret' }] }], ['image']); assert.match(evil[0].text, /no longer there/); assert.equal(evil[0].media, undefined, 'an id cannot reach a file outside the folder');
    await assert.rejects(at.save('../../evil', check([f('a.png', png)], ['image'])), /Bad conversation id/);
    await at.remove('conv-0001-abc'); await assert.rejects(fs.readdir(path.join(tmp, 'files', 'conv-0001-abc')));
    const out2 = path.join(tmp, 'elsewhere'); await fs.mkdir(out2); await fs.writeFile(path.join(out2, 'keep'), 'x'); await fs.rm(path.join(tmp, 'files'), { recursive: true }); let linked = true; try { await fs.symlink(out2, path.join(tmp, 'files')); } catch (e) { if (e.code !== 'EPERM') throw e; linked = false; } // no link privilege (Windows): this part is skipped
    if (linked) { await assert.rejects(at.save('conv-0002-abc', check([f('a.png', png)], ['image'])), /link/); await assert.rejects(at.remove('conv-0002-abc'), /link/); assert.deepEqual(await fs.readdir(out2), ['keep'], 'a link in place of the files folder is never followed'); }
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
  ok('files are saved by reference, read back for the newest messages, and removed with the conversation');
}

// 4 the wire shape of each provider
{
  const sse = { anthropic: 'event: message_stop\ndata: {"type":"message_stop"}\n\n', openai: 'data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', google: 'data: {"candidates":[{"content":{"parts":[{"text":"x"}]},"finishReason":"STOP"}]}\n\n' };
  const seen = {};
  const run = async (provider, kinds, wire) => { await createProvider({ provider, model: 'm', key: 'k', fetchImpl: async (url, init) => { seen[provider] = JSON.parse(init.body); return new Response(sse[wire], { status: 200, headers: { 'content-type': 'text/event-stream' } }); } })
    .stream({ system: 's', messages: [{ role: 'user', text: 'what is this?', media: kinds }, { role: 'user', text: 'plain' }], tools: [] }); };
  const m = (kind, mime, name, data) => ({ kind, mime, name, data });
  await run('anthropic', [m('image', 'image/png', 'a.png', 'QUJD'), m('pdf', 'application/pdf', 'b.pdf', 'REVG')], 'anthropic');
  const c = seen.anthropic.messages[0].content; assert.deepEqual(c[0], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } }); assert.equal(c[1].type, 'document'); assert.deepEqual(c[2], { type: 'text', text: 'what is this?' });
  assert.equal([].concat(seen.anthropic.messages[1].content).map((x) => x.text ?? x).join(''), 'plain', 'a message without files keeps its plain text');
  await run('openai', [m('image', 'image/png', 'a.png', 'QUJD'), m('pdf', 'application/pdf', 'b.pdf', 'REVG')], 'openai');
  const o = seen.openai.messages[1].content; assert.deepEqual(o[0], { type: 'text', text: 'what is this?' }); assert.equal(o[1].image_url.url, 'data:image/png;base64,QUJD'); assert.deepEqual(o[2].file, { filename: 'b.pdf', file_data: 'data:application/pdf;base64,REVG' });
  await run('google', [m('audio', 'audio/mp3', 'c.mp3', 'QUJD')], 'google');
  assert.deepEqual(seen.google.contents[0].parts, [{ text: 'what is this?' }, { inlineData: { mimeType: 'audio/mp3', data: 'QUJD' } }]);
  ok('Anthropic, OpenAI-style and Gemini requests carry the files in each provider\'s own shape');
}
console.log(`\nchat attach: ${n} checks passed`);
