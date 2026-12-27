<div align="center">

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg"><img src=".github/readme/hero-light.svg" width="830" alt="Skyrig. Your app, on free clouds that you own. A drawing: the app my-shop hangs from three clouds, TiDB Cloud for the database, Cloudflare R2 for files and Cloud Run as the app server. It is online while your computer is switched off."></picture></p>

**Skyrig puts your apps on your own accounts at free cloud services, and keeps the overview.**<br>It runs on your computer. Your apps do not: they stay online when it is off.

[How it works](#how-it-works) · [What is free](#what-is-free-and-what-is-not) · [Coding agents](#for-coding-agents) · [Every feature](#every-feature) · [Guide](docs/GUIDE.md) · [Licence: AGPL-3.0](LICENSE)

</div>

**On Windows**, one line in PowerShell:

```powershell
irm https://zaimzamzuri.my/skyrig/win | iex
```

**On a Mac or Linux**, one line in the terminal:

```sh
curl -fsSL https://zaimzamzuri.my/skyrig/get | sh
```

<sub>Either one downloads the newest version, compares it with its published SHA-256 fingerprint and installs it for your user, without administrator rights. If there is no Node.js 24 or newer, Skyrig gets its own copy that nothing else sees.</sub>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/overview-dark.webp"><img src=".github/img/overview-light.webp" alt="The overview of Skyrig: the app my-shop hangs from TiDB Cloud, Cloudflare and Google Cloud Run. Below it, the latest deployments, each marked Online and checked."></picture>

> [!NOTE]
> **Where it stands.** This is the first version. Its own tests pass, and the whole way from the plan to an app that is online was tried with stand-in clouds. The connections to Google, TiDB Cloud, Neon and Cloudflare were written from their official documents and tested against copies of their interfaces. **None of them has been tried with a real account yet**, so expect that something needs a fix. What was tested, and what was not: [status](docs/STATUS.md).
>
> The pictures show the real window with example accounts and example numbers.

## Why Skyrig

A small app can live for free at the big clouds. But then its database is at one company, its files at a second and its server at a third, each with its own console, its own keys and its own small print about money.

- **One place for all of it.** Connect each account once. After that a new app takes a name, a folder and your yes.
- **No surprise.** Before anything is made you see what, where, why there, and whether it can cost money.
- **The accounts are yours.** Skyrig has no account, no server and no fee. Remove it, and your apps stay online.
- **Your coding agent can do the work, and only you can approve it.** An agent plans and deploys. The yes is given in your window, for exactly one plan.
- **Your keys stay on your computer**, in the key store of your system. No agent and no web page can read them back.

## How it works

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/how-dark.svg"><img src=".github/readme/how-light.svg" width="830" alt="Four steps. 1, Plan: what will be made, where, and why; nothing exists yet. 2, Approve: only you, and only this exact plan; an agent cannot. 3, Build: database, files and app, one after the other; it goes on after a cut. 4, Check: online counts when the app answers; one click goes back."></picture></p>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/plan-dark.webp"><img src=".github/img/plan-light.webp" alt="A plan: create a MySQL database at TiDB Cloud, with the reasons for this choice, then a storage bucket, then the app."></picture>

A **stack** says what your app needs, for example PHP, MySQL and storage for files. Answer six questions, take a ready-made one, or write it yourself. It never holds a password, so you can share it. Skyrig never swaps one kind of database for another.

## What is free, and what is not

Read from the providers' own pages on 27 December 2026. They can change it at any time.

| Service | What it does | The free part | Can it bill you? |
|:---|:---|:---|:---|
| **TiDB Cloud Starter** | MySQL | 5 GiB of rows and 50 million request units a month, for each of the first five databases | **No.** It stops at its limit. No card needed |
| **Neon** | PostgreSQL | 1 GB and 100 compute hours for each project | **No.** It stops at its limit. No card needed |
| **Google Cloud Run** | Runs the app | 2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds a month | **Yes**, above that. It needs a billing account |
| **Cloudflare R2** | Files | 10 GB a month | **Yes**, above that. It needs a payment method |

So today a whole app needs a billing account at Google, even when it stays free. Skyrig starts apps so that they sleep when nobody comes and never run more than one copy unless you say so. That keeps use low, but **it is not a spending limit**: set a budget alert at Google too. If you choose *Never anything that can bill*, Skyrig refuses these services and says why. [Every number and its source](docs/PROVIDERS.md)

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/limits-dark.webp"><img src=".github/img/limits-light.webp" alt="The page Free limits: bars for what is used at each service. Where the service does not say, the bar is hatched and the text says: not known."></picture>

<p align="center"><sub>What a provider does not tell is shown as not known, and never as zero.</sub></p>

## For coding agents

Skyrig speaks [MCP](https://modelcontextprotocol.io), so Claude Code, Cursor and others can use it. Run `skyrig login` once, then `skyrig mcp config` prints the settings to paste. After that you can write:

> Deploy this app with my favourite stack. Show me the plan first.

The agent gets 15 tools: it can look, plan, deploy what you approved, read logs, and stop or repeat work. It has no tool that approves, connects an account or shows a secret. What an app writes into its log is marked as data from outside, so that nobody can slip your agent an order that way.

## Every feature

- **Overview** of every app and the services that carry it
- **Setup in six questions**, five ready-made stacks, your own in YAML, a favourite, versions, copies
- **PHP, Node.js, Python, Go**, any Dockerfile, or a ready container image. Building happens at Google, so you need no Docker
- **MySQL, PostgreSQL and S3 storage**, made and connected to the app by themselves
- **Settings of your app**, pasted like a `.env` file. They go into the key store and cannot be read back
- **Files with secrets are never uploaded**: `.env`, private keys, `.npmrc` and the like stay on your computer, and the plan names them
- **A reason for every choice**, and for every provider that was not chosen
- **Approval** for exactly one plan, once, for a day. If anything changes, it counts no more
- **It goes on after a cut.** After a crash or a restart, work continues at the same step and makes nothing twice
- **Online means checked**: an app counts as online when it answers
- **Back to an earlier version** with one click, and the latest log lines
- **Free limits** with what is used, and new apps are refused at 95%
- **Stop all changes** with one button. Apps stay online
- **A record** of who did what, that nobody can change
- **Command line** with JSON output, and a **REST interface** on your computer with keys for each program
- **Light and dark**, made for the keyboard and small screens too

## What it does not do yet

Domains, email, caches, queues, backups, moving a database, static sites, Azure, AWS and more are [planned](docs/STATUS.md#later), not built. Skyrig runs no database changes for your app: let the app do that when it starts.

## Documents

[Guide](docs/GUIDE.md) · [Providers and prices](docs/PROVIDERS.md) · [Security](docs/SECURITY.md) · [How it is built](docs/ARCHITECTURE.md) · [Status](docs/STATUS.md) · [Changes](CHANGELOG.md) · [Helping](CONTRIBUTING.md)

Skyrig belongs to none of the companies named here. Their names are their trademarks.

[AGPL-3.0](LICENSE). Made by [zaimzamzuri](https://zaimzamzuri.my).
