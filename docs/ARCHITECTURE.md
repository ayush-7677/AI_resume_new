# AI Resume Roaster — Architecture Overview & Edge-Case Audit

> Activity 1 deliverable. Every claim below was cross-checked against the actual
> folder structure, middleware order in `backend/src/app.js`, route handlers,
> Mongoose models, and the React 19 state flow.

## 1. System shape

```
┌─────────────────────────────┐        credentialed JSON/FormData        ┌──────────────────────────────┐
│ React 19 SPA (Vite)         │ ───────────────────────────────────────▶ │ Express 5 API (Node 20+)     │
│ React Router 7 · TanStack   │ ◀─────────────────────────────────────── │ CORS(CLIENT_URL) + cookie    │
│ Query · Axios · React-PDF   │        httpOnly `token` cookie           │ parser · Zod · Multer        │
└─────────────────────────────┘                                          └──────────────┬───────────────┘
                                                                                        │
                         ┌──────────────────────────────┬───────────────────────────────┼───────────────────────────┐
                         ▼                              ▼                               ▼                           ▼
                  Google Gemini 2.5 Flash        MongoDB (Mongoose 9)             pdf-parse                 local demo engine
                  structured JSON output      User · Resume · ResumeVersion     PDF text extraction       (GEMINI_API_KEY=demo)
                                              Analysis
```

### Folder map (verified)

```
AI_resume_checker/
├── backend/
│   └── src/
│       ├── config/      env.js (Zod-validated env, exits on error), db.js, gemini.js
│       ├── middleware/  auth.js (protect), upload.js (Multer memory, 5 MB, PDF filter),
│       │                validate.js (Zod), rateLimiter.js (authLimiter/aiLimiter),
│       │                errorHandler.js (notFound + errorHandler)
│       ├── models/      User.js, Resume.js, ResumeVersion.js, Analysis.js
│       ├── routes/      auth.routes.js, resume.routes.js, analysis.routes.js, analytics.routes.js
│       ├── services/    pdf.service.js, gemini.service.js, version.service.js,
│       │                diff.service.js, analytics.service.js
│       ├── utils/       schemas.js (Zod source of truth), jwt.js, AppError.js, asyncHandler.js
│       ├── app.js       Express app + middleware order
│       └── server.js    Mongo connect, listen, graceful SIGINT/SIGTERM shutdown
├── frontend/
│   └── src/
│       ├── api/         client.js (Axios, withCredentials, 401 event), auth/resumes/analytics api
│       ├── contexts/    AuthContext.jsx, ThemeContext.jsx
│       ├── hooks/       useAuth.js, useResumes.js, useAnalytics.js, useDiffSelection.js, useCommandPalette.js
│       ├── components/  ui, layout, landing, dashboard, resume, analysis, insights, pdf
│       ├── pages/       Landing, Login, Register, Dashboard, ResumeWorkspace, Insights,
│       │                Versions, History, Profile
│       ├── App.jsx      React Router 7 route table, lazy pages, ProtectedRoute/PublicOnlyRoute
│       └── main.jsx     QueryClientProvider + AuthProvider + ThemeProvider + BrowserRouter
├── docs/ARCHITECTURE.md (this document)
├── package.json         root convenience scripts (install:all, dev:all, build, start)
└── README.md
```

## 2. Backend request lifecycle (verified middleware order)

`backend/src/app.js`, top to bottom:

1. `app.disable("x-powered-by")`
2. `cors({ origin: env.CLIENT_URL, credentials: true })`
3. `express.json({ limit: "1mb" })`
4. `express.urlencoded({ extended: true, limit: "1mb" })`
5. `cookieParser()`
6. `GET /api/health`
7. Routers: `/api/auth` → `/api/resumes` → `/api/analyses` → `/api/analytics`
8. `notFound` (404, `{ message }`)
9. `errorHandler` (central JSON error serializer)

Route-level order:

| Route | Middleware chain | Notes |
| --- | --- | --- |
| `POST /api/auth/register` | `authLimiter` → `validate(registerSchema)` → handler | bcrypt cost 12, sets cookie |
| `POST /api/auth/login` | `authLimiter` → `validate(loginSchema)` → handler | `select("+passwordHash")` |
| `GET/PATCH /api/auth/*` | `protect` → (`validate`) → handler | profile/password/me |
| `POST /api/resumes/upload` | `protect` (router-level) → `aiLimiter` → `upload.single("file")` → `validate(uploadBodySchema)` → handler | PDF parse → Gemini parse → create Resume + V1 |
| `POST /api/resumes/:resumeId/versions` | `protect` → `validate(createVersionSchema)` → `createRewriteVersion` | immutable copy-on-write V(n+1) |
| `GET /api/resumes/:resumeId/diff` | `protect` → `validate(diffQuerySchema, "query")` | `fromVersionId`, `toVersionId`, `mode` |
| `POST /api/analyses` | `protect` → `aiLimiter` → `validate(createAnalysisSchema)` → handler | Gemini analysis stored per version |
| `GET /api/analytics/*` | `protect` → (`validate(..., "query")`) → service | Mongo aggregation pipelines |

