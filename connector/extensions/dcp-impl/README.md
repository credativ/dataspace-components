# DCP Implementation Extension

This extension configures the EDC Connector for the Dataspace Connectivity Protocol (DCP) Identity and Trust (IAT) implementation used in the demo scenario.

## Features

- **Signature Verification**: Registers `Jws2020SignatureSuite` for verifying JSON-LD credentials.
- **Trusted Issuers**: Configures a list of issuers trusted to issue credentials.
- **Policy Scopes**:
  - Enforces a default `MembershipCredential` requirement for catalog, negotiation, and transfer requests.
  - Extracts data access scopes from policy constraints.

## Configuration

| Parameter | Description | Default |
| :--- | :--- | :--- |
| `edc.demo.dcp.trusted.issuers` | Comma-separated list of trusted issuer DIDs. | `did:web:dataspace-issuer,did:web:localhost%3A9876,did:web:localhost%3A10100` |