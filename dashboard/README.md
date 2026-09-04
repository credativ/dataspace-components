# EDC System Dashboard

Web UI for managing an Eclipse Dataspace Connector (EDC) **and** the participant
IdentityHub. It replaces the former Express/EJS dashboard and absorbs the
participant-seeder web UI into a single application.

## Stack

- **Monorepo** (npm workspaces): `packages/shared` (Zod schemas/types),
  `packages/server` (API), `packages/web` (SPA).
- **Server** — Fastify + TypeScript, PostgreSQL via Drizzle ORM, session auth
  (`@fastify/session` + `connect-pg-simple`, bcrypt). Bundled with tsup.
- **Web** — React + Vite + TypeScript, Mantine UI, TanStack Query, React Router.
- **One runtime container** — Fastify serves `/api/*` and the built SPA (with
  SPA fallback), honouring `BASE_PATH` for reverse-proxy sub-path hosting.

## Features

Provider: assets (create with deterministic ids + BaSyx import), policies,
contract definitions. Consumer: catalog browsing, contract negotiation (with
polling), agreements (cached + live), transfers. Plus dashboard metrics, users,
BaSyx settings, and `did:web` resolution.

IdentityHub (participant-seeder integration): participants, credentials (with
placeholder substitution and ownership filtering), DID documents, and DB-backed
credential-request templates.

## Persistence (PostgreSQL)

Tables: `users`, `app_settings` (BaSyx + IdentityHub config), `contract_agreements`
(cache), `credential_request_templates`, and `session`.

The schema is managed by **versioned Drizzle migrations** under
`packages/server/drizzle/`, applied automatically on startup by the migrator in
`db/migrate.ts`. Generate a new migration after changing `db/schema.ts`:

```bash
npm run db:generate -w @edc-dashboard/server   # writes drizzle/NNNN_*.sql
```

The baseline migration uses `CREATE TABLE IF NOT EXISTS`, so it is a safe no-op on
databases that still carry the tables from the previous runtime-DDL bootstrap. The
`session` table is created separately by `connect-pg-simple`.

## Development

```bash
# 1. Start Postgres
docker run -d --name edc-dash-pg -p 5432:5432 \
  -e POSTGRES_USER=edcsystem -e POSTGRES_PASSWORD=secret -e POSTGRES_DB=edcsystem \
  postgres:18-alpine

# 2. Install + configure
npm install
cp .env.example .env   # then edit values

# 3. Run API (:3005) and SPA dev server (:5173, proxies /api)
npm run dev
```

## Build & container

```bash
npm run build          # builds the SPA then bundles the server
npm start              # runs the bundled server (serves API + SPA)
docker build -t dashboard .
```

The production image runs on port `8080`. Configuration is via environment
variables (see `.env.example`); in Kubernetes these come from the
`edc-connector-edc-system-config` secret and the CNPG `-db-credentials` secret.

## Known limitations

- **`SESSION_SECRET` should be set explicitly in production.** When it is unset the
  server falls back to a per-process random secret (with a startup warning), so
  sessions do not survive a restart and break across replicas in a multi-pod
  deployment. Provide a stable secret (≥32 chars) via the config secret. Making it
  mandatory in production (fail-fast) is a planned hardening step.
- **Authorization is binary (authenticated vs. not).** Every logged-in user is
  effectively an admin: any user can create/delete other users and change settings.
  There is no role/read-only distinction yet — restrict who receives dashboard
  credentials accordingly. A role model is a possible future enhancement.
