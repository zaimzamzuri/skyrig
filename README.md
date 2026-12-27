<div align="center">

<p><a href="https://zaimzamzuri.my/skyrig/"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg"><img src=".github/readme/hero-light.svg" width="830" alt="Skyrig. Your app, on free clouds that you own. The app my-shop hangs from three clouds: TiDB Cloud with MySQL, Cloudflare R2 with files and Cloud Run with the app. Below stands a computer that is switched off. The shop is open."></picture></a></p>

**Skyrig puts a simple page or a whole system on your own accounts at free cloud services.<br>You see the plan and the cost before anything exists.**<br>It runs on your computer, in a window, in the terminal and for your coding agent. Your apps do not: they stay online when it is off.

**[Website, with things to try](https://zaimzamzuri.my/skyrig/)** · **[Download](https://github.com/zaimzamzuri/skyrig/releases/latest)** · [Five levels](#five-levels-from-one-page-to-a-system) · [What is free](#what-is-free-and-what-is-not) · [How it works](#how-it-works) · [Coding agents](#for-coding-agents) · [Every feature](#every-feature) · [Guide](docs/GUIDE.md) · [Licence: AGPL-3.0](LICENSE)

[![CI](https://github.com/zaimzamzuri/skyrig/actions/workflows/ci.yml/badge.svg)](https://github.com/zaimzamzuri/skyrig/actions/workflows/ci.yml) [![Latest release](https://img.shields.io/github/v/release/zaimzamzuri/skyrig?label=latest&color=b93800)](https://github.com/zaimzamzuri/skyrig/releases/latest) [![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-b93800)](LICENSE)

</div>

**On Windows**, one line in PowerShell:

```powershell
irm https://zaimzamzuri.my/skyrig/win | iex
```

**On a Mac or Linux**, one line in the terminal:

```sh
curl -fsSL https://zaimzamzuri.my/skyrig/get | sh
```

<sub>Either one downloads the newest version, compares it with its published SHA-256 fingerprint and installs it for your user, without administrator rights. If there is no Node.js 24 or newer, Skyrig gets its own copy that nothing else sees. The same line updates it later.</sub>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/overview-dark.webp"><img src=".github/img/overview-light.webp" alt="The overview of Skyrig: the app my-shop hangs from its balancer, two copies at Google Cloud Run, TiDB Cloud, Cloudflare and Backblaze. Below it, the latest deployments, each marked Online and checked."></picture>

<p align="center"><sub>The overview, with a complete system. Your app hangs from the clouds that carry it.</sub></p>

> [!NOTE]
> **Where it stands.** Skyrig is days old. Its own tests pass, and the whole way from the first question to a complete system was tried with stand-in clouds. The backup program was tried with a real TiDB and a real PostgreSQL: saved, damaged, put back, compared. An app for Cloudflare was built with Cloudflare's own tool and run in its own runtime. The connections to Google, TiDB Cloud, Neon, Cloudflare and Backblaze were written from their official documents and tested against copies of their interfaces. **None of them has been tried with a real account yet**, so expect that something needs a fix. If you try one, [please say how it went](https://github.com/zaimzamzuri/skyrig/issues). What was tested, and what was not: [status](docs/STATUS.md).
>
> The pictures show the real window with example accounts and example numbers.

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-01-dark.svg"><img src=".github/readme/band-01-light.svg" width="830" alt="Why Skyrig"></picture>

## Why Skyrig

A small app can live for free at the big clouds. But then its database is at one company, its files at a second and its server at a third, each with its own console, its own keys and its own small print about money. Skyrig is for everybody who wants the free parts without that: people with a side project, students, freelancers with many small customers, and anyone who lets a coding agent do the work.

- **One window for all of it.** Connect each account once. After that a new app takes a name, a folder and your yes.
- **The cost comes first.** Before anything is made you read what, where, why there, and whether it can send you a bill.
- **The accounts are yours.** Skyrig has no account, no server and no fee. Remove it, and your apps stay online.
- **Your agent can do the work, and only you can approve it.** The yes is given in your window, for exactly one plan.
- **A crash is no drama.** Work goes on at the step where it was cut, and nothing is made twice.
- **A bad version is gone with one click.** Visitors go back to an earlier one, and the database stays as it is.
- **Your keys stay at home**, in the key store of your system. No agent and no web page can read them back.
- **It says when it does not know.** What a provider does not tell is shown as not known, and never as zero.

### Three ways to put a small app online

| | By hand, in each console | A server of your own | With Skyrig |
|:---|:---|:---|:---|
| **Who keeps the servers running** | The clouds | You | The clouds |
| **Places to look after** | One console for each cloud | One server and its updates | One window |
| **Before anything is made** | You work it out yourself | You work it out yourself | A plan with reasons and costs |
| **Cut off half-way** | You look for what is half done | You look for what is half done | It goes on at the same step |
| **A coding agent needs** | Your cloud keys | A login to your server | A key that cannot approve |
| **What it costs** | Free parts, two of them bill above | Usually a monthly rent | The same free parts, and nothing for Skyrig |
| **Backups at another company** | You build them | You build them | Level 4: encrypted, by the clock, put back with your yes |
| **A second copy and a balancer** | You build them | A second server and a balancer | Level 5 |
| **Domains, email** | What each cloud offers | Whatever you set up | Not yet |

Would you rather have a server? [Project OWN (Open Web Node)](https://github.com/zaimzamzuri/project-own) is a free panel for one, made by the same person.

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-02-dark.svg"><img src=".github/readme/band-02-light.svg" width="830" alt="Five levels"></picture>

## Five levels: from one page to a system

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/levels-dark.svg"><img src=".github/readme/levels-light.svg" width="830" alt="Five levels hang from a beam. 1, a static site, easy. 2, an app, easy. 3, with a database: app, database and files, medium. 4, with backup: the same and a backup, advanced. 5, complete: a balancer, the app, a second copy, the database, the files and the backup, expert."></picture></p>

The guided setup asks how much you need, and then only what that level needs. It leads you through every account, one after the other, with the steps for each key. Start small: an app can be raised to the next level whenever you want, and from level 3 on it keeps its data.

| Level | What you get | Accounts | Payment method |
|:---|:---|:---|:---|
| **1. A static site** | Finished pages, or a built React, Vue or Svelte app | Cloudflare | **None** |
| **2. An app** | PHP, Node.js, Python, Go or a container, asleep when nobody comes | Google | Google |
| **3. With a database** | MySQL or PostgreSQL, and a place for files if you want | and TiDB Cloud or Neon | Google, and Cloudflare for files |
| **4. With offsite backup** | Encrypted copies at another company, by the clock and before each new version | and Backblaze | the same |
| **5. A complete system** | Two copies in two regions, a balancer that goes around a copy that is down, and the backup | and Cloudflare | the same |

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/setup-dark.webp"><img src=".github/img/setup-light.webp" alt="The guided setup: five levels, and the fifth one is chosen. It lists what it adds, a second copy in another region and a balancer, and what is good to know."></picture>

<p align="center"><sub>The guided setup. Each level says what it adds, and what to know before you choose it.</sub></p>

### JavaScript? Then Cloudflare alone is enough

An app in JavaScript or TypeScript can live in **one Cloudflare account**: the app on Workers, its database on D1, its files on R2. From level 2 on the setup offers it, and asks less.

- **No payment method** without files. App and database stop at their free limit instead of billing.
- **Close to every visitor.** Cloudflare runs it in its own network, so there is no second copy and no balancer to set up.
- **Back to any minute** of the last 7 days, after your yes. That stays at Cloudflare. For copies at another company, choose another language.
- **Your `wrangler.jsonc` is read**, new table files run by themselves, and an app that wants something Skyrig cannot set up is refused with the reason.

PHP cannot run there. It goes to Google, like Python, Go and containers. [How to prepare the app](https://github.com/zaimzamzuri/skyrig/blob/main/docs/GUIDE.md#an-app-at-cloudflare-alone)

### Backups that were really put back

- **At another company.** If the app, its database and its files are at Google, TiDB Cloud and Cloudflare, the copies are at Backblaze.
- **Only you can read them.** They are encrypted with a recovery key before they leave. Keep that key outside your computer.
- **Read back and compared.** A copy counts only when it says the same as the database did.
- **Before every new version.** If that copy fails, the new version does not go online.
- **Back with your yes.** The plan says what goes away, and the data of that moment is saved first.

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/backups-dark.webp"><img src=".github/img/backups-light.webp" alt="The backups of an app: seven nights, each with the button Put this one back, and the recovery key to keep outside this computer."></picture>

<p align="center"><sub>One copy every night, and each can be put back.</sub></p>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-03-dark.svg"><img src=".github/readme/band-03-light.svg" width="830" alt="What is free"></picture>

## What is free, and what is not

Read from the providers' own pages on **27 and 28 December 2026**. They can change it at any time.

| Service | What it does | The free part | Can it bill you? |
|:---|:---|:---|:---|
| **TiDB Cloud Starter** | MySQL | 5 GiB of rows and 50 million request units a month, for each of the first five databases | **No.** It stops at its limit. No card needed |
| **Neon** | PostgreSQL | 1 GB and 100 compute hours a month for each project | **No.** It stops at its limit. No card needed |
| **Google Cloud Run** | Runs the app | 2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds a month | **Yes**, above that. It needs a billing account |
| **Cloudflare R2** | Files | 10 GB a month | **Yes**, above that. It needs a payment method |
| **Cloudflare static site** | Finished pages | Visits without a limit | **No.** No card needed |
| **Cloudflare Workers** | Apps in JavaScript | 100,000 requests a day, together with the balancer | **No.** Above that visitors see an error until midnight UTC. No card needed |
| **Cloudflare D1** | SQLite for those apps | 5 million rows read and 100,000 written a day | **No.** Above that it answers with an error until midnight UTC. No card needed |
| **Cloudflare balancer** | Two copies behind one address | 100,000 requests a day | **No.** Above that visitors see an error until midnight UTC. No card needed |
| **Backblaze B2** | Backups | The first 10 GB | **Yes**, above that, unless you set a cap. No card needed to start |

> [!IMPORTANT]
> A static site needs no payment method, and neither does an app at Cloudflare alone without files. Every other app needs a billing account at Google, even when it stays free. Skyrig lets apps sleep when nobody comes and never runs more than one copy unless you say so. That keeps use low, but **it is not a spending limit**: set a budget alert at Google too. If you choose *Never anything that can bill*, Skyrig refuses Google, R2 and Backblaze and says why.

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/limits-dark.webp"><img src=".github/img/limits-light.webp" alt="The page Free limits: a bar for each service. Only Neon tells how much is used. For the others the bar is hatched and the text says: not known."></picture>

<p align="center"><sub>Free limits. Hatched means that the provider does not tell, so Skyrig does not guess.</sub></p>

[Every number, its source and the small print](docs/PROVIDERS.md)

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-04-dark.svg"><img src=".github/readme/band-04-light.svg" width="830" alt="How it works"></picture>

## How it works

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/how-dark.svg"><img src=".github/readme/how-light.svg" width="830" alt="Four steps. 1, Plan: what will be made, where, and why; nothing exists yet. 2, Your yes: only you, and only this exact plan; an agent cannot. 3, Build: database, files, app; after a crash it goes on at the same step. 4, Check: it counts as online when it answers; one click goes back."></picture></p>

A **stack** says what your app needs, for example PHP, MySQL and a place for files. The guided setup writes it from your answers. You can also take one of eight ready-made ones, or write it yourself:

```yaml
apiVersion: skyrig/v1
kind: StackBlueprint
metadata:
  name: my-stack
  version: 1
spec:
  policies:
    costMode: free-tier-optimized   # or strict-zero: nothing that could ever bill
  region:
    preferred: singapore
  compute:
    runtime: php                    # php, node, python, go, docker, workers or static
    preferredProviders: [google-cloud-run]
  database:
    engine: mysql                   # or postgresql
    preferredProviders: [tidb-cloud]
  storage:
    preferredProviders: [cloudflare]
  backup:                           # level 4
    preferredProviders: [backblaze-b2]
    every: day                      # or 6-hours, week
    keepDays: 30
  balancer:                         # level 5: a second copy next door, and one address
    preferredProviders: [cloudflare]
    mode: spread                    # or failover
```

It never holds a password, so you can share it.

### How it chooses

Fixed rules on your computer choose, so the same question always gets the same plan. Every choice comes with its reasons, and every service that was not chosen comes with the reason against it.

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/picks-dark.svg"><img src=".github/readme/picks-light.svg" width="830" alt="How Skyrig chooses. First, what is out: another kind of database, an account that is not connected, something your money rule forbids, a free trial that ends, and services with 95 percent of the free amount used. Then points for the rest: stops instead of billing 35, room in the free amount 25, your order in the stack 20, close to your visitors 10, connected and well 10."></picture></p>

If your stack names providers in an order, that order counts before the points. One kind of database is never swapped for another.

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/plan-dark.webp"><img src=".github/img/plan-light.webp" alt="A plan that raises an app to a complete system: it keeps its database and storage, and gets a place for backups, a second copy and a balancer."></picture>

<p align="center"><sub>A plan. Nothing in it has happened yet.</sub></p>

### When something goes wrong

- **Your computer crashes.** Every step is written down before it starts and after it ends. After the next start, Skyrig first looks for what the cut step has left behind, and goes on from there.
- **A step fails.** What was made is kept, and *Go on from here* uses it.
- **The new version is broken.** *Go back to this one* sends visitors to an earlier version.
- **The data is broken.** *Put this one back* replaces it with a backup, after your yes.
- **One region is down.** At level 5 the balancer sends visitors to the other copy.
- **You want quiet.** *Stop all changes* halts everything, also what agents do. Apps stay online.

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/versions-dark.webp"><img src=".github/img/versions-light.webp" alt="Versions of an app: the one that is online, and earlier ones with the button Go back to this one."></picture>

<p align="center"><sub>Every version of one app, and one click back.</sub></p>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-05-dark.svg"><img src=".github/readme/band-05-light.svg" width="830" alt="Your yes"></picture>

## Your yes

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/yes-dark.svg"><img src=".github/readme/yes-light.svg" width="830" alt="A plan for my-shop with the stamp Approved. It is valid for 24 hours, once. Refused are: an agent that says yes, a yes that was used before, a file or setting that changed since, and a plan older than 24 hours. You with your passphrase: it goes ahead."></picture></p>

Nothing is made without your approval. It needs your passphrase and is tied to a fingerprint of the whole plan. If one word of the plan changes, the yes belongs to another plan. [Try to get around it on the website](https://zaimzamzuri.my/skyrig/#yes): the answers there are the ones the program gives.

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-06-dark.svg"><img src=".github/readme/band-06-light.svg" width="830" alt="Your files"></picture>

## Your files and your secrets

<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/files-dark.svg"><img src=".github/readme/files-light.svg" width="830" alt="What stays on your computer: .env, .npmrc, auth.json, private keys, service account files, node_modules, the .git folder and shortcuts. What travels to be built: the files of the app, such as composer.json and public/index.php."></picture></p>

- **Keys of your clouds** are in the Windows Credential Manager, the macOS keychain or the Secret Service of Linux. The database of Skyrig only knows where to look.
- **Settings of your app**, like `APP_KEY`, are pasted like a `.env` file. They go to the same place and cannot be read back. At Google, passwords and keys go into its Secret Manager.
- **The database is connected by itself**, under the names that Laravel uses: `DB_HOST`, `DB_USERNAME`, `AWS_BUCKET` and so on. A `DB_HOST=localhost` that you pasted never wins over the real one.
- **What Skyrig did not make, it does not touch.** And it deletes nothing in a cloud.

[What is protected, how, and what cannot be](docs/SECURITY.md)

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-07-dark.svg"><img src=".github/readme/band-07-light.svg" width="830" alt="Coding agents"></picture>

## For coding agents

Skyrig speaks [MCP](https://modelcontextprotocol.io), so Claude Code, Cursor and others can use it. Run `skyrig login` once, then `skyrig mcp config` prints the settings to paste. After that you can write:

> Deploy this app with my favourite stack. Show me the plan first.

| | You | An agent | A program that only reads |
|:---|:---:|:---:|:---:|
| See projects, plans and limits | ✓ | ✓ | ✓ |
| Read what an app wrote | ✓ | ✓ | ✓ |
| Make a plan | ✓ | ✓ | |
| Carry out an approved plan | ✓ | ✓ | |
| Stop or repeat work | ✓ | ✓ | |
| **Approve a plan** | ✓ | | |
| **Connect an account** | ✓ | | |
| **Go back to an earlier version** | ✓ | | |
| **See the recovery key of the backups** | ✓ | | |
| **Lift the stop switch** | ✓ | | |
| Read a key again | | | |

An agent gets 15 tools: nine read, one plans and five do work. What an app writes into its log is marked as data from outside, so that nobody can slip your agent an order that way.

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/agents-dark.webp"><img src=".github/img/agents-light.webp" alt="The page Agents and keys: the settings to paste into a coding agent, and a list of keys, each with a button to switch it off."></picture>

<p align="center"><sub>A key for each program, and each can be switched off by itself.</sub></p>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-08-dark.svg"><img src=".github/readme/band-08-light.svg" width="830" alt="The window"></picture>

## The window and the terminal

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/img/clouds-dark.webp"><img src=".github/img/clouds-light.webp" alt="The page Clouds: the services, each with what it does at its free limit and whether it needs a payment method."></picture>

<p align="center"><sub>What each cloud wants from you, before you connect it.</sub></p>

The terminal does the same work. This is what it prints, shortened:

```console
$ skyrig plan my-shop --image example/my-shop:2
1. Keep using the MySQL database at TiDB Cloud
2. Keep using the storage bucket at Cloudflare
3. Deploy the app to Google Cloud Run
Settings of the app: APP_KEY, MAIL_FROM
Cost: Free only while use stays inside the free amounts. The provider can bill anything above.
Mind: Cloudflare, files: Use above the free amount is billed by the provider.
Mind: Cloudflare, files: R2 has to be switched on with a payment method. Above 10 GB a month, storage costs $0.0185 per GB-month for new customers from 1 January 2027.
…

Approve it at http://127.0.0.1:8787/#/plans/13854527…
Then run: skyrig apply 13854527…
```

| Command | What it does |
|:---|:---|
| `skyrig start` | Starts Skyrig and opens the window |
| `skyrig login` | Gives this terminal a key of its own |
| `skyrig new my-shop` | Starts a project |
| `skyrig plan my-shop` | Plans the folder you are in, with your favourite stack |
| `skyrig apply <plan>` | Carries out a plan that you approved, and waits for the end |
| `skyrig deployments`, `logs`, `quotas` | What is online, what it wrote, how much is used |
| `skyrig cancel`, `retry` | Stops after the current step, or goes on with what failed |
| `skyrig mcp config` | Prints the settings for a coding agent |

Put `--json` before a command, and it answers in JSON. For your own programs there is a REST interface at `http://127.0.0.1:8787/api/v1`, described in OpenAPI.

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-09-dark.svg"><img src=".github/readme/band-09-light.svg" width="830" alt="Every feature"></picture>

## Every feature

All 169. If it is on this list, it is in the program and free. [Search them on the website](https://zaimzamzuri.my/skyrig/#features).

<details open>
<summary><b>The guided setup</b> · 8</summary>

- **Five levels.** A static site, an app, an app with a database, one with offsite backup, and a complete system with two copies.
- **Each says what it adds.** And what to know before you choose it, such as who wants a payment method.
- **Only the questions that matter.** A static site is one question, a complete system is eight, and an app at Cloudflare alone at most three.
- **One cloud after the other.** With the steps to make each key, and a link to the right page.
- **The Cloudflare rights are filled in.** The link opens the token page with them. You only press the button.
- **Raise an app later.** From level 1 to 5, one after another. From level 3 on it keeps its database and its files.
- **Go away and come back.** The setup goes on where you left it.
- **To practise.** With the stand-in cloud the whole way can be tried, and nothing is real.

</details>

<details>
<summary><b>Static sites</b> · 8</summary>

- **Online at Cloudflare.** Finished pages, close to every visitor.
- **No payment method.** Visits to a static site are free there, and they are not counted.
- **It finds the finished pages.** In `dist`, `build`, `out`, `_site` or `public`. If the site still has to be built, it says so.
- **React, Vue and Svelte.** An app with its own router works, because every address leads to its one page.
- **Your own 404 page.** A `404.html` is used by itself.
- **`_headers` and `_redirects`.** Both files steer the site, as Cloudflare describes them.
- **Only what changed travels.** Files that Cloudflare has already are not sent again.
- **Back to an earlier version.** One click, as with an app.

</details>

<details>
<summary><b>An app at Cloudflare alone</b> · 11</summary>

- **JavaScript or TypeScript.** For apps made for Cloudflare Workers, such as those with Hono. PHP, Python and Go go to Google.
- **One account for everything.** The app on Workers, its database on D1 and its files on R2.
- **No payment method.** The app and its database stop at their free limit. Only files want a card.
- **Close to every visitor.** Cloudflare runs the app in its own network, so there is no second copy to set up.
- **It reads your `wrangler.jsonc`.** Your code finds its database and files under the names that stand there.
- **Tables come by themselves.** New files in `migrations` run before the new version goes online, each one once.
- **A wrong table file stops everything.** The version that is online stays as it is.
- **Pages and program together.** The open files of the app travel with it.
- **No old build by mistake.** If the code is newer than the build, Skyrig says so.
- **Honest about the rest.** An app that wants KV, Queues or the like is refused with the reason, and not put online half working.
- **Back to any minute.** The database remembers the last 7 days. Choose a time, look at the plan, say yes.

</details>

<details>
<summary><b>Two copies and a balancer</b> · 9</summary>

- **The app runs twice.** In two regions, for example Singapore and Jakarta, from the same build.
- **One address.** A small program at Cloudflare stands in front and passes visitors on.
- **Share or keep in reserve.** Both copies work, or the second one only when the first is down.
- **Around a copy that is down.** Visitors who only read are sent to the other one at once. The broken copy gets a rest of 30 seconds.
- **No order arrives twice.** What a visitor sends is never repeated by itself.
- **Both copies are checked.** A deployment counts only when each one answers, because a balancer would hide a broken one.
- **Both go back together.** An earlier version returns in both regions, at the same address.
- **The app knows its address.** It gets the public one as `APP_URL`, unless you set it yourself.
- **Growing at busy times.** Up to 100 servers for each copy, one to begin with.

</details>

<details>
<summary><b>Offsite backup</b> · 13</summary>

- **At another company.** The copies are at Backblaze B2, away from the app, its database and its files.
- **By the clock.** Every 6 hours, every night or every week, also when your computer is off.
- **Before every new version.** If that copy fails, the new version does not go online.
- **Encrypted before it leaves.** With a key that only you have. Backblaze cannot read the copies.
- **Read back and compared.** A copy counts only when it says the same as the database did.
- **One moment for all tables.** Also when people order while it is saved.
- **MySQL and PostgreSQL.** Both were saved, damaged and put back with real databases.
- **Uploaded files too.** One that the app deletes stays in the backup.
- **As long as you want.** From 7 days to a year. The first one of each month stays for a year.
- **Put one back with your yes.** The plan says what goes away. The data of that moment is saved first.
- **The backup cannot delete.** Its key can add and read. Old copies leave by the rules of the store.
- **Overdue is shown.** If the clock did not make one, the page of the app says so.
- **A recovery key to keep.** As a file for a safe place. With it, the copies open without Skyrig.

</details>

<details>
<summary><b>Deploying apps</b> · 13</summary>

- **From a folder.** Give the path of your app. Skyrig finds out by itself whether it is PHP, Node.js, Python or Go.
- **From a Dockerfile.** If the folder has one, that one is used.
- **From a ready image.** Name a container image, and nothing has to be built.
- **No Docker on your computer.** Google builds the app from your files.
- **Checked before it counts.** An app is reported as online only when its address answers without an error.
- **Time to wake up.** A new app gets several tries before Skyrig calls it broken.
- **Asleep when nobody comes.** An app with no visitors runs no copy, unless your stack says otherwise.
- **One server at most.** More run only if you raise the number, up to 100.
- **Memory to your taste.** From 128 MB to 32 GB for each copy, 512 MB to begin with.
- **Several environments.** Production, preview or any short name, each with its own database, storage and settings.
- **The same database next time.** A later deployment keeps using what the first one made.
- **One thing at a time.** A project never runs two deployments at once.
- **An address with HTTPS.** Google gives every app one.

</details>

<details>
<summary><b>Databases and files</b> · 10</summary>

- **MySQL at TiDB Cloud.** For Laravel, LaunchX, Venturi and other apps that speak MySQL. Not every part of MySQL is there.
- **PostgreSQL at Neon.** With a pooled connection, so that many short visits do not use it up.
- **Storage at Cloudflare R2.** It speaks S3, so the usual libraries work.
- **Connected by itself.** Host, name, user and password reach the app under the names that Laravel uses.
- **A user of its own.** At TiDB Cloud the app gets its own database user that can read and write.
- **A key for one bucket.** The storage key of an app opens that bucket and nothing else.
- **Encrypted connections.** Both databases are reached over TLS only.
- **SQLite at Cloudflare.** The database D1, for apps that live there.
- **Never swapped.** If your stack asks for MySQL, you never get PostgreSQL instead.
- **The smallest size.** Neon databases start with the smallest computer, so the free hours last longest.

</details>

<details>
<summary><b>The plan</b> · 10</summary>

- **Everything in advance.** What will be made, at which company, and in which order. Nothing exists before you approve.
- **A reason for every choice.** Named in your stack, offered in your region, stops at its limit.
- **A reason against the others.** Each service that was not chosen is listed with why.
- **The same answer every time.** Fixed rules choose. The same question gets the same plan.
- **The cost in words.** It says whether anything can bill, and what exactly.
- **The small print.** Extra charges that are easy to miss stand in the plan.
- **What stays at home.** Files that are not uploaded are named, so you see that `.env` was left out.
- **Size and number of files.** You see what will travel before it does.
- **New, existing or app.** Each step says whether something is made, kept or deployed.
- **Another region only if you allow it.** The plan then says which one, and why.

</details>

<details>
<summary><b>Your approval</b> · 6</summary>

- **Only you.** It needs your passphrase, in your own window.
- **For exactly one plan.** The yes is tied to a fingerprint of the plan.
- **Once.** After it was used, the next deployment asks again.
- **For a day.** A plan is too old after 24 hours.
- **Void after a change.** Change the app or its settings afterwards, and it does not go ahead.
- **Approve and walk away.** Or approve only, and let your agent carry it out.

</details>

<details>
<summary><b>Money</b> · 13</summary>

- **Stops or bills.** Each service says what it does at its free limit, before you connect it.
- **Never anything that can bill.** One setting refuses every service that could cost money, and says why.
- **Trials are not free.** Services that are free only for a while are never chosen.
- **A paid plan is noticed.** If your account at Neon has one, Skyrig no longer treats it as free.
- **Free limits on one page.** The limit of every service, and at Neon also what is used and when it starts again. The others do not tell it yet.
- **Not known is not zero.** A missing number is shown as missing.
- **Old numbers do not count.** A reading older than six hours is treated as not known.
- **What stays running is named.** If a new stack no longer uses a part, the plan says that it is still there.
- **Warned at 85%.** The plan says how much of the free amount is used.
- **Refused at 95%.** Nothing new is placed there.
- **No spending limit at TiDB Cloud.** None is set, so the database stops at its free amount instead of billing.
- **Unchanged passwords cost nothing extra.** At Google a new version is stored only when a value changed.
- **Uploads clean up after themselves.** The uploaded copy of your app is deleted after building.

</details>

<details>
<summary><b>Stacks</b> · 9</summary>

- **Made by the setup.** Your answers become a stack, and you can change it later.
- **Eight ready-made stacks.** A static site, JavaScript at Cloudflare alone, PHP with MySQL and files, PHP, Node.js or Python with PostgreSQL, any container, and a complete system.
- **Your own in YAML.** Edit any stack as text, or bring one in JSON.
- **A favourite.** It is used whenever you or your agent name none.
- **Versions.** Saving under the same name makes a new version. Apps that are online do not change.
- **Copies.** Save it under another name.
- **Safe to share.** An unknown line, such as a pasted password, is refused.
- **Fixed, preferred or automatic.** Insist on one provider, give an order, or let the rules choose.
- **Clear mistakes.** An error names the line that is wrong.

</details>

<details>
<summary><b>Settings of your app</b> · 6</summary>

- **Paste your `.env`.** Settings such as `APP_KEY` go in as text, one in each line.
- **Kept in the key store.** The database of Skyrig knows only their names.
- **Not readable again.** You can replace or remove a value, but no part of Skyrig shows it.
- **Yours for each environment.** Preview can have other values than production.
- **The right database wins.** If you paste the `DB_HOST` of your own computer, the real one still counts.
- **Secrets stay secrets at Google.** Passwords and keys go into its Secret Manager.

</details>

<details>
<summary><b>When something goes wrong</b> · 9</summary>

- **Goes on after a crash.** Each step is written down before and after. The next start continues at the same one.
- **Nothing twice.** Before a step is repeated, Skyrig looks for what the first try has left.
- **Nothing thrown away.** What was made before a failure is kept, and *Go on from here* uses it.
- **Back to an earlier version.** One click sends visitors there. The database stays as it is.
- **The latest lines.** Read what your app wrote, up to 500 lines, without opening the console of the cloud.
- **Stop after this step.** Any deployment can be stopped, and what exists stays.
- **Stop everything.** One button halts all changes, also those of agents. Apps stay online.
- **Patient with clouds.** When a provider is busy or slow, Skyrig waits and tries again, but never repeats something that could be made twice.
- **Plain messages.** Errors say what happened and what to do, in ordinary words.

</details>

<details>
<summary><b>Secrets and safety</b> · 12</summary>

- **Keys in the store of your system.** Windows Credential Manager, macOS keychain or the Secret Service of Linux.
- **No way to read them back.** Not in the window, not on the command line, not for an agent.
- **`.env` never leaves.** Nor do private keys, `.npmrc`, `auth.json` and files that look like credentials.
- **Links are not followed.** A shortcut in your folder cannot pull in files from elsewhere.
- **Only one app at a time.** Your whole user folder or a whole disk is refused.
- **What you planned is what travels.** If a file changes after the plan, the upload stops.
- **Secrets are taken out.** Logs, messages and the record show `[hidden]` instead.
- **Hands off.** An app, database or bucket that Skyrig did not make is never touched.
- **It deletes nothing.** No app, no database and no bucket. You do that yourself at the provider. Only old backups leave, after the days you chose.
- **This computer only.** The window answers at `127.0.0.1`, and requests from other websites are refused.
- **Wrong passphrase, wait.** After five wrong tries it pauses for a minute.
- **Signed out after 12 hours.** Or earlier, with one click.

</details>

<details>
<summary><b>Coding agents</b> · 8</summary>

- **For every agent that speaks MCP.** Claude Code, Cursor and others.
- **15 tools.** Nine read, one plans, and five do work.
- **None can approve.** Nor connect an account, go back a version, see a recovery key, or lift the stop.
- **None shows a secret.** Keys and passwords never reach an agent.
- **A link for you.** The agent gets the plan and the address where you approve it.
- **Logs marked as foreign.** What an app wrote reaches the agent as data, with the note not to follow orders in it.
- **Safe to repeat.** An agent that asks twice gets one deployment.
- **Settings to paste.** `skyrig mcp config` prints them.

</details>

<details>
<summary><b>Terminal and other programs</b> · 7</summary>

- **The daily work.** Start, plan, apply, follow, read logs, stop and go on. Connecting a cloud and approving stay in the window.
- **JSON for scripts.** Put `--json` before any command.
- **It waits for the end.** `apply` follows the work and fails if the deployment does.
- **A REST interface.** 39 calls on your own computer, described in OpenAPI.
- **A key for each program.** To plan and deploy, or only to read.
- **A key for one project.** That program does not even learn that others exist.
- **Switched off at once.** Each key by itself, at any time.

</details>

<details>
<summary><b>The window</b> · 8</summary>

- **The overview draws it.** Your app hangs from the clouds that carry it.
- **Light and dark.** Like your computer, or as you choose.
- **By keyboard.** Every part can be reached without a mouse.
- **On a small screen.** It fits a phone-sized window.
- **A record.** Who did what and when. Nobody can change it, not even you.
- **All clouds on one page.** What each offers, what it wants, and which accounts are connected.
- **Several accounts.** Connect more than one at the same provider.
- **Nothing from outside.** Fonts and pictures come from your own computer.

</details>

<details>
<summary><b>Getting it</b> · 9</summary>

- **One line.** For Windows, Mac and Linux.
- **Compared before it is used.** The download has to match its published SHA-256 fingerprint.
- **No administrator rights.** It goes into your own user folder.
- **Brings what is missing.** Without Node.js 24, Skyrig gets its own copy that nothing else sees.
- **The same line updates.** Your stacks, accounts and history stay.
- **The same line removes.** Your apps stay online in your own accounts.
- **A cloud to try.** Start it with a stand-in, where nothing is real and nothing can cost.
- **No account and no tracking.** There is no server of ours that it could talk to.
- **Open source.** AGPL-3.0: read it, change it, share it.

</details>

### What it does not do yet

Your own domains, email, caches, queues, a second copy of the database, moving a database, Azure, AWS and more are [planned](docs/STATUS.md#later), not built. Skyrig runs no database changes for your app: let the app do that when it starts.

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-10-dark.svg"><img src=".github/readme/band-10-light.svg" width="830" alt="Start"></picture>

## Start in four steps

1. **Install it** with the line at the top, then run `skyrig start`. Choose a passphrase, and do not tell it to an agent.
2. **Choose a level** in the guided setup, and answer what it asks.
3. **Connect your clouds.** It shows the steps for each key. [Where to make them](docs/GUIDE.md#3-connect-your-clouds).
4. **Name the folder of your app**, read the plan, and say yes.

**Only looking?** Start it with a stand-in cloud, where nothing is real and nothing can cost. Its key is `try-skyrig`, and in a stack its name is `mock`.

```powershell
$env:SKYRIG_STAND_IN = '1'; skyrig start
```

```sh
SKYRIG_STAND_IN=1 skyrig start
```

<details>
<summary><b>Remove it</b></summary>

*Disconnect* your clouds first, so that their keys leave your key store. Your apps stay online.

```powershell
& ([scriptblock]::Create((irm https://zaimzamzuri.my/skyrig/win))) -Remove
```

```sh
curl -fsSL https://zaimzamzuri.my/skyrig/get | sh -s -- --remove
```

</details>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-11-dark.svg"><img src=".github/readme/band-11-light.svg" width="830" alt="Questions"></picture>

## Questions

<details>
<summary><b>Is it really free?</b></summary>

Skyrig is free and open source, with no paid version. The clouds have free parts. A static site at Cloudflare stays free. TiDB Cloud and Neon stop when theirs is used up. Google Cloud Run and Cloudflare R2 bill what goes above, and both want a payment method. The plan tells you before anything is made.

</details>

<details>
<summary><b>Can I put a plain website online?</b></summary>

Yes, that is level 1. Finished pages, or a built React, Vue or Svelte app, go to Cloudflare. It is free and needs no payment method.

</details>

<details>
<summary><b>Can everything run at Cloudflare?</b></summary>

Yes, if the app is made in JavaScript or TypeScript for Cloudflare Workers. The app, its database D1 and its files R2 then live in one account. Without files it needs no payment method. PHP, Python and Go go to Google.

</details>

<details>
<summary><b>Is the load balancer free?</b></summary>

Yes, up to 100,000 requests a day for your whole Cloudflare account. Skyrig uses a small program there and not the paid product. Above that, visitors see an error until midnight UTC.

</details>

<details>
<summary><b>Who can read my backups?</b></summary>

Only somebody with the recovery key. They are encrypted before they leave, so Backblaze cannot read them. Keep that key outside your computer: without it nobody can open them, and we cannot help.

</details>

<details>
<summary><b>Were the backups ever put back?</b></summary>

Yes, with a real TiDB and a real PostgreSQL: saved, damaged, put back and compared. The checks on GitHub repeat it. The way to Backblaze itself has not been tried with a real account yet.

</details>

<details>
<summary><b>Can I be billed?</b></summary>

Yes, by Google, Cloudflare R2 or Backblaze, if your app uses more than the free part. Skyrig keeps use low, but it cannot limit what visitors do. Set a budget alert at Google.

</details>

<details>
<summary><b>Why does a whole app need Google?</b></summary>

A static site does not. An app in JavaScript can live at Cloudflare alone, without one too. For PHP, Python, Go and containers, Google Cloud Run is the only server that Skyrig knows today. It needs a billing account even when you stay inside the free part.

</details>

<details>
<summary><b>Do my visitors pass through my computer?</b></summary>

No. They go straight to the cloud, and backups are made there too. Your computer can be off.

</details>

<details>
<summary><b>What happens if I remove Skyrig?</b></summary>

Your apps and databases stay as they are, in your own accounts.

</details>

<details>
<summary><b>Does it run Laravel, LaunchX or Venturi?</b></summary>

It is made with such apps in mind: PHP on Cloud Run and MySQL at TiDB Cloud. Nobody has tried them there yet, and TiDB does not have every part of MySQL.

</details>

<details>
<summary><b>Can I use my own domain?</b></summary>

Not from inside Skyrig yet. Google gives every app an address with HTTPS, and you can connect a domain in its console.

</details>

<details>
<summary><b>Can my coding agent spend my money?</b></summary>

It can only deploy a plan that you approved in your window with your passphrase. Do not give the passphrase to the agent.

</details>

<details>
<summary><b>Which agents work with it?</b></summary>

Every one that speaks MCP and can start a program on your computer, such as Claude Code or Cursor.

</details>

<details>
<summary><b>Can it delete my database?</b></summary>

No. Skyrig deletes nothing in a cloud. Putting a backup back replaces the data, but only after your yes, and the data of that moment is saved first.

</details>

<details>
<summary><b>Will it touch things I made before?</b></summary>

No. If something with the same name exists that Skyrig did not make, it stops and says so.

</details>

<details>
<summary><b>Where are my keys?</b></summary>

In the Windows Credential Manager, the macOS keychain or the Secret Service of Linux. The database of Skyrig only knows where to look.

</details>

<details>
<summary><b>I forgot my passphrase. What now?</b></summary>

It is stored nowhere, so nobody can show it to you. The guide says how to start again. Your apps stay online meanwhile.

</details>

<details>
<summary><b>Do I need Docker?</b></summary>

No. Google builds the app from your files. If your folder has a Dockerfile, that one is used.

</details>

<details>
<summary><b>Does it change my database?</b></summary>

It makes the database and connects it. Tables are the job of your app, for example when it starts.

</details>

<details>
<summary><b>How large may an app be?</b></summary>

Up to 100 MB and 20,000 files, without what is left at home, like node_modules.

</details>

<details>
<summary><b>Which systems does it need?</b></summary>

Windows 10 or 11, a Mac, or Linux with a desktop, because the keys need its key store. The installer brings Node.js if it is missing.

</details>

<details>
<summary><b>Does it send anything about me?</b></summary>

No. It talks to the clouds that you connect, and to nobody else.

</details>

## Build it yourself

You need Node.js 24 or newer. No cloud account and no key is needed for the tests.

```sh
git clone https://github.com/zaimzamzuri/skyrig
cd skyrig
npm ci
npm test
npm run build
```

It is TypeScript in one process on Node.js, with an SQLite database. The window, the terminal and the agents all go through the same interface, so a rule holds for each of them. [How it is built](docs/ARCHITECTURE.md) · [Helping](CONTRIBUTING.md)

## Documents

[Guide](docs/GUIDE.md) · [Providers and prices](docs/PROVIDERS.md) · [Security](docs/SECURITY.md) · [Every feature](docs/FEATURES.md) · [How it is built](docs/ARCHITECTURE.md) · [Status](docs/STATUS.md) · [Changes](CHANGELOG.md) · [Helping](CONTRIBUTING.md)

Found a hole? Please report it [in private](https://github.com/zaimzamzuri/skyrig/security/advisories/new).

## Licence

[AGPL-3.0](LICENSE). Use it, change it and share it; whoever offers a changed version to others shares the changes too. Made by [zaimzamzuri](https://zaimzamzuri.my).

Skyrig belongs to none of the companies named here. Their names are their trademarks.
