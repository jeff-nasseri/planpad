# Architecture

A technical overview of how PlanPad is put together, for people who want to read or change the code.

## What it's for

PlanPad is a deliberately small full-stack app: one Express API, one Angular web app, one SQLite file, one user. This page explains the moving parts and the conventions the codebase repeats everywhere, so you can find your way around and add a feature without reverse-engineering the patterns first. It is a contributor's map, not user documentation; the feature pages such as [Routines](routines.md) cover behaviour.

## How it works

The repository is a plain monorepo with three parts:

- `apps/api` is the backend: Express 4 with better-sqlite3 for storage and zod for input validation. `npm run build` bundles it with esbuild into a single `dist/server.js` (CommonJS, Node 22 target), keeping only `better-sqlite3` external because it ships a native binary. In development `tsx watch` runs the TypeScript directly.
- `apps/web` is the frontend: Angular 20 with standalone components, signals, and Angular Material. Every feature page is lazy-loaded with `loadComponent` from `app.routes.ts`, behind an `authGuard` and inside a shared `Shell` layout with the sidebar.
- `libs/shared` holds the contract: framework-agnostic TypeScript types plus a few helpers, imported by both apps through the `@planpad/shared` path alias defined in `tsconfig.base.json`. There is no build step; each app compiles the shared source directly.

A request travels like this. The browser sends the JWT either as a `token` cookie or an `Authorization: Bearer` header; the `requireAuth` middleware, applied per router, verifies it and puts the user id on the request, or fails with 401. Each router validates the body with a zod schema, runs prepared better-sqlite3 statements, and maps the snake_case rows to the camelCase shared types through the functions in `db/mappers.ts`. Errors are not handled per route: handlers throw `HttpError` (or let zod throw), and a single error handler at the bottom of `app.ts` turns an `HttpError` into its status and JSON body, a `ZodError` into a 400 with the flattened field errors, and anything else into a plain 500.

The database schema lives in one `SCHEMA` string of `CREATE TABLE IF NOT EXISTS` statements, executed on every start. Schema changes are additive: `ensureColumns()` inspects each table with `PRAGMA table_info` and issues `ALTER TABLE ADD COLUMN` (plus any backfill) only when a column is missing, so an old database upgrades in place and a new one is complete from the first run. The ordered `DATA_TABLES` list in `migrate.ts` is the single source of truth for what counts as user data; export, import, and purge all iterate over it. `EXPORT_TABLES` adds the login log, IP blocks, and the user account for a full snapshot, while `IMPORT_TABLES` deliberately excludes the account so restoring a backup can never change your password.

In production the API also serves the compiled Angular app: `serveStatic` mounts `express.static` on `WEB_DIR` and answers every non-`/api` path with `index.html` so client-side routes deep-link correctly, while unknown `/api` paths get a JSON 404 instead of the SPA. The Dockerfile builds both apps in a `node:22` builder stage and copies the API bundle, its `node_modules`, and the Angular browser build into a slim runtime image listening on port 3000, with the database at `/app/data/planpad.sqlite`.

Theming is CSS variables all the way down. `styles.scss` defines the `--pp-*` palette twice, once for the dark Candlelit theme on `html` and once for the warm-paper light theme on `html[data-theme='light']`, then maps Material 3 system tokens (`--mat-sys-*`) onto those variables so Material components follow the palette automatically. The theme service switches themes by setting the `data-theme` attribute on the document element; components only ever reference `--pp-*` tokens.

## Using it

Adding a feature nearly always means touching the same six places, in this order:

1. Define the entity and its input type in `libs/shared/src/index.ts` so both apps share one contract.
2. Add the table to `SCHEMA` in `apps/api/src/db/migrate.ts` and append its name to `DATA_TABLES`, which enrols it in export, import, and purge automatically.
3. Add a row mapper in `apps/api/src/db/mappers.ts` translating the snake_case columns to the shared type.
4. Create `apps/api/src/routes/<feature>.ts`: a `Router` that applies `requireAuth`, parses bodies with zod schemas, wraps handlers in `asyncHandler`, and throws `badRequest` or `notFound` where needed. Mount it in `app.ts` under `/api/<feature>`.
5. Add typed methods to `ApiService` in `apps/web/src/app/core/api.service.ts`; feature components inject this service rather than calling `HttpClient` directly.
6. Register a lazy route in `apps/web/src/app/app.routes.ts` and an entry in the `NAV_ITEMS` list in `core/nav-config.service.ts` so the page appears in the sidebar.

The `goals` feature is a good minimal example of the whole chain, from schema to router to mapper to page.

## Good to know

- The API is single-user by design: `app_user` is constrained to one row with `id = 1`, seeded on first start from environment defaults. `requireAuth` checks identity, not ownership.
- Later schema changes must be additive. Never edit an existing `CREATE TABLE` line in a way that only affects fresh databases; add the change in `ensureColumns()` too, or old installations will miss it.
- Timestamps and dates are stored as ISO text (`created_at` strings, `YYYY-MM-DD` dates), and day-of-week follows JavaScript's `getDay()` with 0 as Sunday.
- List endpoints accept optional `?limit=&offset=` paging through the shared `pageParams` helper; `limit` is clamped to 1 to 500, and omitting it returns everything so older clients keep working.
- The JSON body limit is 50 MB, which is what allows base64 profile pictures and large imports through.
- Booleans are stored as 0/1 integers and JSON blobs (custom table columns and rows, burnout factors) as text; mappers parse them defensively so one bad row cannot break a whole list.
- Session lifetime comes from the account's `sessionTimeoutMinutes` (10 to 120, default 120), applied when the JWT is signed at login.
- UI preferences such as the sidebar layout live in the `user_pref` key-value table on the server, not in `localStorage`, so they follow the account across browsers. See [Settings](settings.md) for the user-facing side of export and import.
- In development the two apps run separately: the Angular dev server serves the UI and proxies `/api` to the Express server, so `serveStatic` is a no-op there.

Source: `apps/api/src` · `apps/web/src/app` · `libs/shared/src` · `/api/*`
