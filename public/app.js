// The web page's behaviour: plain JavaScript that talks to the API. No build step.

const $ = (id) => document.getElementById(id);
const form = $('add-form');
const input = $('title');
const newStart = $('new-start');
const newDue = $('new-due');
const newRemind = $('new-remind');
const list = $('tasks');
const empty = $('empty');
const count = $('count');
const errorBox = $('error');
const historyList = $('history');
const historyEmpty = $('history-empty');
const historyBox = $('history-box');
const alerts = $('alerts');
const reminderStatus = $('reminder-status');
const enableReminders = $('enable-reminders');

const CHECK_EVERY_MS = 30_000;
let tasks = [];

// ---------- talking to the API ----------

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

// ---------- dates ----------

// "2026-12-20T09:00" (what a datetime-local input holds, in local time) ↔ ISO string (UTC).
function toInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function fromInputValue(value) {
  return value ? new Date(value).toISOString() : null;
}
function formatDate(iso) {
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
function formatDuration(fromIso, toIso) {
  const minutes = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [];
  if (days) parts.push(`${days} d`);
  if (hours) parts.push(`${hours} h`);
  if (mins || parts.length === 0) parts.push(`${mins} min`);
  return parts.join(' ');
}
function isOverdue(task) {
  return !task.done && task.dueAt && Date.parse(task.dueAt) < Date.now();
}

// ---------- the task list ----------

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function metaLine(task) {
  const bits = [];
  if (task.startAt) bits.push(`Start ${formatDate(task.startAt)}`);
  if (task.dueAt) bits.push(`Due ${formatDate(task.dueAt)}`);
  if (task.remindAt && !task.done) bits.push(`Reminder ${formatDate(task.remindAt)}`);
  if (task.startedAt) bits.push(`Started ${formatDate(task.startedAt)}`);
  if (task.finishedAt) bits.push(`Finished ${formatDate(task.finishedAt)}`);
  if (task.startedAt && task.finishedAt) bits.push(`took ${formatDuration(task.startedAt, task.finishedAt)}`);
  return bits.join(' · ');
}

function editForm(task) {
  const start = el('input', { type: 'datetime-local', value: toInputValue(task.startAt) });
  const due = el('input', { type: 'datetime-local', value: toInputValue(task.dueAt) });
  const remind = el('input', { type: 'datetime-local', value: toInputValue(task.remindAt) });
  const save = el('button', { type: 'submit', textContent: 'Save dates' });
  const f = el('form', { className: 'dates' }, [
    el('label', {}, ['Start ', start]),
    el('label', {}, ['Due ', due]),
    el('label', {}, ['Remind me ', remind]),
    save,
  ]);
  f.addEventListener('submit', (event) => {
    event.preventDefault();
    change(task.id, {
      startAt: fromInputValue(start.value),
      dueAt: fromInputValue(due.value),
      remindAt: fromInputValue(remind.value),
    });
  });
  return el('details', { className: 'edit' }, [el('summary', { textContent: 'Edit dates' }), f]);
}

function renderTasks() {
  list.innerHTML = '';
  for (const task of tasks) {
    const checkbox = el('input', { type: 'checkbox', checked: task.done, id: `task-${task.id}` });
    checkbox.addEventListener('change', () => change(task.id, { done: checkbox.checked }));

    // textContent, not innerHTML, so a title can't inject HTML
    const label = el('label', { htmlFor: checkbox.id, textContent: task.title });

    const actions = [];
    if (!task.done && !task.startedAt) {
      const startBtn = el('button', { className: 'small', textContent: 'Start' });
      startBtn.addEventListener('click', () => change(task.id, { started: true }));
      actions.push(startBtn);
    }
    if (isOverdue(task)) actions.push(el('span', { className: 'badge', textContent: 'Overdue' }));
    const remove = el('button', { className: 'delete', textContent: 'Delete' });
    remove.setAttribute('aria-label', `Delete ${task.title}`);
    remove.addEventListener('click', () => destroy(task.id));
    actions.push(remove);

    const meta = metaLine(task);
    const li = el('li', { className: [task.done && 'done', isOverdue(task) && 'overdue'].filter(Boolean).join(' ') }, [
      el('div', { className: 'row' }, [checkbox, label, ...actions]),
      ...(meta ? [el('p', { className: 'meta', textContent: meta })] : []),
      editForm(task),
    ]);
    list.append(li);
  }
  const left = tasks.filter((t) => !t.done).length;
  empty.hidden = tasks.length > 0;
  count.textContent = tasks.length ? `${left} of ${tasks.length} left to do` : '';
}

// ---------- history ----------

const EVENT_TEXT = {
  created: 'Added',
  started: 'Started',
  unstarted: 'Un-started',
  finished: 'Finished',
  reopened: 'Reopened',
  rescheduled: 'Changed dates of',
  deleted: 'Deleted',
};

function renderHistory(events) {
  historyList.innerHTML = '';
  for (const e of events.slice(0, 100)) {
    historyList.append(
      el('li', {}, [
        el('span', { className: 'muted', textContent: `${formatDate(e.at)} ` }),
        `${EVENT_TEXT[e.type] ?? e.type} “${e.title}”`,
      ]),
    );
  }
  historyEmpty.hidden = events.length > 0;
}

// ---------- reminders ----------
// Checked every 30 seconds while the page is open (even in a background tab).
// Each reminder fires once per browser: what has fired is remembered in localStorage.

const notified = new Set(JSON.parse(localStorage.getItem('tiny-tasks-notified') || '[]'));

function notifyOnce(key, heading, text) {
  if (notified.has(key)) return;
  notified.add(key);
  localStorage.setItem('tiny-tasks-notified', JSON.stringify([...notified]));
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(heading, { body: text });
  }
  // Always show it on the page too, in case notifications are off.
  const dismiss = el('button', { className: 'link', textContent: 'Dismiss' });
  const item = el('li', {}, [el('strong', { textContent: `${heading}: ` }), text, ' ', dismiss]);
  dismiss.addEventListener('click', () => item.remove());
  alerts.append(item);
}

