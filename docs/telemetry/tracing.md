# Distributed Tracing

## Overview

The EDC Connector is instrumented with the [OpenTelemetry Java Agent](https://opentelemetry.io/docs/zero-code/java/agent/) (v2.21.0). The agent automatically instruments Jetty (incoming HTTP requests), OkHttp (outgoing HTTP requests), JDBC, and other frameworks.

Traces are exported to Jaeger via OTLP/gRPC.

---

## Architecture

```
EDC Connector (JVM)
├── OpenTelemetry Java Agent (auto-instrumentation)
│   ├── Jetty  → server spans for incoming requests
│   └── OkHttp → client spans for outgoing requests
└── request-body-capture extension
    └── JAX-RS ContainerRequestFilter → http.request.body on Jetty spans
```

---

## Configuration

### Environment Variables

| Variable | Value | Set in | Description |
|---|---|---|---|
| `OTEL_AGENT_ARGS` | `-javaagent:/app/opentelemetry-javaagent.jar` | `connector/Dockerfile` | Loads the OTEL agent. Kept as a separate variable so that `JVM_ARGS_EXTRA` in the Helm chart cannot override it. |
| `OTEL_LOGS_EXPORTER` | `none` | Helm deployment templates | Jaeger does not implement a log receiver. Disabling log export prevents `UNIMPLEMENTED` errors. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `grpc` | Helm deployment templates | Jaeger port 4317 expects gRPC. Without this setting the agent sends OTLP/HTTP and receives an `unexpected end of stream` error. |

### Helm Chart (`values.yaml`)

```yaml
opentelemetry:
  enabled: false
  jaegerEndpoint: ""       # OTLP/gRPC endpoint, e.g. http://jaeger:4317

jaeger:
  enabled: false           # deploy Jaeger as a subchart in the same namespace
```

When `jaeger.enabled: true`, the OTLP endpoint is automatically set to the Jaeger service within the same release (`http://<release>-jaeger:4317`). An external endpoint via `opentelemetry.jaegerEndpoint` is not required in that case.

---

## Extension: request-body-capture

Module: `connector/extensions/request-body-capture`

The extension registers a JAX-RS `ContainerRequestFilter` that captures the body of incoming HTTP requests as a span attribute.

### How it works

The filter runs within the Jetty server span opened by the OTEL agent for each incoming request. It reads up to `maxBytes` from the entity stream, resets the stream (so the actual request handler can still consume it), and attaches the content as `http.request.body` to the active span.

The filter is registered on API contexts. Which contexts exist depends on the runtime — EDC Connector and Identity Hub expose different sets (see table below).

### API Contexts per Runtime

| Context | EDC Connector | Identity Hub | Issuer Service |
|---|:---:|:---:|:---:|
| `default` | ✓ | ✓ | ✓ |
| `management` | ✓ | | |
| `control` | ✓ | | |
| `protocol` | ✓ | | |
| `public` | ✓ | | |
| `credentials` | | ✓ | |
| `identity` | | ✓ | ✓ |
| `did` | | ✓ | ✓ |
| `sts` | | ✓ | ✓ |
| `issuance` | | | ✓ |
| `issueradmin` | | | ✓ |
| `statuslist` | | | ✓ |

The only context shared across all three runtimes is `default`. When `edc.observability.request.body.contexts=all` (the default), the filter is registered on every context active in the current runtime — no per-runtime configuration needed.

### Span Attributes

| Attribute | Type | Description |
|---|---|---|
| `http.request.body` | string | Body of the incoming request (up to `maxBytes`) |
| `http.request.body.truncated` | bool | Set when the body reached the byte limit |

### Configuration (EDC Properties)

| Property | Default | Description |
|---|---|---|
| `edc.observability.request.body.enabled` | `false` | Enable body capture |
| `edc.observability.request.body.max.bytes` | `10000` | Maximum bytes per span attribute |
| `edc.observability.request.body.contexts` | `all` | Comma-separated list of API contexts to register the filter on. `all` registers on every context active in the current runtime (determined via `PortMappingRegistry` in the `prepare()` phase, after all port mappings are registered). Unknown context names in an explicit list are silently ignored. |

As environment variables: `EDC_OBSERVABILITY_REQUEST_BODY_ENABLED=true`, `EDC_OBSERVABILITY_REQUEST_BODY_MAX_BYTES=10000`, `EDC_OBSERVABILITY_REQUEST_BODY_CONTEXTS=management,protocol`.

In the Helm chart:

```yaml
edc:
  requestBodyCapture:
    enabled: true
    maxBytes: 10000

identityHub:
  requestBodyCapture:
    enabled: true
    maxBytes: 10000
```

> **Note:** Request bodies may contain sensitive data. This feature should remain disabled in production environments and only be enabled for debugging purposes.

---

## Known Limitations

### Outgoing request bodies are not captured

The OTEL Java Agent instruments OkHttp automatically and creates a child span for each outgoing HTTP call (`otel.scope.name: io.opentelemetry.okhttp-3.0`). These client spans do **not** contain the request body.

**Why:** The agent creates the OkHttp child span *inside* the actual `execute()` call. A decorator at the `EdcHttpClient` level that calls `Span.current()` before delegating to `execute()` still sees the parent span (e.g. the Jetty server span), not the OkHttp child span. The body would therefore be attached to the wrong span.

In addition, an `EdcHttpClient` wrapper registered via `context.registerService()` in `initialize()` is too late: other extensions that use `@Inject EdcHttpClient` have already resolved their injection before that phase and hold a reference to the original client.

**Potential solution:** An OkHttp `Interceptor` added directly to the `OkHttpClient` would run inside the child span created by the OTEL agent and could capture the body on the correct span. EDC 0.14.1 does not expose the underlying `OkHttpClient` through the `EdcHttpClient` SPI, so this approach requires deeper integration or a custom `OkHttpClient` configuration.

### Streaming bodies

Requests with a one-shot body (streaming/duplex) are skipped by the filter, as reading the stream would consume it. This is not an issue for standard JSON payloads.
