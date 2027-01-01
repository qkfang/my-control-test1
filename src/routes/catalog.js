import { escapeHtml, page } from '../layout.js';

const STYLES = ['/static/catalog.css'];

function sendHtml(response, status, html) {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(html);
}

function notFound(request, response, context) {
  sendHtml(
    response,
    404,
    page({
      title: 'Page not found',
      isAdult: context.sessions.isAdult(request),
      body: `<h1>Oops, we can't find that page</h1><p>Maybe the bricks fell apart. <a href="/">Go back home</a>.</p>`,
    }),
  );
}

function storyStart(story, max = 120) {
  const chars = Array.from(String(story ?? '').replace(/\s+/g, ' ').trim());
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}…` : chars.join('');
}

const altText = (build) => `Photo of ${build.title}, built by ${build.nickname}`;

function card(build) {
  return `<li class="catalog-card">
  <a class="card-link" href="/builds/${escapeHtml(build.id)}">
    <img src="/photos/${escapeHtml(build.id)}" alt="${escapeHtml(altText(build))}" loading="lazy">
    <span class="card-text">
      <span class="card-title">${escapeHtml(build.title)}</span>
      <span class="card-nickname">Built by ${escapeHtml(build.nickname)}</span>
      <span class="card-story">${escapeHtml(storyStart(build.story))}</span>
    </span>
  </a>
</li>`;
}

async function findPublished(context, id) {
  const build = await context.store.get(id);
  return build && build.status === 'published' ? build : null;
}

export default [
  {
    method: 'GET',
    pattern: '/',
    async handler(request, response, params, context) {
      const builds = (await context.store.list('published')).sort(
        (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
      );
      const list = builds.length
        ? `<ul class="catalog-cards">\n${builds.map(card).join('\n')}\n</ul>`
        : `<p class="catalog-empty">No builds here yet. Be the first to show what you made! <a href="/add">Add your build</a></p>`;
      sendHtml(
        response,
        200,
        page({
          title: 'Welcome',
          isAdult: context.sessions.isAdult(request),
          styles: STYLES,
          body: `<h1>Welcome to Brick Show!</h1>
<p>Share the amazing things you built with bricks and see what others made.</p>
<p><a class="button add-big" href="/add">Add your build</a></p>
${list}`,
        }),
      );
    },
  },
  {
    method: 'GET',
    pattern: '/builds/:id',
    async handler(request, response, params, context) {
      const build = await findPublished(context, params.id);
      if (!build) return notFound(request, response, context);
      sendHtml(
        response,
        200,
        page({
          title: build.title,
          isAdult: context.sessions.isAdult(request),
          styles: STYLES,
          body: `<article class="build">
<h1>${escapeHtml(build.title)}</h1>
<p class="build-nickname">Built by ${escapeHtml(build.nickname)}</p>
<img class="build-photo" src="/photos/${escapeHtml(build.id)}" alt="${escapeHtml(altText(build))}">
<p class="build-description">${escapeHtml(build.description)}</p>
<h2>The story</h2>
<p class="build-story">${escapeHtml(build.story)}</p>
<p><a href="/">Back to all builds</a></p>
</article>`,
        }),
      );
    },
  },
  {
    method: 'GET',
    pattern: '/photos/:id',
    async handler(request, response, params, context) {
      const build = await findPublished(context, params.id);
      const photo = build && (await context.store.readPhoto(build.id));
      if (!photo) return notFound(request, response, context);
      response.writeHead(200, {
        'content-type': photo.type,
        'content-length': photo.bytes.length,
        'cache-control': 'no-store',
      });
      response.end(photo.bytes);
    },
  },
];
