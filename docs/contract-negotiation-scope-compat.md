# Contract Negotiation Scope Namespace Compatibility

## Problem

When a Tractus-X EDC connector (e.g. from the Cofinity-X beta network) acts as consumer and
initiates a contract negotiation with our connector, authentication fails with HTTP 403:

```json
[{
  "message": "Scope string cannot be converted: Scope alias MUST be org.eclipse.edc.vc.type but was org.eclipse.tractusx.vc.type",
  "type": "NotAuthorized"
}]
```

The contract negotiation therefore terminates with a 401 on our connector side.

### Root cause

As part of the DCP credential verification flow, the Tractus-X EDC (consumer) sends a
`PresentationQueryMessage` to **our Identity Hub** to prove its `MembershipCredential`:

```
Tractus-X EDC  →  POST credativ.org (Identity Hub)
                   {
                     "@type": "PresentationQueryMessage",
                     "scope": ["org.eclipse.tractusx.vc.type:MembershipCredential:read"]
                   }
```

Older Tractus-X EDC versions use the namespace prefix `org.eclipse.tractusx.vc.type`, which
dates from before the Identity Hub was donated to the Eclipse EDC project. Our Identity Hub
(eclipse-edc 0.14.1) only accepts `org.eclipse.edc.vc.type` and rejects the old prefix with 403.

Note that our own connector also emits the old `org.eclipse.tractusx.vc.type` prefix: the DCP
scope mapping and scope extractors (`DcpPatchExtension`, `DataAccessCredentialScopeExtractor`,
`HolderIdentifierScopeExtractor`) all build scope strings with the `org.eclipse.tractusx.vc.type`
namespace. The compatibility shim below is therefore required not only for external Tractus-X
consumers but also for our own connector's presentation queries against our Identity Hub.

### Affected flow

```
[Tractus-X consumer]  ContractRequest  →  [our connector]
                                               ↓
                                    DCP credential verification
                                               ↓
                             PresentationQueryMessage to our Identity Hub
                             scope: org.eclipse.tractusx.vc.type:...   ← rejected
                                               ↓
                                            HTTP 403
                                               ↓
                                            HTTP 401 to Tractus-X
```

---

## Solution

### Extension point

eclipse-edc 0.14.1 exposes the `ScopeToCriterionTransformer` SPI in `identity-hub-spi`.
`CredentialQueryResolverImpl` passes every scope string from the incoming
`PresentationQueryMessage` through this transformer:

```java
// CredentialQueryResolverImpl.parseScopes()
scopes.stream().map(scopeTransformer::transform)
```

The default implementation `EdcScopeToCriterionTransformer` (in `common-core`) only accepts
`org.eclipse.edc.vc.type` — producing the error above:

```java
// EdcScopeToCriterionTransformer.tokenize()
if (!ALIAS_LITERAL.equalsIgnoreCase(tokens[0])) {
    return failure("Scope alias MUST be %s but was %s".formatted(ALIAS_LITERAL, tokens[0]));
}
```

It is registered with `@Provider(isDefault = true)` in `DefaultServicesExtension`:

```java
@Provider(isDefault = true)
public ScopeToCriterionTransformer createScopeTransformer(ServiceExtensionContext context) {
    return new EdcScopeToCriterionTransformer();
}
```

`isDefault = true` means any `ServiceExtension` that provides the same type via `@Provider`
(without `isDefault`) will **replace** the default. This is the intended extension mechanism.

### Implementation

The fix lives in `extensions/contract-negotiation-scope-compat`.

`TractusxCompatScopeToCriterionTransformer` accepts both namespace prefixes and maps either to
the same `Criterion`:

```
org.eclipse.edc.vc.type:MembershipCredential:read      → Criterion(type contains MembershipCredential)
org.eclipse.tractusx.vc.type:MembershipCredential:read → Criterion(type contains MembershipCredential)
```

`ScopeCompatExtension` registers it via `@Provider`, replacing the default:

```java
@Provider
public ScopeToCriterionTransformer scopeToCriterionTransformer() {
    return new TractusxCompatScopeToCriterionTransformer();
}
```

The extension is wired into the Identity Hub runtime only (not the connector):

```kotlin
// identity-hub/build.gradle.kts
runtimeOnly(project(":extensions:contract-negotiation-scope-compat"))
```

### Module structure

```
extensions/contract-negotiation-scope-compat/
├── build.gradle.kts
└── src/
    ├── main/
    │   ├── java/org/eclipse/edc/demo/dcp/compat/
    │   │   ├── TractusxCompatScopeToCriterionTransformer.java
    │   │   └── ScopeCompatExtension.java
    │   └── resources/META-INF/services/
    │       └── org.eclipse.edc.spi.system.ServiceExtension
    └── test/
        └── java/org/eclipse/edc/demo/dcp/compat/
            └── TractusxCompatScopeToCriterionTransformerTest.java
```

### Relevant EDC classes

| Class | Module | Role |
|---|---|---|
| `ScopeToCriterionTransformer` | `identity-hub-spi` | Interface implemented by the extension |
| `EdcScopeToCriterionTransformer` | `common-core` | Default impl replaced by this extension |
| `CredentialQueryResolverImpl` | `identity-hub-core` | Calls the transformer per scope string |
| `DefaultServicesExtension` | `common-core` | Registers default with `@Provider(isDefault = true)` |

---

## Limitations

This extension is a compatibility shim that lets our Identity Hub accept the
`org.eclipse.tractusx.vc.type` namespace in addition to `org.eclipse.edc.vc.type`. It is
load-bearing for our own connector (which still emits the `tractusx` prefix, see above) as well
as for external Tractus-X consumers (e.g. Cofinity-X beta). It can only be removed once both our
own connector *and* all relevant external deployments have migrated to the
`org.eclipse.edc.vc.type` namespace.
