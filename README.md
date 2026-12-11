# Tiny Tasks

A tiny to-do list: add tasks, tick them off, delete them. One small API and one web page.

This repo is a practice ground for DevOps, built up one stage at a time (see [the roadmap](#devops-roadmap) below).

**Live:** https://todoprod-0-2-0.onrender.com (version 0.2.0, see [Deploy](#deploy))

## What's inside

```
src/
  app.ts       the API: /healthz, /api/tasks and /api/history, and serves public/
  store.ts     where tasks and their history are kept (in memory for now)
  server.ts    starts the app on PORT (default 3000)
public/
  index.html   the web page
  app.js       the page's JavaScript (plain JS, no build step)
  style.css
test/
  app.test.ts  13 API tests
.github/workflows/
  ci.yml       typecheck, test and build on every push
Dockerfile           builds the production image
docker-compose.yml   runs the image locally with a health check
gclog.sh             logs Docker in to ghcr.io (asks for your token)
```

Stack: Node.js 22, TypeScript, Express 5, Vitest + Supertest.

## Run it

You need Node.js 22 (`node -v`).

```sh
npm install
npm run dev          # http://localhost:3000, restarts when you change code
```

Or run it in Docker, the same way it runs in production:

```sh
docker compose up -d --build   # http://localhost:3000
docker compose ps              # shows (healthy) once /healthz answers
docker compose down            # stop it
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
| `GET` | `/healthz` | | `200` and `{ "status": "ok" }` (for health checks) |
| `GET` | `/api/tasks` | | `200` and a list of tasks |
| `POST` | `/api/tasks` | `{ "title": "Buy milk", "startAt"?, "dueAt"?, "remindAt"? }` | `201` and the new task |
| `PATCH` | `/api/tasks/:id` | any of `{ "done": true, "started": true, "startAt", "dueAt", "remindAt" }` | `200` and the updated task |
| `DELETE` | `/api/tasks/:id` | | `204` |
| `GET` | `/api/history` | | `200` and what happened to which task, newest first |

Dates are ISO 8601 strings such as `"2026-12-31T17:00:00Z"`, stored in UTC. Send `null` to clear one. The due date must be after the start date. A task also records `startedAt` (set by `"started": true`) and `finishedAt` (set by `"done": true`).

Reminders: the web page checks every 30 seconds and shows a browser notification when a task's reminder time or due time arrives. This only works while the page is open in a tab.

Errors look like `{ "error": "Task not found." }`, with a `400` or `404` status.

## Deploy

The app runs on [Render](https://render.com) as a free web service, from the Docker image on GitHub Container Registry. Render never sees the code: it pulls the image and runs it.

```
your Mac ──docker push──▶ ghcr.io ──pull──▶ Render ──▶ https://todoprod-0-2-0.onrender.com
```

| Setting | Value |
|---|---|
| Live URL | https://todoprod-0-2-0.onrender.com |
| Service type | Web Service, from an existing image, free instance |
| Image | `ghcr.io/adejayi0602/todoprod:0.2.0` (public package) |
| Environment | `PORT=3000` |
| Health check path | `/healthz` |

Render points at a **version tag**, not `latest`, so you always know which code is live and can go back to an earlier version.

### Release a new version

1. Bump `"version"` in `package.json` (for example `0.2.0` → `0.3.0`), then update the lock file and commit:
   ```sh
   npm install --package-lock-only
   git add package.json package-lock.json
   git commit -m "chore: set version to 0.3.0"
   ```
2. Build, tag and push the image (run `./gclog.sh` first if Docker isn't logged in to ghcr.io):
   ```sh
   docker compose build
   docker tag tiny-tasks:latest ghcr.io/adejayi0602/todoprod:0.3.0
   docker tag tiny-tasks:latest ghcr.io/adejayi0602/todoprod:latest
   docker push ghcr.io/adejayi0602/todoprod:0.3.0
   docker push ghcr.io/adejayi0602/todoprod:latest
   ```
3. In Render, open the service's **Settings**, change the image tag to the new version, save, and deploy.
4. Check it:
   ```sh
   curl -i https://todoprod-0-2-0.onrender.com/healthz   # 200 and {"status":"ok"}
   ```

Never push a different image under a version number that is already deployed. Fix mistakes with a new version (for example `0.3.1`).

### Roll back

In Render's **Settings**, change the image tag back to the previous version (for example `0.1.0`) and deploy. Every pushed version stays on ghcr.io.

### Known limits

- **The free plan sleeps** after about 15 minutes without visits. The next visit takes 30–60 seconds while it starts again.
- **Tasks are kept in memory.** They're lost whenever the app restarts, sleeps or is redeployed. Stage 8 fixes this with PostgreSQL.
- **Deploys are manual.** Stage 5 automates building and pushing the image. Calling Render's deploy hook from that workflow would make deploys automatic too.

## DevOps roadmap

Do these in order. Each one is small, and each makes the next one possible.

**Progress:** stages 3, 4 and 6 are done. Stage 5 is done by hand so far (see [Release a new version](#release-a-new-version)), and `/healthz` from stage 7 is in.

1. **Plan:** create 3–4 GitHub issues (one per stage below), add them to a project board, and protect `main` so changes go through pull requests.
2. **Code:** do every change from here on in a branch, with a pull request that says `Closes #<issue>`.
3. **Build:** write a `Dockerfile`. Build it, run it, and open the app in your browser.
4. **Test:** add a GitHub Actions workflow that runs `npm ci`, `npm run typecheck`, `npm test` and `npm run build` on every push.
5. **Release:** when you push a tag like `v0.1.0`, a workflow builds the Docker image and pushes it to GitHub Container Registry (`ghcr.io`).
6. **Deploy:** run the released image on a host (for example Render, Fly.io or Railway, then later AWS).
7. **Operate and Monitor:** add a `GET /healthz` endpoint, write a short runbook, and set up an uptime check that alerts you.
8. **Grow it:** keep tasks in PostgreSQL. Write a `PostgresTaskStore` with the same methods as `MemoryTaskStore`, run Postgres with Docker Compose, and pass the database URL as an environment variable.
