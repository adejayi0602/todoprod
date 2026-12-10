// Starts the app. The port comes from the PORT environment variable, or 3000.
import { createApp } from './app.js';
import { MemoryTaskStore } from './store.js';

const port = Number(process.env.PORT ?? 3000);
const app = createApp(new MemoryTaskStore());

app.listen(port, () => {
  console.log(`Tiny Tasks is running on http://localhost:${port}`);
});
