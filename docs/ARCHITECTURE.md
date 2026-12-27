# How it is built

TypeScript on Node.js 24, without a framework around it. One process on your computer. Nothing between your visitors and your app.

```
window (React)   command line   MCP server
        \             |            /
         REST interface on 127.0.0.1:8787     apps/daemon
                      |
   engine: plan, approve, apply, go on        packages/core
      |               |              |
  cost rules        store        key store    policy, persistence, credential-vault
                      |
         one adapter for each provider        packages/providers/*
```

All three ways in use the same interface, so a rule holds for all of them. `GET /api/v1/openapi.json` describes it.

## Work that survives a crash

A plan is a list of steps with a fingerprint. Every step is written down before it starts and after it ends. After a restart, the engine first looks for what the interrupted step has left behind, because most providers cannot tell a repeated request from a new one. Only one thing runs for each project at a time.

`QUEUED → RUNNING → VERIFYING → SUCCEEDED`, or `FAILED`, `PARTIAL_FAILURE`, `CANCELLED`.

## A complete system

```
visitors -> balancer (Cloudflare Worker) -> copy 1 and copy 2 (Cloud Run, two regions)
                                                |            \
                                            database        files
                                                 \          /
             clock (Cloud Scheduler) -> backup job (Cloud Run) -> encrypted copies (Backblaze B2)
```

The steps run in this order: database, files, the place for backups, a backup, the app, its second copy, the balancer. So there is a fresh backup before a new version can change any data. The backup job is a [small script](../packages/core/src/backup-image.ts) around `mysqldump`, `pg_dump` and `rclone`, built at Google like your app. To put a backup back is a plan of its own with one step.

## Decisions

| Decision | Why |
|:---|:---|
| npm workspaces | Comes with Node.js, so there is one tool less |
| The SQLite of Node.js, and migrations as plain SQL | No native module to build, no second language for tables |
| TypeScript runs as it is; only the package is bundled | What is tested is what was written |
| The passphrase makes the owner | An agent runs as the same user of the computer, so "is on this computer" proves nothing |
| No Docker on your computer | Google builds from the folder, with buildpacks or your Dockerfile |
| Own code for the sign-in of TiDB Cloud and Google | Each is a page of code. Their libraries bring dozens of packages |
| MySQL's own `mysqldump`, not the one of MariaDB | TiDB ends a snapshot at `UNLOCK TABLES`, which both always send. Only the first can be told to open a new one, so that all tables are from one moment |
| The balancer keeps nothing | It has no shared memory for free, so every place of Cloudflare notices by itself when a copy is down |
| Unknown stays unknown | A missing number never counts as zero, neither for use nor for cost |
| One package for all systems | The key-store modules of all six systems are small enough to travel together |

## Folders

`apps/` holds the daemon, the command line, the MCP server and the window. `packages/` holds the parts, `tests/` the tests, `scripts/` the package and the installers.
