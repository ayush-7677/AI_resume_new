# AI Resume Roaster

A full-stack MERN application that puts a resume under fire: it parses a PDF, scores it against a target role with Google Gemini, explains every deduction, rewrites weak bullets, and keeps every version immutable so you can diff your progress.

![Stack](https://img.shields.io/badge/stack-MERN-5b5bd6) ![AI](https://img.shields.io/badge/AI-Gemini%202.5%20Flash-4285f4) ![Tests](https://img.shields.io/badge/tests-30%20passing-22c55e) ![License](https://img.shields.io/badge/license-MIT-22c55e)

## Project Overview & Problem Statement

Tailoring a resume for every role is slow and opaque. Generic ATS checkers return a number without evidence, rewrite suggestions often invent facts, and editing a resume in place makes it impossible to tell which changes actually helped. Recruiters and application tracking systems reject resumes for concrete reasons — missing target-role keywords, passive bullet openings, unquantified impact, and formatting that parsers cannot read — but job seekers rarely see those reasons tied back to specific lines.

**AI Resume Roaster** turns that into a repeatable feedback loop:

- **PDF ingestion** — upload a text-based PDF; `pdf-parse` extracts the text and the app structures it into nine typed resume sections.
- **ATS scoring** — a 0–100 score with four 25-point dimensions (keywords, formatting, impact, clarity), evidence-backed issues and strengths, and missing target-role keywords.
- **Truthful bullet rewrites** — up to 15 rewrites tied to real bullets in the parsed resume, with rationale. The prompt asks for 10–15 when the resume has enough bullets; shorter resumes get only rewrites that reference existing bullets.
- **Immutable versioning** — the original upload is always V1. Applying selected rewrites or all of them creates a new version; the parent is never edited in place.
- **Diffs** — word-level or line-level comparison between any two versions, inline or side-by-side.
- **PDF export** — download any version as a clean, single-column ATS-safe PDF generated client-side with React-PDF.
- **Analytics** — score trends, readiness gauge, recurring issues, keyword gaps, per-resume performance, and a full audit timeline.
- **Polish** — light/dark themes, ⌘K command palette, responsive layout, toasts, and rate-limited AI endpoints.

## Tech Stack & Architecture

| Layer | Tools |
| --- | --- |
| Frontend | React 19, React Router 7, TanStack Query, Axios, Tailwind CSS 4, Framer Motion, Recharts, Lucide, React-PDF, Sonner |
| Backend | Node.js 20+, Express 5, Mongoose 9 / MongoDB, Zod, JWT (httpOnly cookies), bcrypt, Multer, `pdf-parse`, `@google/genai` |
| AI | Google Gemini 2.5 Flash with structured JSON output schemas (or deterministic local demo engine) |
| Testing | Node built-in `node:test` runner, `node:assert/strict`, in-process Express app, ephemeral test database |

The full verified architecture and edge-case audit lives in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). At a glance:

```
React 19 SPA (Vite, React Router 7, TanStack Query, Axios, React-PDF)
        │  credentialed JSON / FormData requests + httpOnly `token` cookie
        ▼
Express 5 API
  middleware order: disable x-powered-by → cors(CLIENT_URL, credentials) →
  express.json (1 MB) → express.urlencoded (1 MB) → cookieParser →
  /api/health → /api/auth → /api/resumes → /api/analyses → /api/analytics →
  notFound → errorHandler
        │                                   │
        ▼                                   ▼
MongoDB via Mongoose 9              Gemini 2.5 Flash / demo engine
User, Resume, ResumeVersion,        structured JSON parsing + ATS analysis
Analysis
```

