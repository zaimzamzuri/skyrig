# Every feature

This list is the source for the README and the website. What was tested, and how, stands in [STATUS.md](STATUS.md).

## The guided setup

- **Five levels.** A static site, an app, an app with a database, one with offsite backup, and a complete system with two copies.
- **Each says what it adds.** And what to know before you choose it, such as who wants a payment method.
- **Only the questions that matter.** A static site is one question, a complete system is eight, and an app at Cloudflare alone at most three.
- **One cloud after the other.** With the steps to make each key, and a link to the right page.
- **The Cloudflare rights are filled in.** The link opens the token page with them. You only press the button.
- **By the name you know.** Choose Laravel, Next.js, React, Django, Rails, Spring Boot or another of 35, and the setup fits the database to it.
- **Names on every level.** Before you choose, you see what each level is for: its frameworks, its databases and its extras.
- **Every database in view.** With its provider and its free amount. One that does not fit your choice says why.
- **What your folder needs.** Each framework says it before you deploy, such as a key to set or a file to keep.
- **Raise an app later.** From level 1 to 5, one after another. From level 3 on it keeps its database and its files.
- **Go away and come back.** The setup goes on where you left it.
- **To practise.** With the stand-in cloud the whole way can be tried, and nothing is real.

## Frameworks

- **Seven languages at Google.** PHP, Node.js, Python, Ruby, Java, .NET and Go, or any container.
- **It recognises the framework.** From the files in your folder, and the plan names what it found.
- **PHP frameworks.** Laravel, Symfony and Slim answer from their `public` folder, with a real web server in front.
- **Node.js frameworks.** Next.js, Nuxt, SvelteKit, NestJS and Express, each started its own way.
- **Django and Rails.** Their tables are brought up to date each time the app starts.
- **Spring Boot and ASP.NET Core.** They find their database under the name they look for.
- **Nothing written into your folder.** What the cloud needs to know is added to the upload only.
- **Your own way wins.** An app with a `Procfile` or a `Dockerfile` starts as it says there.
- **Missing things are named.** A setting like `APP_KEY`, or a package that the start needs, stands in the plan.
- **Eleven official starters tried.** Built with the builder that Google uses, or a `Dockerfile` for Rails, then started and opened, again when that part of Skyrig changes.

## Examples

- **Nine small apps.** A shop, a booking page, short links, a poll, an invoice book, a habit tracker, an API, a guestbook and a portfolio.
- **One for each language.** PHP, Ruby, Go, Node.js, .NET, Python, Java, TypeScript and plain HTML.
- **Yours to take.** They are MIT licensed, and most are one file.

## Static sites

- **Online at Cloudflare.** Finished pages, close to every visitor.
- **No payment method.** Visits to a static site are free there, and they are not counted.
- **Ten site makers by name.** React, Vue, Svelte, Astro, Next.js, Gatsby, Hugo, Jekyll, Eleventy and Docusaurus, each with how to build it.
- **It finds the finished pages.** In `dist`, `build`, `out`, `_site` or `public`. If the site still has to be built, it says so.
- **React, Vue and Svelte.** An app with its own router works, because every address leads to its one page.
- **Your own 404 page.** A `404.html` is used by itself.
- **`_headers` and `_redirects`.** Both files steer the site, as Cloudflare describes them.
- **Only what changed travels.** Files that Cloudflare has already are not sent again.
- **Back to an earlier version.** One click, as with an app.

## An app at Cloudflare alone

- **JavaScript or TypeScript.** For apps made for Cloudflare Workers, such as those with Hono. Other languages go to Google.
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

## Two copies and a balancer

- **The app runs twice.** In two regions, for example Singapore and Jakarta, from the same build.
- **One address.** A small program at Cloudflare stands in front and passes visitors on.
- **Share or keep in reserve.** Both copies work, or the second one only when the first is down.
- **Around a copy that is down.** Visitors who only read are sent to the other one at once. The broken copy gets a rest of 30 seconds.
- **No order arrives twice.** What a visitor sends is never repeated by itself.
- **Both copies are checked.** A deployment counts only when each one answers, because a balancer would hide a broken one.
- **Both go back together.** An earlier version returns in both regions, at the same address.
- **The app knows its address.** It gets the public one as `APP_URL`, unless you set it yourself.
- **Growing at busy times.** Up to 100 servers for each copy, one to begin with.

## Offsite backup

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

## Deploying apps

- **From a folder.** Give the path of your app. Skyrig finds out by itself what it is made with.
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

## Databases and files

- **MySQL at TiDB Cloud.** For Laravel, LaunchX, Venturi and other apps that speak MySQL. Not every part of MySQL is there.
- **PostgreSQL at Neon.** With a pooled connection, so that many short visits do not use it up.
- **SQLite at Turso.** For Node.js, Python, Go and containers at Google. It stops at its free amount and needs no payment method.
- **Storage at Cloudflare R2.** It speaks S3, so the usual libraries work.
- **Connected by itself.** Host, name, user and password reach the app under the names that Laravel uses.
- **A user of its own.** At TiDB Cloud the app gets its own database user that can read and write.
- **A key for one bucket.** The storage key of an app opens that bucket and nothing else.
- **Encrypted connections.** The databases are reached over TLS only.
- **SQLite at Cloudflare.** The database D1, for apps that live there.
- **The names your framework knows.** Rails, Symfony, Spring Boot and ASP.NET Core get the connection in the form they read.
- **Never swapped.** If your stack asks for MySQL, you never get PostgreSQL instead.
- **The smallest size.** Neon databases start with the smallest computer, so the free hours last longest.

