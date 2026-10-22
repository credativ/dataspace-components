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

Our `connector/identity-hub` module is derived from the Identity Hub launcher in
`eclipse-edc/MinimumViableDataspace` (built on `eclipse-edc/IdentityHub`) and does not carry
over the registration extension that upstream IdentityHub added in
[IdentityHub#428](https://github.com/eclipse-edc/IdentityHub/pull/428) — that's why our registry
stays empty at 0.14.1. Upstream moved this registration into the Connector itself in
[Connector#5502](https://github.com/eclipse-edc/Connector/pull/5502) (with a follow-up
double-registration fix in [#5504](https://github.com/eclipse-edc/Connector/pull/5504)), landing
in **v0.16.0**: from that version on, the concrete revocation services are registered
automatically for any component depending on `eclipse-edc:verifiable-credentials`.

This is an ecosystem-wide gap at the EDC 0.14.x generation, not specific to this project —
comparable implementations at the same generation (e.g. `eclipse-edc/MinimumViableDataspace` at
0.14.1, `eclipse-tractusx/tractusx-edc` at 0.14.0) likewise register no concrete revocation
service. It was only closed upstream starting at EDC v0.16.0.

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
