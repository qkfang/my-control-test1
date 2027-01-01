export function add(todos, title) {
  const text = String(title ?? '').trim();
  if (!text) throw new Error('title is required');
  const id = todos.reduce((max, todo) => Math.max(max, todo.id), 0) + 1;
  return [...todos, { id, title: text, done: false }];
}

export function complete(todos, id) {
  if (!todos.some((todo) => todo.id === id)) throw new Error(`todo ${id} not found`);
  return todos.map((todo) => (todo.id === id ? { ...todo, done: true } : todo));
}

export function list(todos) {
  return todos.map((todo) => ({ ...todo }));
}
