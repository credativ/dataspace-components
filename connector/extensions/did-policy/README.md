# DID Policy Extension

Implements the `HolderIdentifier` policy constraint for the EDC connector, enabling access control based on the counterparty's `credentialSubject.holderIdentifier` claim in their `MembershipCredential`.

This is the dataspace equivalent of the Tractus-X BPN/BPNL policy. The constraint works for any string value in `holderIdentifier`, including `did:web` identifiers (this dataspace) and BPN numbers (Tractus-X / Catena-X).

## How It Works

During contract negotiation and data transfer, the counterparty presents a `MembershipCredential` issued and signed by the dataspace trusted issuer. This credential contains a `credentialSubject.holderIdentifier` claim set to the participant's identifier at issuance time.

The `HolderIdentifier` constraint extracts this claim and compares it against the policy value.

```
IssuerService seeds MembershipCredential
  └─ credentialSubject.holderIdentifier = "did:web:company.example.com"
                                        or "BPNL0000000001XX"

Policy evaluation:
  HolderIdentifier EQ "did:web:company.example.com"
    └─ reads holderIdentifier from MembershipCredential → matches → granted
```

## Supported Operators

| Operator | Description | Example |
|---|---|---|
| `eq` | Exact match against a single identifier | `HolderIdentifier EQ "did:web:company.example.com"` |
| `isAnyOf` | Match against an allow-list | `HolderIdentifier IS_ANY_OF ["did:web:a.example.com", "BPNL0000000001XX"]` |

## Example Policies

**Single participant (did:web):**
```json
{
    "permission": [{
        "action": "use",
        "constraint": {
            "leftOperand": "HolderIdentifier",
            "operator": "eq",
            "rightOperand": "did:web:company.example.com"
        }
    }]
}
```

**Single participant (BPN):**
```json
{
    "permission": [{
        "action": "use",
        "constraint": {
            "leftOperand": "HolderIdentifier",
            "operator": "eq",
            "rightOperand": "BPNL0000000001XX"
        }
    }]
}
```

**Mixed allow-list (did:web + BPN):**
```json
{
    "permission": [{
        "action": "use",
        "constraint": {
            "leftOperand": "HolderIdentifier",
            "operator": "isAnyOf",
            "rightOperand": [
                "did:web:company-a.example.com",
                "BPNL0000000001XX"
            ]
        }
    }]
}
```

See [docs/edc-policies.md](../../../../docs/edc-policies.md) for full examples including ContractDefinition combinations.

## Components

| Class | Purpose |
|---|---|
| `DidPolicyExtension` | `ServiceExtension` — registers the constraint function and scope extractor for all three EDC policy scopes |
| `HolderIdentifierConstraintFunction` | Extracts `holderIdentifier` from the counterparty's `MembershipCredential` and evaluates the constraint |
| `HolderIdentifierScopeExtractor` | Ensures `MembershipCredential` is requested from the counterparty's IdentityHub when the constraint is present |
