import { createHash, timingSafeEqual } from 'node:crypto';
import { escapeHtml, page } from '../layout.js';

const MAX_BODY = 4096;

function send(response, status, title, body, isAdult = false) {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(page({ title, body, isAdult }));
}

function unavailable(response) {
  send(
    response,
    503,
    'Adult sign-in is not available',
    `<h1>Adult sign-in is not available</h1><p>Adult sign-in has not been set up on this site yet. <a href="/">Go back home</a>.</p>`,
  );
}

function form(error = '') {
  const message = error
    ? `<p class="error" id="password-error" role="alert">${escapeHtml(error)}</p>`
    : '';
  return `<h1>Adult sign-in</h1>
<form method="post" action="/sign-in">
  <label for="password">Password</label>
  ${message}
  <input type="password" id="password" name="password" autocomplete="current-password" required${error ? ' aria-describedby="password-error" aria-invalid="true"' : ''}>
  <button type="submit">Sign in</button>
</form>`;
}

function readBody(request) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        chunks.length = 0;
        finish(null);
        request.resume();
      } else chunks.push(chunk);
    });
    request.on('end', () => finish(Buffer.concat(chunks).toString('utf8')));
    request.on('error', () => finish(null));
  });
}

function matches(given, expected) {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

const configured = (context) =>
  typeof context.adultPassword === 'string' && context.adultPassword.trim() !== '';

export default [
  {
    method: 'GET',
    pattern: '/sign-in',
    handler(request, response, params, context) {
      if (!configured(context)) return unavailable(response);
      if (context.sessions.isAdult(request)) {
        response.writeHead(303, { location: '/' });
        return response.end();
      }
      send(response, 200, 'Adult sign-in', form());
    },
  },
  {
    method: 'POST',
    pattern: '/sign-in',
    async handler(request, response, params, context) {
      const raw = await readBody(request);
      if (!configured(context)) return unavailable(response);
      if (raw === null) {
        return send(response, 413, 'Adult sign-in', form('That was too much to send. Please try again.'));
      }
      const password = new URLSearchParams(raw).get('password') ?? '';
      if (password === '' || !matches(password, context.adultPassword)) {
        return send(
          response,
          401,
          'Adult sign-in',
          form("That password didn't work. Please check it and try again."),
        );
      }
      context.sessions.create(response);
      response.writeHead(303, { location: '/' });
      response.end();
    },
  },
  {
    method: 'POST',
    pattern: '/sign-out',
    async handler(request, response, params, context) {
      await readBody(request);
      context.sessions.destroy(request, response);
      response.writeHead(303, { location: '/' });
      response.end();
    },
  },
];
