# Status

**Version 0.1.0.** Written on 27 December 2026.

| Part | State |
|:---|:---|
| Plan, approval, going on after a crash, going back, stop switch | Tested, also when it is closed in the middle or an answer gets lost |
| Window | Every page walked through in a browser, in light and dark, on a wide and a narrow screen, contrast measured |
| Command line, MCP server, REST interface | Tested together against a running Skyrig |
| Key store | Tried for real on Windows |
| Installer | Tried on Windows. The checks on GitHub try it on Windows, Mac and Linux |
| TiDB Cloud, Neon, Cloudflare R2, Google Cloud Run | Written from the official documents, tested against copies of their interfaces. **Never tried with a real account** |
| Running a real app, like Laravel, on MySQL at TiDB Cloud | **Not tried.** TiDB speaks MySQL, but not every part of it |

## Later

In no fixed order: static sites and Workers at Cloudflare, domains, Upstash, email (Resend, Brevo), Azure Container Apps, AWS Lambda, Turso, Supabase, Backblaze B2, previews for each branch, backups and moving a database, deleting from inside Skyrig, a program with its own window.
