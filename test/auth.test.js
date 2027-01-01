import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { createSessions } from '../src/sessions.js';

async function listen(t, adultPassword) {
  const dir = await mkdtemp(path.join(tmpdir(), 'brick-auth-'));
  const server = createApp({ dataDir: dir, adultPassword });
  await new Promise((r) => server.listen(0, r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  });
  return `http://localhost:${server.address().port}`;
}

const post = (url, body, cookie) =>
  fetch(url, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie && { cookie }) },
    body,
  });
const cookieOf = (res) => res.headers.getSetCookie()[0].split(';')[0];
const home = (base, cookie) => fetch(base + '/', { headers: cookie ? { cookie } : {} }).then((r) => r.text());

test('correct password signs in, redirects and shows Review and Sign out', async (t) => {
  const base = await listen(t, 'secret');
  const res = await post(base + '/sign-in', 'password=secret');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
  const raw = res.headers.getSetCookie()[0];
  assert.match(raw, /HttpOnly/);
  assert.match(raw, /SameSite=Lax/);
  assert.match(raw, /Path=\//);
  const html = await home(base, cookieOf(res));
  assert.match(html, /Review/);
  assert.match(html, /Sign out/);
});

test('wrong or empty password is refused with a message and no session', async (t) => {
  const base = await listen(t, 'secret');
  for (const body of ['password=nope', 'password=', '']) {
    const res = await post(base + '/sign-in', body);
    assert.equal(res.status, 401);
    assert.equal(res.headers.getSetCookie().length, 0);
    const html = await res.text();
    assert.match(html, /<label for="password">/);
    assert.match(html, /didn&#39;t work/);
    assert.doesNotMatch(html, /secret/);
  }
});

test('without a configured password every attempt is refused', async (t) => {
  for (const pw of [undefined, '', '   ']) {
    const base = await listen(t, pw);
    assert.match(await (await fetch(base + '/sign-in')).text(), /Adult sign-in is not available/);
    for (const body of ['password=', 'password=undefined', 'password=%20%20%20']) {
      const res = await post(base + '/sign-in', body);
      assert.notEqual(res.status, 303);
      assert.equal(res.headers.getSetCookie().length, 0);
      assert.match(await res.text(), /Adult sign-in is not available/);
    }
  }
});

test('sign out invalidates the session on the server', async (t) => {
  const base = await listen(t, 'secret');
  const cookie = cookieOf(await post(base + '/sign-in', 'password=secret'));
  const out = await post(base + '/sign-out', '', cookie);
  assert.equal(out.status, 303);
  assert.match(out.headers.getSetCookie()[0], /Max-Age=0/);
  assert.doesNotMatch(await home(base, cookie), /Sign out/);
});

test('forged cookies are not adult', async (t) => {
  const base = await listen(t, 'secret');
  for (const c of ['session=forged', 'session=', 'session=__proto__', 'other=1']) {
    assert.doesNotMatch(await home(base, c), /Sign out/);
  }
});

test('expired sessions are not adult', () => {
  let time = 1000;
  const sessions = createSessions({ now: () => time });
  const res = { headers: {}, getHeader: () => undefined, setHeader(k, v) { this.headers[k] = v; } };
  sessions.create(res);
  const req = { headers: { cookie: res.headers['set-cookie'][0].split(';')[0] } };
  assert.equal(sessions.isAdult(req), true);
  time += 12 * 60 * 60 * 1000 - 1;
  assert.equal(sessions.isAdult(req), true);
  time += 1;
  assert.equal(sessions.isAdult(req), false);
});

test('oversized sign-in body is rejected', async (t) => {
  const base = await listen(t, 'secret');
  const res = await post(base + '/sign-in', 'password=secret&pad=' + 'x'.repeat(100000));
  assert.equal(res.status, 413);
  assert.equal(res.headers.getSetCookie().length, 0);
});
