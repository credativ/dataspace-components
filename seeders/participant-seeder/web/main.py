#!/usr/bin/env python3
"""FastAPI web interface for the Participant Seeder."""

import base64
import json
import logging
import os
import secrets as _secrets
from pathlib import Path
from typing import Any

import httpx
from fastapi import Body, FastAPI, Form, HTTPException, Query, Request
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

logger = logging.getLogger("participant_seeder")

ROOT_DIR = Path(__file__).parent.parent          # participant_seeder/
ENV_FILE = ROOT_DIR / "env"
REQUESTS_DIR = ROOT_DIR / "definitions" / "requests"
STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI(title="Participant Seeder UI")

# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

_DASHBOARD_USER = os.getenv("DASHBOARD_USER", "admin")
_DASHBOARD_PASSWORD = os.getenv("DASHBOARD_PASSWORD", "")
_SESSION_SECRET = os.getenv("SESSION_SECRET") or _secrets.token_hex(32)
_AUTH_ENABLED = bool(_DASHBOARD_PASSWORD)

if not _AUTH_ENABLED:
    import warnings
    warnings.warn("DASHBOARD_PASSWORD not set – dashboard authentication is disabled", stacklevel=1)


@app.get("/login")
async def login_page():
    return FileResponse(STATIC_DIR / "login.html")


@app.post("/login")
async def do_login(
    request: Request,
    username: str = Form(...),
    password: str = Form(...),
):
    if _AUTH_ENABLED and username == _DASHBOARD_USER and password == _DASHBOARD_PASSWORD:
        request.session["authenticated"] = True
        return RedirectResponse(url="./", status_code=303)
    return RedirectResponse(url="./login?error=1", status_code=303)


@app.get("/logout")
async def logout(request: Request):
    request.session.clear()
    return RedirectResponse(url="./login", status_code=303)


@app.middleware("http")
async def _auth_guard(request: Request, call_next):
    if not _AUTH_ENABLED or request.url.path in ("/login", "/logout"):
        return await call_next(request)
    if not request.session.get("authenticated"):
        if request.url.path.startswith("/api/"):
            return Response(
                content='{"detail":"Not authenticated"}',
                status_code=401,
                media_type="application/json",
            )
        return RedirectResponse(url="./login", status_code=302)
    return await call_next(request)


# SessionMiddleware must be added after the auth guard so it wraps it (runs first)
app.add_middleware(SessionMiddleware, secret_key=_SESSION_SECRET, max_age=86400, https_only=False)

_CLIENT_CERT = os.getenv("CLIENT_CERT") or None
_CLIENT_KEY = os.getenv("CLIENT_KEY") or None
_CLIENT_KEY_PASSWORD = os.getenv("CLIENT_KEY_PASSWORD") or None


def make_client() -> httpx.AsyncClient:
    cert = None
    if _CLIENT_CERT and _CLIENT_KEY:
        cert = (_CLIENT_CERT, _CLIENT_KEY, _CLIENT_KEY_PASSWORD) if _CLIENT_KEY_PASSWORD \
               else (_CLIENT_CERT, _CLIENT_KEY)
    return httpx.AsyncClient(verify=False, cert=cert, timeout=15)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def load_config() -> dict:
    config = {
        "participant_key": os.getenv("PARTICIPANT_KEY", ""),
        "participant_domain": os.getenv("PARTICIPANT_DOMAIN", ""),
        "edc_domain": os.getenv("PARTICIPANT_EDC_DOMAIN", ""),
        "participant_did": os.getenv("PARTICIPANT_DID", ""),
        "issuer_did": os.getenv("ISSUER_DID", ""),
    }
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            val = val.strip().strip('"').strip("'")
            if key == "PARTICIPANT_KEY":
                config["participant_key"] = val
            elif key == "PARTICIPANT_DOMAIN":
                config["participant_domain"] = val
            elif key == "PARTICIPANT_DID":
                config["participant_did"] = val
            elif key == "ISSUER_DID":
                config["issuer_did"] = val
    return config


