# Providers and prices

Read on 27 and 28 December 2026 from the pages below. Prices and free amounts change, so look there before you rely on them.

| | TiDB Cloud Starter | Neon | Google Cloud Run | Cloudflare R2 |
|:---|:---|:---|:---|:---|
| Used for | MySQL | PostgreSQL | the app | files |
| Free | 5 GiB rows, 5 GiB columns, 50 million request units a month; first five databases | 1 GB per project (20 GB in total), 100 compute hours, 5 GB traffic | 2 million requests, 180,000 vCPU-seconds, 360,000 GiB-seconds a month | 10 GB a month |
| At the limit | refuses new connections | pauses | **bills** | **bills** |
| Payment method | no | no | **billing account** | **yes** |
| Does Skyrig see the use? | no, the provider has no interface for it | yes | not yet | not yet |
| Source | [plans](https://docs.pingcap.com/tidbcloud/select-cluster-tier/) | [pricing](https://neon.com/pricing) | [pricing](https://cloud.google.com/run/pricing) | [pricing](https://developers.cloudflare.com/r2/pricing/) |

For a static site, the balancer and the backups:

| | Cloudflare static site | Cloudflare balancer | Backblaze B2 | Google Cloud Scheduler and jobs |
|:---|:---|:---|:---|:---|
| Used for | finished pages | two copies behind one address | backups | making the backups by the clock |
| Free | visits without a limit; 20,000 files of 25 MB each | 100,000 requests a day for the whole account | the first 10 GB | 3 clocks for each billing account; 240,000 vCPU-seconds and 450,000 GiB-seconds of jobs a month |
| At the limit | does not apply | **visitors see an error** until midnight UTC | **bills** $6.95 per TB for 30 days, or stops at the cap you set | **bills**; a clock costs $0.10 a month |
| Payment method | no | no | not to start | **billing account** |
| Source | [static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | [limits](https://developers.cloudflare.com/workers/platform/limits/) | [pricing](https://www.backblaze.com/cloud-storage/pricing) | [scheduler](https://cloud.google.com/scheduler/pricing), [jobs](https://cloud.google.com/run/pricing) |

For SQLite outside Cloudflare:

| | Turso |
|:---|:---|
| Used for | SQLite for apps in Node.js, Python, Go or a container at Google |
| Free | 100 databases, 5 GB, 500 million rows read and 10 million written a month |
| At the limit | the database answers with an error. It bills only if you switch overages on |
| Payment method | no |
| Going back | one day, in the console of Turso |
| Regions | Tokyo, Mumbai, Ireland, Virginia, Ohio, Oregon. A free account has one of them for all its databases |
| Source | [pricing](https://turso.tech/pricing), [usage](https://docs.turso.tech/help/usage-and-billing) |

For an app at Cloudflare alone:

| | Cloudflare Workers | Cloudflare D1 |
|:---|:---|:---|
| Used for | Apps in JavaScript | Their database, which is SQLite |
| Free | 100,000 requests a day for the whole account, 10 ms of computing for each | 5 million rows read and 100,000 rows written a day, 500 MB in one database, 5 GB in all, 10 databases |
| Above it | Visitors see an error until midnight UTC | The database answers with an error until midnight UTC |
| Payment method | No | No |
| Going back | To an earlier version | To any minute of the last 7 days |
| Source | [limits](https://developers.cloudflare.com/workers/platform/limits/) | [pricing](https://developers.cloudflare.com/d1/platform/pricing/), [limits](https://developers.cloudflare.com/d1/platform/limits/) |

## The small print

- **Two copies are two apps for Google.** Both use the same free amount.
- **Every request counts at the balancer**, also pictures and styles that the app sends itself.
- **Set caps at Backblaze**, under *Caps & Alerts*, as soon as you add a payment method there.
- **Google counts the free compute at the prices of its cheapest regions.** Singapore is dearer, so there it lasts for less.
- **Google bills some things apart**: app images over 0.5 GB, more than 6 active secret versions, and traffic to the internet. Skyrig keeps a password's version when it did not change. It does not delete old app images yet.
- **Cloudflare R2** costs $0.0185 per GB-month above the free part for new customers from 1 January 2027.
- **On a paid plan** at TiDB Cloud or Neon the same use can be billed. When the provider says that an account has one, Skyrig treats it as a service that can bill.

## What Google builds

PHP 8.2 to 8.5, Node.js 22, 24 and 26, Python 3.13 to 3.15, Ruby 3.2 to 4.0, Java 17, 21 and 25, .NET 8 and 10, and Go. Anything else goes in with a `Dockerfile`. Source: [builders](https://docs.cloud.google.com/docs/buildpacks/builders).

## Regions

Singapore, America (east and west) and Europe work for the app and both databases. The app alone can also be in Tokyo. The second copy goes next door: Singapore and Jakarta, Tokyo and Osaka, both sides of America and Iowa, Belgium and the Netherlands. `secondRegion` in a stack names another one. A stack may allow another region if the wished one is missing, and the plan then says so.

## Adding a provider

One package under `packages/providers/` that follows [`provider-sdk`](../packages/provider-sdk/src/index.ts), with a test against a copy of the interface. The core does not change. Never write an address or a field from memory: name the official page.
