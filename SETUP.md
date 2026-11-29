# AgriPOS setup

1. Run the Windows installer for your AgriPOS release (`AgriPOS Setup <version>.exe`).
2. Open **Connect your shop** and paste your **Neon cloud database URL**. The URL is encrypted using Windows secure storage on this computer; it is never included in the installer.
3. For an existing shop, keep the existing username and password. For a new empty database, enter a shop name and an initial admin password of 12–256 characters, then sign in as admin.
4. Connect to the internet for the first download. After that, the same login, screens and role permissions work offline.

There is no PostgreSQL installation, main-computer role, second database URL, terminal authorization or offline PIN. SQLite is created automatically in the application's Windows user data folder.

## Two-branch inventory

Install the same version on one selling computer in Kuruwita and one in Parakaduwa. Use the same Neon URL on both. In **Connect your shop**, select the physical location of that till before its first download. Existing installations and existing stock default to Kuruwita. Use **Inventory > Stock by branch** to compare both locations and filter low stock. To send goods, choose **Transfer stock** on a batch at the sending till. Synchronize both tills before selling the transferred goods at the receiving branch. While offline, each till can sell its own stock. The other branch?s quantities reflect its last upload.

## Changing computers

Use **Cloud sync > Sync now** before leaving one computer. Wait for synchronization to finish, then open the other computer online and synchronize before working. Installations share the same Neon shop and accounts, but each keeps its own SQLite copy. Enter the URL once on each installation because Windows encryption is tied to that Windows account.

Use only one active selling computer per branch. Independent branch sales synchronize when connectivity returns. If synchronization reports a conflict, retain both copies. Do not erase either local database; reconcile the two copies before resuming cloud uploads.

## Offline work

All business operations run against SQLite, including products, stock, sales, credit, repayments, returns, reports and staff permissions. Authentication uses the same password hashes and roles. Changes to another computer's password or role become available here on the next successful synchronization. Cloud sync retries every 30 seconds; unsynchronized data survives closing and restarting the application.

Product images and the shop logo are stored in SQLite and synchronized to Neon. Images from older versions that exist only on disk should be uploaded again to include them in cloud sync.

## Upgrading from 0.6

Synchronize any receipts in the old offline PIN mode using 0.6 before upgrading. Keep a copy of the original application data folder. The old offline receipt files are retained; they are not imported as full shop data. If your previous main database was local PostgreSQL, migrate that shop to Neon before pointing this version at it. Existing Neon shop data and accounts are preserved.

## Build

Use Node 24 and run npm.cmd ci --ignore-scripts, then node node_modules/electron/install.js. better-sqlite3 includes its Windows native binary. Run npm.cmd run package:win to build the installer. See DEPLOYMENT.md for release checks.

## Publish a Windows update

Set the desktop and root package versions to the new version, update the lockfile, and run `npm run package:win`. In the YasinthaLkshan/POS GitHub repository, open Releases and create a release from the corresponding commit. Give it a tag such as `v0.8.2`, enter the changes, and attach `apps/desktop/release/AgriPOS Setup 0.8.2.exe`. Publish it as the latest stable release. Use the matching version in the tag and installer name.

For the first installation, give each shop the current Windows installer. For subsequent releases, an administrator can open Updates, download the installer and run it after closing the till. Downloads require an internet connection and are verified against the SHA-256 digest published by GitHub.