def save_config_to_file(participant_key: str, participant_domain: str, participant_did: str, issuer_did: str):
    content = (
        f'PARTICIPANT_KEY="{participant_key}"\n'
        f'PARTICIPANT_DOMAIN="{participant_domain}"\n'
        f'PARTICIPANT_DID="{participant_did}"\n'
        f'ISSUER_DID="{issuer_did}"\n'
    )
    ENV_FILE.write_text(content)


def participant_headers(config: dict) -> dict:
    return {"Content-Type": "application/json", "x-api-key": config["participant_key"]}


def did_b64(did: str) -> str:
    return base64.b64encode(did.encode()).decode()


async def proxy(method: str, url: str, headers: dict, data: Any = None) -> tuple[int, Any]:
    try:
        async with make_client() as client:
            kwargs: dict = {"headers": headers}
            if data is not None:
                kwargs["json"] = data
            r = await client.request(method, url, **kwargs)
            try:
                return r.status_code, r.json()
            except Exception:
                return r.status_code, r.text
    except httpx.ConnectTimeout:
        raise HTTPException(status_code=504, detail=f"Connection timed out: {url}")
    except httpx.ConnectError as e:
        raise HTTPException(status_code=502, detail=f"Cannot reach participant service at {url}: {e}")
    except httpx.RequestError as e:
        raise HTTPException(status_code=502, detail=f"Request error: {e}")


def require_config(config: dict):
    if not config["participant_domain"] or not config["participant_key"]:
        raise HTTPException(status_code=400, detail="Participant domain and API key must be configured first.")


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

@app.get("/api/config")
async def get_config():
    cfg = load_config()
    return {
        "participant_domain": cfg["participant_domain"],
        "edc_domain": cfg["edc_domain"],
        "participant_did": cfg["participant_did"],
        "participant_key": cfg["participant_key"],
        "issuer_did": cfg["issuer_did"],
        "participant_key_set": bool(cfg["participant_key"]),
    }


@app.post("/api/config")
async def update_config(body: dict = Body(...)):
    save_config_to_file(
        body.get("participant_key", ""),
        body.get("participant_domain", ""),
        body.get("participant_did", ""),
        body.get("issuer_did", ""),
    )
    return {"status": "saved"}


# ---------------------------------------------------------------------------
# Participants
# ---------------------------------------------------------------------------

@app.get("/api/participants")
async def list_participants():
    cfg = load_config()
    require_config(cfg)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants"
    status, data = await proxy("GET", url, participant_headers(cfg))
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    return data


