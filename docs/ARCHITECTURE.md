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

## Decisions

| Decision | Why |
|:---|:---|
| npm workspaces | Comes with Node.js, so there is one tool less |
| The SQLite of Node.js, and migrations as plain SQL | No native module to build, no second language for tables |
| TypeScript runs as it is; only the package is bundled | What is tested is what was written |
| The passphrase makes the owner | An agent runs as the same user of the computer, so "is on this computer" proves nothing |
| No Docker on your computer | Google builds from the folder, with buildpacks or your Dockerfile |
| Own code for the sign-in of TiDB Cloud and Google | Each is a page of code. Their libraries bring dozens of packages |
| Unknown stays unknown | A missing number never counts as zero, neither for use nor for cost |
| One package for all systems | The key-store modules of all six systems are small enough to travel together |

## Folders

`apps/` holds the daemon, the command line, the MCP server and the window. `packages/` holds the parts, `tests/` the tests, `scripts/` the package and the installers.
