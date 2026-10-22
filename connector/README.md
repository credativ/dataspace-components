# Connector

Gradle multi-module Java project for the Eclipse Dataspace Components (EDC) based runtimes used by
this platform. For the overall system (dashboard, seeders, Helm charts) see the [repository
root README](../README.md); for component diagrams and how these runtimes fit together see
[`docs/architecture.md`](../docs/architecture.md).

## Prerequisites

Building requires **Java 17+** and a working knowledge of Git, Gradle, and the [EDC
nomenclature](https://eclipse-edc.github.io/docs/#/). Command examples use `bash` and Unix-style
paths; on Windows, adapt the paths or use WSL2.

## Runtimes

Each runtime is an independently built, independently deployed EDC `BaseRuntime` application
(shadow JAR + Docker image), assembled from EDC core modules plus a subset of the [shared
extensions](#extensions) below.

| Module | Purpose | Docs |
|---|---|---|
| [`edc-connector/`](edc-connector/) | The dataspace connector: provider/consumer contract negotiation and data transfer (DSP, control plane, data plane). Built and deployed via the root [`Dockerfile`](Dockerfile). | [`edc-connector/README.md`](edc-connector/README.md), [Build & Run (local)](#build--run-local) |
| [`identity-hub/`](identity-hub/) | DCP Identity Hub: manages this participant's Verifiable Credentials and responds to presentation requests. | [`identity-hub/README.md`](identity-hub/README.md) |
| [`issuerservice/`](issuerservice/) | Issues Verifiable Credentials to participants (membership, dataprocessor, etc.) and manages credential/attestation definitions. | [`issuerservice/README.md`](issuerservice/README.md) |
| [`registrationservice/`](registrationservice/) | EDC Registration Service runtime, bundling connector, Identity Hub, and registration-service extensions into one process. **Not part of the Gradle build** (not included in `settings.gradle.kts`) and not published as an image or deployed by the Helm charts — experimental, no dedicated docs yet. | — |

## Extensions

Shared `ServiceExtension` modules under [`extensions/`](extensions/), pulled into one or more of
the runtimes above via `runtimeOnly(project(":extensions:..."))` in each runtime's
`build.gradle.kts`. Note that `mtls-client-cert` is included as a Gradle module but is currently
**not** wired into any runtime (see its row below).

| Module | Purpose | Docs |
|---|---|---|
| [`dcp-impl`](extensions/dcp-impl/) | Policy evaluation functions for the Dataspace Connectivity Protocol (DCP) Identity and Trust flow. | [README](extensions/dcp-impl/README.md) |
| [`did-example-resolver`](extensions/did-example-resolver/) | Seeds security keys into the EDC in-memory Vault for local/demo runs. | [README](extensions/did-example-resolver/README.md) |
| [`did-policy`](extensions/did-policy/) | `HolderIdentifier` policy constraint — access control on a counterparty's `credentialSubject.holderIdentifier` claim (this dataspace's equivalent of the Tractus-X BPN/BPNL policy). | [README](extensions/did-policy/README.md) |
| [`dsp-bearer-token-compat`](extensions/dsp-bearer-token-compat/) | Restores acceptance of non-`Bearer`-prefixed DSP tokens, for interop with older Tractus-X EDC connectors. | [docs/dsp-bearer-token-compat.md](../docs/dsp-bearer-token-compat.md) |
| [`contract-negotiation-scope-compat`](extensions/contract-negotiation-scope-compat/) | Translates the Tractus-X `org.eclipse.tractusx.vc.type` scope alias to the upstream EDC scope, for interop during contract negotiation. | [docs/contract-negotiation-scope-compat.md](../docs/contract-negotiation-scope-compat.md) |
| [`mtls-client-cert`](extensions/mtls-client-cert/) | Provides an `OkHttpClient` configured for mutual TLS (mTLS) on all outbound connections, replacing the runtime's default HTTP client. **Currently inactive:** not referenced via `runtimeOnly(...)` by any runtime, so it is not loaded at runtime. Experimental. | [README](extensions/mtls-client-cert/README.md) |
| [`request-body-capture`](extensions/request-body-capture/) | Captures HTTP request bodies as OpenTelemetry span attributes, for debugging in Jaeger. | — |
| [`superuser-seed`](extensions/superuser-seed/) | Seeds a "super-user" participant into the Identity Hub on startup. | [README](extensions/superuser-seed/README.md) |

## Build & Run (local)

### Build

Build the connector JAR:

```bash
# Build the connector only
./gradlew edc-connector:build

# Build the entire project (skipping tests and Checkstyle)
./gradlew clean build -x checkstyleMain -x checkstyleTest -x checkstyleTestFixtures
```

The generated artifact is located at
[`edc-connector/build/libs/connector.jar`](edc-connector/build/libs/).

### Running the connectors

Run the following commands from this `connector/` directory. The sample configuration expects a
local PKCS12 keystore, which is not shipped in this repository — generate a self-signed one for
local testing:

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

If the connector's data sources are OAuth2.0-protected (e.g. a BaSyx installation secured by
Keycloak), client credentials can be passed at connector startup:

```bash
-Dedc.oauth.clientSecretKey=<client-secret>
```

## Contributing

See [how to contribute](https://github.com/eclipse-edc/docs/blob/main/CONTRIBUTING.md).

## License

This project is licensed under the Apache License 2.0 - see [here](../LICENSE) for details.
