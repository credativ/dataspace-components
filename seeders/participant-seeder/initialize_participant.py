#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0

import os
import sys
import json
import ssl
import base64
import argparse
import time
from pathlib import Path
from typing import Optional
from urllib import request, error

try:
    import yaml
except ImportError:
    print("Error: PyYAML is required. Install with: pip install pyyaml", file=sys.stderr)
    sys.exit(1)

# --- Configuration & Environment ---

SCRIPT_DIR = Path(__file__).parent
ENV_FILE = Path(os.getenv("ENV_FILE", str(SCRIPT_DIR / "env")))
CONFIG_FILE = Path(os.getenv("CONFIG_FILE", str(SCRIPT_DIR / "config.yaml")))
DEFS_DIR = Path(os.getenv("DEFINITIONS_DIR", str(SCRIPT_DIR / "definitions")))
REQUESTS_DIR = DEFS_DIR / "requests"

def parse_bool(name: str, value: Optional[str]) -> Optional[bool]:
    """Parse a boolean setting. Returns None when the setting is unset or empty."""
    if value is None or not value.strip():
        return None
    normalized = value.strip().lower()
    if normalized in ("1", "true", "yes", "on"):
        return True
    if normalized in ("0", "false", "no", "off"):
        return False
    sys.exit(f"Error: invalid value for {name}: {value!r} (expected true or false)")

class Config:
    def __init__(self):
        # Only read explicit env vars here (no defaults), so the config file can override
        self.api_key = os.getenv("PARTICIPANT_KEY")
        self.domain = os.getenv("PARTICIPANT_DOMAIN")
        self.edc_domain = os.getenv("PARTICIPANT_EDC_DOMAIN") or None
        self.participant_did = os.getenv("PARTICIPANT_DID")
        self.issuer_did = os.getenv("ISSUER_DID")
        self.client_cert: Optional[str] = os.getenv("CLIENT_CERT") or None
        self.client_key: Optional[str] = os.getenv("CLIENT_KEY") or None
        self.client_key_password: Optional[str] = os.getenv("CLIENT_KEY_PASSWORD") or None
        self.ca_cert_pem: Optional[str] = os.getenv("PARTICIPANT_SEEDER_CA_CERT_PEM") or None
        self.x509_strict: Optional[bool] = parse_bool("PARTICIPANT_SEEDER_X509_STRICT", os.getenv("PARTICIPANT_SEEDER_X509_STRICT"))

        self.verbose = False
        self.debug = False
        self.check_only = False
        self.list_mode = False
        self.sync = False

    @property
    def participant_did_base64(self):
        if not self.participant_did:
            return ""
        return base64.b64encode(self.participant_did.encode()).decode()

def load_config(config: Config, config_file: Path):
    if not config_file.exists():
        return
    if config.verbose:
        print(f"Loading configuration from {config_file}")
    with open(config_file) as f:
        data = yaml.safe_load(f) or {}

    participant = data.get("participant", {})
    if not config.api_key:
        config.api_key = participant.get("key")
    if not config.domain:
        config.domain = participant.get("domain")
    if not config.edc_domain:
        config.edc_domain = participant.get("edc_domain") or None
    if not config.participant_did:
        config.participant_did = participant.get("did")

    issuer = data.get("issuer", {})
    if not config.issuer_did:
        config.issuer_did = issuer.get("did")

    mtls = data.get("mtls", {})
    if not config.client_cert:
        config.client_cert = mtls.get("cert") or None
    if not config.client_key:
        config.client_key = mtls.get("key") or None
    if not config.client_key_password:
        config.client_key_password = mtls.get("key_password") or None

