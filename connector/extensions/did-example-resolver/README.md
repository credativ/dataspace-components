# DID Example Resolver Extension

This module provides a demo-oriented extension to seed essential security keys into the EDC Vault when using an in-memory implementation.

## Functionality

The `SecretsExtension` is designed for development and demonstration scenarios where a persistent or shared vault is not available. It performs the following actions during the `initialize` phase:

1.  **Vault Check:** It checks if the currently injected `Vault` is an `InMemoryVault`.
2.  **Key Seeding:** If using an in-memory vault, it seeds a hardcoded Elliptic Curve (EC) keypair (public and private key) into the vault.
3.  **STS Configuration:** The keys are stored using aliases defined in the configuration:
    *   `edc.iam.sts.privatekey.alias`: Alias for the private key.
    *   `edc.iam.sts.publickey.id`: Alias/ID for the public key.

## Purpose

In a distributed EDC setup (e.g., Connector and Identity Hub), certain components like the Security Token Service (STS) require access to the same keypair for signing and verifying tokens. Since `InMemoryVault` is local to each process, this extension ensures that both components have access to the same (hardcoded) keys without requiring a complex external vault setup (like HashiCorp Vault).

## Configuration

The extension relies on the following configuration properties to determine the aliases under which the keys are stored:

| Property | Description |
| :--- | :--- |
| `edc.iam.sts.privatekey.alias` | The vault alias where the private key will be stored. |
| `edc.iam.sts.publickey.id` | The vault alias/ID where the public key will be stored. |

## Usage

This extension should **ONLY** be used for development, testing, or demonstration purposes. 

> **Warning:** This extension hard-codes a private key. **NEVER use this module in a production environment.**