@app.post("/api/participants")
async def create_participant(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants/"
    status, data = await proxy("POST", url, participant_headers(cfg), body)
    if status not in (200, 201):
        raise HTTPException(status_code=status, detail=data)
    return data


@app.delete("/api/participants/{participant_id:path}")
async def delete_participant(participant_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(participant_id)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants/{b64}"
    status, data = await proxy("DELETE", url, participant_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Credentials per participant  (participant_id as query param to avoid path routing conflicts)
# ---------------------------------------------------------------------------

def _belongs_to_participant(cred: dict, participant_did: str) -> bool:
    """Return True when the credential belongs to the given participant DID.

    The IdentityHub API may return all credentials regardless of the participant
    path parameter when a super-user API key is used.  We filter client-side:
    1. Check EDC's participantContextId field (most reliable).
    2. Fall back to credentialSubject.id inside the VC.
    """
    ctx = cred.get("participantContextId")
    if ctx is not None:
        return ctx == participant_did
    # Nested: { verifiableCredential: { credential: { credentialSubject: ... } } }
    vc_cred = (cred.get("verifiableCredential") or {}).get("credential") or {}
    # Flat fallback: { credential: { credentialSubject: ... } }
    if not vc_cred:
        vc_cred = cred.get("credential") or {}
    subject = vc_cred.get("credentialSubject") or {}
    if not subject:
        # Cannot determine ownership – include to avoid hiding credentials
        return True
    if isinstance(subject, list):
        return any(s.get("id") == participant_did for s in subject)
    holder = subject.get("id")
    if holder is None:
        return True
    return holder == participant_did


@app.get("/api/credentials")
async def list_credentials(participant_id: str = Query(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(participant_id)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants/{b64}/credentials"
    status, data = await proxy("GET", url, participant_headers(cfg))
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    if isinstance(data, list):
        data = [c for c in data if _belongs_to_participant(c, participant_id)]
    return data


@app.post("/api/credentials/request")
async def request_credential(participant_id: str = Query(...), body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    # Placeholder substitution – mirrors initialize_participant.py lines 237-249
    b64_participant = did_b64(cfg["participant_did"]) if cfg["participant_did"] else ""
    raw = json.dumps(body)
    raw = raw.replace("${ISSUER_DID}", cfg["issuer_did"])
    raw = raw.replace("${PARTICIPANT_DID}", cfg["participant_did"])
    raw = raw.replace("${PARTICIPANT_DID_BASE64}", b64_participant)
    raw = raw.replace("${PARTICIPANT_DOMAIN}", cfg["participant_domain"])
    payload = json.loads(raw)

    b64 = did_b64(participant_id)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants/{b64}/credentials/request"
    status, data = await proxy("POST", url, participant_headers(cfg), payload)
    if status not in (200, 201, 204):
        raise HTTPException(status_code=status, detail=data)
    return data or {"status": "submitted"}


# ---------------------------------------------------------------------------
# DID Documents  (participant_id as query param)
# ---------------------------------------------------------------------------

@app.post("/api/dids/query")
async def query_dids(participant_id: str = Query(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(participant_id)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants/{b64}/dids/query"
    status, data = await proxy("POST", url, participant_headers(cfg), {"filterExpression": []})
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    # The API may return DID documents for all participants; filter by doc.id == participant_did
    if isinstance(data, list):
        data = [d for d in data if d.get("id") == participant_id]
    return data


@app.patch("/api/dids/{did}/endpoints")
async def patch_did_endpoint(did: str, participant_id: str = Query(...), body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(participant_id)
    did_b64_encoded = did_b64(did)
    url = f"{cfg['participant_domain']}/api/identity/v1alpha/participants/{b64}/dids/{did_b64_encoded}/endpoints"
    logger.warning("PATCH %s  body=%s", url, body)
    status, data = await proxy("PATCH", url, participant_headers(cfg), body)
    logger.warning("PATCH response %s: %s", status, data)
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return data or {"status": "updated"}


# ---------------------------------------------------------------------------
# Local Files
# ---------------------------------------------------------------------------

@app.get("/api/local/requests")
async def list_local_requests():
    if not REQUESTS_DIR.exists():
        return []
    files = []
    for f in sorted(REQUESTS_DIR.glob("*.json")):
        try:
            files.append({"filename": f.name, "content": json.loads(f.read_text())})
        except Exception:
            files.append({"filename": f.name, "content": None, "error": "Invalid JSON"})
    return files


@app.put("/api/local/requests/{filename}")
async def save_local_request(filename: str, body: dict = Body(...)):
    if not filename.endswith(".json"):
        raise HTTPException(status_code=400, detail="Filename must end with .json")
    REQUESTS_DIR.mkdir(parents=True, exist_ok=True)
    (REQUESTS_DIR / filename).write_text(json.dumps(body, indent=2))
    return {"status": "saved", "filename": filename}


@app.delete("/api/local/requests/{filename}")
async def delete_local_request(filename: str):
    file_path = REQUESTS_DIR / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File not found")
    file_path.unlink()
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Static files (must be last)
# ---------------------------------------------------------------------------

app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
