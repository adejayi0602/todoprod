# Tiny Tasks

A tiny to-do list: add tasks, tick them off, delete them. One small API and one web page.

This repo is a practice ground for DevOps, built up one stage at a time (see [the roadmap](#devops-roadmap) below).

**Live:**

- **Azure Container Apps:** https://todoprod.blackcliff-84da73ac.eastus.azurecontainerapps.io (built with Terraform, released automatically from version tags, see [Deploy to Azure](#deploy-to-azure))
- **Render:** https://todoprod-0-2-0.onrender.com (released automatically from version tags, see [Deploy to Render](#deploy-to-render))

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
  release.yml  on a v*.*.* tag: test, build and push the image, deploy to Render and Azure
  infra.yml    on changes to infra/azure: plan on a pull request, apply on merge to main
infra/azure/         Terraform code for the Azure deployment
  main.tf               the resource group, logs, environment and app
  variables.tf          inputs: subscription, region and image
  outputs.tf            prints the app's URL
  backend.tf            where Terraform keeps its state
  bootstrap-state.sh    creates the storage for that state (run once)
  setup-github-oidc.sh  lets GitHub Actions sign in to Azure without a password (run once)
Dockerfile           builds the production image
docker-compose.yml   runs the image locally with a health check
RUNBOOK.md           what to do when the live app has a problem
gclog.sh             logs Docker in to ghcr.io (asks for your token)
```

Stack: Node.js 22, TypeScript, Express 5, Vitest + Supertest. Infrastructure: Docker, GitHub Actions, Terraform, Azure Container Apps, Render.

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

The same Docker image runs in two places:

| | Azure Container Apps | Render |
|---|---|---|
| Set up with | Terraform, in [infra/azure](infra/azure) | Render's dashboard |
| New versions | automatic, when a version tag is pushed | automatic, when a version tag is pushed |

### Deploy to Azure

Terraform creates four resources in East US, in the resource group `rg-todoprod`:

| Resource | Name | What it's for |
|---|---|---|
| Resource group | `rg-todoprod` | holds everything below |
| Log Analytics workspace | `log-todoprod` | stores the app's logs (30 days, at most 0.5 GB a day) |
| Container Apps environment | `cae-todoprod` | where the app runs |
| Container app | `todoprod` | the app: 0.25 vCPU, 0.5 GB memory, 0 to 1 copies |

It stops completely when nobody is using it, which keeps the cost close to zero. It never runs more than one copy, because tasks are kept in memory.

**Infrastructure changes** are applied by [infra.yml](.github/workflows/infra.yml). Change the files in `infra/azure`, open a pull request, and read the plan on the workflow run's Summary page. Merging to `main` applies it. The workflow refuses to delete or recreate anything; do that from your own machine.

Pull requests use a read-only Azure identity. Only `main` and version tags can use the one that makes changes.

**To run Terraform from your own machine,** you need Terraform 1.6 or newer, the Azure CLI, and access to the subscription and the state storage.

1. Sign in, and create `infra/azure/terraform.tfvars` (ignored by git) with your subscription ID:
   ```sh
   az login
   ```
   ```hcl
   subscription_id = "<your subscription id>"
   ```
2. Preview the changes, then apply them:
   ```sh
   cd infra/azure
   terraform init
   terraform plan
   terraform apply
   ```
3. Check that the app answers:
   ```sh
   curl -i "$(terraform output -raw url)/healthz"   # 200 and {"status":"ok"}
   ```

**New versions** are deployed by [release.yml](.github/workflows/release.yml), not by Terraform: push a version tag, as described in [Release a new version](#release-a-new-version). The workflow signs in to Azure with a short-lived token (OIDC), so no Azure password is stored in GitHub. Terraform ignores which image is running, so it never undoes a release.

**To roll back on Azure,** put the previous version back:

```sh
az containerapp update -n todoprod -g rg-todoprod --image ghcr.io/adejayi0602/todoprod:<previous version>
```

**Terraform's state** is kept in Azure Storage, in a separate resource group (`rg-tfstate`). To set this up in another subscription, remove `backend.tf`, run `./bootstrap-state.sh` once, then run `terraform init`.

Change the Azure resources only through Terraform, not in the portal. Otherwise the next `terraform apply` can undo the change.

### Deploy to Render

The app also runs on [Render](https://render.com) as a free web service, from the Docker image on GitHub Container Registry. Render never sees the code: it pulls the image and runs it.

Releases are **automatic**: pushing a version tag such as `v0.4.0` runs [release.yml](.github/workflows/release.yml), which tests, builds and pushes the image, then tells Render to deploy it.

```
git push origin v0.4.0
   │
   ▼  GitHub Actions: release.yml
   1. typecheck, test, build           (stops here if anything fails)
   2. check the tag matches package.json
   3. build the image, push ghcr.io/adejayi0602/todoprod:0.4.0 and :latest
   4. call Render's deploy hook with the new image
   │
   ▼
Render pulls 0.4.0 and deploys it ──▶ https://todoprod-0-2-0.onrender.com
```

| Setting | Value |
|---|---|
| Live URL | https://todoprod-0-2-0.onrender.com |
| Service type | Web Service, from an existing image, free instance |
| Image | `ghcr.io/adejayi0602/todoprod:<version>`, set by each release (public package) |
| Environment | `PORT=3000` |
| Health check path | `/healthz` |
| Render Auto-Deploy | **Off**, on purpose: GitHub decides when to deploy, through the deploy hook |

Each release deploys a **version tag**, not `latest`, so you always know which code is live and can go back to an earlier version.

#### What the release workflow needs (set up once)

- **GitHub secret `RENDER_DEPLOY_HOOK_URL`:** the deploy hook URL from Render (**Settings → Deploy Hook**). Keep it secret: anyone with it can redeploy the app.
- **Package access:** on GitHub, **Packages → todoprod → Package settings → Manage Actions access** gives the `todoprod` repository the **Write** role, so the workflow can push images.

### Release a new version

1. On a branch, make your change and bump the version in `package.json` and `package-lock.json`:
   ```sh
   npm version minor --no-git-tag-version   # 0.3.0 → 0.4.0 (use patch for a bug fix)
   ```
2. Commit, push, open a pull request, and merge once CI is green.
3. Tag the merged code on `main` and push the tag. This is the step that releases:
   ```sh
   git checkout main && git pull
   git tag v0.4.0
   git push origin v0.4.0
   ```
4. Watch **GitHub → Actions → Release**. When it's green, check the live app:
   ```sh
   curl -i https://todoprod-0-2-0.onrender.com/healthz   # 200 and {"status":"ok"}
   ```

The tag must match the version in `package.json` (`v0.4.0` ↔ `0.4.0`), or the workflow stops before building anything. Not every merge needs a release: merge as often as you like, and push a tag only when you want that code live.

Never reuse a version number that has already been released. Fix mistakes with a new version (for example `0.4.1`).

#### Release by hand (fallback)

If GitHub Actions is down, you can still release to Render from your Mac: run `./gclog.sh`, then `docker compose build`, tag the image as `ghcr.io/adejayi0602/todoprod:<version>` and `:latest`, push both, and set the new tag in Render's **Settings**.

### Roll back on Render

In Render's **Settings**, change the image tag back to the previous version (for example `0.2.0`) and deploy. Every released version stays on ghcr.io. Then fix the problem and release a new version as usual.

### Known limits

- **Render's free plan sleeps** after about 15 minutes without visits. The next visit takes 30–60 seconds while it starts again.
- **Azure stops the app when idle.** The first visit after that takes longer while it starts again.
- **Azure and Render don't share data.** Each has its own list of tasks.
- **Tasks and history are kept in memory.** They're lost whenever the app restarts, sleeps or is redeployed. Stage 8 fixes this with PostgreSQL.
- **Reminders only work while the page is open** in a browser tab.

## DevOps roadmap

Do these in order. Each one is small, and each makes the next one possible.

**Progress:** stages 3–6 are done. The app runs on Azure and Render, and releases deploy to both automatically (see [Deploy](#deploy)). Stage 7 is done too: `/healthz`, the uptime check and the [runbook](RUNBOOK.md). Infrastructure changes are planned and applied by GitHub Actions too.

1. **Plan:** create 3–4 GitHub issues (one per stage below), add them to a project board, and protect `main` so changes go through pull requests.
2. **Code:** do every change from here on in a branch, with a pull request that says `Closes #<issue>`.
3. **Build:** write a `Dockerfile`. Build it, run it, and open the app in your browser.
4. **Test:** add a GitHub Actions workflow that runs `npm ci`, `npm run typecheck`, `npm test` and `npm run build` on every push.
5. **Release:** when you push a tag like `v0.1.0`, a workflow builds the Docker image and pushes it to GitHub Container Registry (`ghcr.io`).
6. **Deploy:** run the released image on a host (for example Render, Fly.io or Railway, then later AWS).
7. **Operate and Monitor:** add a `GET /healthz` endpoint, write a short runbook, and set up an uptime check that alerts you.
8. **Grow it:** keep tasks in PostgreSQL. Write a `PostgresTaskStore` with the same methods as `MemoryTaskStore`, run Postgres with Docker Compose, and pass the database URL as an environment variable.
