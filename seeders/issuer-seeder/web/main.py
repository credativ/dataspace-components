#!/usr/bin/env python3
"""FastAPI web interface for the Issuer Seeder."""

import base64
import json
import os
import secrets as _secrets
from pathlib import Path
from typing import Any

import httpx
from fastapi import Body, FastAPI, Form, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

# Paths are relative to the issuer_seeder/ root (parent of web/)
ROOT_DIR = Path(__file__).parent.parent
ENV_FILE = ROOT_DIR / "env"
DEFS_DIR = ROOT_DIR / "definitions"
STATIC_DIR = Path(__file__).parent / "static"

RESOURCE_DIRS = {
    "attestations": DEFS_DIR / "attestations",
    "credentials": DEFS_DIR / "credentials",
    "participants": DEFS_DIR / "participants",
}

app = FastAPI(title="Issuer Seeder UI")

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
        "issuer_key": os.getenv("ISSUER_KEY", ""),
        "issuer_domain": os.getenv("ISSUER_DOMAIN", ""),
        "issuer_did": os.getenv("ISSUER_DID", ""),
    }
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            val = val.strip().strip('"').strip("'")
            if key == "ISSUER_KEY":
                config["issuer_key"] = val
            elif key == "ISSUER_DOMAIN":
                config["issuer_domain"] = val
            elif key == "ISSUER_DID":
                config["issuer_did"] = val
    return config


def save_config_to_file(issuer_key: str, issuer_domain: str, issuer_did: str):
    content = (
        f'ISSUER_KEY="{issuer_key}"\n'
        f'ISSUER_DOMAIN="{issuer_domain}"\n'
        f'ISSUER_DID="{issuer_did}"\n'
    )
    ENV_FILE.write_text(content)


def issuer_headers(config: dict) -> dict:
    return {"Content-Type": "application/json", "x-api-key": config["issuer_key"]}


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
        raise HTTPException(status_code=502, detail=f"Cannot reach issuer service at {url}: {e}")
    except httpx.RequestError as e:
        raise HTTPException(status_code=502, detail=f"Request error: {e}")


def require_config(config: dict):
    if not config["issuer_domain"] or not config["issuer_key"]:
        raise HTTPException(status_code=400, detail="Issuer domain and API key must be configured first.")


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

@app.get("/api/config")
async def get_config():
    cfg = load_config()
    return {
        "issuer_domain": cfg["issuer_domain"],
        "issuer_did": cfg["issuer_did"],
        "issuer_key": cfg["issuer_key"],
        "issuer_key_set": bool(cfg["issuer_key"]),
    }


@app.post("/api/config")
async def update_config(body: dict = Body(...)):
    save_config_to_file(
        body.get("issuer_key", ""),
        body.get("issuer_domain", ""),
        body.get("issuer_did", ""),
    )
    return {"status": "saved"}


# ---------------------------------------------------------------------------
# Issuers
# ---------------------------------------------------------------------------

@app.get("/api/issuers")
async def list_issuers():
    cfg = load_config()
    require_config(cfg)
    status, data = await proxy("GET", f"{cfg['issuer_domain']}/api/identity/v1alpha/participants", issuer_headers(cfg))
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    return data


