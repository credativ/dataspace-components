# Dataspace Components

Reusable building blocks for running an [Eclipse Dataspace Components (EDC)](https://eclipse-edc.github.io/docs/) based dataspace: a connector, a management dashboard, seeder tools, and Helm charts for Kubernetes deployment. Includes an optional integration with [BaSyx Asset Administration Shells (AAS)](https://www.eclipse.org/basyx/) for exposing digital-twin data as dataspace assets.

## Why

A dataspace lets independent organizations exchange data without giving up control over it: data
stays with its owner, is offered under machine-readable usage policies, and is only shared after a
contract that satisfies those policies has been negotiated. Trust between parties is proven with
Verifiable Credentials rather than a central login. This project bundles the components needed to
operate such a dataspace — connector, Identity Hub, issuer, dashboard, seeders, and Helm charts —
so you can stand one up on Kubernetes instead of assembling it from scratch.

New here? Read [**How it works**](docs/overview.md) for a plain-language walkthrough, then follow
the [**Quick-Start**](docs/quick-start.md) to deploy a dataspace and run your first data transfer.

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
        ISS["Issuer Service<br/>(:10010–10016)"]
        ISD["Issuer Dashboard<br/>(:8080)"]
    end

    subgraph Provider["Provider Connector (Java · :19191–19194)"]
        PC["Connector"]
        IHP["Identity Hub<br/>(:7080–7084)"]
        PC --- IHP
    end

    subgraph Consumer["Consumer Connector (Java · :29191–29194)"]
        CC["Connector"]
        IHC["Identity Hub<br/>(:7080–7084)"]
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

The project consists of these core areas:

- **Connector** — Java-based dataspace connector (provider & consumer) with Identity Hub and Issuer Service
- **Dashboards** — TypeScript dashboards (React SPA + Fastify backend, PostgreSQL): the EDC Dashboard for managing assets, policies, contracts, and transfers, and the Issuer Dashboard for managing issued credentials
- **Seeders** — Python tools to bootstrap issuer, participant, and provider configuration
- **BaSyx** (optional, external installation) — AAS infrastructure including AAS Environment, Registry, Discovery Service, and Keycloak for OAuth2/RBAC

---

## Project Structure

| Directory | Description |
|---|---|
| [`connector/`](connector/) | Java-based EDC connector (provider + consumer, Identity Hub, Issuer Service) |
| [`edc-dashboard/`](edc-dashboard/) | TypeScript EDC Dashboard (React SPA + Fastify backend, PostgreSQL) |
| [`issuer-dashboard/`](issuer-dashboard/) | TypeScript Issuer Dashboard (React SPA + Fastify backend, PostgreSQL) |
| [`seeders/`](seeders/) | Seeder tools (issuer, participant, provider) |
| [`charts/`](charts/) | Kubernetes Helm charts for deployment |
| [`releases/`](releases/) | Manifest-based release definitions (see [`releases/README.md`](releases/README.md)) |
| [`docs/`](docs/) | Architecture, quick-start, and policy documentation |
| [`hack/`](hack/) | Scripts for local testing and release tooling (e.g. `pin-charts.py`) |

---

## Prerequisites

- **Java 17+** and **Gradle** — to build the connector
- **Node.js 24+** — to build and run the dashboard
- **PostgreSQL** — database for the dashboard (provisioned by CloudNativePG in Kubernetes)
- **BaSyx installation** (optional) — externally operated: AAS Environment, AAS Registry, Submodel Registry, AAS Discovery, Keycloak — only required if you use the BaSyx integration

---

## Components

Each area has its own README with build, configuration, and usage details:

| Component | What it is | Details |
|---|---|---|
| **Connector** | Java/EDC runtimes (provider + consumer connector, Identity Hub, Issuer Service) and shared extensions. Includes local build & run instructions. | [`connector/README.md`](connector/README.md) |
| **EDC Dashboard** | TypeScript web UI (React SPA + Fastify, PostgreSQL) for managing assets, policies, contracts, catalog, negotiations, and transfers. Includes the environment-variable reference. | [`edc-dashboard/README.md`](edc-dashboard/README.md) |
| **Issuer Dashboard** | TypeScript web UI (React SPA + Fastify, PostgreSQL) for managing issued credentials, deployed with the Dataspace Core. | [`issuer-dashboard/README.md`](issuer-dashboard/README.md) |
| **Seeders** | Python tools that bootstrap the issuer, participants, and provider assets/policies. | [`seeders/`](seeders/), [`docs/auto-seeding.md`](docs/auto-seeding.md) |
| **Charts** | Kubernetes Helm charts for deploying the components above. | [`charts/README.md`](charts/README.md) |

---

## Deployment (Kubernetes)

Helm charts are available for Kubernetes deployment. For installation instructions covering Dataspace Core, Connector/Identity-Hub, and the Dashboard, see [`charts/README.md`](charts/README.md).

Container images and Helm charts (OCI) are published to `ghcr.io/credativ/dataspace-components/`. Tagged releases carry clean SemVer tags; every merge to `main` also publishes SHA-tagged snapshot builds. See [`docs/versioning.md`](docs/versioning.md) for the full build, release, and versioning overview — which artifact lives where, in which version.

---

## Further Documentation

| Resource | Description |
|---|---|
| [`docs/`](docs/README.md) | Documentation index (all guides, grouped by topic) |
| [`docs/overview.md`](docs/overview.md) | How it works — roles, protocols, and the data-exchange lifecycle (prose) |
| [`docs/quick-start.md`](docs/quick-start.md) | Quick-start guide (Kubernetes & local) |
| [`docs/local-testing.md`](docs/local-testing.md) | Local build/image/chart/e2e testing via `make` |
| [`charts/README.md`](charts/README.md) | Kubernetes Helm deployment |
| [`connector/README.md`](connector/README.md) | Connector details and extensions |
| [`docs/edc-policies.md`](docs/edc-policies.md) | EDC policy documentation with ODRL examples |
| [`docs/architecture.md`](docs/architecture.md) | Detailed architecture diagrams (components, flows, Kubernetes, CI/CD) |
| [Eclipse EDC Documentation](https://eclipse-edc.github.io/docs/) | Official EDC documentation |

## Attribution

Parts of the connector are derived from Eclipse EDC projects licensed under Apache-2.0. The original
copyright headers are retained; upstream files changed by credativ carry a
`credativ GmbH - modifications` note. Files taken over without a header (for example Dockerfiles and
the Gradle version catalog) have been modified unless they are identical to the upstream version.
Copyright holders and trademark notices are listed in [`NOTICE.md`](NOTICE.md).

| Upstream | Files in this repository |
|---|---|
| [eclipse-edc/MinimumViableDataspace](https://github.com/eclipse-edc/MinimumViableDataspace) (release `0.14.1`) | `connector/extensions/dcp-impl/` (packages `org.eclipse.edc.demo.dcp.core`, `org.eclipse.edc.demo.dcp.policy`), `connector/extensions/did-example-resolver/`, `connector/extensions/superuser-seed/`, `connector/identity-hub/` (`IdentityHubExtension`, build file, service registration), `connector/issuerservice/` (attestation seeding, build file, service registration), `connector/resources/suppressions.xml` |
| [eclipse-edc/Samples](https://github.com/eclipse-edc/Samples) | `connector/build.gradle.kts`, `connector/settings.gradle.kts`, `connector/resources/edc-checkstyle-config.xml`, `connector/edc-connector/` (`SeedVaultExtension`, build file) |
| [Gradle](https://gradle.org) | Gradle wrapper: `connector/gradlew`, `connector/gradlew.bat`, `connector/gradle/wrapper/` |

## Contributing

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

Apache License 2.0 — see [`LICENSE`](LICENSE).

### Trademarks

The credativ name and logo (`edc-dashboard/packages/web/public/credativ-logo.png`,
`issuer-dashboard/packages/web/public/credativ-logo.png`) belong to credativ GmbH and are
not licensed under the Apache License 2.0 (see section 6 of the license). If you
redistribute a modified version of the dashboards, replace the logo with your own.