- **Auth flow:** register/login validate input with Zod, hash passwords with bcrypt, sign a JWT (`sub: userId`) with `JWT_SECRET` and `JWT_EXPIRES_IN`, and set it in an `httpOnly` cookie. The cookie is `SameSite=Lax` in development, `Secure` + `SameSite=None` in production, and its `maxAge` is derived from the token's `exp` so cookie and token lifetimes stay in sync. `protect` verifies the cookie, loads the user, and returns `401` for missing, malformed, expired, or orphaned tokens. The Axios client sends `withCredentials: true`; logout clears the cookie.
- **Route-level order:** protected routes run `protect` → route-specific limiter/upload/Zod `validate` → `asyncHandler` → service/handler. `aiLimiter` guards upload and analysis; `authLimiter` guards register/login. All failures end in the central `errorHandler`, which serializes `{ message, errors? }` and hides internal details for unexpected 5xx errors.
- **Upload & PDF flow:** Multer memory storage accepts one file via PDF MIME type or `.pdf` extension and a hard 5 MB limit (`413`). `pdf.service.js` checks for the `%PDF-` signature (`400`), passes pdf-parse a standalone `Uint8Array` copy (legacy pdf.js misreads pool-backed Node `Buffer` views), and returns `422` for empty, corrupt, encrypted, scanned/image-only, or too-short text. Gemini parsing runs with a 45-second `AbortSignal.timeout`; timeouts and config errors map to `502`, rate limits to `503`, and quota/auth/timeout failures are not retried.
- **Immutability:** `createRewriteVersion` deep-clones the base version's `structuredData`, replaces only selected bullet indices, deterministically re-renders `rawText`, and inserts V(n+1) with `parentVersionId` and `appliedRewriteIds`. The base version document is never mutated. Analyses belong to exactly one version.
- **Frontend workspace:** `ResumeWorkspacePage` keeps `?tab=` and `?versionId=` in the URL and composes extracted pieces: `VersionSidebar` (version history, facts, next best step, download), `WorkspaceDialogs` (`AnalyzeVersionDialog`, `DeleteResumeDialog`), `WorkspaceStates` (skeleton and empty states), and `DiffViewerTab` backed by `useDiffSelection` and `DiffHunkText`.

### Project structure

```
AI_resume_checker/
├── backend/
│   ├── src/
│   │   ├── config/          # Zod-validated env, MongoDB connection, Gemini client
│   │   ├── middleware/      # auth, upload, validation, rate limits, error handler
│   │   ├── models/          # User, Resume, ResumeVersion, Analysis
│   │   ├── routes/          # auth, resumes, analyses, analytics
│   │   ├── services/        # PDF parsing, Gemini, versioning, diffs, analytics
│   │   ├── utils/           # Zod schemas, JWT helpers, AppError, asyncHandler
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/
│   │   ├── integration.test.js
│   │   ├── unit.test.js
│   │   └── fixtures/valid-resume.pdf
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── api/             # Axios client + endpoint modules
│   │   ├── components/      # ui, layout, resume (incl. VersionSidebar, WorkspaceDialogs, WorkspaceStates, DiffHunkText), analysis, insights, pdf
│   │   ├── contexts/        # auth + theme
│   │   ├── hooks/           # useResumes, useAnalytics, useDiffSelection, useCommandPalette, useAuth
│   │   ├── pages/           # landing, auth, dashboard, workspace, insights, archive, history, profile
│   │   ├── lib/             # utils, formatters
│   │   ├── App.jsx
│   │   ├── index.css        # Tailwind v4 theme tokens and utilities
│   │   └── main.jsx
│   ├── .env.example
│   └── vite.config.js
├── docs/ARCHITECTURE.md     # Activity 1 verified architecture + edge-case audit
├── package.json             # root convenience scripts
└── README.md
```

## Local Setup & Environment Variables

### Prerequisites

- Node.js **20 or newer**
- A MongoDB database (local `mongod` or MongoDB Atlas)
- A Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) — or `GEMINI_API_KEY=demo` for the local demo engine

> **Secrets:** never commit `backend/.env` or `frontend/.env`. Both are gitignored; only `.env.example` files with placeholders are tracked. Use `GEMINI_API_KEY=demo` or your own local key.

### 1. Clone and install

```bash
git clone https://github.com/ayush-7677/AI-Resume-checker.git
cd AI_resume_checker
npm run install:all   # root + backend + frontend dependencies
```

### 2. Backend (`backend/.env`)

