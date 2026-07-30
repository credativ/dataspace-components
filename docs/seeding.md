# Seeding Dashboards

The Dataspace provides two browser-based dashboards that allow administrators to configure the Issuer Service and IdentityHub instances without directly accessing the REST APIs.

## Issuer Seeder Dashboard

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

---

## Participant Seeder Dashboard

The Participant Seeder Dashboard runs alongside the EDC Connector (in the `edc-connector` chart) and provides a web UI for managing a connector's IdentityHub instance.

### Features

- **Configuration** — Set the participant domain, API key, participant DID, and issuer DID; values are pre-filled from environment variables.
- **Participants** — Create, list, and delete participant entries in the IdentityHub.
- **Credentials** — View issued credentials for a participant and request new credentials from the issuer (including placeholder substitution for DIDs and domain).
- **DID Documents** — Query DID documents and update service endpoints.
- **Local Request Files** — Save and reuse credential request templates as JSON files.

### Enabling (Helm)

```yaml
# charts/connector/values.yaml
participantSeeder:
  enabled: true
  ingress:
    enabled: true
    hostname: "my-connector.example.com"
    subpath: "/participant-seeder"
    tls: true
  # Optional: override issuer DID if different from edc.trustedIssuers
  issuerDID: "did:web:issuer.example.com"
```

The dashboard is then available at `https://<hostname>/participant-seeder`.

### Authentication

The dashboard supports optional session-based authentication. Set a password to enable a login form that protects all pages and API endpoints:

```yaml
participantSeeder:
  dashboard:
    user: "admin"          # login username (default: "admin")
    password: "changeit"   # leave empty to disable authentication
    sessionSecret: ""      # optional: fixed secret for cookie signing (random per restart if unset)
```

When `password` is empty, authentication is disabled and the dashboard is accessible without logging in. The session expires after 24 hours.

