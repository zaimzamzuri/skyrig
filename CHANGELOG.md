# Changes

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
