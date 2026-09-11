# Issuer Dashboard

The Dataspace provides a browser-based **Issuer Dashboard** that lets
administrators manage the Issuer Service without directly calling its REST APIs.
It is the successor of the former FastAPI/Alpine issuer-seeder web UI, rebuilt on
the same stack and design as the [EDC Dashboard](../edc-dashboard): a
React + Mantine SPA served by a Fastify API, persisting to a PostgreSQL database.
The application source lives in [`issuer-dashboard/`](../issuer-dashboard); this
document covers the operator/deployment view.

> **Note:** A companion Participant Seeder web UI used to exist alongside the EDC
> Connector. It is no longer deployed; its functionality now lives in the main
> [EDC Dashboard](../edc-dashboard). Participant seeding at deploy time is handled
> by the auto-seeding Job — see [`docs/auto-seeding.md`](auto-seeding.md).

The Issuer Dashboard runs as a dedicated container in the `dataspace-core` chart
(`issuerDashboard.enabled=true`) and provisions its own database on the shared
CNPG cluster.

### Features

- **Issuer configuration** — Set the issuer domain, admin domain, API key, and
  issuer DID (stored in the database; pre-filled from environment variables).
  Includes a connection check.
- **Issuers** — Create, list, and delete issuer participant contexts.
- **Attestation Definitions** — Create, query, and delete attestation sources.
- **Credential Definitions** — Create, update, and delete Verifiable Credential types.
- **Holders** — Create, update, and list participant holders.
- **Issued Credentials** — View all issued verifiable credentials (read-only; the
  query API does not expose the resource id needed for lifecycle operations).
- **Definition Templates** — Store and reuse JSON definitions for attestations,
  credentials, and participants (database-backed; replaces the old on-disk
  `definitions/*/*.json` files).
- **Users** — Manage dashboard login accounts.

### Enabling (Helm)

```yaml
# charts/dataspace-core/values.yaml
issuerDashboard:
  enabled: true
  basePath: /issuer-dashboard
  ingress:
    enabled: true
    hostname: "my-dataspace.example.com"
    tls: true
  # Initial admin login, created on first startup if no users exist yet.
  initialUser:
    email: admin@example.com
    username: admin
    password: changeit
```

The dashboard is then available at `https://<hostname><basePath>`. It talks to the
Issuer Service over its identity and admin APIs; by default those URLs are derived
from the ingress hostname, and can be overridden with
`issuerDashboard.issuerDomain` / `issuerDashboard.adminDomain` (e.g. in-cluster
Service URLs for a local test cluster).

### Authentication

Login is always required and backed by database user accounts (bcrypt). The first
account is seeded from `issuerDashboard.initialUser` on first startup. Additional
users are managed in the dashboard's **Users** page. Set
`issuerDashboard.sessionSecret` to a stable value in production so sessions
survive restarts and span replicas.

## Seeding at deploy time (issuer-seeder)

Independently of the dashboard, definitions can be seeded automatically on
install/upgrade by the **issuer-seeder** Helm hook Job (which runs
`initialize_issuer.py`). This shares no runtime with the dashboard; see
[`docs/auto-seeding.md`](auto-seeding.md) for the definition format and
`issuerSeeder.autoSeed` / `issuerSeeder.definitions` values.
