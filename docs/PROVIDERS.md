# Providers and prices

Read on 27 December 2026 from the pages below. Prices and free amounts change, so look there before you rely on them.

| | TiDB Cloud Starter | Neon | Google Cloud Run | Cloudflare R2 |
|:---|:---|:---|:---|:---|
| Used for | MySQL | PostgreSQL | the app | files |
| Free | 5 GiB rows, 5 GiB columns, 50 million request units a month; first five databases | 1 GB per project (20 GB in total), 100 compute hours, 5 GB traffic | 2 million requests, 180,000 vCPU-seconds, 360,000 GiB-seconds a month | 10 GB a month |
| At the limit | refuses new connections | pauses | **bills** | **bills** |
| Payment method | no | no | **billing account** | **yes** |
| Does Skyrig see the use? | no, the provider has no interface for it | yes | no | storage only |
| Source | [plans](https://docs.pingcap.com/tidbcloud/select-cluster-tier/) | [pricing](https://neon.com/pricing) | [pricing](https://cloud.google.com/run/pricing) | [pricing](https://developers.cloudflare.com/r2/pricing/) |

## The small print

- **Google counts the free compute at the prices of its cheapest regions.** Singapore is dearer, so there it lasts for less.
- **Google bills some things apart**: app images over 0.5 GB, more than 6 active secret versions, and traffic to the internet. Skyrig keeps a password's version when it did not change. It does not delete old app images yet.
- **Cloudflare R2** costs $0.0185 per GB-month above the free part for new customers from 1 January 2027.
- **On a paid plan** at TiDB Cloud or Neon the same use can be billed. When the provider says that an account has one, Skyrig treats it as a service that can bill.

## Regions

Singapore, America (east and west) and Europe work for the app and both databases. A stack may allow another region if the wished one is missing, and the plan then says so.

## Adding a provider

One package under `packages/providers/` that follows [`provider-sdk`](../packages/provider-sdk/src/index.ts), with a test against a copy of the interface. The core does not change. Never write an address or a field from memory: name the official page.