```bash
cd backend
cp .env.example .env
# edit .env with your local values (do not reuse the placeholders in production)
npm run dev
```

`backend/.env.example` contains placeholders and both database options:

```env
PORT=5000
NODE_ENV=development

# MongoDB Atlas placeholder (use your own values) or local alternative:
MONGODB_URI=mongodb://127.0.0.1:27017/ai_resume_roaster
# MONGODB_URI=mongodb+srv://<db-user>:<db-password>@<cluster-host>/ai_resume_roaster?retryWrites=true&w=majority

JWT_SECRET=replace_with_a_long_random_secret_at_least_32_chars
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173

# Use "demo" for the deterministic local engine, or your own Gemini key
GEMINI_API_KEY=demo
GEMINI_MODEL=gemini-2.5-flash
```

The API validates `process.env` with Zod at startup and exits with a readable error if a required variable is missing or malformed. Health check: `GET http://localhost:5000/api/health`.

### 3. Frontend (`frontend/.env` optional)

```bash
cd frontend
cp .env.example .env   # optional; defaults work with the Vite proxy
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:5000` by default.

### 4. Root convenience scripts

From the repository root:

```bash
npm run install:all   # install root, backend, and frontend deps
npm run dev:all       # run API + web together with concurrently
npm run build         # production build of the frontend
npm start             # start the backend without nodemon
```

### Environment variables

#### Backend

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `PORT` | no | `5000` | API port |
| `NODE_ENV` | no | `development` | `development`, `production`, or `test` |
| `MONGODB_URI` | yes | — | Must start with `mongodb://` or `mongodb+srv://` |
| `JWT_SECRET` | yes | — | Minimum 32 characters |
| `JWT_EXPIRES_IN` | no | `7d` | `jsonwebtoken` duration string; cookie `maxAge` follows token `exp` |
| `CLIENT_URL` | no | `http://localhost:5173` | Exact frontend origin for CORS |
| `GEMINI_API_KEY` | yes | — | Use `demo` for the local engine; never commit a real key |
| `GEMINI_MODEL` | no | `gemini-2.5-flash` | Any structured-output capable Gemini model |

#### Frontend

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `VITE_API_URL` | no | `/api` | Absolute API base URL; omit to use the dev proxy |
| `VITE_API_PROXY` | no | `http://localhost:5000` | Dev-server proxy target only |

### Port 5000 busy on macOS

macOS AirPlay Receiver often owns port 5000. Use another port for the API:

```env
# backend/.env
PORT=5050
```

```bash
# terminal, before starting the frontend
VITE_API_PROXY=http://localhost:5050 npm --prefix frontend run dev
```

If you deploy the API separately from the frontend, set `VITE_API_URL` (e.g. `https://api.example.com/api`) at build time instead of relying on the dev proxy. Make sure `CLIENT_URL` on the backend matches the exact origin serving the frontend so credentialed CORS works.

### Demo mode (no Gemini quota needed)

Set `GEMINI_API_KEY=demo` in `backend/.env` to use a deterministic local AI engine. It exercises the entire product flow — parsing, scoring, issues, keyword analysis, rewrites, versioning, diffs, and PDF export — without calling Google. Demo mode is intentionally heuristic: its parser stitches lines from PDF text extraction and can misread unusually wrapped PDFs. Delete the demo key and restart the backend to switch to the real model.

## Testing & Known Limitations

### Automated tests

The backend uses Node's built-in test runner (`node:test`) with no extra test dependencies. Run the suite from the repository root:

```bash
npm --prefix backend test
# or: cd backend && npm test
```

The script is `node --test --test-concurrency=1 tests/*.test.js` and runs **30 tests (12 HTTP integration + 18 unit)**, all passing locally.

