# mTLS Client Certificate Extension

Standalone EDC extension that provides a custom `OkHttpClient` bean configured for mutual TLS (mTLS). Any connector runtime that includes this module will use a client-certificate-aware HTTP client for all outbound connections.

## Background

OkHttp 5.x creates a fresh `SSLContext` with `null` key managers internally, so the default-constructed `OkHttpClient` ends up with `DummyX509KeyManager` and never presents a client certificate. Explicitly calling `.sslSocketFactory(socketFactory, trustManager)` on the `OkHttpClient.Builder` bypasses this behaviour.

## What the extension does

The `@Provider` method returns an `OkHttpClient` that:

1. Loads the PKCS12 (or JKS) keystore from `KEYSTORE_PATH` (client private key + certificate chain)
2. Loads the JVM truststore from `javax.net.ssl.trustStore` for server CA validation
3. Builds an `SSLContext` from both and sets it via `.sslSocketFactory()`

The returned client is injected wherever EDC requests an `OkHttpClient`, making all outbound HTTP calls mTLS-capable.

When `KEYSTORE_PATH` is not set the extension is a **no-op** — a plain `OkHttpClient` is returned.

## Configuration

| Variable / Property | Source | Default | Description |
|---|---|---|---|
| `KEYSTORE_PATH` | env | — | Path to the keystore file. **Required** to activate mTLS. |
| `KEYSTORE_PASSWORD` | env | `""` (empty) | Keystore password. |
| `KEYSTORE_TYPE` | env | `PKCS12` | Keystore type (`PKCS12` or `JKS`). |
| `javax.net.ssl.trustStore` | system property | JVM default | Path to the truststore (JKS). Falls back to JVM default trust anchors when absent. |
| `javax.net.ssl.trustStorePassword` | system property | `changeit` | Truststore password. |
| `edc.http.client.timeout.connect` | EDC setting | `30` | OkHttp connect timeout in seconds. |
| `edc.http.client.timeout.read` | EDC setting | `30` | OkHttp read timeout in seconds. |

## Usage

> **Note:** This extension is **not currently wired into any runtime** in this repository — no
> `build.gradle.kts` references it via `runtimeOnly(...)`. It is experimental. The steps below
> describe how to enable it.

Add the module as a `runtimeOnly` dependency in your connector's `build.gradle.kts`:

```kotlin
runtimeOnly(project(":extensions:mtls-client-cert"))
```

The keystore is typically mounted as a Kubernetes Secret and the environment variables injected via the Helm chart's `clientCertificate` values block.
