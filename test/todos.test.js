import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, complete, list } from '../src/todos.js';
import { createApp } from '../src/server.js';

test('add, complete and list', () => {
  let todos = add([], 'write tests');
  todos = add(todos, 'ship');
  todos = complete(todos, 1);
  assert.deepEqual(list(todos), [
    { id: 1, title: 'write tests', done: true },
    { id: 2, title: 'ship', done: false },
  ]);
});

test('add rejects an empty title', () => {
  assert.throws(() => add([], '  '), /title is required/);
});

test('API adds and lists todos', async () => {
  const server = createApp().listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    const created = await fetch(`${base}/api/todos`, { method: 'POST', body: JSON.stringify({ title: 'a' }) });
    assert.equal(created.status, 201);
    const todos = await (await fetch(`${base}/api/todos`)).json();
    assert.equal(todos.length, 1);
  } finally {
    server.close();
  }
});
