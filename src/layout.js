export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// styles and scripts are lists of own-origin URLs, e.g. /static/extra.js
export function page({ title, body, isAdult = false, styles = [], scripts = [] }) {
  const nav = isAdult
    ? `<a href="/review">Review</a>
      <form method="post" action="/sign-out" class="inline-form"><button type="submit" class="link-button">Sign out</button></form>`
    : `<a href="/sign-in" class="discreet">Adult sign-in</a>`;
  const css = ['/static/styles.css', ...styles]
    .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
    .join('\n  ');
  const js = scripts.map((src) => `<script src="${escapeHtml(src)}" defer></script>`).join('\n  ');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  ${css}
  ${js}
</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  <header class="site-header">
    <a class="brand" href="/">Brick Show</a>
    <nav aria-label="Main">
      <a href="/">Home</a>
      <a href="/add" class="button">Add your build</a>
      ${nav}
    </nav>
  </header>
  <main id="main">
${body}
  </main>
</body>
</html>`;
}
