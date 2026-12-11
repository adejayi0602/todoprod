// The web app: a small JSON API under /api/tasks, plus the web page in public/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { TaskStore } from './store.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const MAX_TITLE = 200;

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

  // POST /api/tasks { "title": "Buy milk" } → the new task
  app.post('/api/tasks', async (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) return res.status(400).json({ error: 'Give the task a title.' });
    if (title.length > MAX_TITLE) return res.status(400).json({ error: `Keep the title under ${MAX_TITLE} characters.` });
    res.status(201).json(await store.add(title));
  });

  // PATCH /api/tasks/:id { "done": true } → the updated task
  app.patch('/api/tasks/:id', async (req, res) => {
    if (typeof req.body?.done !== 'boolean') return res.status(400).json({ error: '"done" must be true or false.' });
    const task = await store.setDone(Number(req.params.id), req.body.done);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    res.json(task);
  });

  // DELETE /api/tasks/:id → 204 No Content
  app.delete('/api/tasks/:id', async (req, res) => {
    const removed = await store.remove(Number(req.params.id));
    if (!removed) return res.status(404).json({ error: 'Task not found.' });
    res.status(204).end();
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
