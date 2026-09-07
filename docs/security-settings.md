# Security and Settings

Two housekeeping pages: Security watches who tries to log in and lets you block IPs, while Settings holds your account, profile, two-factor setup, sidebar layout and data tools.

## What it's for

PlanPad is a single-user app you host yourself, so it keeps its own audit trail instead of relying on a hosting provider. The Security page shows every login attempt against your instance and gives you a blacklist for unwelcome addresses. Settings gathers everything about the account itself: credentials, a second login factor, how long a session lasts, how the sidebar is organised, and full export, import and purge of the database.

## How it works

Every login attempt, successful or not, is written to a login log with the time, the username tried, the IP address, and the browser, operating system and device type parsed from the user agent. A coarse region label distinguishes local and private-network addresses from everything else; there is no geo-IP lookup.

Failed attempts feed brute-force protection. After 3 failures from one IP within a rolling 15-minute window (counted since that IP's last successful login), the IP is auto-blocked for 15 minutes and further logins from it are refused with an "IP blocked" entry in the log. A successful login clears an auto-block. You can also block an IP manually; manual blocks have no expiry and stay until you unblock them.

The account is a single user row holding the username, password hash, profile picture, date of birth, session timeout and, when enabled, a TOTP secret for two-factor login. The session timeout (10 minutes to 2 hours) decides how long a login token lives before you must sign in again.

A database export is one JSON file containing 100% of the data: every planning table, the login log, the IP block list and the user account row. An import replaces all planning data, the login log and the IP blocks with the file's contents, but deliberately never touches the account, so restoring a backup can never change your password or lock you out.

Sidebar customisation (custom categories and which items live in them) is saved server-side as an account preference, so it follows you across browsers and devices; the browser only keeps a local copy for a fast first paint.

## Using it

Open **Security** from the sidebar. The **Login Log** tab lists all attempts, newest first, 50 per page, with a pager underneath and a **Clear log** button that erases the whole history after confirmation (active blocks are kept). The **Login Attempts** tab narrows to failures and shows the current blacklist, each entry labelled "Manual block" or "Auto block (failed attempts)" with its expiry time, or "manual / permanent", and an **Unblock** button. The **IP Management** tab has a form to block an address by hand with an optional reason, plus a table of every IP that has ever attempted a login, with attempt and failure counts, last seen time, browser and OS, and a per-row Block or Unblock button.

Open **Settings** and pick a section from its left sidebar:

1. **Account**. Change your password by entering the current one, the new one and a confirmation, then update. Below it, choose a session timeout from 10 minutes up to 2 hours and save.
2. **Profile**. Upload or remove a profile picture, and edit your username and date of birth. The date of birth drives the dashboard age counter and lifespan grid (see [Dashboard](dashboard.md)).
3. **Two-Factor**. Press **Set up 2FA** to get a QR code and a secret for Google Authenticator or any TOTP app, then type the 6-digit code to enable it. From then on, login asks for a code after your password. To turn it off, enter a current code and press **Disable 2FA**; the secret is deleted.
4. **Feature Category**. Create named categories, rename them inline, reorder them with the arrow buttons, or delete them. Then assign each sidebar item to a category, or back to "Top level", from the dropdown beside it. Changes apply to the sidebar immediately; **Reset** returns everything to the default flat list.
5. **Data**. **Export database** downloads `planpad-export.json`. **Import database** picks a previous export, warns that it overwrites existing planning data, and after confirmation replaces everything and reports how many records were imported; refresh the page to see them.
6. **About**. The app name, version and description.
7. **Danger Zone**. **Purge all data** permanently deletes all planning data after confirmation, keeping your account.

## Good to know

- The export file contains your password hash and, if two-factor is enabled, your TOTP secret. Treat it like a password: keep it private and do not commit it to a public repository.
- Import validates the file: it must be a PlanPad export, and goal rows are checked for sane dates, estimations and percentages. A bad file is rejected and the import runs as a single transaction, so a failure leaves your data untouched.
- Import also replaces the login log, the IP block list and saved preferences (including the sidebar layout) with the file's contents.
- Purge keeps your account and the login history, but it does clear stored preferences, so the sidebar layout returns to the default.
- The first login uses the default credentials `admin` / `admin`; the Account section reminds you of this. Change the password before exposing the instance to a network.
- A new password must be at least 4 characters, and changing it requires the current one.
- Blocking your own IP can lock you out of PlanPad; the block form warns you before you do it.
- An expired auto-block disappears from the blacklist by itself, and logging in successfully from that IP removes it early. Manual blocks never expire.
- The failures view shows up to the 500 most recent failed attempts; the full log remains browsable page by page.
- Region is intentionally coarse: "Local", "Local network" or "Unknown". Browser detection covers the common browsers plus tools such as curl and scripts.
- Profile pictures are stored in the database as image data with a cap of roughly 2 MB.
- The session timeout is clamped to between 10 minutes and 2 hours, and a fresh instance defaults to 2 hours.
- New features added to PlanPad appear at the top level of the sidebar until you file them into a category.

Source: `apps/web/src/app/features/security` · `apps/web/src/app/features/settings` · `apps/web/src/app/core/nav-config.service.ts` · `/api/security` · `/api/settings` · `/api/profile` · `/api/prefs` · `/api/auth`
