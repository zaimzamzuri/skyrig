# Examples

Nine small apps to put online with Skyrig, or to start your own from. Each is one folder, and most are one file. They are MIT licensed: take what you like.

| Folder | What it is | Made with | Level |
|:---|:---|:---|:---|
| [portfolio](portfolio) | The site of an artist | HTML, static | 1 |
| [colours](colours) | An API for designers, with a page to try it | Java, Spring Boot | 2 |
| [shop](shop) | A coffee shop that takes orders | PHP, MySQL | 3 |
| [booking](booking) | Appointments for a hairdresser | Ruby, Sinatra, PostgreSQL | 3 |
| [links](links) | Short links that count | Go, PostgreSQL | 3 |
| [poll](poll) | A vote that moves on every screen | Node.js, Express, SQLite | 3 |
| [invoices](invoices) | Who has paid, and who has not | .NET, ASP.NET Core, PostgreSQL | 3 |
| [habits](habits) | One square for each day | Python, FastAPI, PostgreSQL | 3 |
| [guestbook](guestbook) | Wishes for a wedding | TypeScript, Hono, at Cloudflare alone | 3 |

**To put one online:** open the guided setup, choose the level of the table and the language, and give the full path of the folder.

They have no sign-in: everybody with the address can use them. Add one before you keep something private in them.

[A check on GitHub](../.github/workflows/examples.yml) packs each app as Skyrig does, builds it with the builder that Google Cloud Run uses, with Cloudflare's own tool or, for Ruby, with the `Dockerfile` that Skyrig adds, starts it with a real database, uses it and takes its picture.
