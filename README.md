# Sunset-Speaks

Sunset-Speaks is a class-management system for an online English as a Second Language (ESL) tutoring service. This repository contains the Cloudflare Worker API, React frontend, and an optional Android WebView wrapper.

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
- `wrangler.jsonc` — Worker API and Cloudflare resource bindings
- `wrangler.cn.jsonc` — frontend static-asset deployment configuration

## Local setup

### Prerequisites

- Node.js and npm
- Wrangler access to the required Cloudflare resources for deployment

Install the frontend dependencies:

```powershell
cd frontend
npm ci
```

Start the Worker API from the repository root:

```powershell
npx wrangler dev
```

In a separate terminal, start the React development server:

```powershell
cd frontend
npm run dev
```

Build the frontend from `frontend/` when needed:

```powershell
npm run build
```

The build output is written to `pages-dist/` (ignored by Git). Local Worker development uses the D1, R2, and Durable Object bindings declared in `wrangler.jsonc`.

Run the repository tests from the root:

```powershell
node --test tests/*.test.mjs
```

The optional Android wrapper can be opened and run from Android Studio using the `android/` module.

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
