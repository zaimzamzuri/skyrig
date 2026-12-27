# Changes

## 0.4.2 (28 December 2026)

Find the name of what you use before you choose anything. With everything from 0.4.1, which was never published.

- Languages by the names people know: JavaScript and TypeScript, C#, and any other language in a container
- Every level shows its names at once: HTML, React, Vue or Astro, then Laravel, Next.js, Django or Rails, then MySQL, PostgreSQL and SQLite
- A static site is chosen by name too: React, Vue, Svelte, Astro, Next.js, Gatsby, Hugo, Jekyll, Eleventy and Docusaurus. Each says how it is built and where its pages are
- Every database is always shown, with its provider and its free amount. One that cannot be used says why. Before, SQLite was hidden without a word
- What your folder needs is shown as soon as you choose a framework

## 0.4.0 (28 December 2026)

Bring what you know, and let your agent run it. With everything from 0.2.0 and 0.3.0, which were never published.

- Apps in Ruby, Java and .NET at Google, beside PHP, Node.js, Python and Go
- Choose by framework: Laravel, Symfony, Slim, Next.js, Nuxt, SvelteKit, NestJS, Express, Django, FastAPI, Flask, Rails, Sinatra, Spring Boot, ASP.NET Core and more. Skyrig recognises them in the folder and tells Google how they start
- Django, Rails, Laravel and Symfony bring their tables up to date when they start
- SQLite at Turso, for Node.js, Python, Go and containers at Google
- AI agents get 23 tools instead of 15, and an address to connect to
- Nine example apps, and twelve ready-made stacks
- Fixed: the files of an app carried the date 1970, so Java did not find some of them, and browsers could keep an old picture after a new version
- Fixed: a PHP app with a `public` folder was served from the folder above it

Eleven official starters and the examples were built with the builder that Google uses, or a `Dockerfile` for Ruby, started and opened, with real databases where they need one. No cloud was tried with a real account yet.

## 0.3.0 (28 December 2026)

A whole app at Cloudflare alone, and everything from 0.2.0, which was never published.

- Apps in JavaScript or TypeScript can live at Cloudflare alone: the app on Workers, its database on D1, its files on R2. One account, and without files no payment method
- The guided setup has it as a choice from level 2 on, and asks fewer questions then
- Skyrig reads the `wrangler.jsonc` of the app, runs its new table files, and gives it the database, files and settings by the names that its code uses
- The D1 database can be put back to any minute of the last 7 days, with a plan that you approve
- Fixed: the page of an app without a backup did not open

An app that was built by Cloudflare's own tool was read by Skyrig and run in Cloudflare's own runtime. No cloud was tried with a real account yet.

## 0.2.0 (28 December 2026)

From a static site to a complete system.

- A guided setup with five levels: a static site, an app, an app with a database, offsite backup, and a complete system. An app can be raised from one to the next
- Static sites at Cloudflare, free and without a payment method
- Encrypted backups at Backblaze B2 by the clock and before each new version, read back and compared. Put one back with a plan that you approve
- Two copies of the app in two regions, behind a balancer that goes around a copy that is down
- The plan says what stays running when a stack no longer uses it, and when the address changes
- A key that may not look at a kind of resource no longer makes Skyrig call it missing
- A new app gets more time to answer before it counts as broken

The backup program was tried with a real TiDB and a real PostgreSQL. The connections to the clouds were not tried with real accounts yet.

## 0.1.0 (28 December 2026)

The first version.

- Apps in PHP, Node.js, Python, Go or a container on Google Cloud Run, with MySQL at TiDB Cloud or PostgreSQL at Neon, and files at Cloudflare R2
- A plan with reasons and costs before anything is made, and an approval that only you can give
- A window, a command line, an MCP server for coding agents and a REST interface
- Setup in six questions, ready-made stacks and a favourite
- Settings of the app, versions and logs, going back, free limits, a stop switch and a record
- One-line install for Windows, Mac and Linux

The connections to the clouds were not tried with real accounts yet.
