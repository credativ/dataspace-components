# EDC Policy Documentation

This document describes the available policies in EDC, their technical foundation, and all examples that can be entered in the Dashboard.

## Architecture

```
IssuerService ──► issues VCs ──► IdentityHub (stores VCs)
                                         │
                                         ▼
                               EDC ParticipantAgent
                               (carries VCs as "vc" claim)
                                         │
                                         ▼
                               PolicyEngine evaluates
                               AtomicConstraints against VCs
```

Policies in EDC are based on [ODRL (Open Digital Rights Language)](https://www.w3.org/TR/odrl-model/). Evaluation is performed by registered `AtomicConstraintRuleFunction` implementations in the `dcp-impl` extension (`MembershipCredential`, `DataAccess.level`) and the `did-policy` extension (`HolderIdentifier`).

Further official documentation:

- [EDC Policy Engine — Official Documentation](https://eclipse-edc.github.io/docs/#/submodule/Connector/docs/developer/policy-engine)
- [Dataspace Protocol — Contract Negotiation & Policy](https://docs.internationaldataspaces.org/ids-knowledgebase/v/dataspace-protocol/contract-negotiation/contract.negotiation.protocol)
- [ODRL Information Model 2.2 (W3C)](https://www.w3.org/TR/odrl-model/)

---

## Registered Constraint Keys

Exactly **three** constraint keys are implemented in the system. Only these are evaluated by EDC — all other constraints are silently ignored.

### 1. `MembershipCredential`

| Property | Value |
|---|---|
| Rule type | `permission` |
| Implementation | `MembershipCredentialEvaluationFunction.java` |
| Valid operator | `eq` (only supported operator) |
| Valid value | `"active"` (only valid value) |
| Evaluated VC | `MembershipCredential` |
| Evaluated claim | none — presence of the credential type is sufficient |
| Check logic | a `MembershipCredential` must be present in the presented credentials |
| Active scopes | `catalog`, `contract.negotiation`, `transfer.process` |

The `MembershipCredential` is issued by the **IssuerService** (definition: `membership-credential-def`). Membership is proven by the mere presence of the credential: it is signed by a trusted issuer and verified before policy evaluation, so no further claim (such as a start date) is inspected. The attestation source is the database-free `membership` type (`MembershipAttestationSource`), which derives `holderIdentifier` = the holder's DID at issuance time.

### 2. `HolderIdentifier`

| Property | Value |
|---|---|
| Rule type | `permission` |
| Implementation | `HolderIdentifierConstraintFunction.java` |
| Valid operators | `eq` (exact match), `isAnyOf` (allow-list) |
| Valid value | Any string (e.g. `did:web:company.example.com` or `BPNL0000000001XX`), or a list thereof |
| Evaluated VC | `MembershipCredential` |
| Evaluated claim | `credentialSubject.holderIdentifier` |
| Check logic | `holderIdentifier` must equal (or be contained in) the constraint value |
| Active scopes | `catalog`, `contract.negotiation`, `transfer.process` |

The `holderIdentifier` is set by the **IssuerService** from the participant's `holderId` during credential issuance. It is signed by the trusted issuer, making it a tamper-proof identity assertion — analogous to the BPN in Tractus-X.

### 3. `DataAccess.level`

| Property | Value |
|---|---|
| Rule type | `obligation` |
| Implementation | `DataAccessLevelFunction.java` |
| Valid operator | `eq` (only supported operator) |
| Valid values | any string (must match the `level` claim in the VC) |
| Evaluated VC | `DataProcessorCredential` |
| Evaluated claims | `contractVersion` (must be present) + `level` (must equal `rightOperand`) |
| Active scopes | `catalog`, `contract.negotiation`, `transfer.process` |

> **Note:** The `DataProcessorCredential` has no definition in the IssuerService. It must be issued manually or via an external issuer.

---

## DCP Scope Mapping

Before policy evaluation, the EDC connector requests the required VC scopes from the consumer's IdentityHub via DCP:

| Condition | Requested scope |
|---|---|
| Always (default) | `org.eclipse.edc.vc.type:MembershipCredential:read` |
| When a `HolderIdentifier` constraint is present | `org.eclipse.edc.vc.type:MembershipCredential:read` |
| When constraints with prefix `DataAccess.` are present | `org.eclipse.edc.vc.type:DataProcessorCredential:read` |

Trusted issuers (configurable via `edc.demo.dcp.trusted.issuers`):
- `did:web:dataspace-issuer`
- `did:web:localhost%3A9876`
- `did:web:localhost%3A10100`

---

## Limitations

- **`MembershipCredential` constraint** only accepts `eq` operator and `"active"` as `rightOperand`.
- **`HolderIdentifier` constraint** only accepts `eq` and `isAnyOf` operators. Other operators are rejected.
- **`DataAccess.level` constraint** only accepts the `eq` operator.
- **`DataProcessorCredential`** has no automated issuance flow in the IssuerService.
- **AND combinations** within a single constraint are not possible. Combinations are achieved either via `accessPolicy`/`contractPolicy` in ContractDefinitions or by using both `permission` and `obligation` in one PolicyDefinition.

---

## Example Policies (Dashboard-ready)

The following JSON blocks can be pasted directly into the Dashboard under **Policy → Create New Policy** in the ODRL textarea.

---

### Policy: `open-access`

No credential required. Any participant may access the asset.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "open-access",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use"
            }
        ]
    }
}
```

---

### Policy: `members-only`

Access restricted to participants with an active `MembershipCredential`.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "members-only",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "MembershipCredential",
                    "operator": "eq",
                    "rightOperand": "active"
                }
            }
        ]
    }
}
```

