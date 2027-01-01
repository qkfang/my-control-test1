import { escapeHtml, page } from '../layout.js';
import { TEXT_FIELDS, validateBuild } from '../validate-build.js';

const MAX_BODY = 20 * 1024 * 1024;

function send(request, response, context, status, title, body) {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(
    page({
      title,
      body,
      isAdult: context.sessions.isAdult(request),
      styles: ['/static/add.css'],
      scripts: ['/static/add.js'],
    }),
  );
}

function field(name, label, hint, error, control) {
  const ids = [`${name}-hint`];
  if (error) ids.push(`${name}-error`);
  return `<div class="field">
  <label for="${name}">${label}</label>
  <p class="hint" id="${name}-hint">${hint}</p>
  ${error ? `<p class="error" id="${name}-error">${escapeHtml(error)}</p>` : ''}
  ${control(ids.join(' '), error ? ' aria-invalid="true"' : '')}
</div>`;
}

function form(values = {}, errors = {}) {
  const hasErrors = Object.keys(errors).length > 0;
  const summary = hasErrors
    ? `<p class="error summary" role="alert">Some things need another look. Your text is still here.</p>`
    : '';
  const text = (name, label, max) =>
    field(name, label, `Up to ${max} characters.`, errors[name], (described, invalid) =>
      name === 'story' || name === 'description'
        ? `<textarea id="${name}" name="${name}" rows="${name === 'story' ? 8 : 3}" required aria-describedby="${described}"${invalid}>${escapeHtml(values[name] ?? '')}</textarea>`
        : `<input type="text" id="${name}" name="${name}" value="${escapeHtml(values[name] ?? '')}" required aria-describedby="${described}"${invalid}>`,
    );
  const photoError =
    errors.photo ?? (hasErrors ? 'Please choose your photo again. Your browser cannot keep it for you.' : '');
  const [title, nickname, description, story] = TEXT_FIELDS.map((f) => text(f.name, f.label, f.max));
  return `<h1>Add your build</h1>
<p class="privacy"><strong>Please stay safe:</strong> use a nickname, not your real full name, and share no personal information in your text or photo. That means no faces, school names or addresses.</p>
${summary}
<form method="post" action="/add" enctype="multipart/form-data" id="add-form" novalidate>
  ${title}
  ${nickname}
  ${description}
  ${story}
  <div class="field">
    <label for="photo">Photo</label>
    <p class="hint" id="photo-hint">A JPEG, PNG or WebP photo, up to 5 MB.</p>
    ${photoError ? `<p class="error" id="photo-error">${escapeHtml(photoError)}</p>` : ''}
    <input type="file" id="photo" name="photo" accept="image/jpeg,image/png,image/webp" required aria-describedby="photo-hint${photoError ? ' photo-error' : ''}"${errors.photo ? ' aria-invalid="true"' : ''}>
  </div>
  <button type="submit">Add my build</button>
</form>`;
}

// Reads up to MAX_BODY bytes; a larger body is drained without being kept.
function readBody(request) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    let tooBig = false;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooBig = true;
        chunks.length = 0;
      } else if (!tooBig) chunks.push(chunk);
    });
    request.on('end', () => finish(tooBig ? { tooBig: true } : { buffer: Buffer.concat(chunks) }));
    request.on('error', () => finish({ broken: true }));
    request.on('close', () => finish({ broken: true }));
  });
}

const tryAgain = '<a href="/add">Go back to the form</a>';

export default [
  {
    method: 'GET',
    pattern: '/add',
    handler(request, response, params, context) {
      send(request, response, context, 200, 'Add your build', form());
    },
  },
  {
    method: 'GET',
    pattern: '/add/done',
    async handler(request, response, params, context) {
      let link = null;
      if (context.sessions.isAdult(request)) {
        const id = new URL(request.url, 'http://localhost').searchParams.get('id');
        const record = id ? await context.store.get(id) : null;
        if (record && record.status === 'published') link = `/builds/${record.id}`;
      }
      const body = link
        ? `<h1>Your build is published!</h1><p>It is now part of the catalog. <a href="${escapeHtml(link)}">See your build</a>.</p>`
        : `<h1>Thank you!</h1><p>Your build has been received. A grown-up will check it first, and then it can appear in the catalog.</p><p><a href="/">Back to home</a></p>`;
      send(request, response, context, 200, link ? 'Build published' : 'Thank you', body);
    },
  },
  {
    method: 'POST',
    pattern: '/add',
    async handler(request, response, params, context) {
      const result = await readBody(request);
      if (result.broken) return response.destroy();
      if (result.tooBig) {
        return send(
          request,
          response,
          context,
          413,
          'Too much to send',
          `<h1>That was too much to send</h1><p>Your photo and text together are too big. Please pick a smaller photo (5 MB or less). ${tryAgain}.</p>`,
        );
      }
      let formData;
      try {
        formData = await new Response(result.buffer, {
          headers: { 'content-type': request.headers['content-type'] ?? '' },
        }).formData();
      } catch {
        return send(
          request,
          response,
          context,
          400,
          'We could not read that',
          `<h1>We could not read that</h1><p>Something went wrong sending the form. ${tryAgain} and try again.</p>`,
        );
      }
      const { values, errors, data } = await validateBuild(formData);
      if (!data) return send(request, response, context, 400, 'Add your build', form(values, errors));

      const adult = context.sessions.isAdult(request);
      const record = await context.store.create({
        title: data.title,
        nickname: data.nickname,
        description: data.description,
        story: data.story,
        photo: data.photo,
        status: adult ? 'published' : 'waiting',
      });
      response.writeHead(303, { location: adult ? `/add/done?id=${record.id}` : '/add/done' });
      response.end();
    },
  },
];
