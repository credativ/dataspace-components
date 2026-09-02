# Participant Seeder Web UI (deprecated)

> **Deprecated.** This FastAPI + Alpine.js UI has been reimplemented in the main
> EDC System Dashboard (`dashboard/`), which now provides the Participants,
> Credentials, DID Documents and Request-Templates screens against the same
> IdentityHub API — as part of a single Node.js/TypeScript app. This web UI is no
> longer deployed by the Helm charts (only the CLI seeding Job remains). It is
> kept here for reference and will be removed in a future cleanup.

FastAPI + Alpine.js admin interface for the participant-side IdentityHub operations.

## Setup

```bash
cd seeders/participant-seeder/web
pip install -r requirements.txt
uvicorn main:app --reload --port 8001
```

Open http://localhost:8001

## Configuration

Fill in the four fields in the Configuration bar and click **Save**:

| Field | Env var | Description |
|-------|---------|-------------|
| PARTICIPANT_DOMAIN | `PARTICIPANT_DOMAIN` | Base URL of the participant IdentityHub (with scheme), e.g. `https://host/participant-a` |
| PARTICIPANT_EDC_DOMAIN | `PARTICIPANT_EDC_DOMAIN` | Base URL of the EDC connector (with scheme), used for the DSP `ProtocolEndpoint`, e.g. `https://host/participant-a/edc`. Falls back to `PARTICIPANT_DOMAIN` if not set. |
| PARTICIPANT_DID | `PARTICIPANT_DID` | DID of this participant |
| ISSUER_DID | `ISSUER_DID` | DID of the credential issuer |
| PARTICIPANT_KEY | `PARTICIPANT_KEY` | API key (`x-api-key` header) |

Settings are persisted to `../env` (i.e. `seeders/participant-seeder/env`).

## Tabs

### Participants
List, create, and delete participant contexts registered in the IdentityHub.

### Credentials
Select a participant, view its issued credentials, and submit credential requests.
Requests support `${ISSUER_DID}`, `${PARTICIPANT_DID}`, `${PARTICIPANT_DID_BASE64}`, and `${PARTICIPANT_DOMAIN}` placeholders (substituted server-side).

### DID Documents
Query DID documents for a participant and patch individual service endpoints. Note: the IdentityHub API requires the DID to be Base64-encoded in the path and uses `?serviceId=` for DELETE operations.

### Local Files
Manage JSON request files in `definitions/requests/`. Use **Send** to submit a file directly to the selected participant (participant must be selected in the Credentials tab first).

## Authentication

Authentication is controlled by environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `DASHBOARD_USER` | `admin` | Login username |
| `DASHBOARD_PASSWORD` | *(empty)* | Login password; authentication is disabled when empty |
| `SESSION_SECRET` | *(random)* | Secret key for signing session cookies; a random key is generated on startup if unset (sessions are invalidated on restart) |

When `DASHBOARD_PASSWORD` is set, all pages and API endpoints require a valid session. The login form is at `/login`; sessions expire after 24 hours.

For local development, leave `DASHBOARD_PASSWORD` unset to skip authentication entirely.

## Placeholder Substitution

When sending credential requests, the backend replaces:

| Placeholder | Value |
|-------------|-------|
| `${ISSUER_DID}` | Configured `issuer_did` |
| `${PARTICIPANT_DID}` | Configured `participant_did` |
| `${PARTICIPANT_DID_BASE64}` | Base64-encoded `participant_did` |
| `${PARTICIPANT_DOMAIN}` | Configured `participant_domain` |

This mirrors the behaviour of `../initialize_participant.py`.
