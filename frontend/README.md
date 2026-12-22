# Frontend

Vue 3 + Vite + TypeScript web app (Vue Router, Pinia). Screens: sign in, accept invitation,
organization profile, institutes, staff, shifts, trade units (ITSU), seat matrix, students,
batches, admissions, enrollments, fee setup, fee accounts, fee collection, fee approvals,
fee reports and the platform administration screens.

## UI

The UI uses PrimeVue 4 components with the Aura theme (brand primary colour in `src/primevue.ts`)
and PrimeFlex utility classes for layout. Do not add a custom CSS file: use PrimeVue components and
PrimeFlex classes instead.

## Run locally

Requires Node.js 22+ and the backend running (default http://localhost:3000).

```bash
npm install
npm run dev        # http://localhost:5173, proxies /api to the backend
```

Set `VITE_API_PROXY_TARGET` to proxy /api to another backend URL. Set `VITE_API_BASE_URL` when
the API is on a different origin (default /api).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with /api proxy |
| `npm run build` | Typecheck and production build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | vue-tsc --noEmit |
| `npm test` | Vitest unit and component tests |
| `npm run test:e2e` | Build, create a fresh e2e database, start backend + preview, run Playwright |
| `npm run gen:api` | Regenerate `src/api/schema.d.ts` from `docs/openapi.json` |
| `npm run gen:api:check` | Regenerate and fail if the generated types drift from the spec |

## API types

`src/api/schema.d.ts` is generated from `docs/openapi.json` with openapi-typescript. Request body
types are taken from the generated file; response DTOs live in `src/api/types.ts` because the
OpenAPI response schemas are intentionally loose.

## Auth and permissions

- The bearer token is kept in memory and mirrored to sessionStorage; it is never stored in
  localStorage. Any 401 response clears the session and returns to sign-in.
- Buttons and pages are shown or hidden from the effective permissions that `/auth/me` returns
  for each membership (built-in or custom role, plus per-person overrides); the API remains the
  authority for every permission check.
- API errors show a plain message mapped from the constraint, unique key or error code, plus the
  technical code and constraint/key for support.

## Language (English / हिंदी)

Every screen calls `t('English text')` from `src/i18n.ts`; the Hindi text is in
`src/locales/hi.ts`, keyed by the English text. Only UI text is translated, never data from the
API. `tests/i18n.spec.ts` fails if a string used in the app has no Hindi entry, so add the Hindi
line with every new label. The choice is kept in localStorage (`iti-saas-erp.locale`).

## End-to-end test

`npm run test:e2e` uses the locally installed Google Chrome (channel chrome). It needs a
MySQL-compatible server; set `E2E_DATABASE_URL` (or `TEST_DATABASE_URL`) to its URL, e.g.
mysql://root@127.0.0.1:3306. The runner creates and drops the `iti_erp_e2e` database, inserts a
platform admin and sample trades, and starts the backend on port 3100 and the preview on port 4173.
The spec onboards an organization through the platform API, then signs in as the invited
organization administrator and creates an institute through the UI.
