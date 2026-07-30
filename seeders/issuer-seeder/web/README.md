# Issuer Seeder Web UI

A FastAPI-based web interface for managing an Identity Hub issuer service.

## Features

- **Configuration** – Set issuer domain, DID, and API key (persisted to `../env`)
- **Issuers** – List, create, and delete participants on the issuer service
- **Attestations** – Query, create, and delete attestations for the configured issuer DID
- **Credential Definitions** – List, create, update, and delete credential definitions
- **Issued Credentials** – View issued credentials; revoke, suspend, or resume individual credentials
- **Participants / Holders** – List, create, update, and delete holder entries
- **Local Definition Files** – Browse and edit local JSON definition files from `../definitions/`

## Requirements

- Python 3.9+
- Dependencies listed in `requirements.txt`

## Setup

```bash
pip install -r requirements.txt
```

## Running

From the `web/` directory:

```bash
uvicorn main:app --reload
```

The UI is then available at `http://localhost:8000`.

## Configuration

On first use, open the UI and fill in the **Settings** section:

| Field           | Description                        |
|-----------------|------------------------------------|
| `Issuer Domain` | Hostname of the issuer service     |
| `Issuer DID`    | DID of the issuer participant      |
| `API Key`       | `x-api-key` for the issuer service |

Settings are written to `../env` and reloaded on each request.

## Authentication

Authentication is controlled by environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `DASHBOARD_USER` | `admin` | Login username |
| `DASHBOARD_PASSWORD` | *(empty)* | Login password; authentication is disabled when empty |
| `SESSION_SECRET` | *(random)* | Secret key for signing session cookies; a random key is generated on startup if unset (sessions are invalidated on restart) |

When `DASHBOARD_PASSWORD` is set, all pages and API endpoints require a valid session. The login form is at `/login`; sessions expire after 24 hours.

For local development, leave `DASHBOARD_PASSWORD` unset to skip authentication entirely.

## API

The backend exposes a REST API under `/api/`. Interactive docs are available at `http://localhost:8000/docs`.