- **Integration tests** (`backend/tests/integration.test.js`) start the Express app on an ephemeral port and use a dedicated test database: `mongodb://127.0.0.1:27017/ai_resume_roaster_test` by default, overridable with `TEST_MONGODB_URI`. A local MongoDB must be running. The suite forces `GEMINI_API_KEY=demo` (no network or real key needed), drops only the test database before and after, and never touches your development database.
- **Unit tests** (`backend/tests/unit.test.js`) need no database and cover schemas, the error serializer, PDF extraction, analysis normalization, and diff helpers.
- **Coverage highlights:**
  - Auth: register/login/logout/me, httpOnly cookie attributes, duplicate email `409`, bad credentials `401`, missing/malformed/expired/orphaned JWT cookies `401`, malformed JSON `400`.
  - Zod validation failures: structured `400` errors with field names for register/login, upload title, create-version selection, analysis body, and diff query parameters.
  - Upload hardening: missing file `400`, non-PDF magic bytes `400`, corrupt PDF `422`, oversized PDF `413`, title-too-long `400`, and valid PDF `201` with whitespace-title fallback to the parsed name.
  - Versioning: demo analysis `201`, apply-all creates immutable V2 with the parent untouched, selective rewrites create V3 with only the chosen bullet changed, word/line diffs report additions/removals, invalid/missing rewrite IDs and analysis IDs return `400`/`404`.
  - Ownership & cleanup: a second user gets `404` on read/analyze/version/diff/delete, and deleting a resume removes its versions and analyses.
  - Unit suites: Zod normalization/caps (including the relaxed 0–15 bullet-rewrite schema), `errorHandler` status mapping and 5xx information hiding, `extractTextFromPdf` pool-backed `Buffer` view regression and corrupt/empty inputs, `normalizeAnalysis` clamping/deduplication, and `buildDiff` counts.
- **Manual frontend check:** `npm --prefix frontend run build` succeeds (Vite production build). The workspace flows were also exercised in a browser during development: upload, analyze, apply rewrites, diff modes, version switching, dialogs, and React-PDF export.

### Known limitations

- **Scanned/image-only PDFs:** extraction is text-based via `pdf-parse`; there is no OCR. Image-only, scanned, password-protected, or otherwise unreadable PDFs fail with `422` and a clear message ("Could not extract readable text…" or "We could not read this PDF…"). Use a text-based PDF exported from your editor.
- **Gemini rate limits & quota:** free-tier Gemini keys can hit per-minute or per-day limits. `429` responses are mapped to `503` ("Gemini is rate limited right now…") with no retry; AI endpoints are also limited to 10 requests per 15 minutes per user/IP and auth to 15 attempts per 15 minutes per IP. Use `GEMINI_API_KEY=demo` for development or wait for the quota window.
- **Free-tier cold start & latency:** the first request on a free-tier key (or after idle capacity recycling) may be slow. AI calls abort after 45 seconds and return `502` with a timeout message; non-timeout failures retry once, while quota/auth/timeout failures do not. Transient slowness may require a manual retry.
- **Role-based scoring, not full job-description matching:** target role text steers keyword and rubric evaluation, but there is no job-description paste/parser yet.
- **Demo mode is heuristic:** it is deterministic and offline, but its parser is simpler than Gemini and can misread unusually wrapped PDFs; scores/rewrites are illustrative rather than model-quality.
- **Version-specific analyses:** a newly created rewrite version starts with no score; run a fresh analysis on it (older analyses remain attached to their original version).
- **Deployment notes:** rate limiters use in-memory per-process storage, so multi-instance deployments need shared storage; behind a reverse proxy configure Express `trust proxy` so client IPs are real. PDF export is generated in the browser, so downloads/pop-ups must be allowed.

## Code0 AI Development Log (3–5 Activities)

> **Tooling transparency:** all four activities below were executed directly in this repository by the Code0 AI coding agent in the workspace. The Code0 VS Code extension UI itself was not available to the coding agent in this environment, so no extension buttons or panels were operated; every change was made through the coding agent and then independently re-checked with local commands, API calls, tests, and browser flows before being committed to `feat/assessment-enhancements`.

### Activity 1 — Architecture audit and edge-case review

