# Security

## What is protected, and how

| | |
|:---|:---|
| **Keys of your clouds** | In the Windows Credential Manager, the macOS keychain or the Secret Service of Linux. The database holds a reference only. No part of the interface gives a key back |
| **Settings and passwords of your apps** | The same place. At Google, passwords and keys go into Secret Manager |
| **Your approval** | Needs your passphrase. It counts for one plan, once, for 24 hours. A changed plan or changed settings make it worthless |
| **Backups** | Encrypted before they leave, with a key that is made on your computer. The program that makes them can add and read copies. It cannot delete one: the most it can do is hide it, and Backblaze keeps a hidden copy for 7 more days. The app never gets the keys of its backup |
| **Agents and programs** | Each has its own key that you can switch off. The key can plan and deploy or only read, for everything or for one project. None can approve, connect an account, go back to an earlier version, see a recovery key or lift the stop. An agent can plan to put a backup back, and only you can approve it |
| **The window** | Answers on this computer only (`127.0.0.1`). Requests from other websites are refused |
| **Your folder** | `.env`, private keys and files like `.npmrc` are left out, and links are not followed. If the folder changes after the plan, the deployment stops |
| **Logs and messages** | Known secrets are taken out. What a provider or an app writes is treated as data |
| **What exists already** | Skyrig does not touch an app, database or bucket that it did not make, and it deletes nothing. Only old backups leave, after the days you chose |

## What it cannot protect

- **A program that runs under your user** can do what you can do, also ask the key store. Do not let an agent watch you type the passphrase.
- **A key that you paste into a chat** is no longer a secret. Paste it only into the window.
- **Backups without their key.** If your computer is lost and you did not keep the recovery key elsewhere, nobody can open them.
- **An account that somebody else controls.** Whoever has the main key of your Backblaze account can delete the copies. Protect that account with a second factor.
- **Costs.** Skyrig checks before it makes something. It is no spending limit, because a cloud can bill for visitors at any time. Set a budget alert there.
- **Your app itself.** It is open to the internet as soon as it is online.

## Report a hole

Please [in private](https://github.com/zaimzamzuri/skyrig/security/advisories/new), not in a public issue.