def load_env(config: Config):
    # Legacy fallback: load from env file if it exists
    if ENV_FILE.exists():
        if config.verbose:
            print(f"Loading environment from {ENV_FILE}")
        content = ENV_FILE.read_text()
        for line in content.splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                key, val = line.split("=", 1)
                val = val.strip().strip('"').strip("'")
                if key == "PARTICIPANT_KEY" and not config.api_key:
                    config.api_key = val
                elif key == "PARTICIPANT_DOMAIN" and not config.domain:
                    config.domain = val
                elif key == "PARTICIPANT_EDC_DOMAIN" and not config.edc_domain:
                    config.edc_domain = val
                elif key == "PARTICIPANT_DID" and not config.participant_did:
                    config.participant_did = val
                elif key == "ISSUER_DID" and not config.issuer_did:
                    config.issuer_did = val
                elif key == "CLIENT_CERT" and not config.client_cert:
                    config.client_cert = val
                elif key == "CLIENT_KEY" and not config.client_key:
                    config.client_key = val
                elif key == "CLIENT_KEY_PASSWORD" and not config.client_key_password:
                    config.client_key_password = val
                elif key == "PARTICIPANT_SEEDER_CA_CERT_PEM" and not config.ca_cert_pem:
                    config.ca_cert_pem = val
                elif key == "PARTICIPANT_SEEDER_X509_STRICT" and config.x509_strict is None:
                    config.x509_strict = parse_bool(key, val)

# --- API Communication ---

def make_ssl_context(config: Config) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    # Strict RFC 5280 checks are on unless explicitly disabled. The flag is set
    # explicitly so the behaviour does not depend on the Python version's default.
    if config.x509_strict is False:
        ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
    else:
        ctx.verify_flags |= ssl.VERIFY_X509_STRICT
    if config.ca_cert_pem:
        ctx.load_verify_locations(cadata=config.ca_cert_pem)
    if config.client_cert and config.client_key:
        ctx.load_cert_chain(
            certfile=config.client_cert,
            keyfile=config.client_key,
            password=config.client_key_password,
        )
    return ctx


def do_request(req: request.Request, config: Config):
    ctx = make_ssl_context(config)
    opener = request.build_opener(request.HTTPHandler(), request.HTTPSHandler(context=ctx))
    return opener.open(req)


def base_url(domain: str) -> str:
    """domain may already include a scheme (as supplied by the Helm chart's
    PARTICIPANT_DOMAIN/PARTICIPANT_EDC_DOMAIN); only default to https when it doesn't
    (matching config.yaml's documented "hostname without scheme" convention)."""
    if domain.startswith("http://") or domain.startswith("https://"):
        return domain
    return f"https://{domain}"


def api_request(config: Config, method, path, data=None, headers=None):
    url = f"{base_url(config.domain)}{path}"

    req_headers = {
        "Content-Type": "application/json",
        "x-api-key": config.api_key
    }
    if headers:
        req_headers.update(headers)

    body = None
    if data:
        body = json.dumps(data).encode()

    if config.debug:
        print(f"DEBUG: {method} {url}")
        if body:
            print(f"DEBUG: Body: {json.dumps(data, indent=2)}")
        print(f"DEBUG: Headers: {req_headers}")

    req = request.Request(url, data=body, headers=req_headers, method=method)

    try:
        with do_request(req, config) as response:
            res_data = response.read().decode()
            if config.debug:
                print(f"DEBUG: Response ({response.status}): {res_data}")

            try:
                res_json = json.loads(res_data) if res_data else {}
            except json.JSONDecodeError:
                res_json = res_data

            return response.status, res_json
    except error.HTTPError as e:
        res_data = e.read().decode()
        if config.debug:
            print(f"DEBUG: HTTP Error ({e.code}): {res_data}")

        try:
            res_json = json.loads(res_data)
        except json.JSONDecodeError:
            res_json = res_data

        return e.code, res_json
    except Exception as e:
        if config.debug:
            print(f"DEBUG: Error: {str(e)}")
        return 0, str(e)

# --- Resource Logic ---

