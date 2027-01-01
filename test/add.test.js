import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';

async function listen(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'brick-add-'));
  const server = createApp({ dataDir: dir, adultPassword: 'secret' });
  await new Promise((r) => server.listen(0, r));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  });
  return { base: `http://localhost:${server.address().port}`, server };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];

const good = { title: 'Castle', nickname: 'Bricky', description: 'A big castle', story: 'I built it.' };

function body(fields = {}, photo = { bytes: PNG, type: 'image/png' }) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...good, ...fields })) if (v !== undefined) f.set(k, v);
  if (photo) f.set('photo', new Blob([new Uint8Array(photo.bytes)], { type: photo.type }), 'p.png');
  return f;
}

const submit = (base, form, { cookie, query = '', headers = {} } = {}) =>
  fetch(`${base}/add${query}`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
    headers: { ...(cookie && { cookie }), ...headers },
  });

async function signIn(base) {
  const res = await fetch(base + '/sign-in', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'password=secret',
  });
  return res.headers.getSetCookie()[0].split(';')[0];
}

test('adult post is published and success page links to it', async (t) => {
  const { base, server } = await listen(t);
  const cookie = await signIn(base);
  const res = await submit(base, body(), { cookie });
  assert.equal(res.status, 303);
  const page = await fetch(base + res.headers.get('location'), { headers: { cookie } }).then((r) => r.text());
  const [record] = await server.context.store.list('published');
  assert.equal(record.photoType, 'image/png');
  assert.match(page, new RegExp(`href="/builds/${record.id}"`));
});

test('anonymous post is waiting with a thank-you and no link', async (t) => {
  const { base, server } = await listen(t);
  const res = await submit(base, body());
  assert.equal(res.status, 303);
  const page = await fetch(base + res.headers.get('location')).then((r) => r.text());
  assert.match(page, /grown-up will check it first/);
  assert.doesNotMatch(page, /\/builds\//);
  assert.equal((await server.context.store.list('waiting')).length, 1);
  assert.equal((await server.context.store.list('published')).length, 0);
});

test('bypass attempts stay waiting', async (t) => {
  const { base, server } = await listen(t);
  const form = body({ status: 'published', adult: 'true', published: '1' });
  const res = await submit(base, form, {
    cookie: 'session=forged; adult=1',
    query: '?status=published&adult=true',
    headers: { 'x-adult': '1', 'x-status': 'published' },
  });
  assert.equal(res.status, 303);
  assert.equal((await server.context.store.list('published')).length, 0);
  assert.equal((await server.context.store.list('waiting')).length, 1);
  const done = await fetch(base + res.headers.get('location') + '?id=x&status=published').then((r) => r.text());
  assert.doesNotMatch(done, /\/builds\//);
});

test('exact limits and real image types are accepted', async (t) => {
  const { base, server } = await listen(t);
  const fill = (n) => 'a'.repeat(n);
  const exact = { title: fill(80), nickname: fill(30), description: fill(300), story: fill(3000) };
  const big = { bytes: [...PNG], type: 'image/png' };
  const res = await submit(base, body(exact, { ...big, bytes: Buffer.concat([Buffer.from(PNG), Buffer.alloc(5 * 1024 * 1024 - PNG.length)]) }));
  assert.equal(res.status, 303);
  for (const bytes of [JPEG, WEBP]) assert.equal((await submit(base, body({}, { bytes, type: 'application/octet-stream' }))).status, 303);
  const types = (await server.context.store.list('waiting')).map((r) => r.photoType).sort();
  assert.deepEqual(types, ['image/jpeg', 'image/png', 'image/webp']);
});

test('CRLF counts as one character and spaces-only is missing', async (t) => {
  const { base } = await listen(t);
  assert.equal((await submit(base, body({ story: 'a\r\n'.repeat(1499) + 'a' }))).status, 303);
  const res = await submit(base, body({ title: '   ' }));
  assert.equal(res.status, 400);
});

test('each invalid input gives 400 with a message, kept escaped text', async (t) => {
  const { base } = await listen(t);
  const cases = {
    title: [{ title: '' }, { title: 'a'.repeat(81) }],
    nickname: [{ nickname: undefined }, { nickname: 'a'.repeat(31) }],
    description: [{ description: ' ' }, { description: 'a'.repeat(301) }],
    story: [{ story: '' }, { story: 'a'.repeat(3001) }],
  };
  for (const [name, list] of Object.entries(cases)) {
    for (const override of list) {
      const res = await submit(base, body({ ...override, description: override.description ?? '<b>"hi"</b> & co' }));
      const html = await res.text();
      assert.equal(res.status, 400, name);
      assert.match(html, new RegExp(`id="${name}-error"`));
      assert.match(html, new RegExp(`id="${name}"[^>]*aria-describedby="[^"]*${name}-error"[^>]*aria-invalid="true"`));
      if (name !== 'description') assert.match(html, /&lt;b&gt;&quot;hi&quot;&lt;\/b&gt; &amp; co/);
      assert.doesNotMatch(html, /<b>"hi"/);
    }
  }
});

test('invalid photos are rejected and photo is requested again', async (t) => {
  const { base, server } = await listen(t);
  const missing = await submit(base, body({}, null));
  assert.equal(missing.status, 400);
  const fake = await submit(base, body({}, { bytes: Buffer.from('not an image'), type: 'image/png' }));
  assert.equal(fake.status, 400);
  const html = await fake.text();
  assert.match(html, /id="photo-error"/);
  assert.match(html, /value="Castle"/);
  const bigBytes = Buffer.concat([Buffer.from(PNG), Buffer.alloc(5 * 1024 * 1024 + 1 - PNG.length)]);
  const big = await submit(base, body({}, { bytes: bigBytes, type: 'image/png' }));
  assert.equal(big.status, 400);
  assert.match(await big.text(), /value="Castle"/);
  const other = await submit(base, body({ title: '' }));
  assert.match(await other.text(), /choose your photo again/);
  assert.equal((await server.context.store.list('waiting')).length, 0);
});

test('oversized body gets 413 and malformed body gets 400', async (t) => {
  const { base } = await listen(t);
  const huge = Buffer.concat([Buffer.from(PNG), Buffer.alloc(21 * 1024 * 1024)]);
  const res = await submit(base, body({}, { bytes: huge, type: 'image/png' }));
  assert.equal(res.status, 413);
  assert.match(await res.text(), /too much/i);
  const bad = await fetch(base + '/add', {
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=xyz' },
    body: 'garbage',
  });
  assert.equal(bad.status, 400);
  const none = await fetch(base + '/add', { method: 'POST', body: 'a=b' });
  assert.equal(none.status, 400);
});

test('form page has labels, privacy note and no contact, age or adult fields', async (t) => {
  const { base } = await listen(t);
  const html = await fetch(base + '/add').then((r) => r.text());
  for (const n of ['title', 'nickname', 'description', 'story', 'photo']) assert.match(html, new RegExp(`<label for="${n}">`));
  assert.match(html, /nickname, not your real full name/);
  assert.match(html, /faces, school names or addresses/);
  assert.doesNotMatch(html, /name="(email|phone|age|adult|status|contact)"|type="checkbox"/i);
});