All async handlers are wrapped in `asyncHandler`; thrown `AppError`s and
`ZodError`/Multer/Mongoose errors are serialized by `errorHandler` as
`{ message, errors? }`.

### Data model and immutability

- **User** — name, unique lowercase email, `passwordHash` (`select: false`), `targetRoleDefault`.
- **Resume** — owner, title (≤160), original file name, `latestVersionNumber`, `latestVersionId`, `latestScore`.
- **ResumeVersion** — `resumeId`, `userId`, monotonic `versionNumber` (unique per resume), `parentVersionId`, `source` (`upload` | `ai_rewrite`), `appliedRewriteIds`, full `rawText` and `structuredData` snapshot.
- **Analysis** — belongs to exactly one `versionId` and `resumeId`; dimensions 0–25 each, 5 issues, 5 strengths, keywords, bullet rewrites (up to 15; 10–15 requested when the resume has enough bullets).

`version.service.js` deep-clones the base version's `structuredData`, replaces
only the selected bullet indices, deterministically re-renders `rawText`, and
inserts a new version. The base version is never mutated. Version-number
collisions are retried up to 4 times against the unique index.

## 3. Auth flow (httpOnly JWT cookie, verified)

1. `register` / `login` calls `signToken(user._id)` → JWT payload `{ sub: userId }`, signed with `JWT_SECRET`, `expiresIn: JWT_EXPIRES_IN` (default `7d`).
2. `setAuthCookie` writes `token` with `httpOnly: true`, `secure` only when `NODE_ENV=production`, `sameSite: "none"` in production / `"lax"` otherwise, `path: "/"`, `maxAge: 7 days`.
3. Browser stores the cookie; JavaScript cannot read it.
4. Axios client (`frontend/src/api/client.js`) sends every request with `withCredentials: true`.
5. `protect` reads `req.cookies.token`, verifies the signature/expiry, loads `User` by `sub`, attaches `req.user`, or throws `AppError(401)`.
6. On a non-probe `401`, the Axios response interceptor dispatches `roaster:unauthorized`; `AuthContext` clears `user` and shows a toast. `ProtectedRoute` then redirects to `/login`, preserving the originating location in router state.

## 4. Frontend state flow (React 19 + TanStack Query)

- `main.jsx` mounts `QueryClientProvider` → `ThemeProvider` → `AuthProvider` → `BrowserRouter` → `App` (with a global Sonner `<Toaster />`).
- `AuthContext` bootstraps the session once with `GET /api/auth/me` and owns `user`, `login`, `register`, `logout`, `updateProfile`.
- `App.jsx` lazily loads protected pages and guards them with `ProtectedRoute` / `PublicOnlyRoute`.
- Server state is owned by TanStack Query hooks in `hooks/useResumes.js` and `hooks/useAnalytics.js`; query keys are centralized (`resumeKeys`, `analyticsKeys`).
- `ResumeWorkspacePage` keeps the active version and tab in URL search params (`?versionId=…&tab=…`), so refresh/deep links work. `useResume(resumeId, versionId)` fetches the detail payload; `displayedAnalysis` prefers a freshly returned analysis for the active version, otherwise falls back to `latestAnalysis` from the server. The workspace composes extracted modules: `components/resume/VersionSidebar.jsx`, `WorkspaceDialogs.jsx`, `WorkspaceStates.jsx`, and `DiffViewerTab.jsx` (backed by `hooks/useDiffSelection.js` and `components/resume/DiffHunkText.jsx`).
- After upload/analyze/create-version/delete, `invalidateResumeWorld` invalidates `["resumes"]`, `["analyses"]`, `["analytics"]`, and `["history"]`.
- PDF export dynamically imports `@react-pdf/renderer` and `AtsResumeDocument` inside `ExportPdfButton`, builds a blob client-side, and downloads `<name>_V<version>.pdf`.

## 5. Edge cases flagged by the audit

