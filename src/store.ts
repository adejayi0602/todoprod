// Where tasks are kept. For now, in memory: restarting the app empties the list.
// Later you can write a PostgresTaskStore with the same methods and swap it in, without touching app.ts.

export type Task = {
  id: number;
  title: string;
  done: boolean;
  createdAt: string;
};

export interface TaskStore {
  list(): Promise<Task[]>;
  add(title: string): Promise<Task>;
  setDone(id: number, done: boolean): Promise<Task | null>;
  remove(id: number): Promise<boolean>;
}

export class MemoryTaskStore implements TaskStore {
  private tasks: Task[] = [];
  private nextId = 1;

  async list(): Promise<Task[]> {
    return [...this.tasks];
  }

  async add(title: string): Promise<Task> {
    const task: Task = { id: this.nextId++, title, done: false, createdAt: new Date().toISOString() };
    this.tasks.push(task);
    return task;
  }

  async setDone(id: number, done: boolean): Promise<Task | null> {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return null;
    task.done = done;
    return task;
  }

  async remove(id: number): Promise<boolean> {
    const before = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    return this.tasks.length < before;
  }
}
