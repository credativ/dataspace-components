# Connector Runtime

Custom connector runtime for transfer sample 00.

## Extensions

### MtlsClientCertExtension

`org.eclipse.edc.extension.mtls.MtlsClientCertExtension` — provided by module `:extensions:mtls-client-cert`

Provides a custom `OkHttpClient` bean configured for mutual TLS (mTLS). The bean is produced via `@Provider` and replaces the default EDC HTTP client globally within this runtime.

See [`extensions/mtls-client-cert/README.md`](../../extensions/mtls-client-cert/README.md) for full documentation including configuration reference.
