# Connector Runtime

Custom connector runtime for the EDC connector.

## Extensions

### MtlsClientCertExtension (currently inactive)

`de.credativ.edc.extension.mtls.MtlsClientCertExtension` — provided by module `:extensions:mtls-client-cert`

> **Status: not wired into this runtime.** The `:extensions:mtls-client-cert` module is **not**
> referenced as a `runtimeOnly(...)` dependency in this runtime's `build.gradle.kts`, so the
> extension is not on the classpath and is never loaded. The description below documents its
> intended behaviour for when it is enabled; it currently has no effect on the connector runtime.

When enabled, it provides a custom `OkHttpClient` bean configured for mutual TLS (mTLS). The bean is produced via `@Provider` and replaces the default EDC HTTP client globally within this runtime.

See [`extensions/mtls-client-cert/README.md`](../extensions/mtls-client-cert/README.md) for full documentation including configuration reference.
