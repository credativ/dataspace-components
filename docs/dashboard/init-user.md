# Dashboard: Initial User Seeding

This document describes how the Dashboard handles the creation of the initial admin user on first startup.

## Background

To log into the Dashboard, at least one user must exist in the MongoDB database. Previously, a Kubernetes `post-install` Helm hook Job was responsible for inserting this user directly via `mongosh`. This approach caused repeated failures and delays during installation due to race conditions between the Job and the MongoDB replica set initialization.

The user creation is now handled by the Dashboard itself at startup.

## How It Works

After the Dashboard successfully connects to MongoDB, it checks whether any users exist in the database. If none are found, it creates one using the credentials provided via environment variables.

```
Dashboard starts
      │
      ▼
mongoose.connect() succeeds
      │
      ▼
seedInitialUser()
      │
      ├─ INIT_USER_EMAIL or INIT_USER_PASSWORD not set? → skip (log warning)
      │
      ├─ users collection not empty? → skip (log info)
      │
      └─ create User({ name, email, password })
              │
              ▼
         pre-save hook (bcrypt, 10 rounds)
              │
              ▼
         user saved to MongoDB
```

The seeding is idempotent — it only runs when the database has no users. Subsequent restarts of the Dashboard will skip the seeding step.

## Implementation

**`dashboard/config/init.js`** — Seeding logic:

```js
const User = require('../models/user');

async function seedInitialUser() {
  const { INIT_USER_NAME, INIT_USER_EMAIL, INIT_USER_PASSWORD } = process.env;

  if (!INIT_USER_EMAIL || !INIT_USER_PASSWORD) {
    console.log('[init] No INIT_USER_* env vars set, skipping initial user seeding.');
    return;
  }

  const count = await User.countDocuments();
  if (count > 0) {
    console.log('[init] Users already exist, skipping initial user seeding.');
    return;
  }

  const user = new User({
    name: INIT_USER_NAME || 'Admin',
    email: INIT_USER_EMAIL,
    password: INIT_USER_PASSWORD,
  });
  await user.save();
  console.log(`[init] Initial user created: ${INIT_USER_EMAIL}`);
}
```

**`dashboard/config/db.js`** — Called after MongoDB connect:

```js
mongoose.connect(process.env.MONGODB_URI, { ... })
  .then(async () => {
    console.log('Connected!');
    await seedInitialUser();
  })
```

Password hashing is handled automatically by the `User` model's pre-save hook (bcrypt, 10 rounds). The plain password is never stored in the database.

## Environment Variables

The following environment variables control the initial user. All three are optional — if `INIT_USER_EMAIL` or `INIT_USER_PASSWORD` is absent, seeding is skipped entirely.

| Variable | Required | Description |
|---|---|---|
| `INIT_USER_EMAIL` | Yes | Email address used to log in |
| `INIT_USER_PASSWORD` | Yes | Plain-text password (hashed by the app before storage) |
| `INIT_USER_NAME` | No | Display name, defaults to `Admin` |

## Helm Chart Configuration

The credentials are stored in a Kubernetes Secret and injected into the Dashboard Deployment as environment variables.

**`values.yaml`:**

```yaml
edcSystem:
  initialUser:
    email: admin@example.com
    username: Admin
    password: changeme
```

The Secret (`templates/edcSystem/init-user.secret.yaml`) maps these values to the `INIT_USER_*` keys and is mounted via `envFrom` in the Deployment.


## Local Development

Set the environment variables before starting the application:

```bash
INIT_USER_EMAIL=admin@example.com \
INIT_USER_PASSWORD=changeme \
INIT_USER_NAME=Admin \
node bin/www
```

Expected log output on first start:

```
Connected!
[init] Initial user created: admin@example.com
```

On subsequent starts (users already exist):

```
Connected!
[init] Users already exist, skipping initial user seeding.
```

If the environment variables are not set:

```
Connected!
[init] No INIT_USER_* env vars set, skipping initial user seeding.
```
