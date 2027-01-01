import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createApp } from '../src/server.js';
import { escapeHtml, page } from '../src/layout.js';

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'brick-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const build = (title, status, bytes = [1, 2, 3]) => ({
  title,
  nickname: 'Sam',
  description: 'A <b>thing</b>',
  story: 'Once upon a brick',
  photo: { type: 'image/png', bytes: Buffer.from(bytes) },
  status,
});

async function listen(t, options) {
  const server = createApp(options);
  await new Promise((r) => server.listen(0, r));
  t.after(() => new Promise((r) => server.close(r)));
  return { server, base: `http://localhost:${server.address().port}` };
}

test('data survives recreating the store', async (t) => {
  const dir = await tempDir(t);
  const a = createStore(dir);
  const w = await a.create(build('Waiting', 'waiting', [9, 8, 7]));
  const p = await a.create(build('Published', 'published', [0, 255, 10]));
  const b = createStore(dir);
  assert.deepEqual(await b.get(w.id), w);
  assert.equal(w.status, 'waiting');
  assert.equal(p.status, 'published');
  assert.ok(p.publishedAt && p.createdAt);
  assert.deepEqual((await b.readPhoto(w.id)).bytes, Buffer.from([9, 8, 7]));
  const photo = await b.readPhoto(p.id);
  assert.deepEqual(photo.bytes, Buffer.from([0, 255, 10]));
  assert.equal(photo.type, 'image/png');
});

test('list orders, approve and remove', async (t) => {
  const dir = await tempDir(t);
  const s = createStore(dir);
  const w1 = await s.create(build('w1', 'waiting'));
  await sleep(5);
  const w2 = await s.create(build('w2', 'waiting'));
  await sleep(5);
  const p1 = await s.create(build('p1', 'published'));
  await sleep(5);
  const p2 = await s.create(build('p2', 'published'));
  assert.deepEqual((await s.list('waiting')).map((r) => r.id), [w1.id, w2.id]);
  assert.deepEqual((await s.list('published')).map((r) => r.id), [p2.id, p1.id]);

  await sleep(5);
  const approved = await s.approve(w1.id);
  assert.equal(approved.status, 'published');
  assert.deepEqual((await s.list('published')).map((r) => r.id), [w1.id, p2.id, p1.id]);
  assert.equal(await s.approve(p1.id), null);
  assert.equal((await s.get(p1.id)).publishedAt, p1.publishedAt);

  assert.equal(await s.remove(w2.id), true);
  assert.equal(await s.get(w2.id), null);
  assert.equal(await s.readPhoto(w2.id), null);
  assert.equal((await readdir(path.join(dir, 'photos'))).length, 3);
  assert.equal(await s.remove('../etc'), false);
});

test('concurrent creates lose nothing', async (t) => {
  const s = createStore(await tempDir(t));
  await Promise.all(Array.from({ length: 30 }, (_, i) => s.create(build(`b${i}`, 'waiting'))));
  const all = await s.list('waiting');
  assert.equal(all.length, 30);
  assert.equal(new Set(all.map((r) => r.id)).size, 30);
});

test('escapeHtml neutralises tags and quotes', () => {
  const out = escapeHtml(`<script>alert("x")</script> '&`);
  assert.ok(!out.includes('<') && !out.includes('>') && !out.includes('"') && !out.includes("'"));
  assert.equal(out, '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &#39;&amp;');
});

test('page has accessibility basics and header links', () => {
  const html = page({ title: 'T', body: '<p>x</p>' });
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /class="skip-link"/);
  assert.match(html, /href="\/add"/);
  assert.match(html, /Adult sign-in/);
  const adult = page({ title: 'T', body: '', isAdult: true });
  assert.match(adult, /href="\/review"/);
  assert.match(adult, /action="\/sign-out"/);
  assert.doesNotMatch(adult, /Adult sign-in/);
});

