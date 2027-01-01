import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore } from './store.js';
import { createSessions } from './sessions.js';
import { page } from './layout.js';
import catalogRoutes from './routes/catalog.js';
import addRoutes from './routes/add.js';
import authRoutes from './routes/auth.js';
import reviewRoutes from './routes/review.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const routes = [...catalogRoutes, ...addRoutes, ...authRoutes, ...reviewRoutes];

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'",
};

// Patterns are strings with optional :name segments, or RegExps with named groups.
function matchPattern(pattern, pathname) {
  if (pattern instanceof RegExp) {
    const match = pattern.exec(pathname);
    return match ? { ...match.groups } : null;
  }
  const want = pattern.split('/');
  const have = pathname.split('/');
  if (want.length !== have.length) return null;
  const params = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(':')) {
      try {
        params[want[i].slice(1)] = decodeURIComponent(have[i]);
      } catch {
        return null;
      }
    } else if (want[i] !== have[i]) return null;
  }
  return params;
}

function sendPage(response, status, title, body, context, request) {
  let isAdult = false;
  try {
    isAdult = context.sessions.isAdult(request);
  } catch {}
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(page({ title, body, isAdult }));
}

async function serveStatic(pathname, response) {
  let relative;
  try {
    relative = decodeURIComponent(pathname.slice('/static/'.length));
  } catch {
    return false;
  }
  if (relative.includes('\0')) return false;
  const file = path.resolve(publicDir, relative);
  if (!file.startsWith(publicDir + path.sep)) return false;
  try {
    const bytes = await readFile(file);
    response.writeHead(200, {
      'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    });
    response.end(bytes);
    return true;
  } catch {
    return false;
  }
}

export function createApp({
  dataDir = process.env.DATA_DIR || './data',
  adultPassword = process.env.ADULT_PASSWORD,
} = {}) {
  const context = { store: createStore(dataDir), sessions: createSessions(), adultPassword };

  const notFound = (request, response) =>
    sendPage(
      response,
      404,
      'Page not found',
      `<h1>Oops, we can't find that page</h1><p>Maybe the bricks fell apart. <a href="/">Go back home</a>.</p>`,
      context,
      request,
    );

  const server = createServer(async (request, response) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && pathname.startsWith('/static/')) {
        if (!(await serveStatic(pathname, response))) notFound(request, response);
        return;
      }
      for (const route of routes) {
        if (route.method !== request.method) continue;
        const params = matchPattern(route.pattern, pathname);
        if (params) {
          await route.handler(request, response, params, context);
          return;
        }
      }
      notFound(request, response);
    } catch {
      if (response.headersSent) return response.end();
      sendPage(
        response,
        500,
        'Something went wrong',
        `<h1>Something went wrong</h1><p>Please try again in a moment. <a href="/">Go back home</a>.</p>`,
        context,
        request,
      );
    }
  });
  server.context = context;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Listening on http://localhost:${port}`));
}