function checkReminders() {
  const now = Date.now();
  for (const task of tasks) {
    if (task.done) continue;
    if (task.remindAt && Date.parse(task.remindAt) <= now) {
      notifyOnce(`remind:${task.id}:${task.remindAt}`, 'Reminder', task.title);
    }
    if (task.dueAt && Date.parse(task.dueAt) <= now) {
      notifyOnce(`due:${task.id}:${task.dueAt}`, 'Due now', task.title);
    }
  }
}

function showReminderStatus() {
  if (!('Notification' in window)) {
    reminderStatus.textContent = 'Reminders show on this page while it is open.';
    enableReminders.hidden = true;
  } else if (Notification.permission === 'granted') {
    reminderStatus.textContent = 'Reminders are on while this page is open.';
    enableReminders.hidden = true;
  } else if (Notification.permission === 'denied') {
    reminderStatus.textContent = 'Notifications are blocked in your browser, so reminders show on this page only.';
    enableReminders.hidden = true;
  } else {
    reminderStatus.textContent = 'Get a notification when a task is due.';
    enableReminders.hidden = false;
  }
}

enableReminders.addEventListener('click', async () => {
  await Notification.requestPermission();
  showReminderStatus();
});

// ---------- actions ----------

async function load() {
  try {
    const [taskList, events] = await Promise.all([api('GET', '/api/tasks'), api('GET', '/api/history')]);
    tasks = taskList;
    renderTasks();
    renderHistory(events);
    checkReminders();
    showError('');
  } catch (err) {
    showError(`Could not load tasks: ${err.message}`);
  }
}

async function change(id, changes) {
  try {
    await api('PATCH', `/api/tasks/${id}`, changes);
    showError('');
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
  const body = { title: input.value };
  if (newStart.value) body.startAt = fromInputValue(newStart.value);
  if (newDue.value) body.dueAt = fromInputValue(newDue.value);
  if (newRemind.value) body.remindAt = fromInputValue(newRemind.value);
  try {
    await api('POST', '/api/tasks', body);
    form.reset();
    $('add-dates').open = false;
    await load();
  } catch (err) {
    showError(err.message);
  }
});

showReminderStatus();
load();
// Re-check reminders regularly without re-drawing the list (so an open "Edit dates" form isn't wiped).
setInterval(checkReminders, CHECK_EVERY_MS);
// Refresh everything when you come back to the tab.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') load();
});
historyBox.addEventListener('toggle', () => historyBox.open && load());