def check_participant_exists(config: Config):
    print(f"Checking if participant '{config.participant_did}' exists...")
    status, data = api_request(config, "GET", "/api/identity/v1alpha/participants")

    if status != 200:
        print(f"Error fetching participants: {status} {data}", file=sys.stderr)
        return False

    if isinstance(data, list):
        for p in data:
            if p.get("did") == config.participant_did:
                print(f"Participant '{config.participant_did}' exists.")
                return True

    print(f"Participant '{config.participant_did}' does NOT exist.")
    return False

def create_participant(config: Config):
    ih_url = base_url(config.domain)
    edc_url = base_url(config.edc_domain) if config.edc_domain else ih_url
    target_endpoints = [
        {
            "type": "CredentialService",
            "serviceEndpoint": f"{ih_url}/api/credentials/v1/participants/{config.participant_did_base64}",
            "id": "consumer-credentialservice-1"
        },
        {
            "type": "ProtocolEndpoint",
            "serviceEndpoint": f"{edc_url}/protocol",
            "id": "consumer-dsp"
        }
    ]

    # Check if participant already exists via list API first (more reliable)
    exists = check_participant_exists(config)

    if exists:
        if not config.sync:
            print(f"Skipping participant creation as it already exists.")
            return True

        print(f"Syncing endpoints (Sync mode)...")
        ep_base = f"/api/identity/v1alpha/participants/{config.participant_did_base64}/dids/{config.participant_did_base64}/endpoints"

        for target in target_endpoints:
            ep_id = target["id"]
            print(f"  Replacing endpoint '{ep_id}'...")
            # Delete all existing entries with this ID (loop handles duplicates)
            for _ in range(5):
                del_status, del_res = api_request(config, "DELETE", f"{ep_base}?serviceId={ep_id}")
                if del_status in (200, 204):
                    print(f"  -> DELETE OK ({del_status})")
                elif del_status == 404:
                    break
                elif del_status == 400 and del_res and "does not contain" in str(del_res):
                    break  # no more entries with this ID
                else:
                    print(f"  -> DELETE failed ({del_status}: {del_res})", file=sys.stderr)
                    break
            # Add correct endpoint
            post_status, post_res = api_request(config, "POST", ep_base, data=target)
            if post_status in (200, 201, 204):
                print(f"  -> POST OK ({post_status})")
            else:
                print(f"  -> POST failed ({post_status}: {post_res})", file=sys.stderr)
        return True

    print(f"Creating participant '{config.participant_did}'...")
    payload = {
        "roles": [],
        "serviceEndpoints": target_endpoints,
        "active": True,
        "participantId": config.participant_did,
        "did": config.participant_did,
        "key": {
            "keyId": f"{config.participant_did}#key-1",
            "privateKeyAlias": f"{config.participant_did}#key-1",
            "keyGeneratorParams": {
                "algorithm": "EC"
            }
        }
    }

    status, data = api_request(config, "POST", "/api/identity/v1alpha/participants/", data=payload)

    if status in (200, 201):
        print(f"Participant '{config.participant_did}' created successfully.")
        return True

    print(f"Failed to create participant. Status: {status}, Response: {data}", file=sys.stderr)
    return False

def get_existing_credential_types(config: Config):
    api_path = f"/api/identity/v1alpha/participants/{config.participant_did_base64}/credentials"
    status, credentials = api_request(config, "GET", api_path)
    types = set()
    if status == 200 and isinstance(credentials, list):
        for c in credentials:
            # Handle list of types in VerifiableCredential
            c_type = c.get('verifiableCredential', {}).get('credential', {}).get('type', [])
            if isinstance(c_type, list):
                types.update(c_type)
            elif isinstance(c_type, str):
                types.add(c_type)
    return types

