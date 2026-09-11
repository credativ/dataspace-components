# Dashboard: Initial User Seeding

This document describes how the Dashboard creates the initial admin user on first startup.

## Background

To log into the Dashboard, at least one user must exist in its PostgreSQL database.
The Dashboard seeds this user itself at startup — there is no separate Kubernetes
Job. Pending Drizzle migrations are applied first (`runMigrations`); the baseline
migration uses `CREATE TABLE IF NOT EXISTS` so it is a no-op on databases carried
over from the previous runtime-DDL bootstrap, and later migrations are normal
versioned `ALTER`s.

## How It Works

On startup the server applies migrations, then checks whether any users exist.
If none are found, it creates one from the `INIT_USER_*` environment variables.

```
Dashboard starts
      │
      ▼
runMigrations(log)   (apply pending Drizzle migrations)
      │
      ▼
seedInitialData()
      │
      ├─ INIT_USER_EMAIL or INIT_USER_PASSWORD not set? → skip (log info)
      │
      ├─ users table not empty? → skip (log info)
      │
      └─ createUser({ name, email, password })   (bcryptjs, 10 rounds)
```

The seeding is idempotent — it only runs when the table has no users.

## Implementation

**`packages/server/src/db/seed.ts`** — seeding logic:

```ts
export async function seedInitialData(log) {
  if (!env.initUserEmail || !env.initUserPassword) {
    log.info('[seed] No INIT_USER_* env vars set, skipping initial user seeding.');
    return;
  }
  if ((await countUsers()) > 0) {
    log.info('[seed] Users already exist, skipping initial user seeding.');
    return;
  }
  await createUser({ name: env.initUserName || 'Admin', email: env.initUserEmail, password: env.initUserPassword });
  log.info(`[seed] Initial user created: ${env.initUserEmail}`);
}
```

**`packages/server/src/index.ts`** — called after migrations run:

```ts
await runMigrations(app.log);
await seedInitialData(app.log);
```

Passwords are hashed with `bcryptjs` (10 rounds) in `userService.createUser`; the
plain password is never stored.

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `INIT_USER_EMAIL` | Yes | Email address used to log in |
| `INIT_USER_PASSWORD` | Yes | Plain-text password (hashed by the app before storage) |
| `INIT_USER_NAME` | No | Display name, defaults to `Admin` |

## Helm Chart Configuration

The credentials are stored in a Kubernetes Secret and injected into the Dashboard
Deployment as environment variables.

```yaml
edcDashboard:
  initialUser:
    email: admin@example.com
    username: Admin
    password: changeme
```

The Secret (`templates/edcDashboard/init-user.secret.yaml`) maps these values to the
`INIT_USER_*` keys and is mounted via `envFrom` in the Deployment.

## Local Development

```bash
INIT_USER_EMAIL=admin@example.com \
INIT_USER_PASSWORD=changeme \
INIT_USER_NAME=Admin \
DATABASE_URL=postgres://edcdashboard:secret@localhost:5432/edcdashboard \
npm run dev:server
```

Expected log output on first start:

```
[seed] Initial user created: admin@example.com
```
