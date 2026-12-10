# Tiny Tasks

A tiny to-do list: add tasks, tick them off, delete them. One small API and one web page.

This repo is a practice ground for DevOps. It deliberately has **no** Dockerfile, CI, deployment or monitoring. You add those yourself, one stage at a time (see [the roadmap](#devops-roadmap) below).

## What's inside

```
src/
  app.ts       the API: GET, POST, PATCH, DELETE /api/tasks, and serves public/
  store.ts     where tasks are kept (in memory for now)
  server.ts    starts the app on PORT (default 3000)
public/
  index.html   the web page
  app.js       the page's JavaScript (plain JS, no build step)
  style.css
test/
  app.test.ts  7 API tests
```

Stack: Node.js 22, TypeScript, Express 5, Vitest + Supertest.

## Run it

You need Node.js 22 (`node -v`).

```sh
npm install
npm run dev          # http://localhost:3000, restarts when you change code
```

## Other commands

| Command | What it does |
|---|---|
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run build` | Compiles TypeScript to `dist/` |
| `npm start` | Runs the compiled app (after `npm run build`) |

Tasks are kept in memory, so restarting the app empties the list. Making them last is stage 8 of the roadmap.

## API

| Method | Path | Body | Result |
|---|---|---|---|
| `GET` | `/api/tasks` | | `200` and a list of tasks |
| `POST` | `/api/tasks` | `{ "title": "Buy milk" }` | `201` and the new task |
| `PATCH` | `/api/tasks/:id` | `{ "done": true }` | `200` and the updated task |
| `DELETE` | `/api/tasks/:id` | | `204` |

Errors look like `{ "error": "Task not found." }`, with a `400` or `404` status.

## DevOps roadmap

Do these in order. Each one is small, and each makes the next one possible.

1. **Plan:** create 3–4 GitHub issues (one per stage below), add them to a project board, and protect `main` so changes go through pull requests.
2. **Code:** do every change from here on in a branch, with a pull request that says `Closes #<issue>`.
3. **Build:** write a `Dockerfile`. Build it, run it, and open the app in your browser.
4. **Test:** add a GitHub Actions workflow that runs `npm ci`, `npm run typecheck`, `npm test` and `npm run build` on every push.
5. **Release:** when you push a tag like `v0.1.0`, a workflow builds the Docker image and pushes it to GitHub Container Registry (`ghcr.io`).
6. **Deploy:** run the released image on a host (for example Render, Fly.io or Railway, then later AWS).
7. **Operate and Monitor:** add a `GET /healthz` endpoint, write a short runbook, and set up an uptime check that alerts you.
8. **Grow it:** keep tasks in PostgreSQL. Write a `PostgresTaskStore` with the same methods as `MemoryTaskStore`, run Postgres with Docker Compose, and pass the database URL as an environment variable.