@app.post("/api/issuers")
async def create_issuer(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    status, data = await proxy("POST", f"{cfg['issuer_domain']}/api/identity/v1alpha/participants/", issuer_headers(cfg), body)
    if status not in (200, 201):
        raise HTTPException(status_code=status, detail=data)
    return data


@app.delete("/api/issuers/{participant_id:path}")
async def delete_issuer(participant_id: str):
    cfg = load_config()
    require_config(cfg)
    encoded_id = base64.b64encode(participant_id.encode()).decode()
    url = f"{cfg['issuer_domain']}/api/identity/v1alpha/participants/{encoded_id}"
    status, data = await proxy("DELETE", url, issuer_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Attestations
# ---------------------------------------------------------------------------

@app.get("/api/attestations")
async def list_attestations():
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/attestations/query"
    status, data = await proxy("POST", url, issuer_headers(cfg), {"limit": 100, "offset": 0})
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    return data


@app.post("/api/attestations")
async def create_attestation(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/attestations"
    status, data = await proxy("POST", url, issuer_headers(cfg), body)
    if status not in (200, 201):
        raise HTTPException(status_code=status, detail=data)
    return data


@app.delete("/api/attestations/{att_id:path}")
async def delete_attestation(att_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    encoded_id = base64.b64encode(att_id.encode()).decode() if ":" in att_id else att_id
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/attestations/{encoded_id}"
    status, data = await proxy("DELETE", url, issuer_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Credential Definitions
# ---------------------------------------------------------------------------

@app.get("/api/credentials")
async def list_credentials():
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentialdefinitions/query"
    status, data = await proxy("POST", url, issuer_headers(cfg), {"limit": 100, "offset": 0})
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    return data


@app.post("/api/credentials")
async def create_credential(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentialdefinitions"
    status, data = await proxy("POST", url, issuer_headers(cfg), body)
    if status not in (200, 201):
        raise HTTPException(status_code=status, detail=data)
    return data


@app.put("/api/credentials")
async def update_credential(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentialdefinitions"
    status, data = await proxy("PUT", url, issuer_headers(cfg), body)
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return data or {"status": "updated"}


@app.delete("/api/credentials/{cred_id:path}")
async def delete_credential(cred_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    encoded_id = base64.b64encode(cred_id.encode()).decode() if ":" in cred_id else cred_id
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentialdefinitions/{encoded_id}"
    status, data = await proxy("DELETE", url, issuer_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Issued Credentials
# ---------------------------------------------------------------------------

@app.get("/api/issued-credentials")
async def list_issued_credentials():
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentials/query"
    status, data = await proxy("POST", url, issuer_headers(cfg), {"limit": 200, "offset": 0})
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    # Filter out internal BitStringStatusList credentials
    if isinstance(data, list):
        data = [item for item in data if "BitstringStatusList" not in item.get("credential", {}).get("type", [])]
    return data


@app.post("/api/issued-credentials/{cred_id}/revoke")
async def revoke_credential(cred_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentials/{cred_id}/revoke"
    status, data = await proxy("POST", url, issuer_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "revoked"}


@app.post("/api/issued-credentials/{cred_id}/suspend")
async def suspend_credential(cred_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentials/{cred_id}/suspend"
    status, data = await proxy("POST", url, issuer_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "suspended"}


@app.post("/api/issued-credentials/{cred_id}/resume")
async def resume_credential(cred_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/credentials/{cred_id}/resume"
    status, data = await proxy("POST", url, issuer_headers(cfg))
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "resumed"}


# ---------------------------------------------------------------------------
# Participants / Holders
# ---------------------------------------------------------------------------

@app.get("/api/participants")
async def list_participants():
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/holders/query"
    status, data = await proxy("POST", url, issuer_headers(cfg), {"limit": 100, "offset": 0})
    if status != 200:
        raise HTTPException(status_code=status, detail=data)
    return data


@app.post("/api/participants")
async def create_participant(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/holders"
    status, data = await proxy("POST", url, issuer_headers(cfg), body)
    if status not in (200, 201):
        raise HTTPException(status_code=status, detail=data)
    return data


@app.put("/api/participants")
async def update_participant(body: dict = Body(...)):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/holders"
    status, data = await proxy("PUT", url, issuer_headers(cfg), body)
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return data or {"status": "updated"}


@app.delete("/api/participants/{holder_id:path}")
async def delete_participant(holder_id: str):
    cfg = load_config()
    require_config(cfg)
    b64 = did_b64(cfg["issuer_did"])
    # The admin API uses URL-encoded (percent-encoded) holder IDs for individual lookups
    encoded_id = holder_id.replace(":", "%3A").replace("/", "%2F")
    url = f"{cfg['issuer_domain']}/api/admin/v1alpha/participants/{b64}/holders/{encoded_id}"
    status, data = await proxy("DELETE", url, issuer_headers(cfg))
    if status == 405:
        raise HTTPException(
            status_code=501,
            detail="The issuer service does not support deleting participants/holders (HTTP 405 Method Not Allowed).",
        )
    if status not in (200, 204):
        raise HTTPException(status_code=status, detail=data)
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Local Definition Files
# ---------------------------------------------------------------------------

@app.get("/api/local/{resource_type}")
async def list_local_files(resource_type: str):
    dir_path = RESOURCE_DIRS.get(resource_type)
    if dir_path is None:
        raise HTTPException(status_code=404, detail="Unknown resource type")
    if not dir_path.exists():
        return []
    files = []
    for f in sorted(dir_path.glob("*.json")):
        try:
            files.append({"filename": f.name, "content": json.loads(f.read_text())})
        except Exception:
            files.append({"filename": f.name, "content": None, "error": "Invalid JSON"})
    return files


@app.put("/api/local/{resource_type}/{filename}")
async def save_local_file(resource_type: str, filename: str, body: dict = Body(...)):
    dir_path = RESOURCE_DIRS.get(resource_type)
    if dir_path is None:
        raise HTTPException(status_code=404, detail="Unknown resource type")
    if not filename.endswith(".json"):
        raise HTTPException(status_code=400, detail="Filename must end with .json")
    dir_path.mkdir(parents=True, exist_ok=True)
    (dir_path / filename).write_text(json.dumps(body, indent=2))
    return {"status": "saved", "filename": filename}


@app.delete("/api/local/{resource_type}/{filename}")
async def delete_local_file(resource_type: str, filename: str):
    dir_path = RESOURCE_DIRS.get(resource_type)
    if dir_path is None:
        raise HTTPException(status_code=404, detail="Unknown resource type")
    file_path = dir_path / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File not found")
    file_path.unlink()
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Static files (must be last)
# ---------------------------------------------------------------------------

app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
