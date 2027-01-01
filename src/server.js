import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { add, complete, list } from './todos.js';

const page = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Todos</title></head>
<body>
  <h1>Todos</h1>
  <form id="form"><input id="title" placeholder="What needs doing?"><button>Add</button></form>
  <ul id="list"></ul>
  <script>
    async function load() {
      const todos = await (await fetch('/api/todos')).json();
      document.getElementById('list').innerHTML = todos
        .map((t) => '<li>' + (t.done ? '<s>' + t.title + '</s>' : t.title +
          ' <button onclick="done(' + t.id + ')">done</button>') + '</li>')
        .join('');
    }
    async function done(id) {
      await fetch('/api/todos/' + id + '/complete', { method: 'POST' });
      load();
    }
    document.getElementById('form').onsubmit = async (event) => {
      event.preventDefault();
      const title = document.getElementById('title');
      await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ title: title.value }) });
      title.value = '';
      load();
    };
    load();
  </script>
</body>
</html>`;

function readBody(request) {
  return new Promise((resolve) => {
    let data = '';
    request.on('data', (chunk) => (data += chunk));
    request.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

export function createApp() {
  let todos = [];

  return createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const { pathname } = new URL(request.url, 'http://localhost');
    const completeMatch = pathname.match(/^\/api\/todos\/(\d+)\/complete$/);

    try {
      if (request.method === 'GET' && pathname === '/') {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(page);
      } else if (request.method === 'GET' && pathname === '/api/todos') {
        send(200, list(todos));
      } else if (request.method === 'POST' && pathname === '/api/todos') {
        const body = await readBody(request);
        todos = add(todos, body.title);
        send(201, todos.at(-1));
      } else if (request.method === 'POST' && completeMatch) {
        const id = Number(completeMatch[1]);
        todos = complete(todos, id);
        send(200, todos.find((todo) => todo.id === id));
      } else {
        send(404, { error: 'not found' });
      }
    } catch (error) {
      send(400, { error: error.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  createApp().listen(port, () => console.log(`Todo app on http://localhost:${port}`));
}
