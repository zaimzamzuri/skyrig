# Guide

## 1. Start

Install it with the line from the [README](../README.md), then:

```sh
skyrig start
```

Your browser opens `http://127.0.0.1:8787`. Choose a passphrase with at least 10 characters. You approve plans with it, so do not give it to a coding agent. It is stored nowhere: if you lose it, see [below](#i-forgot-my-passphrase).

Skyrig works while this command runs. Stop it with Ctrl+C. Apps that are online stay online.

**Only looking around?** Start it with a stand-in cloud, where nothing is real:

```powershell
$env:SKYRIG_STAND_IN = '1'; skyrig start
```

```sh
SKYRIG_STAND_IN=1 skyrig start
```

The key of the stand-in is `try-skyrig`. In a stack, its name is `mock`.

## 2. Answer six questions

*Set up Skyrig* asks what you build with, which database, whether the app keeps files, where your visitors are and how careful you are with money. The answers become your favourite stack.

## 3. Connect your clouds

Open *Clouds*. Your favourite stack says which ones it needs. Paste keys only into this window, never into a chat with an agent.

| Cloud | The key |
|:---|:---|
| **TiDB Cloud** | An [API key](https://docs.pingcap.com/api/tidb-cloud-api-overview/). Enter both halves with a colon between them: `public:private` |
| **Neon** | A personal or organization [API key](https://neon.com/docs/manage/api-keys) |
| **Cloudflare** | Switch R2 on first. Then make a [token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) that may edit *Workers R2 Storage* and *Account API Tokens* |
| **Google Cloud** | A project of its own for Skyrig, with billing switched on and a budget alert. In it a service account, and its [key file](https://docs.cloud.google.com/iam/docs/keys-create-delete). Paste the whole file |

The Google service account has to switch on services, build the app, keep its image and secrets, and run it. In a project that holds nothing else, the role *Owner* is the simple way. That is a lot of power, so really use a project of its own.

## 4. Deploy

Open *Deploy*, give a name and the full path of the folder, and choose *Show the plan*. Nothing exists yet. Read it, then *Approve and deploy*.

Skyrig finds out by itself whether a folder holds PHP, Node.js, Python or Go. With a `Dockerfile` in it, that one is used.

### What your app gets

| Setting | From |
|:---|:---|
| `APP_ENV` | the environment of the plan, for example `production` |
| `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` | the database |
| `MYSQL_ATTR_SSL_CA` | TiDB Cloud. It accepts only encrypted connections, so your app has to use this file |
| `DB_SSLMODE`, `DATABASE_URL` | Neon |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`, `AWS_BUCKET`, `AWS_ENDPOINT`, `AWS_USE_PATH_STYLE_ENDPOINT` | Cloudflare R2 |

These are the names that Laravel uses. Everything else your app needs, like `APP_KEY`, goes under *Settings of the app*, one in each line. What Skyrig makes wins over a pasted value of the same name.

### Good to know

- The app has to listen on the port in `PORT`. The buildpacks of Google do that for you.
- Files that the app writes to its own disk are gone after a restart. Use the storage.
- Skyrig does not change your database. Let the app bring its tables up to date when it starts.
- The first visit after a quiet time takes longer, because the app was asleep.

## 5. From the terminal

```sh
skyrig login                 # once; gives this terminal a key of its own
skyrig new my-shop           # start a project
skyrig plan my-shop          # the folder you are in, with your favourite stack
skyrig apply <plan>          # after you approved it in the window
skyrig deployments           # what is online
skyrig logs <deployment>
```

`skyrig --help` lists the rest. `--json` before a command gives JSON.

## 6. With a coding agent

```sh
skyrig login
skyrig mcp config
```

Paste what it prints into the MCP settings of your agent. Skyrig has to be running. The agent can plan and deploy, and gives you a link to the plan. You approve it there.

## When something goes wrong

**Work stopped part way.** What was made is kept. Open it under *Work* and choose *Go on from here*.

**The new version is broken.** *Versions and logs* → *Go back to this one*. The database stays as it is now.

**Something is wrong and you want quiet.** *Stop all changes*, at the bottom of the menu. Nobody can change anything until you allow it again.

**You want to delete an app or a database.** Skyrig does not delete anything in a cloud. Do that in the console of the provider.

### I forgot my passphrase

It cannot be shown again. Stop Skyrig and rename its data folder: `%LOCALAPPDATA%\Skyrig` on Windows, `~/Library/Application Support/Skyrig` on a Mac, `~/.local/share/skyrig` on Linux. After the next start you choose a new passphrase and connect your clouds again. Your apps stay online, but Skyrig no longer knows them.

### Remove Skyrig

```powershell
& ([scriptblock]::Create((irm https://zaimzamzuri.my/skyrig/win))) -Remove
```

```sh
curl -fsSL https://zaimzamzuri.my/skyrig/get | sh -s -- --remove
```

*Disconnect* your clouds before that, so that their keys leave your key store.
