# Identity Hub

Custom Identity Hub runtime for the DCP demo.

## Extensions

### MtlsExtension (currently inactive)

`de.credativ.edc.identityhub.mtls.MtlsExtension`

> **Status: not registered / not loaded.** The class exists but is **not** listed in
> `src/main/resources/META-INF/services/org.eclipse.edc.spi.system.ServiceExtension` (which only
> registers `IdentityHubExtension`) and carries no auto-registration, so the EDC `ServiceLoader`
> never instantiates it. The mTLS behaviour described below is therefore inactive at runtime.
> This section documents the intended behaviour for when the extension is enabled. Experimental.

Configures mutual TLS (mTLS) for all outbound HTTP connections made by the Identity Hub — specifically DID-Web resolution and credential issuance requests.

#### Background

OkHttp 5.x creates a fresh `SSLContext` with `null` key managers internally via `Platform.newSslSocketFactory(trustManager)`. This causes `DummyX509KeyManager` to be used, so no client certificate is ever presented on outbound connections. Setting `SSLContext.setDefault()` does not fix this because OkHttp 5.x calls `SSLContext.getInstance("TLS")` directly and ignores the JVM default.

#### What the extension does

During `initialize()`:
- Loads the PKCS12 keystore from `KEYSTORE_PATH`
- Builds an `SSLContext` with explicit key managers (client cert) and trust managers (CA certs)
- Calls `SSLContext.setDefault()` as belt-and-suspenders for non-OkHttp HTTPS consumers (e.g. `HttpsURLConnection`)

During `start()` (after all extensions are initialized):
1. **DID resolution** — registers a new `WebDidResolver` backed by an mTLS `OkHttpClient` into the `DidResolverRegistry`. Because `register()` uses a map `put()`, this silently overwrites the plain resolver that `WebDidExtension` registered during `initialize()`.
2. **Credential requests** — reflectively replaces the `httpClient` field in `CredentialRequestManagerImpl` with an mTLS-capable `EdcHttpClient`. This is safe because `MtlsExtension` has fewer DI dependencies than `CoreServicesExtension`, so its `start()` runs first — before the state machine starts.

The extension is a **no-op** when `KEYSTORE_PATH` is not set.

#### Configuration

| Variable / Property | Source | Default | Description |
|---|---|---|---|
| `KEYSTORE_PATH` | env | — | Path to the keystore file. **Required** to activate mTLS. |
| `KEYSTORE_PASSWORD` | env | `""` (empty) | Keystore password. |
| `KEYSTORE_TYPE` | env | `PKCS12` | Keystore type (`PKCS12` or `JKS`). |
| `javax.net.ssl.trustStore` | system property | JVM default | Path to the truststore (JKS). Falls back to JVM default trust anchors when absent. |
| `javax.net.ssl.trustStorePassword` | system property | `changeit` | Truststore password. |
| `edc.iam.did.web.use.https` | EDC setting | `true` | Whether to use HTTPS for DID-Web resolution. |
| `edc.http.client.timeout.connect` | EDC setting | `30` | OkHttp connect timeout in seconds. |
| `edc.http.client.timeout.read` | EDC setting | `30` | OkHttp read timeout in seconds. |

#### Dependencies added

| Artifact | Purpose |
|---|---|
| `org.eclipse.edc:http-lib` | `EdcHttpClientImpl` |
| `org.eclipse.edc:http-spi` | `EdcHttpClient` interface and `FallbackFactory` |
| `org.eclipse.edc:identity-did-web` | `WebDidResolver` |
| `org.eclipse.edc:identity-did-spi` | `DidResolverRegistry` |
| `dev.failsafe:failsafe` | `RetryPolicy` required by `EdcHttpClientImpl` |
