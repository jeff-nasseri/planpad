# Getting started

How to install PlanPad, sign in for the first time and harden your instance.

## What it's for

PlanPad is a single-user, self-hosted planner, so you run it yourself rather than signing up for a service. The whole app ships as one Docker image in which the Express API also serves the built Angular web app, so a single container on one port gives you everything. This guide takes you from a fresh clone to a running, password-changed, two-factor-protected instance, and also covers running it locally for development.

## How it works

The Docker image is built in two stages: a builder compiles the API (esbuild) and the Angular app, and a slim runtime image serves both from port 3000. All state lives in a single SQLite file at `/app/data/planpad.sqlite`, which `docker-compose.yml` maps to the `planpad-data` volume so your data survives container restarts and rebuilds.

Configuration comes from a `.env` file next to `docker-compose.yml`. On the very first start, when no database exists yet, the API seeds one user from `DEFAULT_USERNAME` and `DEFAULT_PASSWORD` (both `admin` by default) and stores `DATE_OF_BIRTH` on that user. The date of birth drives the live age counter and the 100-circle lifespan grid on the [Dashboard](dashboard.md). After that first run the seed values are ignored; you manage the account from Settings.

Logging in issues a JWT signed with `JWT_SECRET`, delivered as an httpOnly cookie. Anyone who knows your `JWT_SECRET` could forge a session, which is why changing it is the first hardening step.

## Using it

1. Copy the template and edit it:
   ```bash
   cp .env.template .env
   ```
   Set `JWT_SECRET` to a long random string, and set `DATE_OF_BIRTH` (format `YYYY-MM-DD`) to your own so the dashboard counts your age, not the placeholder's.
2. Build and start the container:
   ```bash
   docker compose up -d --build
   ```
   Then open http://localhost:3000.
3. Sign in with `admin` / `admin` (or the `DEFAULT_USERNAME` / `DEFAULT_PASSWORD` you set before first start).
4. Change the password straight away. Go to Settings, open the Account section, and use the Change password card: enter the current password, the new one twice, and press Update password.
5. Enable two-factor authentication. In Settings, open the two-factor section (Google Authenticator) and press Set up 2FA. Scan the QR code in Google Authenticator, or enter the shown secret manually, then type the 6-digit code and press Enable 2FA. From then on, every login asks for a code after your password.
6. Optionally review the other environment variables (see below) and the login-activity log in the [Security](security.md) section.

### Local development

You need Node.js 22 and no Docker:

```bash
npm run install:all   # installs api, web and e2e dependencies
npm run dev           # API on :3000, Angular dev server on :4200
```

Open http://localhost:4200. The Angular dev server proxies every `/api` request to the API on port 3000, so the app behaves the same as in production. `npm run build` builds both apps and `npm run typecheck` type-checks the API.

### End-to-end tests

```bash
npm run test:e2e
```

The suite (Testcontainers plus Vitest) builds the Docker image, starts a container and exercises the full API: login, routines, weeks, checks, backlog, ideas, pages, notes, dashboard, calendar and export, import and purge. Docker must be running.

## Good to know

- `.env` variables: `PORT` (default 3000, the host port in compose), `DATABASE_PATH` (SQLite file location), `JWT_SECRET`, `JWT_EXPIRES_IN` (token lifetime, default `7d`), `DEFAULT_USERNAME` and `DEFAULT_PASSWORD` (first run only), `TOTP_ISSUER` (the label shown in Google Authenticator), `DATE_OF_BIRTH` (first-run seed for the dashboard) and `NODE_ENV`.
- If you skip setting `JWT_SECRET`, compose falls back to a built-in placeholder. Do not rely on it; anyone reading the repository knows it.
- Changing `JWT_SECRET` later invalidates all existing sessions, which is a quick way to force a re-login everywhere.
- `DEFAULT_USERNAME`, `DEFAULT_PASSWORD` and `DATE_OF_BIRTH` only matter while the database does not exist yet. Afterwards, change your username and date of birth in Settings under Profile, and your password under Account.
- The new password must be at least 4 characters; the current password is required to change it.
- The 2FA secret only becomes active once you confirm a valid code, so cancelling setup halfway leaves 2FA off. Disabling 2FA also requires a current code.
- After 3 failed login attempts within 15 minutes, the source IP is blocked for 15 minutes. You can also block or unblock IPs manually in the Security section.
- How long you stay signed in is configurable in Settings under Account (Session timeout, 10 minutes to 2 hours).
- The session cookie is httpOnly but not marked Secure. If you expose PlanPad beyond your own machine, put it behind a reverse proxy with HTTPS.
- The container restarts automatically (`unless-stopped`) and reports health via `GET /api/health`.
- Back up by copying the `planpad-data` volume, or use Export database in Settings under Data, which downloads all data as a JSON file you can import later.

Source: `Dockerfile` · `docker-compose.yml` · `.env.template` · `apps/api/src/env.ts` · `apps/api/src/routes/auth.ts` · `/api/auth/*`
