// The web page's behaviour: plain JavaScript that talks to the API. No build step.

const form = document.getElementById('add-form');
const input = document.getElementById('title');
const list = document.getElementById('tasks');
const empty = document.getElementById('empty');
const count = document.getElementById('count');
const errorBox = document.getElementById('error');

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

function render(tasks) {
  list.innerHTML = '';
  for (const task of tasks) {
    const li = document.createElement('li');
    li.className = task.done ? 'done' : '';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = task.done;
    checkbox.id = `task-${task.id}`;
    checkbox.addEventListener('change', () => update(task.id, checkbox.checked));

    const label = document.createElement('label');
    label.htmlFor = checkbox.id;
    label.textContent = task.title; // textContent, not innerHTML, so a title can't inject HTML

    const remove = document.createElement('button');
    remove.textContent = 'Delete';
    remove.className = 'delete';
    remove.setAttribute('aria-label', `Delete ${task.title}`);
    remove.addEventListener('click', () => destroy(task.id));

    li.append(checkbox, label, remove);
    list.append(li);
  }
  const left = tasks.filter((t) => !t.done).length;
  empty.hidden = tasks.length > 0;
  count.textContent = tasks.length ? `${left} of ${tasks.length} left to do` : '';
}

async function load() {
  try {
    render(await api('GET', '/api/tasks'));
    showError('');
  } catch (err) {
    showError(`Could not load tasks: ${err.message}`);
  }
}

async function update(id, done) {
  try {
    await api('PATCH', `/api/tasks/${id}`, { done });
  } catch (err) {
    showError(err.message);
  }
  await load();
}

async function destroy(id) {
  try {
    await api('DELETE', `/api/tasks/${id}`);
  } catch (err) {
    showError(err.message);
  }
  await load();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('POST', '/api/tasks', { title: input.value });
    input.value = '';
    await load();
  } catch (err) {
    showError(err.message);
  }
});

load();
