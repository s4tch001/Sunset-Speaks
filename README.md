# Sunset-Speaks

Sunset-Speaks is a class-management system for an online English as a Second Language (ESL) tutoring service. This repository contains the Cloudflare Worker API, React frontend, and an optional Android WebView wrapper.

## Features

- Account and role-based access for administrators and teachers
- Student, schedule, class-usage, receipt, report, and lesson-tracker workflows
- AI Composer that turns Tagalog, Taglish, or rough English lesson notes into an editable English class-report draft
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
- `wrangler.jsonc` and `wrangler.cn.jsonc` — local Cloudflare deployment configuration; excluded from this repository because they are environment-specific

## Local setup

### Prerequisites

- Node.js and npm
- Wrangler access to the required Cloudflare resources for deployment

Install the frontend dependencies:

```powershell
cd frontend
npm ci
```

On the first local run, initialize the local D1 schema from the repository root
(repeat this after clearing Wrangler's local state):

```powershell
npx wrangler d1 execute educonnect2-db --local --file schema.sql
```

The schema contains table definitions only; it does not seed accounts or
application data. Then start the Worker API from the repository root:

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

The local `wrangler.jsonc` and `wrangler.cn.jsonc` files define the Cloudflare resource bindings used by the Worker and frontend. They are excluded from this repository, so create or restore the configuration for your Cloudflare account before running the Wrangler commands below. Set the Worker's AI binding to `AI` (`"ai": { "binding": "AI" }`). Keep account-specific configuration, credentials, `.env` files, Wrangler local state, database exports, and generated build artifacts out of Git.

Google Drive export support optionally reads the Worker variable `GOOGLE_DRIVE_CLIENT_ID`; set it in the deployment environment if that integration is enabled. The repository does not contain production credentials or application data.

### AI class-report composer

The AI Composer runs through the authenticated Worker API and Cloudflare Workers AI. It uses `@cf/meta/llama-3.1-8b-instruct-fp8`, configured by the `AI` binding in `wrangler.jsonc`; it does not need a separate model-provider API key. Teachers can enter notes in Tagalog, Taglish, or English, review and edit the generated English draft, then add it to the report.

Generated drafts use `Student Name`, `Schedule`, and `Class Duration` at the top, followed by any applicable `Vocabulary`, `Mispronounced Words`, `Grammar Check`, and `Feedback` sections, then `Teacher Name` at the end. The first three fields and teacher name always appear. The Worker takes the student and teacher full names from the class schedule and teacher record, and derives duration from the schedule when it is not supplied. Empty sections and sections marked `none`, `n/a`, or `wala` in the notes are omitted. Feedback is written for one student and uses the student's name or “the student” in place of gendered or plural pronouns.

Each account can generate up to 10 drafts per day. The Worker enforces this limit in D1, allows one attempt every five seconds, and restores the generation count if Workers AI fails to return a report. The report form shows the remaining generations. The quota resets at 00:00 UTC (08:00 Philippine time). The `ai_rate_limits` table is created automatically when the AI usage endpoint is first used; its definition is also included in `schema.sql` for local database setup.

### Deploy

If the local `tool.ps1` helper is available, run it from the repository root and choose **4. Deploy remote**, then **3. Both**. It builds the frontend, deploys the Worker API first, and deploys the frontend only if the Worker deployment succeeds. The helper is also excluded from this repository.

You can also deploy manually. Build the frontend first, then deploy the API Worker and frontend:

```powershell
cd frontend
npm run build
cd ..
npx wrangler deploy
npx wrangler deploy -c wrangler.cn.jsonc
```

Review the Cloudflare resource names and bindings in both Wrangler configuration files before deploying to another account or environment.

## Data and privacy

This public source repository intentionally contains no real student, teacher, account, report, session, or database-backup data. Use synthetic local data for development and keep production exports in a secured, access-controlled system.
