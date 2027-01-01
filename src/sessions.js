import { randomBytes } from 'node:crypto';

const COOKIE = 'session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function readToken(request) {
  const header = request?.headers?.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}

// Sessions live in memory only, so a restart signs everyone out.
export function createSessions({ ttlMs = SESSION_TTL_MS, now = Date.now } = {}) {
  const sessions = new Map();

  function addCookie(response, value) {
    const existing = response.getHeader('set-cookie') ?? [];
    response.setHeader('set-cookie', [].concat(existing, value));
  }

  return {
    isAdult(request) {
      const token = readToken(request);
      if (!token) return false;
      const expires = sessions.get(token);
      if (expires === undefined) return false;
      if (expires <= now()) {
        sessions.delete(token);
        return false;
      }
      return true;
    },
    create(response) {
      const token = randomBytes(32).toString('hex');
      sessions.set(token, now() + ttlMs);
      addCookie(
        response,
        `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(ttlMs / 1000)}`,
      );
      return token;
    },
    destroy(request, response) {
      const token = readToken(request);
      if (token) sessions.delete(token);
      if (response) addCookie(response, `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
    },
  };
}
