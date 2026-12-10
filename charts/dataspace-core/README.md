# dataspace-core

Helm chart for the central dataspace services in an EDC-based dataspace.

**Chart version:** see [`Chart.yaml`](Chart.yaml) | **EDC version:** 0.14.1  
**Installed:** once per dataspace

## Overview

This chart deploys the shared infrastructure that all dataspace participants rely on:

| Component | Description |
|-----------|-------------|
| **Issuer Service** | EDC-based credential issuer; manages participant memberships, issues Verifiable Credentials, and serves the issuer DID document |
| **PostgreSQL** | CloudNative-PG cluster for the Issuer Service |
| **OpenBao** | Secret store; auto-initialized via `postStart` hook |
| **Jaeger** | *(optional)* All-in-one distributed tracing backend |

## Prerequisites

- Kubernetes cluster with the [CloudNative-PG operator](https://github.com/cloudnative-pg/charts) installed:

  ```bash
  helm upgrade --install cnpg \
    --namespace cnpg-system \
    --create-namespace \
    cnpg/cloudnative-pg
  ```

- Helm dependencies fetched:

  ```bash
  cd charts/dataspace-core
  helm dependency update
  ```

## Installation

```bash
helm upgrade --install dataspace-core . \
  --namespace aas-dataspace-core \
  --create-namespace \
  -f values/values.example.yaml
```

## Required Values

The chart fails fast (via a Helm `fail`) only on this value:

| Value | Description | How to generate |
|-------|-------------|-----------------|
| `issuerservice.superuserKey` | Admin credentials in `base64(user).base64(password)` format | `printf '%s.%s' "$(echo -n 'user' \| base64)" "$(echo -n 'password' \| base64)"` |

You should also set `ingress.hostname` for any real deployment — it determines the issuer DID
(`did:web:<hostname>:<didSubpath>`). It is **not** fail-fast: it defaults to the placeholder
`connector.example.com`.

## Key Values Reference

### Issuer Service

| Value | Default | Description |
|-------|---------|-------------|
| `issuerservice.superuserKey` | `""` | **Required.** Admin credentials |
| `issuerservice.didWebUseHttps` | `true` | Use HTTPS in DID service endpoints |
| `issuerservice.didSubpath` | `"/issuer"` | Subpath used to construct the issuer DID; `/issuer` → `did:web:<hostname>:issuer` |
| `issuerservice.customCaCertificates` | `{}` | Additional CA certificates to trust (filename → PEM content) |
| `issuerservice.clientCertificate.data` | `""` | PKCS12 client certificate for mTLS outbound (base64-encoded) |
| `issuerservice.arguments` | `""` | Extra JVM arguments, e.g. `--log-level=debug` |

### Issuer Dashboard

An optional web UI (React/Fastify, own PostgreSQL database) for managing the
Issuer Service — issuers, attestation/credential definitions, holders, issued
credentials, and reusable definition templates. Successor of the former
issuer-seeder web UI. See [`docs/seeding.md`](../../docs/seeding.md) for usage.

| Value | Default | Description |
|-------|---------|-------------|
| `issuerDashboard.enabled` | `false` | Deploy the Issuer Dashboard |
| `issuerDashboard.basePath` | `"/"` | URL prefix the SPA + API are served under |
| `issuerDashboard.issuerDomain` | `""` | Override the Issuer Service identity-API base URL (derived from ingress otherwise) |
| `issuerDashboard.adminDomain` | `""` | Override the Issuer Service admin-API base URL (defaults to the issuer domain) |
| `issuerDashboard.initialUser` | `{...}` | Initial admin login, created on first startup if no users exist |
| `issuerDashboard.sessionSecret` | `""` | Secret for signing session cookies; set a stable value in production |
| `issuerDashboard.ingress.enabled` | `false` | Enable Ingress for the dashboard |
| `issuerDashboard.ingress.hostname` | `""` | Hostname for the dashboard (falls back to `ingress.hostname`) |
| `issuerDashboard.ingress.tls` | `true` | Enable TLS |

### Issuer Seeder (deploy-time seeding)

A one-shot Helm hook Job that seeds definitions into the Issuer Service on
install/upgrade (`initialize_issuer.py`). No long-running dashboard — the UI now
lives in `issuerDashboard` above. See [`docs/auto-seeding.md`](../../docs/auto-seeding.md).

| Value | Default | Description |
|-------|---------|-------------|
| `issuerSeeder.autoSeed.enabled` | `false` | Run the seeder Job after install/upgrade |
| `issuerSeeder.definitions.participants` | `[]` | Participant/holder definitions to seed |
| `issuerSeeder.definitions.attestations` | `[]` | Attestation definitions to seed |
| `issuerSeeder.definitions.credentials` | `[]` | Credential definitions to seed |
| `issuerSeeder.issuerHostname` | `""` | Override the ISSUER_DOMAIN host the seeder targets |
| `issuerSeeder.adminDomain` | `""` | Override the admin-API target of the seeder |
| `issuerSeeder.trustedCaCertPem` | `""` | Extra CA PEM the seeder should trust |
| `issuerSeeder.x509Strict` | `true` | Strict RFC 5280 certificate checks in the seeder; set to `false` for a CA whose certificates lack e.g. the Authority Key Identifier |

### Ingress

| Value | Default | Description |
|-------|---------|-------------|
| `ingress.enabled` | `true` | Enable Ingress for the Issuer Service |
| `ingress.hostname` | `connector.example.com` | **Required.** Public hostname |
| `ingress.className` | `""` | Ingress class (e.g. `nginx`) |
| `ingress.tls` | `true` | Enable TLS |
| `ingress.annotations` | `{}` | Additional Ingress annotations |

The issuer DID is derived as `did:web:<ingress.hostname>:<issuerservice.didSubpath>` (slashes become colons). With the default `didSubpath` of `/issuer` the DID is `did:web:<hostname>:issuer`.

### Database (CloudNative-PG)

| Value | Default | Description |
|-------|---------|-------------|
| `database.instances` | `1` | Number of PostgreSQL replicas |
| `database.storage.size` | `10Gi` | PVC size per instance |

Membership is not backed by a database table. The `membership` attestation source
derives the `holderIdentifier` claim (the holder's DID) directly at issuance time, so
issuing a `MembershipCredential` to a holder is what makes it a member — no per-holder
seed data is required.

### OpenBao

OpenBao is initialized automatically via a `postStart` lifecycle hook. On first start, the hook initializes OpenBao, generates an application token, and writes all credentials to the `<release>-openbao-credentials` Secret. On subsequent restarts, the hook reads the unseal key from that Secret and unseals OpenBao automatically.

| Value | Default | Description |
|-------|---------|-------------|
| `openbao.server.extraEnvironmentVars.BAO_AUTO_UNSEAL` | `true` | Automatically unseal OpenBao on restart using stored credentials |
| `openbao.server.extraEnvironmentVars.BAO_INIT_SECRET_NAME` | *(derived)* | Override the auto-derived Secret name (default: `<release>-openbao-credentials`) |

After installation, retrieve the OpenBao credentials:

```bash
# Unseal key and root token
kubectl get secret -n <namespace> <release>-openbao-credentials \
  -o jsonpath='{.data.unseal-key}' | base64 -d && echo
kubectl get secret -n <namespace> <release>-openbao-credentials \
  -o jsonpath='{.data.root-token}' | base64 -d && echo

# Application token (used by the Issuer Service)
kubectl get secret -n <namespace> <release>-openbao-credentials \
  -o jsonpath='{.data.EDC_VAULT_HASHICORP_TOKEN}' | base64 -d && echo
```

### OpenTelemetry & Jaeger

The Issuer Service is instrumented with the OpenTelemetry Java Agent. Traces are exported via OTLP/gRPC; metrics are exposed on a Prometheus scrape endpoint.

| Value | Default | Description |
|-------|---------|-------------|
| `opentelemetry.enabled` | `false` | Enable OTEL instrumentation |
| `opentelemetry.otlpEndpoint` | `""` | OTLP/gRPC endpoint for trace export (only used when `jaeger.enabled=false`) |
| `opentelemetry.metricsPort` | `9464` | Port for Prometheus metrics scraping |
| `opentelemetry.serviceName` | `issuer-service` | OTEL service name |
| `opentelemetry.serviceMonitor.enabled` | `false` | Create a Prometheus Operator `ServiceMonitor` |
| `jaeger.enabled` | `false` | Deploy Jaeger all-in-one as a subchart |

> **Important:** Tracing is disabled by default (`opentelemetry.enabled: false`). To enable it, set
> `opentelemetry.enabled: true` and choose a trace backend:
>
> - Set `jaeger.enabled: true` to deploy Jaeger in the same namespace (endpoint auto-derived from the release name), or
> - Set `opentelemetry.otlpEndpoint` to point to an existing OTLP collector.

### Exposed Services

| Service | Port | Path |
|---------|------|------|
| Web API | `10010` | `/api` |
| STS | `10011` | `/api/sts` |
| Issuance | `10012` | `/api/issuance` |
| Admin | `10013` | `/api/admin` |
| Version | `10014` | `/.well-known/api` |
| Identity | `10015` | `/api/identity` |
| DID | `10016` | `/` |
| Status List | `6666` | `/statuslist` |
| Metrics | `9464` | *(Prometheus scrape, not behind Ingress)* |

## Minimal values.yaml Example

```yaml
imagePullSecrets:
  - name: regcred

issuerservice:
  superuserKey: "dXNlcg==.cGFzc3dvcmQ="  # base64(user).base64(password)

ingress:
  enabled: true
  className: "nginx"
  hostname: "dataspace-core.example.com"
  tls: true
  annotations:
    cert-manager.io/cluster-issuer: "letsencrypt"

opentelemetry:
  enabled: true  # off by default; must be set to export traces
  otlpEndpoint: "http://dataspace-core-jaeger-collector.aas-dataspace-core.svc.cluster.local:4317"
  serviceMonitor:
    enabled: false  # set true if Prometheus Operator is installed
```

## Testing

### Required-Values Validation (no plugin)

Verifies that missing required fields fail fast with a descriptive error message:

```bash
bash charts/test-required-values.sh
```

### Unit Tests (no cluster required)

Renders all templates locally and asserts on ports, probes, selectors, and conditionals.

```bash
# Install plugin once
helm plugin install https://github.com/helm-unittest/helm-unittest --version v0.7.1 --verify=false

helm unittest charts/dataspace-core
```

Test suites in `tests/`:

| File | What is tested |
|---|---|
| `deployment_test.yaml` | Image, ports (10010), probes, volume conditionals |
| `service_selector_test.yaml` | Selector consistency for the Issuer Service |
| `issuer_seeder_definitions_test.yaml` | Seeder Job/ConfigMap rendering from `issuerSeeder.definitions` |
| `issuer_dashboard_toggle_test.yaml` | `issuerDashboard.enabled` on/off + config secret |

### In-Cluster Health Checks

After `helm install` / `helm upgrade`, curl-based test pods verify the liveness endpoints of the running services:

```bash
helm test <release-name> -n <namespace> --logs --timeout 5m
```

Endpoints checked:
- Issuer Service: `GET /api/check/liveness` + `/check/readiness` (port 10010)

## Post-Installation

After deployment, seed the participant memberships using the issuer-seeder auto-seed Job / script, or interactively via the Issuer Dashboard:

```bash
# See seeders/issuer-seeder for details
```

Each dataspace participant must be registered before their EDC connector can operate.

## Upgrading

### From versions using `issuerservice.vaultToken`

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
