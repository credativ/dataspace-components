# Dataspace Components

Reusable building blocks for running an [Eclipse Dataspace Components (EDC)](https://eclipse-edc.github.io/docs/) based dataspace: a connector, a management dashboard, seeder tools, and Helm charts for Kubernetes deployment. Includes an optional integration with [BaSyx Asset Administration Shells (AAS)](https://www.eclipse.org/basyx/) for exposing digital-twin data as dataspace assets.

---

## Architecture Overview

```mermaid
graph TB
    User(["Browser / User"])

    subgraph Seeders["Initialization Scripts (Python)"]
        IS_S["Issuer Seeder"]
        PS["Participant Seeder"]
        PRS["Provider Seeder"]
    end

    subgraph Dashboard["Dashboard (TypeScript · :8080)"]
        DS["React SPA + Fastify"]
        PGD[("PostgreSQL<br/>(shared CNPG cluster)")]
        DS --- PGD
    end

    subgraph DataspaceCore["Dataspace Core (once per dataspace)"]
        ISS["Issuer Service<br/>(:9876)"]
        RS["Registration Service"]
    end

    subgraph Provider["Provider Connector (Java · :19191–19194)"]
        PC["Connector"]
        IHP["Identity Hub<br/>(:19292–19295)"]
        PC --- IHP
    end

    subgraph Consumer["Consumer Connector (Java · :29191–29194)"]
        CC["Connector"]
        IHC["Identity Hub<br/>(:29292–29295)"]
        CC --- IHC
    end

    subgraph BaSyx["BaSyx — optional, external installation"]
        KC["Keycloak (OAuth2 / RBAC)"]
        AAS["AAS Environment"]
        REG["AAS Registry"]
        SREG["Submodel Registry"]
        DISC["AAS Discovery"]
    end

    User -->|"HTTP"| DS
    DS -->|"Management API"| PC
    DS -->|"Management API"| CC
    PC <-->|"Dataspace Protocol (DSP)"| CC
    PC -->|"mTLS · OAuth2"| AAS
    KC -->|"issues tokens"| PC
    KC -->|"issues tokens"| CC
    KC -->|"secures"| AAS
    ISS -->|"issues VCs"| IHP
    ISS -->|"issues VCs"| IHC
    IS_S -->|"seed"| ISS
    PS -->|"seed"| IHP
    PS -->|"seed"| IHC
    PRS -->|"seed assets/policies/contracts"| PC
```

The project consists of four core areas:

- **Connector** — Java-based dataspace connector (provider & consumer) with Identity Hub and Issuer Service
- **Dashboard** — TypeScript dashboard (React SPA + Fastify backend, PostgreSQL) for managing assets, policies, contracts, and transfers
- **Seeders** — Python tools to bootstrap issuer, participant, and provider configuration
- **BaSyx** (optional, external installation) — AAS infrastructure including AAS Environment, Registry, Discovery Service, and Keycloak for OAuth2/RBAC

---

## Project Structure

| Directory | Description |
|---|---|
| [`connector/`](connector/) | Java-based EDC connector (provider + consumer, Identity Hub, Issuer Service) |
| [`dashboard/`](dashboard/) | TypeScript dashboard (React SPA + Fastify backend, PostgreSQL) |
| [`seeders/`](seeders/) | Seeder tools (issuer, participant, provider) |
| [`charts/`](charts/) | Kubernetes Helm charts for deployment |
| [`docs/`](docs/) | Architecture, quick-start, and policy documentation |
| [`hack/`](hack/) | Ad-hoc scripts for local testing |

---

## Prerequisites

- **Java 17+** and **Gradle** — to build the connector
- **Node.js 24+** — to build and run the dashboard
- **PostgreSQL** — database for the dashboard (provisioned by CloudNativePG in Kubernetes)
- **BaSyx installation** (optional) — externally operated: AAS Environment, AAS Registry, Submodel Registry, AAS Discovery, Keycloak — only required if you use the BaSyx integration

---

## Dashboard

The dashboard provides a web-based interface for managing dataspace operations.

### Features

- **Dashboard metrics** — start page shows live counts for assets, policies, contract definitions, and agreements, plus a transfer process status chart (Active / Completed / Terminated / Error)
- **Asset management** — create and manage assets, optionally sourced from a BaSyx AAS repository
- **Policy management** — define and manage access policies
- **Contract management** — create contract definitions and manage contracts
- **Catalog & negotiation** — query external provider catalogs and conduct contract negotiations
- **Transfers** — initiate and monitor data transfers, including request/response details and cURL export
- **User management** — user registration, authentication, and role management

### Configuration

Copy [`dashboard/.env.example`](dashboard/.env.example) to `dashboard/.env` and fill in real values (in Kubernetes these are injected as environment variables from the chart, not from a `.env` file):

| Variable | Description |
|---|---|
| `PORT` | HTTP port (local default `3005`; the container image uses `8080`) |
| `BASE_PATH` | URL prefix (e.g. `/edc-dashboard`) |
| `SESSION_SECRET` | Secret for signing session cookies |
| `DATABASE_URL` | PostgreSQL connection string (or set the individual `PG*` vars) |
| `API_KEY` | API key for the connector management API |
| `ASSET_URL` | Provider connector: asset management endpoint |
| `POLICY_URL` | Provider connector: policy endpoint |
| `CONTRACT_URL` | Provider connector: contract endpoint |
| `CATALOG_URL` | Consumer connector: catalog endpoint |
| `CONTRACT_NEGOTIATION_URL` | Consumer connector: contract negotiation endpoint |
| `AGREEMENTS_URL` | Consumer connector: contract agreements endpoint |
| `TRANSFER_PROCESS_URL` | Consumer connector: transfer process endpoint |
| `TRANSFER_INFO_URL` | Consumer connector: EDR info endpoint |
| `BASYX_SERVER_URL` | Optional: BaSyx AAS server for the asset-creation form |
| `INIT_USER_EMAIL` / `INIT_USER_PASSWORD` / `INIT_USER_NAME` | Initial admin user, created on first startup if no users exist |

---

## Connector

The connector handles communication between provider and consumer connectors.
For details on the architecture and available extensions, see [`connector/README.md`](connector/README.md).

### Build

Build the connector JAR:

```bash
# Build the connector only
./gradlew edc-connector:build

# Build the entire project (skipping tests and Checkstyle)
./gradlew clean build -x checkstyleMain -x checkstyleTest -x checkstyleTestFixtures
```

The generated artifact is located at:
[`connector/edc-connector/build/libs/connector.jar`](connector/edc-connector/build/libs/)

### Running the Connectors

Run the following commands from the [`connector/`](connector/) directory. The sample configuration expects a local PKCS12 keystore, which is not shipped in this repository — generate a self-signed one for local testing:

```bash
keytool -genkeypair -alias connector -keyalg RSA -keysize 2048 -validity 365 \
  -keystore edc-connector/config/certs/cert.pfx -storetype PKCS12 \
  -storepass <keystore-password> \
  -dname "CN=localhost, OU=Dev, O=Example, L=City, ST=State, C=US"
```

**Provider:**
```bash
java "-Dedc.keystore=edc-connector/config/certs/cert.pfx" \
     "-Dedc.keystore.password=<keystore-password>" \
     "-Dedc.fs.config=edc-connector/config/configuration/provider-configuration.properties" \
     -jar edc-connector/build/libs/connector.jar
```

**Consumer** (separate terminal):
```bash
java "-Dedc.keystore=edc-connector/config/certs/cert.pfx" \
     "-Dedc.keystore.password=<keystore-password>" \
     "-Dedc.fs.config=edc-connector/config/configuration/consumer-configuration.properties" \
     -jar edc-connector/build/libs/connector.jar
```

### OAuth2.0

If the connector's data sources are OAuth2.0-protected (e.g. a BaSyx installation secured by Keycloak), client credentials can be passed at connector startup:

```bash
-Dedc.oauth.clientSecretKey=<client-secret>
```

---

## Deployment (Kubernetes)

Helm charts are available for Kubernetes deployment. For installation instructions covering Dataspace Core, Connector/Identity-Hub, and the Dashboard, see [`charts/README.md`](charts/README.md).

Container images and Helm charts (OCI) are published to `ghcr.io/credativ/dataspace-components/`. Tagged releases carry clean SemVer tags; every merge to `main` also publishes SHA-tagged snapshot builds. See [`docs/versioning.md`](docs/versioning.md) for the full build, release, and versioning overview — which artifact lives where, in which version.

---

## Further Documentation

| Resource | Description |
|---|---|
| [`docs/`](docs/README.md) | Documentation index (all guides, grouped by topic) |
| [`docs/quick-start.md`](docs/quick-start.md) | Quick-start guide (Kubernetes & local) |
| [`docs/local-testing.md`](docs/local-testing.md) | Local build/image/chart/e2e testing via `make` |
| [`charts/README.md`](charts/README.md) | Kubernetes Helm deployment |
| [`connector/README.md`](connector/README.md) | Connector details and extensions |
| [`docs/edc-policies.md`](docs/edc-policies.md) | EDC policy documentation with ODRL examples |
| [`docs/architecture.md`](docs/architecture.md) | Detailed architecture diagrams (components, flows, Kubernetes, CI/CD) |
| [Eclipse EDC Documentation](https://eclipse-edc.github.io/docs/) | Official EDC documentation |

## Contributing

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

Apache License 2.0 — see [`LICENSE`](LICENSE).
