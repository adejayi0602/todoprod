// The web app: a small JSON API under /api, plus the web page in public/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { PlannedDates, TaskChanges, TaskStore } from './store.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const MAX_TITLE = 200;
const DATE_FIELDS = ['startAt', 'dueAt', 'remindAt'] as const;

type Body = Record<string, unknown>;

// The JSON body as an object, or an empty object if there is none.
function bodyOf(req: Request): Body {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Body) : {};
}

// Reads startAt, dueAt and remindAt from a request body.
// Each may be left out (unchanged), null or "" (cleared), or a date and time (stored as UTC ISO 8601).
function readDates(body: Body): { dates: PlannedDates } | { error: string } {
  const dates: PlannedDates = {};
  for (const field of DATE_FIELDS) {
    if (!(field in body)) continue;
    const value = body[field];
    if (value === null || value === '') {
      dates[field] = null;
    } else if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
      dates[field] = new Date(value).toISOString();
    } else {
      return { error: `"${field}" must be a date and time, like 2026-12-31T17:00:00Z.` };
    }
  }
  return { dates };
}

function endsBeforeStart(startAt: string | null | undefined, dueAt: string | null | undefined) {
  return Boolean(startAt && dueAt && Date.parse(dueAt) < Date.parse(startAt));
}

export function createApp(store: TaskStore) {
  const app = express();
  app.use(express.json());

  // GET /healthz → { "status": "ok" }
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use(express.static(PUBLIC_DIR));

  // GET /api/tasks → all tasks
  app.get('/api/tasks', async (_req, res) => {
    res.json(await store.list());
  });

  // POST /api/tasks { "title": "Buy milk", "startAt"?, "dueAt"?, "remindAt"? } → the new task
  app.post('/api/tasks', async (req, res) => {
    const body = bodyOf(req);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) return res.status(400).json({ error: 'Give the task a title.' });
    if (title.length > MAX_TITLE) return res.status(400).json({ error: `Keep the title under ${MAX_TITLE} characters.` });

    const parsed = readDates(body);
    if ('error' in parsed) return res.status(400).json({ error: parsed.error });
    if (endsBeforeStart(parsed.dates.startAt, parsed.dates.dueAt)) {
      return res.status(400).json({ error: 'The due date must be after the start date.' });
    }
    res.status(201).json(await store.add({ title, ...parsed.dates }));
  });

  // PATCH /api/tasks/:id → the updated task. Send any of:
  //   { "done": true }      finish (or false to reopen)
  //   { "started": true }   record that you started (or false to undo)
  //   { "startAt", "dueAt", "remindAt" }  change the planned dates (null clears one)
  app.patch('/api/tasks/:id', async (req, res) => {
    const body = bodyOf(req);
    if ('done' in body && typeof body.done !== 'boolean') return res.status(400).json({ error: '"done" must be true or false.' });
    if ('started' in body && typeof body.started !== 'boolean') return res.status(400).json({ error: '"started" must be true or false.' });

    const parsed = readDates(body);
    if ('error' in parsed) return res.status(400).json({ error: parsed.error });

    const changes: TaskChanges = { ...parsed.dates };
    if (typeof body.done === 'boolean') changes.done = body.done;
    if (typeof body.started === 'boolean') changes.started = body.started;
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({ error: 'Nothing to change. Send "done", "started", "startAt", "dueAt" or "remindAt".' });
    }

    const id = Number(req.params.id);
    const existing = await store.get(id);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });
    const startAt = changes.startAt !== undefined ? changes.startAt : existing.startAt;
    const dueAt = changes.dueAt !== undefined ? changes.dueAt : existing.dueAt;
    if (endsBeforeStart(startAt, dueAt)) return res.status(400).json({ error: 'The due date must be after the start date.' });

    res.json(await store.update(id, changes));
  });

  // DELETE /api/tasks/:id → 204 No Content
  app.delete('/api/tasks/:id', async (req, res) => {
    const removed = await store.remove(Number(req.params.id));
    if (!removed) return res.status(404).json({ error: 'Task not found.' });
    res.status(204).end();
  });

  // GET /api/history → what happened to which task, newest first
  app.get('/api/history', async (_req, res) => {
    res.json(await store.history());
  });

  // Anything that goes wrong becomes a clear JSON error instead of a crash.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { type?: string }).type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The request body is not valid JSON.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  return app;
}
