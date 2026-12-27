# Status

**Version 0.3.0.** Written on 28 December 2026.

| Part | State |
|:---|:---|
| Plan, approval, going on after a crash, going back, stop switch | Tested, also when it is closed in the middle or an answer gets lost |
| Window | Every page walked through in a browser, in light and dark, on a wide and a narrow screen, contrast measured |
| Command line, MCP server, REST interface | Tested together against a running Skyrig |
| Guided setup | Walked through from level 1 to 5 with stand-in clouds, to an app that is online and a backup that is put back |
| The backup program | **Tried with real databases**: TiDB 8.5 and PostgreSQL 17, saved, damaged, put back and compared, also while something was being written. [The checks on GitHub](../.github/workflows/backup.yml) repeat it when it changes |
| An app at Cloudflare alone | A TypeScript app was built by Wrangler, read by Skyrig, and **run in Cloudflare's own runtime** with its database, files and pages. [The checks on GitHub](../.github/workflows/worker.yml) repeat it when it changes. It has not run in a real account yet |
| Going back in time (D1) | Tested against a copy of the interface. Never tried with a real account |
| The balancer | Its program is tested with copies that are down, slow or redirect. It has not run at Cloudflare yet |
| Key store | Tried for real on Windows |
| Installer | Tried on Windows. The checks on GitHub try it on Windows, Mac and Linux |
| TiDB Cloud, Neon, Cloudflare, Google Cloud, Backblaze B2 | Written from the official documents, tested against copies of their interfaces. **Never tried with a real account** |
| Running a real app, like Laravel, on MySQL at TiDB Cloud | **Not tried.** TiDB speaks MySQL, but not every part of it |

## Later

In no fixed order: domains, more parts of Cloudflare such as KV and Queues, Upstash, email (Resend, Brevo), Azure Container Apps, AWS Lambda, Turso, Supabase, previews for each branch, moving a database, a second copy of the database that stays up to date, deleting from inside Skyrig, a program with its own window.
