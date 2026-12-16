// What a task is, and where tasks are kept. MemoryTaskStore keeps them in memory: restarting the app empties it.
// PostgresTaskStore (postgres-store.ts) has the same methods and keeps them in a database. server.ts picks one.

export type Task = {
  id: number;
  title: string;
  done: boolean;
  createdAt: string;
  // Planned times, set by the user. ISO 8601 strings (UTC), or null when not set.
  startAt: string | null;
  dueAt: string | null;
  remindAt: string | null;
  // Actual times, recorded when the user starts and finishes the task.
  startedAt: string | null;
  finishedAt: string | null;
};

export type HistoryEventType = 'created' | 'started' | 'unstarted' | 'finished' | 'reopened' | 'rescheduled' | 'deleted';

export type HistoryEvent = {
  id: number;
  taskId: number;
  title: string;
  type: HistoryEventType;
  at: string;
};

export type PlannedDates = {
  startAt?: string | null;
  dueAt?: string | null;
  remindAt?: string | null;
};

export type NewTask = PlannedDates & { title: string };

export type TaskChanges = PlannedDates & {
  done?: boolean;
  started?: boolean;
};

export interface TaskStore {
  list(): Promise<Task[]>;
  get(id: number): Promise<Task | null>;
  add(input: NewTask): Promise<Task>;
  update(id: number, changes: TaskChanges): Promise<Task | null>;
  remove(id: number): Promise<boolean>;
  history(): Promise<HistoryEvent[]>;
}

const DATE_FIELDS = ['startAt', 'dueAt', 'remindAt'] as const;

export class MemoryTaskStore implements TaskStore {
  private tasks: Task[] = [];
  private events: HistoryEvent[] = [];
  private nextId = 1;
  private nextEventId = 1;

  async list(): Promise<Task[]> {
    return this.tasks.map((t) => ({ ...t }));
  }

  async get(id: number): Promise<Task | null> {
    const task = this.tasks.find((t) => t.id === id);
    return task ? { ...task } : null;
  }

  async add(input: NewTask): Promise<Task> {
    const task: Task = {
      id: this.nextId++,
      title: input.title,
      done: false,
      createdAt: new Date().toISOString(),
      startAt: input.startAt ?? null,
      dueAt: input.dueAt ?? null,
      remindAt: input.remindAt ?? null,
      startedAt: null,
      finishedAt: null,
    };
    this.tasks.push(task);
    this.log(task, 'created');
    return { ...task };
  }

  async update(id: number, changes: TaskChanges): Promise<Task | null> {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return null;
    const now = new Date().toISOString();

    if (changes.started === true && !task.startedAt) {
      task.startedAt = now;
      this.log(task, 'started');
    } else if (changes.started === false && task.startedAt) {
      task.startedAt = null;
      this.log(task, 'unstarted');
    }

    if (changes.done === true && !task.done) {
      task.done = true;
      task.finishedAt = now;
      this.log(task, 'finished');
    } else if (changes.done === false && task.done) {
      task.done = false;
      task.finishedAt = null;
      this.log(task, 'reopened');
    }

    let rescheduled = false;
    for (const field of DATE_FIELDS) {
      const value = changes[field];
      if (value !== undefined && value !== task[field]) {
        task[field] = value;
        rescheduled = true;
      }
    }
    if (rescheduled) this.log(task, 'rescheduled');

    return { ...task };
  }

  async remove(id: number): Promise<boolean> {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return false;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.log(task, 'deleted');
    return true;
  }

  // Newest first.
  async history(): Promise<HistoryEvent[]> {
    return [...this.events].reverse();
  }

  private log(task: Task, type: HistoryEventType) {
    this.events.push({ id: this.nextEventId++, taskId: task.id, title: task.title, type, at: new Date().toISOString() });
  }
}
