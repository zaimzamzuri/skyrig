# Status

**Version 0.4.1.** Written on 28 December 2026.

| Part | State |
|:---|:---|
| Plan, approval, going on after a crash, going back, stop switch | Tested, also when it is closed in the middle or an answer gets lost |
| Window | Every page walked through in a browser, in light and dark, on a wide and a narrow screen, contrast measured |
| Command line, MCP server, REST interface | Tested together against a running Skyrig |
| Guided setup | Walked through from level 1 to 5 with stand-in clouds, to an app that is online and a backup that is put back |
| The backup program | **Tried with real databases**: TiDB 8.5 and PostgreSQL 17, saved, damaged, put back and compared, also while something was being written. [The checks on GitHub](../.github/workflows/backup.yml) repeat it when it changes |
| Frameworks | The official starters of Laravel, Symfony, Slim, Next.js, Nuxt, SvelteKit, NestJS, Django, Rails, Spring Boot and ASP.NET Core were packed by Skyrig, **built with the builder that Google Cloud Run uses**, started and opened. Rails was built with its own `Dockerfile`. Laravel had a real MySQL; Symfony, Django and Rails a real PostgreSQL. [The checks on GitHub](../.github/workflows/frameworks.yml) repeat it when that part changes |
| The nine examples | Built the same way, used like a visitor would, with real databases, and photographed. [The checks on GitHub](../.github/workflows/examples.yml) repeat it when they change |
| An app at Cloudflare alone | A TypeScript app was built by Wrangler, read by Skyrig, and **run in Cloudflare's own runtime** with its database, files and pages. [The checks on GitHub](../.github/workflows/worker.yml) repeat it when it changes. It has not run in a real account yet |
| Going back in time (D1) | Tested against a copy of the interface. Never tried with a real account |
| The balancer | Its program is tested with copies that are down, slow or redirect. It has not run at Cloudflare yet |
| Key store | Tried for real on Windows |
| Installer | Tried on Windows. The checks on GitHub try it on Windows, Mac and Linux |
| TiDB Cloud, Neon, Turso, Cloudflare, Google Cloud, Backblaze B2 | Written from the official documents, tested against copies of their interfaces. **Never tried with a real account** |
| Running a real app, like Laravel, on MySQL at TiDB Cloud | **Not tried.** It was tried with MySQL itself. TiDB speaks MySQL, but not every part of it |
| Offsite backups of SQLite | **Not there yet**, so levels 4 and 5 want MySQL or PostgreSQL |

## Later

In no fixed order: domains, more parts of Cloudflare such as KV and Queues, Upstash, email (Resend, Brevo), Azure Container Apps, AWS Lambda, Supabase, offsite backups of SQLite, previews for each branch, moving a database, a second copy of the database that stays up to date, deleting from inside Skyrig, a program with its own window.
