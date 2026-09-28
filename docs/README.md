# Documentation

Documentation for the dataspace-components platform. Start with the quick-start, then dive into
the topic you need.

## Getting started

| Document | What it covers |
|---|---|
| [quick-start.md](quick-start.md) | From zero to the first data transfer on Kubernetes |
| [local-testing.md](local-testing.md) | Building images and running charts/e2e locally via the `Makefile` |

## Concepts & architecture

| Document | What it covers |
|---|---|
| [overview.md](overview.md) | How it works — roles, protocols (DSP/DCP), and the data-exchange lifecycle, in prose. Start here. |
| [architecture.md](architecture.md) | Component, data-transfer, VC-issuance, Kubernetes, and CI/CD diagrams |
| [edc-policies.md](edc-policies.md) | Available policy constraints and ready-to-use ODRL examples |

## Seeding

| Document | What it covers |
|---|---|
| [auto-seeding.md](auto-seeding.md) | Issuer/participant auto-seeding via Helm hook Jobs |
| [seeding.md](seeding.md) | The Issuer Dashboard web UI (and deploy-time seeding) |

## Dashboard

| Document | What it covers |
|---|---|
| [edc-dashboard/init-user.md](edc-dashboard/init-user.md) | How the dashboard seeds the initial admin user |

## Interoperability & compatibility

| Document | What it covers |
|---|---|
| [dsp-bearer-token-compat.md](dsp-bearer-token-compat.md) | Bearer-token compatibility with older Tractus-X connectors |
| [contract-negotiation-scope-compat.md](contract-negotiation-scope-compat.md) | Scope-namespace compatibility for Tractus-X consumers |
| [vc-revocation.md](vc-revocation.md) | The VC revocation-checking gap and ecosystem comparison |

## Operations

| Document | What it covers |
|---|---|
| [versioning.md](versioning.md) | Build, release & versioning: where each image/chart artifact lives, in which version (releases + snapshots) |
| [airgapped-bundle.md](airgapped-bundle.md) | Build a self-contained offline bundle (charts + all images) and install it from a private registry |
| [telemetry/tracing.md](telemetry/tracing.md) | Distributed tracing (OpenTelemetry + Jaeger) |
