// Bookmark title and description (src/main/bookmark.js): read from the page's HTML only when asked, https and public
// addresses only (redirects too), a web page only, bounded in size. No network: the fetch is a stand-in.
import assert from 'node:assert/strict';
import { pageMeta, fetchBookmark } from '../src/main/bookmark.js';

let n = 0; const ok = (m) => { n++; console.log('  ✓', m); };
console.log('\nbookmark');
assert.deepEqual(pageMeta('<html><head><title>Plain &amp; simple</title><meta name="description" content="A  page\nabout &quot;things&quot;"></head>'), { title: 'Plain & simple', description: 'A page about "things"' });
assert.deepEqual(pageMeta(`<meta content='OG desc' property='og:description'><meta property="og:title" content="OG title"><title>Other</title>`), { title: 'OG title', description: 'OG desc' });
assert.deepEqual(pageMeta('<p>no head</p>'), { title: '', description: '' });
assert.equal(pageMeta(`<title>${'x'.repeat(500)}</title>`).title.length, 120);
ok('Open Graph first, then <title> and meta description; entities decoded, spaces folded, lengths capped');

const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
const privateDns = async () => [{ address: '10.0.0.5', family: 4 }];
const page = (html, { type = 'text/html; charset=utf-8', status = 200, headers = {} } = {}) => new Response(html, { status, headers: { 'content-type': type, ...headers } });
const calls = [];
const fetcher = (map) => async (u, o) => { calls.push(u); assert.equal(o.redirect, 'manual'); const r = map[u]; if (!r) throw new Error('unexpected ' + u); return r(); };
assert.deepEqual(await fetchBookmark('https://example.org/a', { lookup: publicDns, fetcher: fetcher({ 'https://example.org/a': () => page('<title>Example</title>') }) }), { title: 'Example', description: '' });
assert.deepEqual(await fetchBookmark('https://example.org/r', { lookup: publicDns, fetcher: fetcher({ 'https://example.org/r': () => new Response(null, { status: 301, headers: { location: '/b' } }), 'https://example.org/b': () => page('<title>Moved</title>') }) }), { title: 'Moved', description: '' });
ok('reads the title of an https page, following redirects');

await assert.rejects(fetchBookmark('http://example.org/', { lookup: publicDns, fetcher: fetcher({}) }), /https/);
await assert.rejects(fetchBookmark('https://intranet.example/', { lookup: privateDns, fetcher: fetcher({}) }), /private/);
await assert.rejects(fetchBookmark('https://[::ffff:127.0.0.1]/', { lookup: publicDns, fetcher: fetcher({}) }), /private/); // the URL parser writes it ::ffff:7f00:1
await assert.rejects(fetchBookmark('https://127.0.0.1/', { lookup: publicDns, fetcher: fetcher({}) }), /private/);
await assert.rejects(fetchBookmark('https://example.org/x', { lookup: publicDns, fetcher: fetcher({ 'https://example.org/x': () => new Response(null, { status: 302, headers: { location: 'http://example.org/' } }) }) }), /https/);
await assert.rejects(fetchBookmark('https://example.org/i', { lookup: publicDns, fetcher: fetcher({ 'https://example.org/i': () => page('PNG', { type: 'image/png' }) }) }), /not a web page/);
await assert.rejects(fetchBookmark('https://example.org/e', { lookup: publicDns, fetcher: fetcher({ 'https://example.org/e': () => page('', { status: 404 }) }) }), /404/);
ok('refuses http, private addresses (by name and by what they resolve to), a redirect to http, anything but HTML');

const big = '<title>Big</title>' + 'x'.repeat(3 * 1024 * 1024);
assert.equal((await fetchBookmark('https://example.org/big', { lookup: publicDns, fetcher: fetcher({ 'https://example.org/big': () => page(big) }) })).title, 'Big');
ok('stops reading after 1 MB');
console.log(`${n} bookmark checks passed`);