test('server: welcome, static, traversal, 404, headers', async (t) => {
  const { base } = await listen(t, { dataDir: await tempDir(t), adultPassword: 'x' });
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
  assert.doesNotMatch(home.headers.get('content-security-policy'), /unsafe-inline/);
  assert.match(await home.text(), /Welcome/);

  const css = await fetch(`${base}/static/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.match(await css.text(), /:focus-visible/);

  for (const p of ['/static/../package.json', '/static/%2e%2e/package.json', '/static/..%5cpackage.json', '/static/%2e%2e%2fsrc%2fserver.js']) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 404, p);
    assert.doesNotMatch(await res.text(), /"name"|createApp/);
  }
  const raw = await new Promise((resolve, reject) => {
    import('node:net').then(({ connect }) => {
      const port = new URL(base).port;
      const sock = connect(port, 'localhost', () =>
        sock.write('GET /static/../package.json HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
      let data = '';
      sock.on('data', (d) => (data += d));
      sock.on('end', () => resolve(data));
      sock.on('error', reject);
    });
  });
  assert.doesNotMatch(raw, /brick-show/);

  assert.equal((await fetch(`${base}/api/todos`)).status, 404);
  assert.match(await (await fetch(`${base}/nope`)).text(), /can't find/);
});

test('catalog: order, cards, build page, photos', async (t) => {
  const { server, base } = await listen(t, { dataDir: await tempDir(t), adultPassword: 'x' });
  const { store } = server.context;

  const empty = await (await fetch(`${base}/`)).text();
  assert.match(empty, /No builds here yet/);
  assert.match(empty, /href="\/add"/);

  const evil = '<script>alert(1)</script>"><img src=x>';
  const w = await store.create(build('Waiting one', 'waiting', [7]));
  const a = await store.create({ ...build('First', 'published', [1]), story: 'x'.repeat(200) });
  await sleep(5);
  const b = await store.create({
    ...build(evil, 'published', [2, 3]),
    nickname: evil,
    description: evil,
    story: `${evil}\nline two`,
  });

  const home = await (await fetch(`${base}/`)).text();
  assert.ok(home.indexOf(`/builds/${b.id}`) < home.indexOf(`/builds/${a.id}`));
  assert.ok(!home.includes(w.id) && !home.includes('Waiting one'));
  assert.ok(!home.includes('<script>alert') && !home.includes('<img src=x>'));
  assert.ok(home.includes('alt="Photo of &lt;script&gt;'));
  assert.ok(home.includes(`${'x'.repeat(120)}…`) && !home.includes('x'.repeat(121)));
  assert.match(home, /class="button add-big" href="\/add"/);

  const pageHtml = await (await fetch(`${base}/builds/${b.id}`)).text();
  assert.ok(!pageHtml.includes('<script>alert') && !pageHtml.includes('<img src=x>'));
  assert.ok(pageHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(pageHtml.includes('\nline two'));

  const photo = await fetch(`${base}/photos/${b.id}`);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/png');
  assert.equal(photo.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from([2, 3]));

  for (const p of [`/builds/${w.id}`, `/photos/${w.id}`, '/builds/nope', '/photos/nope']) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 404, p);
    assert.match(await res.text(), /can't find/);
  }

  await store.remove(b.id);
  assert.equal((await fetch(`${base}/photos/${b.id}`)).status, 404);
});

test('contrast of text colours meets WCAG AA', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const v = Object.fromEntries([...css.matchAll(/--([a-z]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const pairs = [
    ['ink', 'paper'], ['muted', 'paper'], ['muted', 'card'], ['red', 'paper'], ['red', 'card'],
    ['blue', 'paper'], ['blue', 'card'], ['ink', 'yellow'], ['#ffffff', 'red'], ['#ffffff', 'ink'],
    ['#ffffff', '#8f0016'], ['#ffffff', 'blue'], ['#ffffff', '#083c80'],
    ['#064d29', '#e6f6ec'], ['#8f0016', '#fde8ea'],
  ];
  for (const [f, b] of pairs) {
    const r = ratio(f.startsWith('#') ? f : v[f], b.startsWith('#') ? b : v[b]);
    assert.ok(r >= 4.5, `${f} on ${b}: ${r.toFixed(2)}`);
  }
});
