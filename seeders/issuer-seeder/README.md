# Issuer Initialization Tool

A Python script to autonomously initialize and manage a Dataspace Issuer infrastructure. This tool handles the creation and synchronization of the issuer identity, attestation definitions, credential definitions, and participant (holder) records.

## Features

- **Idempotency**: Safely run the script multiple times. It checks for existing resources before attempting creation.
- **Synchronization**: Detects differences between local JSON definitions and the server state, with the ability to update or replace them.
- **Minimal dependencies**: Uses Python standard libraries (`urllib`, `json`, `base64`) plus `PyYAML` (see `requirements.txt`). Install with `pip install -r requirements.txt`.
- **Interactive Setup**: Easy configuration of environment variables via CLI.
- **Validation Mode**: Verify the existence of all required resources without making changes.

## Prerequisites

- Python 3.6+
- Access to the Issuer Service and Identity API endpoints.
- Valid `ISSUER_KEY` (API Key).

## Setup & Configuration

Before running the script, you need to configure your environment. You can do this interactively:

```bash
python3 initialize_issuer.py --setup
```

This will create or update an `env` file in the same directory with the following variables:
- `ISSUER_KEY`: Your administrative API key.
- `ISSUER_DOMAIN`: The domain of your issuer service.
- `ISSUER_DID`: The Decentralized Identifier for your issuer.

## Usage

### 1. Standard Initialization
Creates all missing resources defined in the `definitions/` directory.
```bash
python3 initialize_issuer.py
```

### 2. Synchronization Mode
Compares local definitions with the server. If they differ, it updates (via `PUT`) or replaces (via `DELETE`+`POST`) the resources.
```bash
python3 initialize_issuer.py --sync
```

### 3. List Mode
List all managed resources (Issuers, Attestations, Credentials, Participants) currently on the server.
```bash
python3 initialize_issuer.py --list
```

### 4. Check-Only Mode
Verify if the infrastructure is complete without making any changes. Returns exit code 0 if everything exists, or 1 if resources are missing.
```bash
python3 initialize_issuer.py --check-only
```

### 5. Verbose & Debug
See detailed API interactions and JSON payloads.
```bash
python3 initialize_issuer.py --verbose --debug
```

## Directory Structure

The script looks for JSON definitions in the following subdirectories:

- `definitions/attestations/`: JSON files defining attestation types.
- `definitions/credentials/`: JSON files for credential definitions (mappings, schemas, etc.).
- `definitions/participants/`: JSON files for holders/participants.

## Synchronization Logic

The `--sync` flag uses a deep-comparison algorithm:
- **Normalization**: It strips read-only server metadata (like timestamps) and normalizes data types (e.g., string `"true"` vs boolean `true`) before comparing.
- **Credential Definitions & Participants**: Updated using `PUT` requests.
- **Attestation Definitions**: Since the API does not support `PUT` for attestations, they are replaced using a `DELETE` followed by a `POST`.

## Exit Codes
- `0`: Success (or all resources exist in `--check-only` mode).
- `1`: Failure to create/update resources (or some resources missing in `--check-only` mode).
