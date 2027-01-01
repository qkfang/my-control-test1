import { page } from '../layout.js';

export default [
  {
    method: 'GET',
    pattern: '/',
    handler(request, response, params, context) {
      const html = page({
        title: 'Welcome',
        isAdult: context.sessions.isAdult(request),
        body: `<h1>Welcome to Brick Show!</h1>
<p>Share the amazing things you built with bricks and see what others made.</p>
<p><a class="button" href="/add">Add your build</a></p>`,
      });
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(html);
    },
  },
];
