// Keeps tasks and their history in PostgreSQL, so they survive a restart.
// It has the same methods as MemoryTaskStore, so app.ts works with either one.
import type pg from 'pg';
import type { HistoryEvent, HistoryEventType, NewTask, Task, TaskChanges, TaskStore } from './store.js';

// Creates the tables the first time, and does nothing if they already exist.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS tasks (
    id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title       text        NOT NULL,
    done        boolean     NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    start_at    timestamptz,
    due_at      timestamptz,
    remind_at   timestamptz,
    started_at  timestamptz,
    finished_at timestamptz
  );
  -- No foreign key to tasks: the history of a deleted task is kept.
  CREATE TABLE IF NOT EXISTS task_events (
    id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id integer     NOT NULL,
    title   text        NOT NULL,
    type    text        NOT NULL,
    at      timestamptz NOT NULL DEFAULT now()
  );
`;

const MAX_ID = 2_147_483_647; // the largest PostgreSQL integer

type TaskRow = {
  id: number;
  title: string;
  done: boolean;
  created_at: Date;
  start_at: Date | null;
  due_at: Date | null;
  remind_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
};

type EventRow = { id: number; task_id: number; title: string; type: HistoryEventType; at: Date };

const iso = (date: Date | null) => date?.toISOString() ?? null;

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    done: row.done,
    createdAt: row.created_at.toISOString(),
    startAt: iso(row.start_at),
    dueAt: iso(row.due_at),
    remindAt: iso(row.remind_at),
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
  };
}

// An id from the URL may be anything. PostgreSQL would fail on one that isn't a valid integer.
const isId = (id: number) => Number.isInteger(id) && id > 0 && id <= MAX_ID;

export class PostgresTaskStore implements TaskStore {
  constructor(private readonly pool: pg.Pool) {}

  // Call once, before using the store.
  async init(): Promise<void> {
    await this.pool.query(SCHEMA);
  }

  async list(): Promise<Task[]> {
    const { rows } = await this.pool.query<TaskRow>('SELECT * FROM tasks ORDER BY id');
    return rows.map(toTask);
  }

  async get(id: number): Promise<Task | null> {
    if (!isId(id)) return null;
    const { rows } = await this.pool.query<TaskRow>('SELECT * FROM tasks WHERE id = $1', [id]);
    return rows[0] ? toTask(rows[0]) : null;
  }

  async add(input: NewTask): Promise<Task> {
    return this.transaction(async (db) => {
      const { rows } = await db.query<TaskRow>(
        'INSERT INTO tasks (title, start_at, due_at, remind_at) VALUES ($1, $2, $3, $4) RETURNING *',
        [input.title, input.startAt ?? null, input.dueAt ?? null, input.remindAt ?? null],
      );
      const task = toTask(rows[0]!);
      await this.log(db, task, 'created');
      return task;
    });
  }

  async update(id: number, changes: TaskChanges): Promise<Task | null> {
    if (!isId(id)) return null;
    return this.transaction(async (db) => {
      // FOR UPDATE makes a second change to the same task wait until this one is finished.
      const { rows } = await db.query<TaskRow>('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [id]);
      if (!rows[0]) return null;
      const task = toTask(rows[0]);
      const now = new Date().toISOString();
      const events: HistoryEventType[] = [];

      if (changes.started === true && !task.startedAt) {
        task.startedAt = now;
        events.push('started');
      } else if (changes.started === false && task.startedAt) {
        task.startedAt = null;
        events.push('unstarted');
      }

      if (changes.done === true && !task.done) {
        task.done = true;
        task.finishedAt = now;
        events.push('finished');
      } else if (changes.done === false && task.done) {
        task.done = false;
        task.finishedAt = null;
        events.push('reopened');
      }

      let rescheduled = false;
      for (const field of ['startAt', 'dueAt', 'remindAt'] as const) {
        const value = changes[field];
        if (value !== undefined && value !== task[field]) {
          task[field] = value;
          rescheduled = true;
        }
      }
      if (rescheduled) events.push('rescheduled');

      await db.query(
        `UPDATE tasks SET done = $2, start_at = $3, due_at = $4, remind_at = $5, started_at = $6, finished_at = $7
         WHERE id = $1`,
        [id, task.done, task.startAt, task.dueAt, task.remindAt, task.startedAt, task.finishedAt],
      );
      for (const type of events) await this.log(db, task, type);
      return task;
    });
  }

  async remove(id: number): Promise<boolean> {
    if (!isId(id)) return false;
    return this.transaction(async (db) => {
      const { rows } = await db.query<TaskRow>('DELETE FROM tasks WHERE id = $1 RETURNING *', [id]);
      if (!rows[0]) return false;
      await this.log(db, toTask(rows[0]), 'deleted');
      return true;
    });
  }

  // Newest first.
  async history(): Promise<HistoryEvent[]> {
    const { rows } = await this.pool.query<EventRow>('SELECT * FROM task_events ORDER BY id DESC');
    return rows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      title: row.title,
      type: row.type,
      at: row.at.toISOString(),
    }));
  }

  private async log(db: pg.PoolClient, task: Task, type: HistoryEventType): Promise<void> {
    await db.query('INSERT INTO task_events (task_id, title, type) VALUES ($1, $2, $3)', [task.id, task.title, type]);
  }

  // Either everything in "work" is saved, or nothing is: a task never changes without its history.
  private async transaction<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const result = await work(db);
      await db.query('COMMIT');
      db.release();
      return result;
    } catch (err) {
      // If even the rollback fails, the connection is broken: throw it away instead of reusing it.
      await db.query('ROLLBACK').then(
        () => db.release(),
        () => db.release(true),
      );
      throw err;
    }
  }
}
