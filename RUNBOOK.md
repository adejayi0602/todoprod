# Runbook: Tiny Tasks

What to do when something is wrong with the live app. For how it's built and released, see the [README](README.md).

## Quick facts

| | Azure | Render |
|---|---|---|
| Live URL | https://todoprod.blackcliff-84da73ac.eastus.azurecontainerapps.io | https://todoprod-0-2-0.onrender.com |
| Runs on | Container app `todoprod`, resource group `rg-todoprod` | Free web service |
| Watched by | nothing yet | UptimeRobot, every 5 minutes |
| Dashboard | [Azure portal](https://portal.azure.com) | [Render dashboard](https://dashboard.render.com) |

Both run the same image, `ghcr.io/adejayi0602/todoprod:<version>`. They don't share data.

**Before using the Azure commands,** start Docker Desktop if your Azure CLI runs in Docker, then sign in:

```sh
az login --use-device-code
```

## Is it up?

```sh
curl -i --max-time 90 https://todoprod.blackcliff-84da73ac.eastus.azurecontainerapps.io/healthz
curl -i --max-time 90 https://todoprod-0-2-0.onrender.com/healthz
```

**Healthy:** `200` and `{"status":"ok"}`.

**A slow first answer is normal.** Both stop when idle. Azure has taken about 25 seconds to wake up, and Render can take 30–60. Run the command again: the second answer should be fast.

## The app is down

Work through these in order, and stop when it's fixed.

1. **Check again after a minute.** It may only have been waking up.
2. **Check whether one or both are down.**
   - Both: suspect the last release. Go to step 3.
   - Only one: suspect that host. Check [Azure status](https://azure.status.microsoft) or [Render status](https://status.render.com), then go to step 4.
3. **Was there a release just before?** Look at [Actions → Release](https://github.com/adejayi0602/todoprod/actions/workflows/release.yml). If so, [roll back](#roll-back) first and look for the cause afterwards.
4. **Was there an infrastructure change just before?** Look at [Actions → Infrastructure](https://github.com/adejayi0602/todoprod/actions/workflows/infra.yml). If so, [undo it](#undo-an-infrastructure-change).
5. **Read the logs.** See [Logs](#logs).
6. **Restart it.** See [Restart](#restart).

**It's fixed when** `/healthz` returns `200` and you can add a task on the web page.

## Roll back

This puts an earlier version back. Find released versions under [Tags](https://github.com/adejayi0602/todoprod/tags); leave out the `v`, so `v0.3.0` becomes `0.3.0`.

**Azure:**

```sh
az containerapp update -n todoprod -g rg-todoprod --image ghcr.io/adejayi0602/todoprod:<previous version>
```

**Render:** in the service's **Settings**, change the image tag to the previous version and deploy.

**Check:** `/healthz` returns `200`, and Azure shows the version you chose:

```sh
az containerapp show -n todoprod -g rg-todoprod --query "properties.template.containers[0].image" -o tsv
```

Then fix the problem and release it as a **new** version. Never reuse a version number.

## Undo an infrastructure change

1. Open the pull request that made the change and click **Revert**. GitHub opens a new pull request.
2. Read its plan under **Checks → Infrastructure → Summary**.
3. Merge it. `infra.yml` applies the old settings.

**Check:** the Infrastructure run on `main` is green.

If the run stops with "This plan deletes or recreates something", don't force it. Read the plan, and run Terraform from your own machine only if the deletion is what you want.

## Restart

Restarting deletes all tasks, because they're kept in memory.

**Azure:** find the active revision, then restart it.

```sh
az containerapp revision list -n todoprod -g rg-todoprod -o table
az containerapp revision restart -n todoprod -g rg-todoprod --revision <revision name>
```

**Render:** open the service and choose **Manual Deploy → Restart service**.

**Check:** `/healthz` returns `200`.

## Logs

**Azure, live.** This only works while the app is awake, so open the website first. Press Ctrl+C to stop.

```sh
az containerapp logs show -n todoprod -g rg-todoprod --follow
```

**Azure, why it won't start.** These messages come from Azure, not from the app:

```sh
az containerapp logs show -n todoprod -g rg-todoprod --type system --tail 50
```

**Azure, earlier logs** (kept for 30 days). In the portal, open `log-todoprod` → **Logs** and run:

```
ContainerAppConsoleLogs_CL
| where TimeGenerated > ago(1d)
| project TimeGenerated, RevisionName_s, Log_s
| order by TimeGenerated desc
```

**Render:** open the service and click **Logs**.

A normal start shows `Tiny Tasks is running on http://localhost:3000`. That address is inside the container, so it's correct.

## A release failed

Open the failed run in [Actions → Release](https://github.com/adejayi0602/todoprod/actions/workflows/release.yml) and see which job is red.

| Red job | What it means | What to do |
|---|---|---|
| `test` | The code failed its checks. Nothing was deployed. | Fix the code and release a new version. |
| `release`, at the version check | The tag doesn't match `package.json`. Nothing was deployed. | Raise the version in a pull request, then tag again with the matching number. |
| `release`, at a later step | The image wasn't pushed, or Render wasn't told to deploy. Azure wasn't updated. | Read the error, then click **Re-run failed jobs**. |
| `deploy-azure`, at the sign-in | Azure still runs the old version. Render has the new one. | Check the three `AZURE_` secrets in the `production` environment, then re-run. |
| `deploy-azure`, at a later step | The new version may not have started on Azure. | Read the system logs, and [roll back](#roll-back) if `/healthz` fails. |

## Looks broken, but isn't

- **All tasks disappeared.** They're kept in memory and are lost on every restart, release or idle stop.
- **Azure and Render show different tasks.** Each has its own list.
- **The first visit is slow.** The app was asleep.
- **No reminder appeared.** Reminders only work while the page is open in a browser tab.