- **Task/Goal:** Build an accurate overview of the real architecture (folder structure, middleware order, request lifecycle, httpOnly JWT cookie flow, data immutability) and identify unhandled edge cases before modifying code.
- **How Code0 Helped:** Traced the backend from `server.js`/`app.js` through every router, middleware, model, and service; traced the React entry/provider order and workspace state flow; drafted `docs/ARCHITECTURE.md` with a system diagram, verified folder map, middleware order tables, auth steps, immutability notes, and a 13-row edge-case audit prioritized by severity.
- **What You Independently Verified:** Cross-checked the document against the source files (including `main.jsx` provider order: `QueryClientProvider → ThemeProvider → AuthProvider → BrowserRouter → App`), confirmed the `cors → json → urlencoded → cookieParser → routers → notFound → errorHandler` chain, checked cookie flags and `protect` behavior, and reviewed each of the 13 findings for accuracy.
- **Final Outcome:** Committed `c480347` — `docs/ARCHITECTURE.md` added as the verified architecture overview and edge-case audit; the audit fed directly into Activity 2's hardening list.

### Activity 2 — Validation and error-handling hardening

- **Task/Goal:** Tighten Zod validation and error handling for empty/malformed/oversized PDFs and Gemini timeouts/quota errors, standardize JSON error responses, and verify invalid payloads return proper statuses (`400`, `401`, `413`, `422`, `502`, `503`) without leaking internals.
- **How Code0 Helped:** Fixed whitespace-only upload titles by trimming before the fallback chain; added orphan `ResumeVersion` cleanup on upload failure; added a `%PDF-` magic-byte check (`400`) and a standalone `Uint8Array` copy for legacy pdf.js buffer issues; added a 45-second `AbortSignal.timeout` to Gemini calls with no retry on timeout/429/401/403 and mapped errors to `502` (timeout/config/generic) or `503` (rate limit); hardened `errorHandler` to hide non-operational 5xx messages, normalize `entity.too.large` to `413`, clamp invalid status codes, and handle missing multipart bodies in `validate`; capped `currentPassword` at 72 chars, capped `selectedRewriteIds` (min 1, max 15, max length), derived cookie `maxAge` from JWT `exp`, added a null-user guard in the password route, and relaxed `AtsAnalysisSchema.bulletRewrites` from `.min(10)` to `.max(15)` with prompt guidance so resumes with fewer than 10 bullets do not fail.
- **What You Independently Verified:** Ran the API on isolated local ports with a throwaway database and exercised it with `curl`: `201` for a valid PDF upload with whitespace title falling back to `Jane Doe`; `400` for missing file, fake PDF, malformed JSON, invalid Zod fields, and overlong title; `401` for expired token and wrong login; `409` for duplicate register; `413` for oversized PDF and oversized JSON; `422` for corrupt and low-text PDFs; `502` for an invalid Gemini key; `404` for unknown routes; `200` health. Confirmed failed uploads created no stray `Resume`/`ResumeVersion` documents, re-tested the valid upload endpoint after the buffer fix and loaded the resulting workspace in the UI, and later codified these errorHandler/PDF/schema behaviors in Activity 4's tests.
- **Final Outcome:** Committed `aad7b41` (9 files changed) — hardened upload/PDF, Gemini timeout and error mapping, JSON error serializer, validation schemas, and cookie lifetime handling; verified status matrix and happy-path upload/analysis/versioning (`score 82`, V2 with 4 rewrites, diff `200`). This commit amended the Activity 2 commit with the PDF buffer-view fix caught during UI verification.

### Activity 3 — React workspace refactor

