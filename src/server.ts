// Starts the app. Settings come from environment variables:
//   PORT          the port to listen on (default 3000)
//   DATABASE_URL  a PostgreSQL address. Without it, tasks are kept in memory and lost on restart.
import pg from 'pg';
import { createApp } from './app.js';
import { PostgresTaskStore } from './postgres-store.js';
import { MemoryTaskStore, type TaskStore } from './store.js';

async function createStore(): Promise<TaskStore> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.log('Keeping tasks in memory (DATABASE_URL is not set).');
    return new MemoryTaskStore();
  }

  const pool = new pg.Pool({ connectionString });
  // Without this, losing the database while idle would crash the app. The pool reconnects by itself.
  pool.on('error', (err) => console.error('Lost a database connection:', err.message));
  const store = new PostgresTaskStore(pool);
  await store.init();
  console.log('Keeping tasks in PostgreSQL.');
  return store;
}

const port = Number(process.env.PORT ?? 3000);
const app = createApp(await createStore());

app.listen(port, () => {
  console.log(`Tiny Tasks is running on http://localhost:${port}`);
});