def process_credential_requests(config: Config):
    print(f"--- Processing credential requests from {REQUESTS_DIR} ---")
    if not REQUESTS_DIR.exists():
        print(f"Warning: Directory {REQUESTS_DIR} not found. Skipping.", file=sys.stderr)
        return True

    # Get existing types to avoid duplicates if NOT in sync mode
    existing_types = set()
    if not config.sync:
        existing_types = get_existing_credential_types(config)
        if config.verbose:
            print(f"Found existing credential types: {existing_types}")

    success = True
    files_processed = 0
    api_path = f"/api/identity/v1alpha/participants/{config.participant_did_base64}/credentials/request"

    # Define placeholders for template replacement
    placeholders = {
        "${ISSUER_DID}": config.issuer_did,
        "${PARTICIPANT_DID}": config.participant_did,
        "${PARTICIPANT_DID_BASE64}": config.participant_did_base64,
        "${PARTICIPANT_DOMAIN}": config.domain
    }

    for file in REQUESTS_DIR.glob("*.json"):
        files_processed += 1
        try:
            content = file.read_text()
            for key, value in placeholders.items():
                if value: content = content.replace(key, value)

            payload = json.loads(content)

            # Identify requested types
            requested_types = []
            for cred in payload.get("credentials", []):
                if "type" in cred: requested_types.append(cred["type"])

            # Check for duplicates
            if not config.sync:
                already_have_all = True
                for t in requested_types:
                    if t not in existing_types:
                        already_have_all = False
                        break

                if already_have_all and requested_types:
                    print(f"Skipping {file.name}: All requested types ({', '.join(requested_types)}) already exist.")
                    continue

            print(f"Requesting credentials from {file.name}...")
            status, response = api_request(config, "POST", api_path, data=payload)

            if status in (200, 201, 204):
                print(f"Request from {file.name} submitted successfully.")
            else:
                print(f"Failed request {file.name}. Status: {status}, Response: {response}", file=sys.stderr)
                success = False

            time.sleep(1)

        except Exception as e:
            print(f"Error processing {file}: {e}", file=sys.stderr)
            success = False

    if files_processed == 0:
        print(f"Warning: No credential request files found.")

    return success

def list_resources(config: Config):
    """List all managed resources from the server."""
    print(f"--- Listing participant resources on '{config.domain}' ---\n")

    # 1. Participants from Identity API
    print("Registered Participants (Identity Hub):")
    status, participants = api_request(config, "GET", "/api/identity/v1alpha/participants")
    if status == 200 and isinstance(participants, list):
        if not participants:
            print("  (None found)")
        for p in participants:
            did = p.get("did", "Unknown DID")
            roles = ", ".join(p.get("roles", []))
            print(f"  - {did} [{roles}]")
            if config.verbose:
                print(json.dumps(p, indent=4))
    else:
        print(f"  Error fetching participants: {status} {participants}", file=sys.stderr)

    # 2. Credentials for the target participant
    print(f"\nCredentials for participant '{config.participant_did}':")
    api_path = f"/api/identity/v1alpha/participants/{config.participant_did_base64}/credentials"
    status, credentials = api_request(config, "GET", api_path)

    if status == 200:
        if isinstance(credentials, list) and credentials:
            for c in credentials:
                c_id = c.get('id', 'N/A')
                c_type = c.get('type', 'Unknown Type')
                # Handle cases where type might be a list or a string
                type_str = ", ".join(c_type) if isinstance(c_type, list) else str(c_type)
                print(f"  - {c_id} [{type_str}]")
                if config.verbose:
                    print(json.dumps(c, indent=4))
        else:
            print("  (No credentials found/issued yet)")
    else:
        print(f"  Error fetching credentials: {status} {credentials}", file=sys.stderr)

    print("\nListing complete.")

def save_config(config: Config, config_file: Path):
    data = {
        "participant": {
            "key": config.api_key,
            "domain": config.domain,
            "did": config.participant_did,
        },
        "issuer": {
            "did": config.issuer_did,
        },
        "mtls": {
            "cert": config.client_cert,
            "key": config.client_key,
            "key_password": config.client_key_password,
        },
    }
    with open(config_file, "w") as f:
        yaml.dump(data, f, default_flow_style=False, allow_unicode=True)
    if config.verbose:
        print(f"Updated {config_file}")

