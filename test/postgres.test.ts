// Tests for PostgresTaskStore, through the API. They need a real database, so they only run when
// TEST_DATABASE_URL is set. They EMPTY its tables, so never point it at a database you care about.
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { PostgresTaskStore } from '../src/postgres-store.js';

const connectionString = process.env.TEST_DATABASE_URL;

describe.skipIf(!connectionString)('PostgresTaskStore', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString });
    const store = new PostgresTaskStore(pool);
    await store.init();
    app = createApp(store);
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE tasks, task_events RESTART IDENTITY');
  });
  afterAll(async () => {
    await pool.end();
  });

  it('keeps tasks after a restart', async () => {
    await request(app).post('/api/tasks').send({ title: 'Survive', dueAt: '2026-12-20T17:00:00Z' });

    // A new pool and a new app, as after a restart.
    const newPool = new pg.Pool({ connectionString });
    const newStore = new PostgresTaskStore(newPool);
    await newStore.init();
    const res = await request(createApp(newStore)).get('/api/tasks');
    await newPool.end();

    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ id: 1, title: 'Survive', done: false, dueAt: '2026-12-20T17:00:00.000Z', startAt: null });
  });

  it('starts, finishes, reopens and reschedules a task', async () => {
    await request(app).post('/api/tasks').send({ title: 'Cook' });
    const done = await request(app).patch('/api/tasks/1').send({ started: true, done: true });
    expect(done.body).toMatchObject({ done: true, startedAt: expect.any(String), finishedAt: expect.any(String) });
    const reopened = await request(app).patch('/api/tasks/1').send({ done: false, remindAt: '2026-12-20T08:30:00Z' });
    expect(reopened.body).toMatchObject({ done: false, finishedAt: null, remindAt: '2026-12-20T08:30:00.000Z' });
    expect((await request(app).get('/api/tasks')).body).toEqual([reopened.body]);
  });

  it('keeps the history of a deleted task, newest first', async () => {
    await request(app).post('/api/tasks').send({ title: 'Walk dog' });
    await request(app).patch('/api/tasks/1').send({ done: true });
    expect((await request(app).delete('/api/tasks/1')).status).toBe(204);
    expect((await request(app).get('/api/tasks')).body).toEqual([]);
    const history = await request(app).get('/api/history');
    expect(history.body.map((e: { type: string }) => e.type)).toEqual(['deleted', 'finished', 'created']);
    expect(history.body[0]).toMatchObject({ taskId: 1, title: 'Walk dog' });
  });

  it('returns 404 for an id that does not exist or is not a number', async () => {
    for (const id of ['99', 'abc', '1.5', '99999999999']) {
      expect((await request(app).patch(`/api/tasks/${id}`).send({ done: true })).status).toBe(404);
      expect((await request(app).delete(`/api/tasks/${id}`)).status).toBe(404);
    }
  });

  it('stores a title as plain text, even if it looks like SQL', async () => {
    const title = "'); DROP TABLE tasks; --";
    await request(app).post('/api/tasks').send({ title });
    expect((await request(app).get('/api/tasks')).body[0].title).toBe(title);
  });
});