| # | Area | Finding (verified in source) | Severity |
| --- | --- | --- | --- |
| 1 | Upload title | `req.body.title \|\| …` is checked before `.trim()`. A whitespace-only `title` passes the truthy check, trims to `""`, and trips Mongoose `title` required validation (400, cleanup runs). Should trim first and fall back. | Medium |
| 2 | Upload file type | `upload.js` trusts MIME or the `.pdf` extension. A non-PDF renamed to `.pdf` (or an `application/pdf` blob with arbitrary bytes) reaches `pdf-parse` before failing. No `%PDF-` magic-byte check. | Medium |
| 3 | Upload rollback | If `ResumeVersion.create` succeeds but `resume.save()` fails, the catch block deletes only the `Resume`, leaving an orphaned version document. | Medium |
| 4 | Gemini timeout / retry | `generateStructured` passes no request timeout/abort signal. A stalled upstream is bounded only by the frontend's 120 s Axios timeout, and every failure (including 429/timeouts) is immediately retried once. | High |
| 5 | Gemini quota mapping | 429 maps to `503`, generic failure to `502`, but timeout (`AbortError`/`TimeoutError`) is not distinguished and only the first error's message survives in development details. | Medium |
| 6 | Error serializer | Unexpected 5xx errors copy raw `error.message` into the response (information disclosure). `entity.too.large` from body-parser is not explicitly normalized to a friendly `413` payload. `errorHandler` handles Zod, Multer, Mongoose validation/cast, duplicate key, and malformed JSON. | Medium |
| 7 | Cookie vs JWT lifetime | `setAuthCookie` hardcodes a 7-day `maxAge` while the JWT uses `JWT_EXPIRES_IN` independently; changing `JWT_EXPIRES_IN` desynchronizes cookie and token lifetimes. | Low |
| 8 | Password validation | `currentPassword` in `passwordSchema` has `min(1)` but no `max(72)`, while `loginSchema`/`registerSchema` cap at 72 (bcrypt's effective byte limit). | Low |
| 9 | Reverse proxy | Express `trust proxy` is not configured, so behind a proxy `req.ip` may be the proxy address and rate limits on unauthenticated auth routes could be shared across users. | Low / deployment |
| 10 | Dead cache write | `useAnalyzeResume` writes `["analyses", "latest", versionId]` but no query reads that key; invalidation still refreshes the workspace. Harmless, but misleading. | Low |
| 11 | Profile/password race | `PATCH /api/auth/password` assumes `findById(...).select("+passwordHash")` returns a user; deletion between `protect` and the query would throw a TypeError (500) instead of 401. | Low |
| 12 | AI rewrite count | `AtsAnalysisSchema` required `min(10)` bullet rewrites, but a resume with fewer than 10 existing bullets cannot supply 10 distinct valid rewrites, forcing avoidable retries/502s. Relaxed to `max(15)` with prompt guidance (follow-up fix landed in Activity 2). | Medium |
| 13 | Non-goals confirmed | `POST /api/analyses` validates that the version belongs to the resume; ownership filters exist on every resume/version/analysis query; scanned image-only PDFs already fail with a clear `422` from `pdf.service.js`. | — |

> **Follow-up status:** Activity 2 hardening addressed rows 1–8, 11, and 12 (title trim/fallback and rollback cleanup, `%PDF-` check plus `Uint8Array` pdf-parse copy, Gemini timeout/no-retry-on-quota and error mapping, JSON error serializer hardening, cookie `maxAge` from token expiry, password `max(72)`, null-user guard, and relaxed rewrite-count schema). Rows 9–10 remain deployment/frontend notes (trust proxy and an unused query cache key).

### Existing protections that are working as designed

- All env vars validated by Zod at boot; `JWT_SECRET` ≥ 32 chars; process exits on invalid config.
- `protect` rejects missing, malformed, and expired tokens with `401` and a consistent JSON body.
- Multer limits: 1 file, 5 MB, PDF MIME/extension filter; `LIMIT_FILE_SIZE` → `413`.
- `pdf.service` rejects empty buffers (`422`), corrupt/encrypted PDFs (`422`), and PDFs with fewer than 100 chars / 15 words (`422`).
- Zod validates every body/query; validation errors return `400` with `{ message, errors: [{ field, message }] }`.
- `aiLimiter` (10 requests / 15 min per user, or IP) and `authLimiter` (15 / 15 min per IP).
- Unique indexes: `User.email`, `ResumeVersion { resumeId, versionNumber }`; duplicate-key → `409`.