---

### Policy: `participant-did-exact`

Access restricted to a single participant identified by their `did:web` identifier.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "participant-did-exact",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "HolderIdentifier",
                    "operator": "eq",
                    "rightOperand": "did:web:company.example.com"
                }
            }
        ]
    }
}
```

---

### Policy: `participant-did-allowlist`

Access restricted to a defined set of participants by their `did:web` identifiers.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "participant-did-allowlist",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "HolderIdentifier",
                    "operator": "isAnyOf",
                    "rightOperand": [
                        "did:web:company-a.example.com",
                        "did:web:company-b.example.com"
                    ]
                }
            }
        ]
    }
}
```

---

### Policy: `member-and-participant-did`

Combines membership requirement with a specific participant DID. The consumer must be both an active member and the named participant.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "member-and-participant-did",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use",
                "constraint": {
                    "and": [
                        {
                            "leftOperand": "MembershipCredential",
                            "operator": "eq",
                            "rightOperand": "active"
                        },
                        {
                            "leftOperand": "HolderIdentifier",
                            "operator": "eq",
                            "rightOperand": "did:web:company.example.com"
                        }
                    ]
                }
            }
        ]
    }
}
```

---

### Policy: `data-processor-processing`

Requires a `DataProcessorCredential` with `level = "processing"`.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "data-processor-processing",
    "policy": {
        "@type": "Set",
        "obligation": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "DataAccess.level",
                    "operator": "eq",
                    "rightOperand": "processing"
                }
            }
        ]
    }
}
```

---

### Policy: `data-processor-sensitive`

Requires a `DataProcessorCredential` with `level = "sensitive"`.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "data-processor-sensitive",
    "policy": {
        "@type": "Set",
        "obligation": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "DataAccess.level",
                    "operator": "eq",
                    "rightOperand": "sensitive"
                }
            }
        ]
    }
}
```

---

### Policy: `member-and-processing-combined`

Combines membership requirement and DataProcessor level in a single PolicyDefinition. The consumer must present both an active `MembershipCredential` and a `DataProcessorCredential` with `level = "processing"`.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "member-and-processing-combined",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "MembershipCredential",
                    "operator": "eq",
                    "rightOperand": "active"
                }
            }
        ],
        "obligation": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "DataAccess.level",
                    "operator": "eq",
                    "rightOperand": "processing"
                }
            }
        ]
    }
}
```

