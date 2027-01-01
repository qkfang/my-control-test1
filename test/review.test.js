import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';

async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'brick-review-'));
  const server = createApp({ dataDir: dir, adultPassword: 'secret' });
  await new Promise((r) => server.listen(0, r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://localhost:${server.address().port}`;
  const login = await fetch(base + '/sign-in', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'password=secret',
  });
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const { store } = server.context;
  const seed = (status, extra = {}) =>
    store.create({
      title: 'Castle',
      nickname: 'Sam',
      description: 'A big castle',
      story: 'Once upon a time',
      photo: { type: 'image/png', bytes: Buffer.from('png') },
      status,
      ...extra,
    });
  const get = (p, c = cookie) => fetch(base + p, { redirect: 'manual', headers: c ? { cookie: c } : {} });
  const post = (p, headers = {}, c = cookie) =>
    fetch(base + p, { method: 'POST', redirect: 'manual', headers: { ...(c && { cookie: c }), ...headers } });
  return { base, store, seed, get, post };
}

test('lists waiting posts with details, escaped', async (t) => {
  const { seed, get } = await setup(t);
  await seed('waiting', { title: '<b>Tower</b>', story: '<script>x</script>' });
  const html = await (await get('/review')).text();
  assert.match(html, /&lt;b&gt;Tower&lt;\/b&gt;/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>x/);
  for (const s of ['Sam', 'A big castle', 'Approve']) assert.ok(html.includes(s));
});

test('approve publishes', async (t) => {
  const { seed, get, post, store } = await setup(t);
  const b = await seed('waiting');
  const res = await post(`/review/${b.id}/approve`);
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/review/);
  assert.equal((await store.get(b.id)).status, 'published');
  assert.equal((await store.list('waiting')).length, 0);
  const again = await post(`/review/${b.id}/approve`);
  const html = await (await get(again.headers.get('location'))).text();
  assert.match(html, /already handled/);
});

test('reject deletes waiting post and photo, not published', async (t) => {
  const { seed, post, store } = await setup(t);
  const w = await seed('waiting');
  const p = await seed('published');
  await post(`/review/${p.id}/reject`);
  assert.ok(await store.get(p.id));
  await post(`/review/${w.id}/reject`);
  assert.equal(await store.get(w.id), null);
  assert.equal(await store.readPhoto(w.id), null);
});

test('remove deletes published build, not waiting; unknown id is friendly', async (t) => {
  const { seed, get, post, store } = await setup(t);
  const w = await seed('waiting');
  const p = await seed('published');
  await post(`/review/${w.id}/remove`);
  assert.ok(await store.get(w.id));
  await post(`/review/${p.id}/remove`);
  assert.equal(await store.get(p.id), null);
  assert.equal(await store.readPhoto(p.id), null);
  const res = await post('/review/nope/remove');
  assert.equal(res.status, 303);
  assert.match(await (await get(res.headers.get('location'))).text(), /already handled/);
});

test('without session: redirect, 403s, nothing changes', async (t) => {
  const { seed, get, post, store } = await setup(t);
  const w = await seed('waiting');
  const p = await seed('published');
  const res = await get('/review', null);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/sign-in');
  assert.equal((await get(`/review/photos/${w.id}`, null)).status, 403);
  assert.equal((await get('/review/photos/unknown', null)).status, 403);
  assert.equal((await post(`/review/${w.id}/approve`, {}, null)).status, 403);
  assert.equal((await post(`/review/${w.id}/reject`, {}, null)).status, 403);
  assert.equal((await post(`/review/${p.id}/remove`, {}, null)).status, 403);
  assert.equal((await store.get(w.id)).status, 'waiting');
  assert.ok(await store.get(p.id));
});

test('adult gets photo with no-store', async (t) => {
  const { seed, get } = await setup(t);
  const w = await seed('waiting');
  const res = await get(`/review/photos/${w.id}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('cross-origin POST is refused, same-origin accepted', async (t) => {
  const { seed, post, store, base } = await setup(t);
  const w = await seed('waiting');
  const res = await post(`/review/${w.id}/approve`, { origin: 'http://evil.example' });
  assert.equal(res.status, 403);
  assert.equal((await store.get(w.id)).status, 'waiting');
  const ok = await post(`/review/${w.id}/approve`, { origin: base });
  assert.equal(ok.status, 303);
  assert.equal((await store.get(w.id)).status, 'published');
});