- **Task/Goal:** Refactor the bulky `ResumeWorkspacePage` React component by extracting reusable helpers, hooks, and presentational components without changing user-visible behavior.
- **How Code0 Helped:** Extracted `WorkspaceStates.jsx` (`WorkspaceSkeleton`, `AnalysisEmptyState`, `RewritesEmptyState`), `VersionSidebar.jsx` (version history, version facts, next-best-step card with analyze/review/export actions), `WorkspaceDialogs.jsx` (`AnalyzeVersionDialog`, `DeleteResumeDialog`, role suggestions), `DiffHunkText.jsx`, and `hooks/useDiffSelection.js` (version-pair selection, mode/layout state, swap); slimmed `ResumeWorkspacePage.jsx` and `DiffViewerTab.jsx` to compose them with the same props, defaults, and TanStack Query hooks.
- **What You Independently Verified:** `npm --prefix frontend run build` completed cleanly. Ran the API and Vite dev server locally and drove the app in a browser: registered a user, uploaded the fixture PDF in the authenticated browser session with multipart `FormData`, opened the workspace, opened the extracted Analyze dialog, ran analysis (`82` score, `4` rewrites), applied all rewrites to create V2 with the parent V1 unchanged, confirmed the sidebar updated (V2 latest with 4 rewrites, V1 history entry, V1 analysis and `Next best step` states), tested diff tabs in words/lines with inline and side-by-side layouts plus swap, clicked Export PDF and saw the "ATS-safe PDF exported." toast, switched versions from the sidebar, and opened/cancelled both the analyze dialog (from sidebar and header) and the delete dialog.
- **Final Outcome:** Committed `38753fd` (7 files: +502 / −378) — behavior-preserving extraction of 3 component modules, 1 diff text component, and 1 custom hook; production build passes and all verified upload/analysis/version/diff/export/sidebar/dialog flows work.

### Activity 4 — Automated integration and unit tests

- **Task/Goal:** Add automated integration and unit tests covering auth, resume version creation, and Zod validation failures; run them locally and confirm they pass.
- **How Code0 Helped:** Set up Node's built-in `node:test` runner (`npm test` in `backend/package.json`) with no new dependencies; wrote `backend/tests/integration.test.js` (in-process Express server on an ephemeral port, isolated MongoDB test database, cookie-aware `fetch` helper, multipart PDF helpers, validation/error/path coverage), `backend/tests/unit.test.js` (Zod schemas, `errorHandler`, `extractTextFromPdf`, `normalizeAnalysis`, `buildDiff`), and added the small `valid-resume.pdf` fixture.
- **What You Independently Verified:** Ran `cd backend && npm test` locally: **30 tests passed, 0 failed** (12 integration + 18 unit, ~1.3 seconds), with the test database dropped afterward and no calls to Gemini (demo key forced). Confirmed tests assert cookie flags, immutable V1 after V2/V3 creation, selective rewrite contents, `400` Zod field errors, `401` expired tokens, `404` cross-user isolation, `413` oversized uploads, and generic 5xx error hiding; confirmed `git status` showed only the intended test files and `package.json` script before commit.
- **Final Outcome:** Committed `0b484f4` — `backend/tests/integration.test.js`, `backend/tests/unit.test.js`, `backend/tests/fixtures/valid-resume.pdf`, and the `test` script in `backend/package.json`; suite runs with one command and passes 30/30.

## API overview

