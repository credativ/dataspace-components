# Verifiable Credential Revocation Checking

## Status: known gap, fix planned but not yet implemented

Revocation checking for presented Verifiable Credentials is currently a no-op. Both
`identity-hub` instances in the e2e setup log this on every credential verification:

```
WARNING ... No revocation service registered for type 'BitstringStatusListEntry', will not check revocation.
```

The issuer service does publish a status list credential (`EDC_STATUSLIST_CALLBACK_ADDRESS`,
see `charts/dataspace-core/templates/secret.yaml`), but nothing on the verifying side actually
checks a presented credential's `credentialStatus` entry against it. A revoked credential is
currently accepted the same as a valid one.

---

## Root cause

EDC's `RevocationServiceRegistry` (`org.eclipse.edc.iam.verifiablecredentials.spi.model.RevocationServiceRegistry`)
is the extension point that `IsNotRevoked`, the framework's own credential-validation rule, delegates
to. The registry exists and is always created (`RevocationServiceRegistryExtension`), but at our
pinned EDC version (**0.14.1**) nothing registers a concrete `RevocationListService` implementation
into it — the registry is created empty.

The concrete implementation classes (`BitstringStatusListRevocationService`,
`StatusList2021RevocationService`, both in `org.eclipse.edc:verifiable-credentials`) are already
present transitively on the classpath at 0.14.1. Only the *registration* is missing.

## How this evolved upstream (traced through local checkouts of eclipse-edc/Connector and
eclipse-edc/IdentityHub)

| When | Where | What happened |
|---|---|---|
| Aug 2024, PR [eclipse-edc/Connector#4427](https://github.com/eclipse-edc/Connector/pull/4427) | `Connector` | `BitstringStatusListRevocationService` added. Lands in **v0.14.0** (our version). Not auto-registered by Connector itself. |
| Aug 2024, PR [eclipse-edc/IdentityHub#428](https://github.com/eclipse-edc/IdentityHub/pull/428) | `IdentityHub` | The **separate** `eclipse-edc/IdentityHub` project registers the concrete services itself, in its own `DefaultServicesExtension`/`CoreServicesExtension`. |
| Feb 2026, PR [eclipse-edc/Connector#5502](https://github.com/eclipse-edc/Connector/pull/5502) | `Connector` | `refactor: move revocation registries registration from IdentityHub` — registration moves into Connector's own `RevocationServiceRegistryExtension`, lands in **v0.16.0**. From this version on, both `StatusList2021RevocationService` and `BitstringStatusListRevocationService` are registered automatically for any component depending on `eclipse-edc:verifiable-credentials`, no extra wiring needed. |
| Feb 2026, PR [eclipse-edc/Connector#5504](https://github.com/eclipse-edc/Connector/pull/5504) | `Connector` | `fix: avoid duplicated revocation services registration` — a follow-up fix for double-registration when both Connector and a component's own extension (e.g. IdentityHub's, pre-#5502) register the same service. |

Our `connector/identity-hub` module is derived from `eclipse-edc/IdentityHub` (same BMW copyright
headers) but does not carry over the registration extension that upstream IdentityHub added in
PR #428 — that's the concrete reason our registry stays empty at 0.14.1, matching how upstream
IdentityHub itself worked *before* that PR, and matching how Connector alone still works today at
our pinned version.

## This is not specific to our project

Checked directly against local checkouts of comparable EDC-based dataspace implementations
(as of the versions checked out on this machine):

| Project | EDC version | Registers a concrete revocation service? |
|---|---|---|
| This project | 0.14.1 | No |
| `eclipse-tractusx/tractusx-edc` | 0.14.0 | No — only a test fixture (`StatusList2021.java` in their IATP e2e harness) that builds a fake status list credential; no `RevocationServiceRegistry` usage anywhere in application code |
| `eclipse-edc/MinimumViableDataspace` (Eclipse's own official reference/demo project) | **0.14.1 — same as us** | No — zero revocation-related files in the entire repo |
| `sovity/core-edc` (their EDC fork) | own versioning (0.6.2-SNAPSHOT) | No |
| `sovity/edc-ce` (their product) | — | No matches found |

At the EDC 0.14.x generation, this is an ecosystem-wide gap, not something specific to how this
project set things up. It was only closed upstream starting at EDC v0.16.0.

---

## Candidate solutions (not yet decided / implemented)

### Option A — small local extension (isolated, available now)

Add a local `ServiceExtension` (module `connector/extensions/revocation-bitstring-statuslist/`,
mirroring the existing `connector/extensions/superuser-seed/` pattern) that injects the existing
`RevocationServiceRegistry` and registers `BitstringStatusListRevocationService` for type
`BitstringStatusListEntry` — the same thing upstream IdentityHub's PR #428 did, and the same thing
upstream Connector's PR #5502 does automatically today.

- Pro: small, isolated, no dependency-version change, immediately testable.
- Con: needs to be removed again once this project upgrades EDC to >= 0.16.0, to avoid the
  duplicate-registration issue upstream fixed in PR #5504.
- Open question before implementing: EDC 0.14.1's issuer service exposes no API to actually flip a
  credential's revocation bit that we could find (checked `issuer-admin-api`,
  `issuerservice-issuance*`, `issuerservice-holders` jars) — needs a short spike against the live
  issuerservice management API before a real "revoked credential is rejected" e2e test can be
  written. Without that, only the WARNING disappearing would be verified, not that revocation
  actually works end to end.

### Option B — upgrade EDC to >= 0.16.0

Gets the fix "for free" from the framework, matches where the ecosystem is heading.

- Pro: no extension to maintain, automatically stays correct as upstream evolves.
- Con: larger blast radius — skips 0.15.0 entirely, needs a proper review of breaking changes
  between 0.14.1 and 0.16.0 across everything this project depends on (DCP/DSP protocol handling,
  wallet APIs, etc.), not just the revocation piece. Bigger, riskier change than Option A.

**Decision, per project owner (2026-08-25):** revisit later as a dedicated EDC version upgrade;
not being implemented right now. This document exists to capture the investigation so it doesn't
need to be redone.
