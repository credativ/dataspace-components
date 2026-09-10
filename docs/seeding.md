# Issuer Seeder Dashboard

The Dataspace provides a browser-based Issuer Seeder Dashboard that lets administrators configure the Issuer Service without directly accessing its REST APIs.

> **Note:** A companion Participant Seeder web UI used to exist alongside the EDC Connector. It is no longer deployed (the chart wiring was removed); its functionality now lives in the main [Dashboard](../edc-dashboard) (see [`docs/edc-dashboard/init-user.md`](edc-dashboard/init-user.md)). Participant seeding at deploy time is handled by the auto-seeding Job — see [`docs/auto-seeding.md`](auto-seeding.md).

The Issuer Seeder Dashboard runs as a dedicated container alongside the Issuer Service (in the `dataspace-core` chart) and provides a web UI for managing the Issuer Service.

### Features

- **Configuration** — Set the issuer domain, API key, and issuer DID once; values are pre-filled from environment variables.
- **Issuers** — Create, list, and delete issuer participants.
- **Attestations** — Create, query, and delete attestations for the configured issuer.
- **Credential Definitions** — Create, update, and delete Verifiable Credential types.
- **Issued Credentials** — View all issued credentials and revoke, suspend, or resume individual credentials.
- **Holder Management** — Create, update, and list participant holders.
- **Local Definition Files** — Edit and save JSON definition files for attestations, credentials, and participants directly in the dashboard.

### Enabling (Helm)

```yaml
# charts/dataspace-core/values.yaml
issuerSeeder:
  enabled: true
  ingress:
    enabled: true
    hostname: "my-dataspace.example.com"
    subpath: "/issuer-seeder"
    tls: true
```

The dashboard is then available at `https://<hostname>/issuer-seeder`.

### Authentication

The dashboard supports optional session-based authentication. Set a password to enable a login form that protects all pages and API endpoints:

```yaml
issuerSeeder:
  dashboard:
    user: "admin"          # login username (default: "admin")
    password: "changeit"   # leave empty to disable authentication
    sessionSecret: ""      # optional: fixed secret for cookie signing (random per restart if unset)
```

When `password` is empty, authentication is disabled and the dashboard is accessible without logging in. The session expires after 24 hours.