def run_setup_prompts(config: Config, config_file: Path):
    print("--- Interactive Setup ---")

    new_key = input(f"Enter PARTICIPANT_KEY [{config.api_key}]: ").strip() or config.api_key
    new_domain = input(f"Enter PARTICIPANT_DOMAIN [{config.domain}]: ").strip() or config.domain

    default_did = f"did:web:{new_domain}" if new_domain else config.participant_did
    new_did = input(f"Enter PARTICIPANT_DID [{default_did}]: ").strip() or default_did

    default_issuer_did = config.issuer_did or f"did:web:{new_domain}:issuer"
    new_issuer_did = input(f"Enter ISSUER_DID [{default_issuer_did}]: ").strip() or default_issuer_did

    config.api_key = new_key
    config.domain = new_domain
    config.participant_did = new_did
    config.issuer_did = new_issuer_did

    print(f"Writing configuration to {config_file}...")
    save_config(config, config_file)
    print("Setup complete.")
    sys.exit(0)

def main():
    parser = argparse.ArgumentParser(description="Initialize participant script (Python version)")
    parser.add_argument("--config", metavar="PATH", help="Path to YAML config file (default: config.yaml)")
    parser.add_argument("-c", "--check-only", action="store_true", help="Run in check-only mode")
    parser.add_argument("-l", "--list", action="store_true", help="List all managed resources from the server")
    parser.add_argument("-s", "--sync", action="store_true", help="Synchronize (update/replace) existing resources if they differ")
    parser.add_argument("-v", "--verbose", action="store_true", help="Enable verbose output")
    parser.add_argument("--debug", action="store_true", help="Enable debug mode (show API details)")
    parser.add_argument("--setup", action="store_true", help="Interactive setup mode")
    parser.add_argument("--cert", metavar="PATH", help="Path to client certificate (PEM) for mTLS")
    parser.add_argument("--key", metavar="PATH", help="Path to client private key (PEM) for mTLS")
    parser.add_argument("--key-password", metavar="PW", help="Password to decrypt the private key")

    args = parser.parse_args()

    config = Config()
    config.verbose = args.verbose
    config.debug = args.debug
    config.check_only = args.check_only
    config.list_mode = args.list
    config.sync = args.sync

    config_file = Path(args.config) if args.config else CONFIG_FILE
    load_config(config, config_file)
    load_env(config)
    if config.x509_strict is False:
        print("Warning: strict X.509 certificate checks are disabled (PARTICIPANT_SEEDER_X509_STRICT=false).", file=sys.stderr)

    # CLI args override config for mTLS
    if args.cert:
        config.client_cert = args.cert
    if args.key:
        config.client_key = args.key
    if args.key_password:
        config.client_key_password = args.key_password

    if args.setup:
        run_setup_prompts(config, config_file)

    # Apply hardcoded defaults for values still unset after config/env file
    if not config.api_key:
        config.api_key = "c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo="
    if not config.domain:
        config.domain = "example.com"
    if not config.participant_did:
        config.participant_did = f"did:web:{config.domain}"
    if not config.issuer_did:
        config.issuer_did = "did:web:example.com:issuer"

    print("Starting participant initialization script (Python)...")

    if config.list_mode:
        list_resources(config)
        sys.exit(0)

    if config.check_only:
        if check_participant_exists(config):
            print("\nParticipant exists. Check complete.")
            sys.exit(0)
        else:
            print("\nParticipant does NOT exist. Exiting with status 1.", file=sys.stderr)
            sys.exit(1)
    else:
        # Initialize/Sync Participant
        if not create_participant(config):
            print("Fatal: Failed to ensure participant state.", file=sys.stderr)
            sys.exit(1)
        # Sleep a bit to allow the system to process the new participant
        time.sleep(2)

        print("")
        if not process_credential_requests(config):
             print("Fatal: Failed to process all credential requests.", file=sys.stderr)
             sys.exit(1)

    print("\nParticipant initialization script finished.")

if __name__ == "__main__":
    main()