---

### Policy: `member-and-sensitive-combined`

Same as above, but with `level = "sensitive"`.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "member-and-sensitive-combined",
    "policy": {
        "@type": "Set",
        "permission": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "MembershipCredential",
                    "operator": "eq",
                    "rightOperand": "active"
                }
            }
        ],
        "obligation": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "DataAccess.level",
                    "operator": "eq",
                    "rightOperand": "sensitive"
                }
            }
        ]
    }
}
```

---

### Policy: `data-access-restricted` (Custom Level)

Example for a custom DataAccess level. The value (`"restricted"`) can be chosen freely as long as it matches the `level` claim in the issued `DataProcessorCredential`.

```json
{
    "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
    "@type": "PolicyDefinition",
    "@id": "data-access-restricted",
    "policy": {
        "@type": "Set",
        "obligation": [
            {
                "action": "use",
                "constraint": {
                    "leftOperand": "DataAccess.level",
                    "operator": "eq",
                    "rightOperand": "restricted"
                }
            }
        ]
    }
}
```

---

## Policy Combinations in ContractDefinitions

A `ContractDefinition` links two policies to an asset:

- **`accessPolicyId`**: Controls catalog visibility (who can see the asset)
- **`contractPolicyId`**: Controls contract negotiation (who can transfer the asset)

| Scenario | `accessPolicyId` | `contractPolicyId` |
|---|---|---|
| Fully open | `open-access` | `open-access` |
| Members see asset only | `members-only` | `open-access` |
| Specific participant only | `participant-did-exact` | `participant-did-exact` |
| Defined allow-list of participants | `participant-did-allowlist` | `participant-did-allowlist` |
| Members only, DataProcessor level required for transfer | `members-only` | `data-processor-processing` |
| Members only, sensitive level required for transfer | `members-only` | `data-processor-sensitive` |
| All see asset, DataProcessor level required for transfer | `open-access` | `data-processor-processing` |
| All requirements in one policy | `member-and-processing-combined` | `member-and-processing-combined` |

---

## Relevant Source Files

| File | Description |
|---|---|
| `connector/extensions/dcp-impl/src/main/java/org/eclipse/edc/demo/dcp/policy/PolicyEvaluationExtension.java` | Registers `MembershipCredential` and `DataAccess.level` evaluation functions |
| `connector/extensions/dcp-impl/src/main/java/org/eclipse/edc/demo/dcp/policy/MembershipCredentialEvaluationFunction.java` | Evaluation logic for `MembershipCredential` |
| `connector/extensions/dcp-impl/src/main/java/org/eclipse/edc/demo/dcp/policy/DataAccessLevelFunction.java` | Evaluation logic for `DataAccess.level` |
| `connector/extensions/dcp-impl/src/main/java/org/eclipse/edc/demo/dcp/core/DcpPatchExtension.java` | Trusted issuers and default scope configuration |
| `connector/extensions/dcp-impl/src/main/java/org/eclipse/edc/demo/dcp/core/DataAccessCredentialScopeExtractor.java` | Scope extraction for `DataAccess.*` constraints |
| `connector/extensions/did-policy/src/main/java/org/eclipse/edc/extension/didpolicy/DidPolicyExtension.java` | Registers `HolderIdentifier` evaluation function and scope extractor |
| `connector/extensions/did-policy/src/main/java/org/eclipse/edc/extension/didpolicy/HolderIdentifierConstraintFunction.java` | Evaluation logic for `HolderIdentifier` |
| `connector/extensions/did-policy/src/main/java/org/eclipse/edc/extension/didpolicy/HolderIdentifierScopeExtractor.java` | Scope extraction for `HolderIdentifier` constraints |
| `seeders/provider-seeder/definitions/policies/` | Pre-seeded policy definitions |
| `seeders/issuer-seeder/definitions/credentials/membership-credential-def.json` | MembershipCredential schema (incl. `holderIdentifier` mapping) |
| `seeders/provider-seeder/definitions/contracts/` | ContractDefinitions (policy ↔ asset mapping) |
