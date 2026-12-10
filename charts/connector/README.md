# edc-connector

Helm chart for deploying an EDC Connector with Identity Hub per dataspace participant.

**Chart version:** see [`Chart.yaml`](Chart.yaml) | **EDC version:** 0.14.1  
**Installed:** once per participant

## Overview

This chart deploys all services needed for one participant to operate in an EDC-based dataspace:

| Component | Description |
|-----------|-------------|
| **EDC Connector** | Eclipse Dataspace Connector handling data transfer and policy negotiation |
| **Identity Hub** | Manages participant identity, Verifiable Credentials, and DID document |
| **PostgreSQL** | CloudNative-PG cluster shared by the Identity Hub and the EDC Dashboard |
| **OpenBao** | Secret store per participant; auto-initialized via `postStart` hook |
| **EDC Dashboard** | *(optional)* Web UI for managing the connector **and** the Identity Hub (participants, credentials, DID documents). Uses the shared CloudNative-PG cluster |
| **Participant Seeder** | *(optional)* CLI Job that seeds participant credential requests into the Identity Hub (the former seeder web UI is now part of the EDC Dashboard) |
| **Jaeger** | *(optional)* All-in-one distributed tracing backend |

## Prerequisites

- Kubernetes cluster with the [CloudNative-PG operator](https://github.com/cloudnative-pg/charts) installed
- A running `dataspace-core` installation with the participant's membership seeded
- Helm dependencies fetched:

  ```bash
  cd charts/connector
  helm dependency update
  ```

- The EDC Dashboard needs no extra database operator: it provisions a
  `Database`/`DatabaseRole` on the connector's shared CloudNative-PG cluster
  (same pattern as the Identity Hub).

## Installation

```bash
helm upgrade --install edc . \
  --namespace aas-dataspace-<participant> \
  --create-namespace \
  -f values/values.<participant>.yaml
```

## Values to Set

The chart does not fail-fast on missing values — every value has a default or is derived. For a
real deployment you should still set the values below: the hostnames and secrets have insecure
placeholder defaults, while the identity values are derived automatically from
`identityHub.ingress.hostname`/`subpath` when left empty (see comments in `values.yaml`).

### EDC Connector

| Value | Description |
|-------|-------------|
| `edc.x_api_key` | API key for the EDC management endpoint (default `changeit` — override) |
| `edc.oauth2Token` | OAuth2 client secret for STS authentication (default `changeit` — override) |
| `edc.trustedIssuers` | Comma-separated list of trusted issuer DIDs |
| `ingress.hostname` | Public hostname for the EDC Connector |
| `edc.participent_id` | DID of this participant. Derived from `identityHub.ingress.hostname` if empty |
| `edc.issuerID` | DID of the trusted issuer. Derived from `participent_id` if empty |
| `edc.stsTokenURL` | STS token endpoint URL. Derived from the Identity Hub hostname if empty |
| `edc.oauthClientID` | OAuth2 client ID. Derived from `participent_id` if empty |
| `edc.oauthClientSecretAlias` | OpenBao alias of the OAuth2 client secret. Derived from `participent_id` if empty |

### Identity Hub

| Value | Description |
|-------|-------------|
| `identityHub.superuserKey` | Admin credentials in `base64(user).base64(password)` format |
| `identityHub.ingress.hostname` | Public hostname for the Identity Hub |

## Key Values Reference

### EDC Connector

| Value | Default | Description |
|-------|---------|-------------|
| `edc.participent_id` | `""` | Participant DID. Derived from `identityHub.ingress.hostname` if empty |
| `edc.x_api_key` | `changeit` | Management API key. Override for production |
| `edc.oauth2Token` | `changeit` | OAuth2 client secret. Override for production |
| `edc.issuerID` | `""` | Trusted issuer DID. Derived from `participent_id` if empty |
| `edc.stsTokenURL` | `""` | STS token URL. Derived from the Identity Hub hostname if empty |
| `edc.oauthClientID` | `""` | OAuth2 client ID. Derived from `participent_id` if empty |
| `edc.oauthClientSecretAlias` | `""` | OpenBao alias for OAuth2 secret. Derived from `participent_id` if empty |
| `edc.trustedIssuers` | `did:web:issuer:path` | Comma-separated trusted issuer list |
| `edc.customCaCertificates` | `{}` | Additional CA certificates (filename → PEM) |
| `edc.clientCertificate.data` | `""` | PKCS12 client cert for mTLS outbound (base64) |
| `edc.additionalJvmArgs` | `""` | Extra JVM flags, e.g. `-Dtrust_all_cert=true` |
| `edc.arguments` | `""` | Extra connector arguments, e.g. `--log-level=debug` |

### EDC Connector — Ingress

| Value | Default | Description |
|-------|---------|-------------|
| `ingress.enabled` | `true` | Enable Ingress |
| `ingress.hostname` | `connector.example.com` | **Required.** Public hostname |
| `ingress.subpath` | `""` | Optional path prefix, e.g. `/participant/edc` |
| `ingress.className` | `""` | Ingress class, e.g. `nginx` |
| `ingress.tls` | `true` | Enable TLS |
| `ingress.tlsCertificate` | `""` | Existing TLS Secret name (leave empty to let cert-manager handle it) |
| `ingress.annotations` | `{}` | Additional Ingress annotations |

### EDC Connector — Exposed Services

| Service | Port | Path |
|---------|------|------|
| Web API | `19191` | `/api` |
| Control | `19192` | `/control` |
| Management | `19193` | `/management` |
| Protocol (DSP) | `19194` | `/protocol` |
| Public | `19291` | `/public` |

### Identity Hub

| Value | Default | Description |
|-------|---------|-------------|
| `identityHub.superuserKey` | `c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo=` | **Required.** Admin credentials |
| `identityHub.didWebUseHttps` | `true` | Use HTTPS in DID service endpoints |
| `identityHub.customCaCertificates` | `{}` | Additional CA certificates (filename → PEM) |
| `identityHub.clientCertificate.data` | `""` | PKCS12 client cert for mTLS outbound (base64) |
| `identityHub.arguments` | `""` | Extra connector arguments |
| `identityHub.ingress.hostname` | `connector.example.com` | **Required.** Public hostname |
| `identityHub.ingress.subpath` | `""` | Optional path prefix, e.g. `/participant` |
| `identityHub.ingress.tls` | `true` | Enable TLS |
| `identityHub.ingress.tlsCertificate` | `""` | Existing TLS Secret name |

### Identity Hub — Exposed Services

| Service | Port | Path |
|---------|------|------|
| Web API | `7080` | `/api` |
| Identity | `7081` | `/api/identity` |
| Credentials | `7082` | `/api/credentials` |
| DID | `7083` | `/` |
| STS | `7084` | `/api/sts` |

### Database (CloudNative-PG)

| Value | Default | Description |
|-------|---------|-------------|
| `database.instances` | `1` | Number of PostgreSQL replicas |
| `database.storage.size` | `10Gi` | PVC size per instance |

### OpenBao

OpenBao is initialized automatically via a `postStart` lifecycle hook. On first start, the hook initializes OpenBao, generates an application token, and writes all credentials to the `<release>-openbao-credentials` Secret. On subsequent restarts, the hook reads the unseal key from that Secret and unseals OpenBao automatically.

| Value | Default | Description |
|-------|---------|-------------|
| `openbao.server.extraEnvironmentVars.BAO_AUTO_UNSEAL` | `true` | Automatically unseal OpenBao on restart using stored credentials |
| `openbao.server.extraEnvironmentVars.BAO_INIT_SECRET_NAME` | *(derived)* | Override the auto-derived Secret name (default: `<release>-openbao-credentials`) |

Retrieve OpenBao credentials after installation:

```bash
# Unseal key and root token
kubectl get secret -n <namespace> <release>-openbao-credentials \
  -o jsonpath='{.data.unseal-key}' | base64 -d && echo
kubectl get secret -n <namespace> <release>-openbao-credentials \
  -o jsonpath='{.data.root-token}' | base64 -d && echo

# Application token (used by EDC Connector and Identity Hub)
kubectl get secret -n <namespace> <release>-openbao-credentials \
  -o jsonpath='{.data.EDC_VAULT_HASHICORP_TOKEN}' | base64 -d && echo
```

### OpenTelemetry & Jaeger

Both the EDC Connector and the Identity Hub are instrumented with the OpenTelemetry Java Agent. Traces are exported via OTLP/gRPC.

| Value | Default | Description |
|-------|---------|-------------|
| `opentelemetry.enabled` | `false` | Enable OTEL instrumentation for both EDC Connector and Identity Hub |
| `opentelemetry.jaegerEndpoint` | `""` | OTLP/gRPC endpoint for trace export (only used when `jaeger.enabled=false`) |
| `opentelemetry.metricsPort` | `9464` | Port for Prometheus metrics scraping |
| `opentelemetry.serviceName` | `edc-connector` | OTEL service name for the EDC Connector |
| `opentelemetry.identityHub.serviceName` | `identity-hub` | OTEL service name for the Identity Hub |
| `opentelemetry.serviceMonitor.enabled` | `false` | Create a Prometheus Operator `ServiceMonitor` |
| `jaeger.enabled` | `false` | Deploy Jaeger all-in-one as a subchart in the same namespace |

When `jaeger.enabled: true`, the OTLP endpoint is automatically derived from the release name — no manual `opentelemetry.jaegerEndpoint` override needed.

> **Important:** Tracing is disabled by default (`opentelemetry.enabled: false`). To enable it, either:
> - Set `opentelemetry.enabled: true` **and** `jaeger.enabled: true` to deploy Jaeger in the same namespace (endpoint auto-derived)
> - Set `opentelemetry.enabled: true` **and** `opentelemetry.jaegerEndpoint` to point to an existing OTLP collector

### EDC Dashboard (optional)

Enable with `edcDashboard.enabled: true`. The dashboard is a TypeScript SPA (React)
served by a Fastify backend; it stores its own data (users, settings, cached
agreements, credential-request templates, sessions) in a `edcdashboard` database on
the connector's shared CloudNative-PG cluster — no separate database or operator
required. It also embeds the former Participant-Seeder web UI (Identity Hub
participants, credentials, DID documents).

| Value | Default | Description |
|-------|---------|-------------|
| `edcDashboard.enabled` | `false` | Enable the dashboard |
| `edcDashboard.basePath` | `/` | Base path of the web application |
| `edcDashboard.initialUser.email` | `test@test.com` | Initial admin email (created on first startup) |
| `edcDashboard.initialUser.username` | `test` | Initial admin username |
| `edcDashboard.initialUser.password` | `test` | Initial admin password (bcrypt-hashed at runtime) |
| `edcDashboard.edcProvider.baseURL` | `""` | Override EDC provider URL; derived from `ingress.hostname` if empty |
| `edcDashboard.ingress.enabled` | `false` | Enable Ingress for the dashboard |
| `edcDashboard.ingress.hostname` | `edc-dashboard.local` | Dashboard hostname |
| `edcDashboard.ingress.subpath` | `""` | Dashboard path prefix |

> [!WARNING]
> **Renamed from `edcSystem` (breaking change).** The value key `edcSystem` is now
> `edcDashboard`, the generated Kubernetes resource-name suffix `-edc-system` is now
> `-edc-dashboard`, and the Postgres database/role `edcsystem` is now `edcdashboard`.
> On `helm upgrade` of an existing install the dashboard's Deployment, Service and
> Secrets are recreated under the new names, and a new empty `edcdashboard` database
> is provisioned — data in the old `edcsystem` database is **not** migrated
> automatically. Migrate the data (e.g. `pg_dump`/`pg_restore`) before or after the
> upgrade if you need to preserve it, and update any custom values files that still
> use `edcSystem.*`.

### Participant Seeder (optional)

Registers the connector's DID as a participant in the Identity Hub and submits credential
requests to the Issuer Service. The former web UI was removed and folded into the Dashboard
(`edcDashboard`); only the CLI seeding Job remains, run as a `post-install,post-upgrade` Helm hook.

| Value | Default | Description |
|-------|---------|-------------|
| `participantSeeder.autoSeed.enabled` | `false` | Run the seeder once after install/upgrade via a Helm hook Job |
| `participantSeeder.definitions.requests` | `[]` | Credential requests to submit; each entry is mounted as a JSON file |
| `participantSeeder.issuerDID` | `""` | Override issuer DID (defaults to `edc.trustedIssuers`) |
| `participantSeeder.ingress.hostname` | `""` | Override the hostname the seeder targets (falls back to `identityHub.ingress.hostname`) |
| `participantSeeder.trustedCaCertPem` | `""` | Additional CA certificate the seeder should trust (e.g. self-signed test clusters) |
| `participantSeeder.x509Strict` | `true` | Strict RFC 5280 certificate checks in the seeder; set to `false` for a CA whose certificates lack e.g. the Authority Key Identifier |

See [`docs/auto-seeding.md`](../../docs/auto-seeding.md) for usage.

## Minimal values.yaml Example

```yaml
imagePullSecrets:
  - name: regcred

edc:
  participent_id: "did:web:example.com:participant"
  x_api_key: "my-api-key"
  oauth2Token: "my-oauth2-client-secret"
  issuerID: "did:web:dataspace-core.example.com:issuer"
  stsTokenURL: "https://dataspace-core.example.com/api/sts/token"
  oauthClientID: "did:web:example.com:participant"
  oauthClientSecretAlias: "did:web:example.com:participant-sts-client-secret"
  trustedIssuers: "did:web:dataspace-core.example.com:issuer"

ingress:
  enabled: true
  className: "nginx"
  hostname: "example.com"
  subpath: "/participant/edc"
  tls: true
  annotations:
    cert-manager.io/cluster-issuer: "letsencrypt"

identityHub:
  superuserKey: "dXNlcg==.cGFzc3dvcmQ="
  ingress:
    hostname: "example.com"
    subpath: "/participant"
    tls: true
    annotations:
      cert-manager.io/cluster-issuer: "letsencrypt"

opentelemetry:
  serviceMonitor:
    enabled: false  # set true if Prometheus Operator is installed

jaeger:
  enabled: true  # deploys Jaeger in the same namespace; endpoint is auto-derived
```

## Testing

### Unit Tests (no cluster required)

Renders all templates locally and asserts on ports, probes, selectors, conditionals, and the `otlpEndpoint` helper.

```bash
# Install plugin once
helm plugin install https://github.com/helm-unittest/helm-unittest --version v0.7.1 --verify=false

helm unittest charts/connector
```

Test suites in `tests/`:

| File | What is tested |
|---|---|
| `deployment_test.yaml` | Image, ports (19191, 19193), probes, volume conditionals |
| `service_selector_test.yaml` | Selector consistency EDC + Identity Hub |
| `edc_dashboard_toggle_test.yaml` | `edcDashboard.enabled` and `participantSeeder.enabled` |
| `jaeger_toggle_test.yaml` | `edc-connector.otlpEndpoint` helper (static vs. release-name derived) |

### In-Cluster Health Checks

After `helm install` / `helm upgrade`, curl-based test pods verify the liveness endpoints of the running services:

```bash
helm test <release-name> -n <namespace> --logs --timeout 5m
```

Endpoints checked:
- EDC Connector: `GET /api/check/liveness` (port 19191)
- Identity Hub: `GET /api/check/liveness` (port 7080)

## Post-Installation

After deployment, seed the participant's credentials and keys into the Identity Hub using the participant seeder script or the Participant Seeder dashboard:

```bash
# See seeders/participant-seeder for details
```

## Upgrading

### From versions using `edc.vaultToken` / `identityHub.vaultToken`

The OpenBao token is no longer configured via `values.yaml`. It is generated automatically on
first start and stored in the `<release>-openbao-credentials` Secret under the key
`EDC_VAULT_HASHICORP_TOKEN`.

Before running `helm upgrade`, create the new Secret with the existing token:

```bash
OLD_TOKEN=$(kubectl get secret openbao-token -n <namespace> \
  -o jsonpath='{.data.EDC_VAULT_HASHICORP_TOKEN}' | base64 -d)

kubectl create secret generic <release>-openbao-credentials -n <namespace> \
  --from-literal=EDC_VAULT_HASHICORP_TOKEN="${OLD_TOKEN}"
```

After a successful upgrade, the `openbao-token` Secret is no longer used and can be removed:

```bash
kubectl delete secret openbao-token -n <namespace>
```
