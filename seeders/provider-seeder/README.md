# Provider Seeder

This tool initializes an EDC Provider with Assets, Policies, and Contract Definitions. It is a Python-based replacement for the `seed_provider.sh` bash script.

## Features

- **Resource Management**: Supports Assets, Policies, and Contract Definitions (v3 API).
- **Execution Order**: Automatically seeds resources in the correct order (Assets -> Policies -> Contracts).
- **Idempotency**: Checks if a resource (ID) already exists before attempting creation.
- **Sync Mode**: Use `--sync` to update existing resources via `PUT`.
- **Environment Support**: Loads configuration from an `env` file or environment variables.
- **Dry-run/Check**: Supports a `--check-only` mode.
- **List Mode**: Displays all currently seeded resources on the provider.

## Directory Structure

```text
provider_seeder/
├── initialize_provider.py  # Main execution script
├── env.example                # Template for environment configuration
├── README.md                  # This documentation
└── definitions/
    ├── assets/                # JSON files for Asset definitions
    ├── policies/              # JSON files for Policy definitions
    └── contracts/             # JSON files for Contract definitions
```

## Setup

1. **Environment Configuration**:
   Copy `env.example` to `env` and adjust the values:
   ```bash
   cp env.example env
   ```
   Edit the `env` file to set your `PROVIDER_MANAGEMENT_URL` and `PROVIDER_KEY`.

2. **Resource Definitions**:
   Place your resource JSON files in the respective subfolders under `definitions/`. The script will process all `.json` files.

## Usage

### Seed Provider
```bash
./initialize_provider.py
```

### Synchronize / Update Existing
```bash
./initialize_provider.py --sync
```

### Check Status
```bash
./initialize_provider.py --check-only
```

### List Resources
```bash
./initialize_provider.py --list
```

### Verbose & Debug Mode
```bash
./initialize_provider.py --verbose --debug
```

## Comparison with Bash Script

- **Reliability**: Uses proper API existence checks instead of blind `POST` calls with `sleep`.
- **Flexibility**: Individual JSON files for each resource allow for modular configuration.
- **Scalability**: Can handle any number of assets and policies without script modification.