All routes except auth registration/login/logout and the health check require the `token` httpOnly cookie.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness check |
| `POST` | `/api/auth/register` | Create an account and set the auth cookie |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/logout` | Clear the auth cookie |
| `GET` | `/api/auth/me` | Current session user |
| `PATCH` | `/api/auth/profile` | Update name / default target role |
| `PATCH` | `/api/auth/password` | Change password |
| `POST` | `/api/resumes/upload` | Upload a PDF and create V1 |
| `GET` | `/api/resumes` | List resumes with version counts |
| `GET` | `/api/resumes/:resumeId` | Resume detail, versions, active version, latest analysis |
| `GET` | `/api/resumes/:resumeId/diff` | Word/line diff between two versions |
| `POST` | `/api/resumes/:resumeId/versions` | Apply selected rewrites and create a new version |
| `DELETE` | `/api/resumes/:resumeId` | Delete a resume and its versions/analyses |
| `POST` | `/api/analyses` | Run an ATS analysis for a version and target role |
| `GET` | `/api/analyses/version/:versionId` | List analyses for a version |
| `GET` | `/api/analytics/dashboard` | KPIs, score evolution, readiness, version stack, activity |
| `GET` | `/api/analytics/insights` | Recurring issues, keyword gaps, trends, per-resume stats |
| `GET` | `/api/analytics/versions` | Searchable/sortable version archive |
| `GET` | `/api/analytics/history` | Paginated audit timeline |

Request bodies and query parameters are validated with Zod. Errors use a consistent JSON shape: `{ "message": string, "errors"?: [{ "field": string, "message": string }] }`.

## Data model and immutability

- `User` — name, unique lowercase email, bcrypt hash (`select: false`), default target role.
- `Resume` — owner, title (≤160 chars), original file name, latest version pointer/number, latest score.
- `ResumeVersion` — the full `rawText` and structured resume snapshot, source (`upload` or `ai_rewrite`), parent version, applied rewrite IDs.
- `Analysis` — score, dimensions, issues, strengths, keywords, bullet rewrites, target role, linked to exactly one version.

Uploading creates **V1** from the original PDF. Applying rewrites calls the version service, which mutates a **copy** of the parent's structured data, re-renders deterministic raw text, and inserts a new version — the parent is never modified. Analyses belong to a specific version, so switching versions shows that version's own history and requires a fresh analysis when none exists.

## Security and limits

- Passwords hashed with bcrypt; password fields capped at 72 characters; JWT stored in an `httpOnly`, same-site cookie whose `maxAge` follows the token expiry.
- CORS restricted to `CLIENT_URL` with credentials; `x-powered-by` disabled; JSON/urlencoded bodies capped at 1 MB (`413` normalized).
- Rate limiting on auth (15 attempts / 15 min per IP) and AI routes (10 requests / 15 min per user/IP) to protect the Gemini quota and blunt brute-force attempts.
- Uploads restricted to PDF MIME type/extension, one file, and a 5 MB size limit, plus a `%PDF-` signature check before parsing.
- Ownership checks on every resume, version, and analysis query.
- All AI output is validated and normalized before storage; malformed/duplicate/out-of-range rewrites are dropped or clamped, and internal 5xx error details are not exposed to clients.

## Scripts

| Command | Location | Description |
| --- | --- | --- |
| `npm test` | `backend` | Run the 30-test unit + integration suite with `node --test` |
| `npm run dev` | `backend` | Start API with nodemon |
| `npm start` | `backend` | Start API with Node |
| `npm run dev` | `frontend` | Vite dev server |
| `npm run build` | `frontend` | Production build to `frontend/dist` |
| `npm run preview` | `frontend` | Preview the production build |
| `npm run install:all` | root | Install root, backend, and frontend deps |
| `npm run dev:all` | root | Run API and web concurrently |
| `npm run build` | root | Production build of the frontend |
| `npm start` | root | Start the backend without nodemon |

## Troubleshooting

- **`MONGODB_URI is required` or similar at boot** — copy `backend/.env.example` to `backend/.env` and fill every required value. `JWT_SECRET` must be at least 32 characters.
- **Tests fail to connect to MongoDB** — start local `mongod` or set `TEST_MONGODB_URI` to a reachable test database; the suite defaults to `mongodb://127.0.0.1:27017/ai_resume_roaster_test` and drops only that test database.
- **CORS / cookie errors** — `CLIENT_URL` must exactly match the frontend origin, including scheme and port. Cookies require `withCredentials`, which the Axios client already sets.
- **`EADDRINUSE` on port 5000** — AirPlay Receiver likely owns it on macOS. Move the API to `5050` and start Vite with `VITE_API_PROXY=http://localhost:5050`.
- **Gemini quota / 429 / slow first call** — use `GEMINI_API_KEY=demo` while developing, wait for the quota window, or retry after a `502` timeout. AI endpoints are also rate limited per user/IP.
- **Scanned or password-protected PDF** — text extraction cannot read image-only or encrypted PDFs; upload a text-based PDF instead.
- **PDF export opens a blank tab** — generation is dynamic; make sure downloads/pop-ups are allowed for the site. The file is named `<NAME>_V<version>.pdf`.
- **A rewrite version has no score** — expected. Analyses are version-specific, so run a fresh analysis on the new version.

## License

MIT — use it, fork it, roast responsibly.
