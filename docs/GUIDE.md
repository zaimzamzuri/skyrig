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

## 2. Choose a level

Open *Guided setup*. It leads you all the way: level, questions, clouds, your app, the plan, online. You can close the window in between.

| Level | You get | Accounts |
|:---|:---|:---|
| **1. A static site** | Finished pages, close to every visitor | Cloudflare |
| **2. An app** | A server that sleeps when nobody comes | Google |
| **3. An app with a database** | MySQL, PostgreSQL or SQLite, and a place for files if you want | Google, TiDB Cloud, Neon or Turso, Cloudflare for files |
| **4. With offsite backup** | Encrypted copies at another company, by the clock | the same and Backblaze |
| **5. A complete system** | Two copies in two regions behind one address, and the backup | the same and Cloudflare |

Start small. To raise an app, open the setup again, choose the next level and give the same name. From level 3 on it keeps its database and files. Its address changes at level 2, because it moves from Cloudflare to Google, and at level 5, because the balancer stands in front.

## 3. Connect your clouds

The setup asks for one after the other and shows the steps for each key. The page *Clouds* has them all. Paste keys only into this window, never into a chat with an agent.

| Cloud | The key |
|:---|:---|
| **TiDB Cloud** | An [API key](https://docs.pingcap.com/api/tidb-cloud-api-overview/). Enter both halves with a colon between them: `public:private` |
| **Neon** | A personal or organization [API key](https://neon.com/docs/manage/api-keys) |
| **Turso** | A [key](https://docs.turso.tech/api-reference/authentication) for one organization. The window shows the line that makes it, with only the rights that Skyrig needs |
| **Cloudflare** | A [token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) that may edit *Workers Scripts*, for a static site or the balancer. For files switch R2 on first, and let the token also edit *Workers R2 Storage* and *Account API Tokens*. The link in the window fills the rights in |
| **Backblaze** | An [application key](https://secure.backblaze.com/app_keys.htm) for all buckets, with read and write. Enter both halves with a colon between them: `keyID:applicationKey` |
| **Google Cloud** | A project of its own for Skyrig, with billing switched on and a budget alert. In it a service account, and its [key file](https://docs.cloud.google.com/iam/docs/keys-create-delete). Paste the whole file |

The Google service account has to switch on services, build the app, keep its image and secrets, and run it. In a project that holds nothing else, the role *Owner* is the simple way. That is a lot of power, so really use a project of its own.

## 4. Deploy

Open *Deploy*, give a name and the full path of the folder, and choose *Show the plan*. Nothing exists yet. Read it, then *Approve and deploy*.

Skyrig finds out by itself what a folder holds. With a `Dockerfile` in it, that one is used. No app of your own yet? Take one of the [examples](../examples).

### What your app gets

| Setting | From |
|:---|:---|
| `APP_ENV` | the environment of the plan, for example `production` |
| `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` | the database |
| `MYSQL_ATTR_SSL_CA` | TiDB Cloud. It accepts only encrypted connections, so your app has to use this file |
| `DB_SSLMODE`, `DATABASE_URL` | Neon |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Turso |
| `DATABASE_URL` | every database, for Ruby and Symfony |
| `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` | the database, for Java |
| `ConnectionStrings__DefaultConnection` | the database, for .NET |
| `APP_URL` | the address of the balancer, only at level 5 |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`, `AWS_BUCKET`, `AWS_ENDPOINT`, `AWS_USE_PATH_STYLE_ENDPOINT` | Cloudflare R2 |

The names with `DB_` and `AWS_` are the ones that Laravel uses. Everything else your app needs, like `APP_KEY`, goes under *Settings of the app*, one in each line. What Skyrig makes wins over a pasted value of the same name.

### Good to know

- The app has to listen on the port in `PORT`. The buildpacks of Google do that for you.
- Files that the app writes to its own disk are gone after a restart. Use the storage.
- Laravel, Symfony with Doctrine, Django and Rails bring their tables up to date each time they start. In other apps, let the app do it when it starts, as the examples do.
- The first visit after a quiet time takes longer, because the app was asleep.

### Frameworks

| Framework | What your folder needs |
|:---|:---|
| React, Vue, Svelte, Astro, Docusaurus | built first with `npm run build`, for level 1 |
| Next.js as finished pages | `output: 'export'` in its settings, then built, for level 1 |
| Hugo, Jekyll, Eleventy, Gatsby | built first with their own command, for level 1 |
| Laravel | `composer.lock`, and the setting `APP_KEY` |
| Symfony | `composer.lock`, and the setting `APP_SECRET` |
| Next.js, Nuxt, NestJS, Express | nothing special. Other Node.js apps start with `npm start` |
| SvelteKit | `@sveltejs/adapter-node` in its settings |
| Django | `gunicorn` in `requirements.txt`, your host in `ALLOWED_HOSTS`, and the database read from `DATABASE_URL` |
| FastAPI, Flask | a `main.py` or `app.py` with an `app` in it |
| Rails | the setting `SECRET_KEY_BASE`. The `Dockerfile` that Rails makes works as it is |
| Sinatra and other Rack apps | `config.ru` |
| Spring Boot | Maven or Gradle, and the driver of the database |
| ASP.NET Core | .NET 8 or 10, and the driver of the database |
| SQLite at Turso | `@libsql/client` for Node.js, `libsql` for Python, `go-libsql` or `libsql-client-go` for Go |

Do you use **MongoDB, Redis or another database**? Skyrig does not make those yet. Make one at its own provider, and paste its address into the settings of the app, for example as `MONGODB_URI` or `REDIS_URL`. An app at Google has no fixed address of its own, so a provider that only lets listed addresses in has to allow all of them. Use a long password there.

So that Google starts the app the right way, Skyrig puts up to four small files into the upload, such as `Procfile` and `skyrig-start.sh`. Your folder stays as it is. If your app has a `Procfile` or a `Dockerfile` of its own, Skyrig adds nothing. A Ruby app gets a small `Dockerfile` instead, because the Ruby builder of Google cannot read the lock file of a new app. For Symfony the names in your `.env` go along, but not what they hold.

### An app at Cloudflare alone

For apps in JavaScript or TypeScript that are made for Cloudflare Workers. Choose level 2 or higher, and then *Hono* or *Any app for Cloudflare Workers*.

1. The folder needs a `wrangler.jsonc`. Skyrig reads from it where the program starts, the open files, and the names of the database and the storage. The IDs in it do not matter: Skyrig makes its own.

   ```jsonc
   {
     "name": "my-app",
     "main": "src/index.ts",
     "compatibility_date": "2026-12-01",
     "assets": { "directory": "./public" },
     "d1_databases": [{ "binding": "DB", "database_name": "my-app", "database_id": "00000000-0000-0000-0000-000000000000" }],
     "r2_buckets": [{ "binding": "FILES", "bucket_name": "my-app" }]
   }
   ```

2. If the app uses TypeScript or packages, build it first. This publishes nothing:

   ```sh
   npx wrangler deploy --dry-run --outdir worker-build
   ```

   With the Vite plugin of Cloudflare, `npm run build` is enough. One JavaScript file without packages needs no build.

3. Tables go into `migrations`, as files like `0001_people.sql`. Skyrig runs those that the database has not seen, before the new version goes online.
4. To read the lines of the app in Skyrig, add the right *Workers Observability, Read* to your Cloudflare key.

Skyrig sets up D1 and R2. An app that asks for KV, Queues, Durable Objects or work by the clock is refused with the reason.

## 5. Backups

At level 4 and 5 the page of the app has a part called *Backups*.

**First, save the recovery key.** Choose *Show the recovery key* and *Save it as a file*, and put that file somewhere else: in a password manager or on another device. If this computer is lost, it is the only way to open the copies.

**To put one back**, choose *Put this one back*. You get a plan that says which data goes away, and nothing happens before you approve it. The data of that moment is saved first, so you can also come back. Visitors can see errors while it runs.

What is saved: the whole database each time, and the files that are new. A file that the app deletes stays in the backup.

### Go back in time at Cloudflare

An app at Cloudflare alone has no copy at another company. Its database can go back to any minute of the last 7 days: open the app, choose a day and time under *Going back in time*, and approve the plan. What was written later goes away, and for 7 days you can come back to it the same way. This does not help if the Cloudflare account itself is lost.

### Open a backup without Skyrig

You need [rclone](https://rclone.org), the recovery key and a key of your Backblaze account that may read. The file you saved names the bucket.

```sh
export RCLONE_CONFIG_OFF_TYPE=b2 RCLONE_CONFIG_OFF_ACCOUNT=<keyID> RCLONE_CONFIG_OFF_KEY=<applicationKey>
export RCLONE_CONFIG_SAFE_TYPE=crypt RCLONE_CONFIG_SAFE_REMOTE=off:<bucket>
export RCLONE_CONFIG_SAFE_FILENAME_ENCRYPTION=off RCLONE_CONFIG_SAFE_DIRECTORY_NAME_ENCRYPTION=false
export RCLONE_CONFIG_SAFE_PASSWORD="$(rclone obscure '<recovery key>')"

rclone lsf -R safe:db/                               # what there is
rclone copy safe:db/daily/<name>.sql.gz .            # one copy of the database
rclone copy safe:files/ ./files                      # the uploaded files
```

The copy is plain SQL, packed with gzip. `mysql` or `psql` can read it.

## 6. Two copies

At level 5 the app runs in two regions, and a balancer at Cloudflare stands in front. Three things have to be right in the app:

- **Sessions** belong in the database or in cookies. The next click can reach the other copy.
- **Uploaded files** belong in the storage. The disk of a copy is its own.
- **The public address** arrives in the header `X-Forwarded-Host`. In Laravel, trust it in `bootstrap/app.php` with `$middleware->trustProxies(at: '*')`. Otherwise its links lead past the balancer.

The database stays one. If it is down, both copies wait for it, and that is what the backup is for.

## 7. From the terminal

```sh
skyrig login                 # once; gives this terminal a key of its own
skyrig new my-shop           # start a project
skyrig plan my-shop          # the folder you are in, with your favourite stack
skyrig apply <plan>          # after you approved it in the window
skyrig deployments           # what is online
skyrig logs <deployment>
```

`skyrig --help` lists the rest. `--json` before a command gives JSON.

## 8. With an AI agent

Every agent that speaks MCP can run Skyrig: Claude Code, Cursor and others. Skyrig has to be running. There are two ways to connect.

**The agent starts a program.** Paste what the second line prints into the MCP settings of your agent:

```sh
skyrig login
skyrig mcp config
```

**The agent uses an address.** Make a key under *Agents and keys*. For Claude Code the window shows the whole line:

```sh
claude mcp add --transport http skyrig http://127.0.0.1:8787/mcp --header "Authorization: Bearer <key>"
```

The address answers on this computer only.

Then say what you want: *"Put this Laravel app online, and keep it free."* The agent looks at the choices, makes a stack, and gives you a link to the plan. You approve it there. After that it deploys, follows the work, and can read the logs if something fails. It cannot approve, connect accounts or see a key.

## When something goes wrong

**Work stopped part way.** What was made is kept. Open it under *Work* and choose *Go on from here*.

**The new version is broken.** *Versions, backups and logs* → *Go back to this one*. The database stays as it is now.

**The data is broken.** *Versions, backups and logs* → *Put this one back*. See [Backups](#5-backups).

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