## The plan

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

## Your approval

- **Only you.** It needs your passphrase, in your own window.
- **For exactly one plan.** The yes is tied to a fingerprint of the plan.
- **Once.** After it was used, the next deployment asks again.
- **For a day.** A plan is too old after 24 hours.
- **Void after a change.** Change the app or its settings afterwards, and it does not go ahead.
- **Approve and walk away.** Or approve only, and let your agent carry it out.

## Money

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

## Stacks

- **Made by the setup.** Your answers become a stack, and you can change it later.
- **Twelve ready-made stacks.** From a static site to a complete system, for each language and for SQLite.
- **Your own in YAML.** Edit any stack as text, or bring one in JSON.
- **A favourite.** It is used whenever you or your agent name none.
- **Versions.** Saving under the same name makes a new version. Apps that are online do not change.
- **Copies.** Save it under another name.
- **Safe to share.** An unknown line, such as a pasted password, is refused.
- **Fixed, preferred or automatic.** Insist on one provider, give an order, or let the rules choose.
- **Clear mistakes.** An error names the line that is wrong.

## Settings of your app

- **Paste your `.env`.** Settings such as `APP_KEY` go in as text, one in each line.
- **Kept in the key store.** The database of Skyrig knows only their names.
- **Not readable again.** You can replace or remove a value, but no part of Skyrig shows it.
- **Yours for each environment.** Preview can have other values than production.
- **The right database wins.** If you paste the `DB_HOST` of your own computer, the real one still counts.
- **Secrets stay secrets at Google.** Passwords and keys go into its Secret Manager.

## When something goes wrong

- **Goes on after a crash.** Each step is written down before and after. The next start continues at the same one.
- **Nothing twice.** Before a step is repeated, Skyrig looks for what the first try has left.
- **Nothing thrown away.** What was made before a failure is kept, and *Go on from here* uses it.
- **Back to an earlier version.** One click sends visitors there. The database stays as it is.
- **The latest lines.** Read what your app wrote, up to 500 lines, without opening the console of the cloud.
- **Stop after this step.** Any deployment can be stopped, and what exists stays.
- **Stop everything.** One button halts all changes, also those of agents. Apps stay online.
- **Patient with clouds.** When a provider is busy or slow, Skyrig waits and tries again, but never repeats something that could be made twice.
- **Plain messages.** Errors say what happened and what to do, in ordinary words.

## Secrets and safety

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

## AI agents

- **For every agent that speaks MCP.** Claude Code, Cursor and others.
- **23 tools.** Fourteen read, two plan, and seven do work.
- **The whole job.** An agent can choose a level, make the stack, plan, deploy, read the logs and find out what failed.
- **Two ways to connect.** The agent starts Skyrig's program itself, or uses the address `http://127.0.0.1:8787/mcp` with a key.
- **It can prepare a restore.** From a backup or to an earlier time. You say yes to that plan too.
- **None can approve.** Nor connect an account, go back a version, see a recovery key, or lift the stop.
- **None shows a secret.** Keys and passwords never reach an agent.
- **A link for you.** The agent gets the plan and the address where you approve it.
- **Logs marked as foreign.** What an app wrote reaches the agent as data, with the note not to follow orders in it.
- **Safe to repeat.** An agent that asks twice gets one deployment.
- **Settings to paste.** `skyrig mcp config` prints them.

## Terminal and other programs

- **The daily work.** Start, plan, apply, follow, read logs, stop and go on. Connecting a cloud and approving stay in the window.
- **JSON for scripts.** Put `--json` before any command.
- **It waits for the end.** `apply` follows the work and fails if the deployment does.
- **A REST interface.** 39 calls on your own computer, described in OpenAPI.
- **A key for each program.** To plan and deploy, or only to read.
- **A key for one project.** That program does not even learn that others exist.
- **Switched off at once.** Each key by itself, at any time.

## The window

- **The overview draws it.** Your app hangs from the clouds that carry it.
- **Light and dark.** Like your computer, or as you choose.
- **By keyboard.** Every part can be reached without a mouse.
- **On a small screen.** It fits a phone-sized window.
- **A record.** Who did what and when. Nobody can change it, not even you.
- **All clouds on one page.** What each offers, what it wants, and which accounts are connected.
- **Several accounts.** Connect more than one at the same provider.
- **Nothing from outside.** Fonts and pictures come from your own computer.

## Getting it

- **One line.** For Windows, Mac and Linux.
- **Compared before it is used.** The download has to match its published SHA-256 fingerprint.
- **No administrator rights.** It goes into your own user folder.
- **Brings what is missing.** Without Node.js 24, Skyrig gets its own copy that nothing else sees.
- **The same line updates.** Your stacks, accounts and history stay.
- **The same line removes.** Your apps stay online in your own accounts.
- **A cloud to try.** Start it with a stand-in, where nothing is real and nothing can cost.
- **No account and no tracking.** There is no server of ours that it could talk to.
- **Open source.** AGPL-3.0: read it, change it, share it.
