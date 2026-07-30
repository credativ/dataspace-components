# Super-User Seed Extension

This module provides a mechanism to automatically seed a "super-user" participant in the Identity Hub during the startup of the EDC runtime.

## Functionality

The `ParticipantContextSeedExtension` performs the following actions during its `start` phase:

1.  **Check for existence:** It checks if a participant with the configured super-user ID already exists in the `ParticipantContextService`.
2.  **Create super-user:** If it doesn't exist, it creates a new participant with:
    *   **Participant ID:** Configurable (default: `super-user`).
    *   **DID:** `did:web:<participantId>` (not intended for resolution).
    *   **Key:** A default Ed25519 key pair is generated.
    *   **Roles:** Assigned the `ROLE_ADMIN` role, granting full administrative access to the Identity Hub.
3.  **API Key Management:**
    *   By default, it uses the API key generated during participant creation.
    *   An explicit API key can be provided via configuration. If provided, it is stored in the `Vault`.
    *   The API key is logged to the monitor at `INFO` level upon successful creation.

## Configuration

The extension can be configured using the following properties:

| Property | Description | Default |
| :--- | :--- | :--- |
| `edc.ih.api.superuser.id` | The participant ID for the super-user. | `super-user` |
| `edc.ih.api.superuser.key` | An optional, explicit API key to be set for the super-user. Should follow the format `base64(<participantId>).<random-string>`. | N/A |

## Usage

This extension is particularly useful for development and initial deployment scenarios where an administrative user is required to manage the Identity Hub via its API without manual database initialization.

> **Warning:** In production environments, ensure that the logged API key is handled securely and consider providing a pre-defined key via a secure vault or configuration.
