# Participant Seeder

This tool initializes a participant (consumer) in the Identity Hub and requests necessary credentials from an issuer. It is a Python-based replacement for the `create_participent_identityhub.sh` bash script.

## Features

- **Participant Creation**: Automatically registers the participant with `CredentialService` and `ProtocolEndpoint`.
- **Smart Credential Requests**: Processes all JSON-based credential requests stored in `definitions/requests/`. By default, it skips requests for credential types that the participant already possesses.
- **Sync Mode**: Use `--sync` to force re-requests and update service endpoints if they differ from the target configuration.
- **Idempotency**: Checks if the participant already exists before attempting creation.
- **Environment Support**: Loads configuration from an `env` file or environment variables.
- **Dry-run/Check**: Supports a `--check-only` mode to verify the current state without making changes.

## Directory Structure

```text
participant_seeder/
├── initialize_participant.py  # Main execution script
├── env.example                # Template for environment configuration
├── README.md                  # This documentation
└── definitions/
    └── requests/              # JSON files for credential requests
        ├── demo-credential.json
        ├── foobar-credential.json
        └── membership-credential.json
```

## Setup

1. **Environment Configuration**:
   Copy `env.example` to `env` and adjust the values, or use a YAML config file (see `config.example.yaml`):
   ```bash
   cp config.example.yaml config.yaml
   ```

   Key configuration values:

   | Key (YAML / env var) | Description |
   |---|---|
   | `participant.domain` / `PARTICIPANT_DOMAIN` | Hostname of the IdentityHub (without scheme), e.g. `host/participant-a` |
   | `participant.edc_domain` / `PARTICIPANT_EDC_DOMAIN` | Hostname of the EDC connector (without scheme), used for the DSP `ProtocolEndpoint`, e.g. `host/participant-a/edc`. Defaults to `participant.domain` if not set. |
   | `participant.did` / `PARTICIPANT_DID` | DID of this participant |
   | `participant.key` / `PARTICIPANT_KEY` | Superuser API key (`x-api-key`) |
   | `issuer.did` / `ISSUER_DID` | DID of the trusted credential issuer |

2. **Credential Requests**:
   Place any credential request JSON files in `definitions/requests/`. The script will process all `.json` files in that directory.

## Usage

### Initialize Participant and Request Credentials
```bash
./initialize_participant.py
```

### Synchronize / Force Update
```bash
./initialize_participant.py --sync
```

### Check Only (Validation)
Verify if the participant is already registered:
```bash
./initialize_participant.py --check-only
```

### List Resources
List registered participants and current credentials:
```bash
./initialize_participant.py --list
```

### Verbose & Debug Mode
See detailed API requests and responses:
```bash
./initialize_participant.py --verbose --debug
```

## Comparison with Bash Script

- **Flexibility**: Instead of hardcoded `curl` commands, requests are loaded from JSON files.
- **Intelligence**: Skips redundant requests by checking existing credentials.
- **Robustness**: Better error handling and reporting via Python's `urllib`.
- **Maintainability**: Clear separation of logic (Python) and data (JSON).
