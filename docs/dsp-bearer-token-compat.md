# DSP Bearer Token Backward Compatibility

## Problem

When a tractus-x EDC connector (e.g. from the Cofinity-X beta network) sends a DSP `CatalogRequest`
to our connector, authentication fails with:

```
Unauthorized: Token is not a Bearer token
```

### Root cause

Starting with eclipse-edc **0.14.0**, `IdentityAndTrustService.verifyJwtToken()` requires the
`Authorization` header value to start with `Bearer `:

```java
if (!token.startsWith("Bearer ")) {
    return failure("Token is not a Bearer token");
}
```

Older tractus-x EDC versions (based on eclipse-edc < 0.14.0) send the JWT directly without the
`Bearer ` prefix:

```
Authorization: eyJraWQ...
```

Our connector (eclipse-edc 0.14.1) therefore rejects these requests.

The same asymmetry exists in the outbound direction: when we contact an older connector, we send
`Bearer <token>`, which the older connector does not expect.

**Reference:** eclipse-tractusx/tractusx-edc#2249, fixed in eclipse-tractusx/tractusx-edc#2264.

---

## Solution

Two small components provide bidirectional compatibility without modifying any upstream EDC code:

| Component | Direction | What it does |
|---|---|---|
| `AuthRequestFilter` | Inbound (DSP protocol port) | Adds `Bearer ` prefix to incoming requests that lack it |
| `OkHttpInterceptor` | Outbound (all OkHttp calls) | Strips `Bearer ` prefix from requests to older connectors |

Both components skip requests targeting the new DSP 2025/1 path (`/2025-1`) because connectors
implementing that version already handle the prefix correctly.

---

## Execution order relative to JWT validation

### Inbound

```
HTTP Request
    → JAX-RS Filter-Chain
        → AuthRequestFilter  (adds "Bearer " prefix if missing)
    → DspRequestHandlerImpl.createResource()
        token = request.getToken()   ← reads the already-modified header
    → IdentityAndTrustService.verifyJwtToken(token)
        if (!token.startsWith("Bearer "))  ← passes now
```

The filter runs **before** validation. The JWT content (signature, claims) is not modified.

### Outbound

```
DspHttpRemoteMessageDispatcherImpl.dispatch()
    → identityService.obtainClientCredentials()   ← JWT is signed here
    → request.header("Authorization", "Bearer <jwt>")
    → OkHttpClient
        → OkHttpInterceptor  (strips "Bearer " prefix for legacy DSP paths)
    → Remote connector receives raw JWT and validates it
```

The interceptor runs **after** JWT signing but **before** the request is sent over the wire.

---

## Implementation

The fix lives in the dedicated module `extensions/dsp-bearer-token-compat`.

### Classes

| Class | Package | Purpose |
|---|---|---|
| `AuthRequestFilter` | `org.eclipse.edc.demo.dcp.compat` | `ContainerRequestFilter` that adds the `Bearer ` prefix to inbound DSP requests |
| `OkHttpInterceptor` | `org.eclipse.edc.demo.dcp.compat` | `okhttp3.Interceptor` that strips the `Bearer ` prefix from outbound DSP requests |
| `ProtocolFilterExtension` | `org.eclipse.edc.demo.dcp.compat` | `ServiceExtension` that registers `AuthRequestFilter` on the PROTOCOL API context |
| `OkHttpInterceptorExtension` | `org.eclipse.edc.demo.dcp.compat` | `ServiceExtension` that wraps the injected `OkHttpClient` with `OkHttpInterceptor` |

### `AuthRequestFilter` logic

```
for every inbound request on the PROTOCOL context:
  if URL does not contain "/2025-1":
    if Authorization header is present AND does not start with "Bearer ":
      prepend "Bearer " to the header value
```

### `OkHttpInterceptor` logic

```
for every outbound OkHttp request:
  if URL matches a known DSP path (/catalog/request, /catalog/datasets,
     /negotiations/, /transfers/, /.well-known/dspace-version)
  AND URL does not contain "/2025-1":
    if Authorization header starts with "Bearer ":
      if request has no body:
        strip "Bearer " from the Authorization header
      else if request body contains the DSP v0.8 JSON-LD schema marker:
        strip "Bearer " from the Authorization header
      else:
        leave Authorization header unchanged
```

---

## Module structure

```
extensions/dsp-bearer-token-compat/
├── build.gradle.kts
└── src/
    ├── main/
    │   ├── java/org/eclipse/edc/demo/dcp/compat/
    │   │   ├── AuthRequestFilter.java
    │   │   ├── OkHttpInterceptor.java
    │   │   ├── OkHttpInterceptorExtension.java
    │   │   └── ProtocolFilterExtension.java
    │   └── resources/META-INF/services/
    │       └── org.eclipse.edc.spi.system.ServiceExtension
    └── test/
        └── java/org/eclipse/edc/demo/dcp/compat/
            ├── AuthRequestFilterTest.java
            └── OkHttpInterceptorTest.java
```

The module is registered in `settings.gradle.kts` and pulled into the connector runtime via
`runtimeOnly(project(":extensions:dsp-bearer-token-compat"))` in
`transfer/transfer-00-prerequisites/connector/build.gradle.kts`.
