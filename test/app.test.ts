// Tests for the API. Each test gets a fresh app with an empty list.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { MemoryTaskStore } from '../src/store.js';

let app: ReturnType<typeof createApp>;
beforeEach(() => {
  app = createApp(new MemoryTaskStore());
});

describe('Tiny Tasks API', () => {
  it('starts with an empty list', async () => {
    const res = await request(app).get('/api/tasks');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
  it('returns health status', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });   
  });

  it('adds a task and lists it', async () => {
    const created = await request(app).post('/api/tasks').send({ title: '  Buy milk  ' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ id: 1, title: 'Buy milk', done: false });

    const list = await request(app).get('/api/tasks');
    expect(list.body).toHaveLength(1);
    expect(list.body[0].title).toBe('Buy milk');
  });

  it('refuses a task without a title, or with one that is too long', async () => {
    expect((await request(app).post('/api/tasks').send({})).status).toBe(400);
    expect((await request(app).post('/api/tasks').send({ title: '   ' })).status).toBe(400);
    expect((await request(app).post('/api/tasks').send({ title: 'x'.repeat(201) })).status).toBe(400);
    expect((await request(app).post('/api/tasks').set('content-type', 'application/json').send('{bad json')).status).toBe(400);
  });

  it('marks a task done and undone', async () => {
    await request(app).post('/api/tasks').send({ title: 'Write tests' });
    const done = await request(app).patch('/api/tasks/1').send({ done: true });
    expect(done.status).toBe(200);
    expect(done.body.done).toBe(true);
    const undone = await request(app).patch('/api/tasks/1').send({ done: false });
    expect(undone.body.done).toBe(false);
    expect((await request(app).patch('/api/tasks/1').send({ done: 'yes' })).status).toBe(400);
  });

  it('deletes a task', async () => {
    await request(app).post('/api/tasks').send({ title: 'Delete me' });
    expect((await request(app).delete('/api/tasks/1')).status).toBe(204);
    expect((await request(app).get('/api/tasks')).body).toEqual([]);
  });

  it('returns 404 for a task that does not exist', async () => {
    expect((await request(app).patch('/api/tasks/99').send({ done: true })).status).toBe(404);
    expect((await request(app).delete('/api/tasks/99')).status).toBe(404);
  });

  it('adds a task with planned start, due and reminder times', async () => {
    const res = await request(app).post('/api/tasks').send({
      title: 'Write report',
      startAt: '2026-12-20T09:00:00+01:00',
      dueAt: '2026-12-20T17:00:00Z',
      remindAt: '2026-12-20T08:30:00Z',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      startAt: '2026-12-20T08:00:00.000Z', // stored in UTC
      dueAt: '2026-12-20T17:00:00.000Z',
      remindAt: '2026-12-20T08:30:00.000Z',
      startedAt: null,
      finishedAt: null,
    });
  });

  it('refuses a bad date, and a due date before the start date', async () => {
    expect((await request(app).post('/api/tasks').send({ title: 'x', dueAt: 'tomorrow' })).status).toBe(400);
    const backwards = await request(app).post('/api/tasks').send({
      title: 'x',
      startAt: '2026-12-20T10:00:00Z',
      dueAt: '2026-12-20T09:00:00Z',
    });
    expect(backwards.status).toBe(400);
    expect(backwards.body.error).toMatch(/after the start date/);
  });

  it('changes and clears planned dates', async () => {
    await request(app).post('/api/tasks').send({ title: 'Plan', dueAt: '2026-12-20T17:00:00Z' });
    const moved = await request(app).patch('/api/tasks/1').send({ dueAt: '2026-12-21T17:00:00Z', remindAt: '2026-12-21T16:00:00Z' });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ dueAt: '2026-12-21T17:00:00.000Z', remindAt: '2026-12-21T16:00:00.000Z' });
    const cleared = await request(app).patch('/api/tasks/1').send({ remindAt: null });
    expect(cleared.body.remindAt).toBeNull();
    expect((await request(app).patch('/api/tasks/1').send({})).status).toBe(400);
  });

  it('records when a task is started and finished', async () => {
    await request(app).post('/api/tasks').send({ title: 'Cook' });
    const started = await request(app).patch('/api/tasks/1').send({ started: true });
    expect(started.body.startedAt).toEqual(expect.any(String));
    const finished = await request(app).patch('/api/tasks/1').send({ done: true });
    expect(finished.body.finishedAt).toEqual(expect.any(String));
    const reopened = await request(app).patch('/api/tasks/1').send({ done: false });
    expect(reopened.body.finishedAt).toBeNull();
  });

  it('keeps a history of what happened, newest first', async () => {
    await request(app).post('/api/tasks').send({ title: 'Walk dog' });
    await request(app).patch('/api/tasks/1').send({ started: true });
    await request(app).patch('/api/tasks/1').send({ done: true });
    await request(app).delete('/api/tasks/1');
    const res = await request(app).get('/api/history');
    expect(res.status).toBe(200);
    expect(res.body.map((e: { type: string }) => e.type)).toEqual(['deleted', 'finished', 'started', 'created']);
    expect(res.body[0]).toMatchObject({ taskId: 1, title: 'Walk dog' });
  });

  it('serves the web page', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<h1>Tiny Tasks</h1>');
  });
});
