import { escapeHtml, page } from '../layout.js';

const STYLES = ['/static/review.css'];

const MESSAGES = {
  approved: 'Done! The build is now published.',
  rejected: 'The post was rejected and deleted.',
  removed: 'The build was removed.',
  handled: 'That one was already handled, so nothing changed.',
};

const altText = (build) => `Photo of ${build.title}, built by ${build.nickname}`;

function sendHtml(response, status, html) {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(html);
}

function forbidden(response) {
  response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
  response.end('Forbidden');
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function confirm(action, build, label) {
  const verb = action === 'reject' ? 'reject and delete' : 'remove';
  return `<details class="confirm">
      <summary>${label} <span class="visually-hidden">${escapeHtml(build.title)}</span></summary>
      <p>This cannot be undone. Are you sure?</p>
      <form method="post" action="/review/${escapeHtml(build.id)}/${action}">
        <button type="submit" class="danger" aria-label="Yes, ${verb} ${escapeHtml(build.title)}">Yes, ${verb}</button>
      </form>
    </details>`;
}

function waitingItem(build) {
  return `<li class="review-item">
  <img src="/review/photos/${escapeHtml(build.id)}" alt="${escapeHtml(altText(build))}">
  <div class="review-text">
    <h3>${escapeHtml(build.title)}</h3>
    <p class="review-nickname">Built by ${escapeHtml(build.nickname)}</p>
    <p class="review-description">${escapeHtml(build.description)}</p>
    <p class="review-story">${escapeHtml(build.story)}</p>
    <div class="review-actions">
      <form method="post" action="/review/${escapeHtml(build.id)}/approve">
        <button type="submit" aria-label="Approve ${escapeHtml(build.title)}">Approve</button>
      </form>
      ${confirm('reject', build, 'Reject')}
    </div>
  </div>
</li>`;
}

function publishedItem(build) {
  return `<li class="published-item">
  <a href="/builds/${escapeHtml(build.id)}">${escapeHtml(build.title)}</a>
  <span class="review-nickname">by ${escapeHtml(build.nickname)}</span>
  ${confirm('remove', build, 'Remove')}
</li>`;
}

function action(name, from, done) {
  return {
    method: 'POST',
    pattern: `/review/:id/${name}`,
    async handler(request, response, params, context) {
      if (!context.sessions.isAdult(request) || !sameOrigin(request)) return forbidden(response);
      const build = await context.store.get(params.id);
      let result = 'handled';
      if (build && build.status === from) {
        const ok = name === 'approve' ? await context.store.approve(build.id) : await context.store.remove(build.id);
        if (ok) result = done;
      }
      response.writeHead(303, { location: `/review?status=${result}` });
      response.end();
    },
  };
}

export default [
  {
    method: 'GET',
    pattern: '/review',
    async handler(request, response, params, context) {
      if (!context.sessions.isAdult(request)) {
        response.writeHead(303, { location: '/sign-in' });
        return response.end();
      }
      const status = new URL(request.url, 'http://localhost').searchParams.get('status');
      const message = Object.hasOwn(MESSAGES, status)
        ? `<p class="review-message" role="status">${escapeHtml(MESSAGES[status])}</p>`
        : '';
      const waiting = await context.store.list('waiting');
      const published = await context.store.list('published');
      const waitingHtml = waiting.length
        ? `<ul class="review-list">\n${waiting.map(waitingItem).join('\n')}\n</ul>`
        : `<p class="review-empty">Nothing is waiting for review. Nice and tidy!</p>`;
      const publishedHtml = published.length
        ? `<ul class="published-list">\n${published.map(publishedItem).join('\n')}\n</ul>`
        : `<p class="review-empty">No published builds yet.</p>`;
      sendHtml(
        response,
        200,
        page({
          title: 'Review',
          isAdult: true,
          styles: STYLES,
          body: `<h1>Review builds</h1>
${message}
<h2>Waiting for review</h2>
${waitingHtml}
<h2>Published builds</h2>
${publishedHtml}`,
        }),
      );
    },
  },
  {
    method: 'GET',
    pattern: '/review/photos/:id',
    async handler(request, response, params, context) {
      if (!context.sessions.isAdult(request)) return forbidden(response);
      const photo = await context.store.readPhoto(params.id);
      if (!photo) return forbidden(response);
      response.writeHead(200, {
        'content-type': photo.type,
        'content-length': photo.bytes.length,
        'cache-control': 'no-store',
      });
      response.end(photo.bytes);
    },
  },
  action('approve', 'waiting', 'approved'),
  action('reject', 'waiting', 'rejected'),
  action('remove', 'published', 'removed'),
];
