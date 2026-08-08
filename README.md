# SS-OTS / EduConnect

SS-OTS (Sunset-Speaks / EduConnect) is a class-management system for an online ESL tutoring service. The repository contains the application source, a Cloudflare Worker API, a React frontend, and an optional Android WebView wrapper.

## Features

- Account and role-based access for administrators and teachers
- Student, schedule, class-usage, receipt, report, and lesson-tracker workflows
- Cloudflare D1 data access, R2 file uploads, and Durable Object notifications
- React single-page frontend with exports and optional Google Drive integration
- Optional Android wrapper in `android/`

## Technology

- JavaScript/JSX, React 18, and Vite
- Cloudflare Workers, D1, R2, and Durable Objects
- Android/Kotlin WebView wrapper

## Repository layout

- `worker.js` — Worker API and database operations
- `frontend/` — React/Vite application
- `android/` — optional Android wrapper
- `schema.sql` — data-free SQLite/D1 schema for development or provisioning
- `tests/` — Node test files for selected policy and identity helpers
- `wrangler.jsonc` and `wrangler.cn.jsonc` — Worker/API and frontend deployment configuration

## Local setup

Install Node.js and npm, then install the frontend dependencies:

```powershell
cd frontend
npm ci
```

Build the frontend from `frontend/`:

```powershell
npm run build
```

The build output is written to `pages-dist/` (ignored by Git). For local API development, run Wrangler from the repository root and configure the local D1/R2/Durable Object bindings required by `wrangler.jsonc`.

Run the repository tests from the root:

```powershell
node --test tests/*.test.mjs
```

The Android wrapper can be opened and run from Android Studio using the `android/` module.

## Configuration and deployment

The Wrangler files define the Cloudflare resource bindings used by the Worker. Configure the corresponding Cloudflare account resources and deployment credentials outside the repository. Do not commit `.env` files, Wrangler local state, database exports, credentials, or generated build artifacts.

Google Drive export support optionally reads the Worker variable `GOOGLE_DRIVE_CLIENT_ID`; set it in the deployment environment if that integration is enabled. The repository does not contain production credentials or application data.

Deploy the API Worker with the primary Wrangler configuration and the frontend with the frontend configuration after building:

```powershell
npx wrangler deploy
npx wrangler deploy -c wrangler.cn.jsonc
```

Review the Cloudflare resource names and bindings for your environment before deploying.

## Data and privacy

This public source repository intentionally contains no real student, teacher, account, report, session, or database-backup data. Use synthetic local data for development and keep production exports in a secured, access-controlled system.

