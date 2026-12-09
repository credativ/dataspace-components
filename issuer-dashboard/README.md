# Issuer Dashboard

Web UI for managing an Eclipse Dataspace **Issuer Service** (Identity Hub
issuer). It is the successor of the former FastAPI/Alpine issuer-seeder web UI,
rebuilt on the same stack and design as the [`edc-dashboard`](../edc-dashboard).
Deploy-time seeding still lives in [`seeders/issuer-seeder`](../seeders/issuer-seeder)
(the `initialize_issuer.py` script + auto-seed Helm Job).

## Stack

- **Monorepo** (npm workspaces): `packages/shared` (Zod schemas/types),
  `packages/server` (API), `packages/web` (SPA).
- **Server** — Fastify + TypeScript, PostgreSQL via Drizzle ORM, session auth
  (`@fastify/session` + `connect-pg-simple`, bcrypt). Bundled with tsup.
- **Web** — React + Vite + TypeScript, Mantine UI, TanStack Query, React Router.
- **One runtime container** — Fastify serves `/api/*` and the built SPA (with
  SPA fallback), honouring `BASE_PATH` for reverse-proxy sub-path hosting.

## Features

Manages the Issuer Service via its identity and admin APIs:

- **Issuers** — participant contexts of the issuer (`/api/identity/v1alpha/participants`).
- **Attestation Definitions**, **Credential Definitions** — the admin API
  building blocks (`/api/admin/v1alpha/participants/{issuerDidB64}/…`).
- **Holders** — participants the issuer issues credentials to.
- **Issued Credentials** — verifiable credentials the issuer has issued (read-only;
  the query API does not expose the resource id needed for lifecycle operations).
- **Definition Templates** — DB-backed reusable JSON definitions for
  attestations / credentials / participants (replaces the old on-disk
  `definitions/*/*.json` files).

Plus dashboard users, and issuer connection config with a connection check.

## Persistence (PostgreSQL)

Tables: `users`, `app_settings` (issuer connection config), `definition_templates`,
and `session`. The schema is managed by **versioned Drizzle migrations** under
`packages/server/drizzle/`, applied automatically on startup by the migrator in
`db/migrate.ts`. Generate a new migration after changing `db/schema.ts`:

```bash
npm run db:generate -w @issuer-dashboard/server   # writes drizzle/NNNN_*.sql
```

## Development

```bash
# 1. Start Postgres
docker run -d --name issuer-dash-pg -p 5432:5432 \
  -e POSTGRES_USER=issuerdashboard -e POSTGRES_PASSWORD=secret -e POSTGRES_DB=issuerdashboard \
  postgres:18-alpine

# 2. Install + configure
npm install
cp .env.example .env   # then edit values

# 3. Run API (:3006) and SPA dev server (:5173, proxies /api)
npm run dev
```

## Build & container

```bash
npm run build          # builds the SPA then bundles the server
npm start              # runs the bundled server (serves API + SPA)
docker build --build-context repo=.. -t issuer-dashboard .
```

The production image runs on port `8080`. Configuration is via environment
variables (see `.env.example`); in Kubernetes these come from the
`<release>-issuer-dashboard-config` secret and the CNPG `-db-credentials` secret,
provisioned by the `dataspace-core` chart (`issuerDashboard.enabled=true`).

## Configuration reference

| Variable | Description |
|---|---|
| `PORT` | HTTP port (local default `3006`; the container image uses `8080`) |
| `BASE_PATH` | URL prefix (e.g. `/issuer-dashboard`) |
| `SESSION_SECRET` | Secret for signing session cookies (set explicitly in production) |
| `DATABASE_URL` | PostgreSQL connection string (or set the individual `PG*` vars) |
| `ISSUER_KEY` | `x-api-key` for the Issuer Service |
| `ISSUER_DOMAIN` | Base URL of the Issuer Service (identity API) |
| `ISSUER_ADMIN_DOMAIN` | Optional separate base URL for the admin API (defaults to `ISSUER_DOMAIN`) |
| `ISSUER_DID` | DID of the issuer participant context the admin API is scoped to |
| `ISSUER_CA_CERT_PEM` | Optional extra CA PEM to trust for Issuer Service calls |
| `CLIENT_CERT` / `CLIENT_KEY` / `CLIENT_KEY_PASSWORD` | Optional mTLS client cert (file paths) |
| `INIT_USER_EMAIL` / `INIT_USER_PASSWORD` / `INIT_USER_NAME` | Initial admin user, created on first startup if no users exist |

## Known limitations

- **`SESSION_SECRET` should be set explicitly in production.** When unset, the
  server falls back to a per-process random secret (with a startup warning), so
  sessions do not survive a restart and break across replicas.
- **Authorization is binary (authenticated vs. not).** Every logged-in user can
  create/delete users and change settings — there is no role model yet.
- **Issued-credential lifecycle operations (revoke/suspend/resume) are not
  exposed.** The Issuer Service query API does not return the credential resource
  id these operations require.
