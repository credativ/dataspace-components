#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0

import os
import sys
import json
import ssl
import base64
import argparse
import subprocess
from pathlib import Path
from typing import Optional
from urllib import request, error, parse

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
ATTESTATION_DEFS_DIR = DEFS_DIR / "attestations"
CREDENTIAL_DEFS_DIR = DEFS_DIR / "credentials"
PARTICIPANT_DEFS_DIR = DEFS_DIR / "participants"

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
        self.issuer_key = os.getenv("ISSUER_KEY", "")
        self.issuer_domain = os.getenv("ISSUER_DOMAIN", "")
        self.issuer_admin_domain = os.getenv("ISSUER_ADMIN_DOMAIN", "")
        self.issuer_did = os.getenv("ISSUER_DID", "")
        self.client_cert: Optional[str] = os.getenv("CLIENT_CERT") or None
        self.client_key: Optional[str] = os.getenv("CLIENT_KEY") or None
        self.client_key_password: Optional[str] = os.getenv("CLIENT_KEY_PASSWORD") or None
        self.ca_cert_pem: Optional[str] = os.getenv("ISSUER_SEEDER_CA_CERT_PEM") or None
        self.x509_strict: Optional[bool] = parse_bool("ISSUER_SEEDER_X509_STRICT", os.getenv("ISSUER_SEEDER_X509_STRICT"))
        self.verbose = False
        self.debug = False
        self.check_only = False
        self.sync = False
        self.list_mode = False

    @property
    def issuer_did_base64(self):
        if not self.issuer_did:
            return ""
        return base64.b64encode(self.issuer_did.encode()).decode()

def load_config(config: Config, config_file: Path):
    if not config_file.exists():
        return
    if config.verbose:
        print(f"Loading configuration from {config_file}")
    with open(config_file) as f:
        data = yaml.safe_load(f) or {}

    issuer = data.get("issuer", {})
    if not config.issuer_key:
        config.issuer_key = issuer.get("key", "")
    if not config.issuer_domain:
        config.issuer_domain = issuer.get("domain", "")
    if not config.issuer_admin_domain:
        config.issuer_admin_domain = issuer.get("admin_domain", "")
    if not config.issuer_did:
        config.issuer_did = issuer.get("did", "")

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
                if key == "ISSUER_KEY" and not config.issuer_key:
                    config.issuer_key = val
                elif key == "ISSUER_DOMAIN" and not config.issuer_domain:
                    config.issuer_domain = val
                elif key == "ISSUER_ADMIN_DOMAIN" and not config.issuer_admin_domain:
                    config.issuer_admin_domain = val
                elif key == "ISSUER_DID" and not config.issuer_did:
                    config.issuer_did = val
                elif key == "CLIENT_CERT" and not config.client_cert:
                    config.client_cert = val
                elif key == "CLIENT_KEY" and not config.client_key:
                    config.client_key = val
                elif key == "CLIENT_KEY_PASSWORD" and not config.client_key_password:
                    config.client_key_password = val
                elif key == "ISSUER_SEEDER_CA_CERT_PEM" and not config.ca_cert_pem:
                    config.ca_cert_pem = val
                elif key == "ISSUER_SEEDER_X509_STRICT" and config.x509_strict is None:
                    config.x509_strict = parse_bool(key, val)

def save_config(config: Config, config_file: Path):
    data = {
        "issuer": {
            "key": config.issuer_key,
            "domain": config.issuer_domain,
            **({"admin_domain": config.issuer_admin_domain} if config.issuer_admin_domain else {}),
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
    ISSUER_DOMAIN); only default to https when it doesn't (matching config.yaml's
    documented "hostname without scheme" convention)."""
    if domain.startswith("http://") or domain.startswith("https://"):
        return domain
    return f"https://{domain}"


def admin_url(config: Config) -> str:
    """The admin API (attestations/credentialdefinitions/holders) runs on a separate
    web context/port from the identity API. In a real deployment an Ingress routes
    both paths through the same public hostname; without one, ISSUER_ADMIN_DOMAIN
    lets it be pointed at the admin port directly."""
    return base_url(config.issuer_admin_domain or config.issuer_domain)


def api_request(config: Config, method, path, data=None, headers=None, expected_codes=(200, 201), domain=None):
    url = f"{domain or base_url(config.issuer_domain)}{path}"

    req_headers = {
        "Content-Type": "application/json",
        "x-api-key": config.issuer_key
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

def check_issuer_exists(config: Config):
    print(f"Checking if main issuer '{config.issuer_did}' exists...")
    status, data = api_request(config, "GET", "/api/identity/v1alpha/participants")

    if status != 200:
        print(f"Error fetching participants: {status} {data}", file=sys.stderr)
        return False

    if isinstance(data, list):
        for p in data:
            if p.get("did") == config.issuer_did:
                print(f"Main issuer '{config.issuer_did}' exists in list.")
                if config.verbose:
                    print("  Verbose: Issuer details from list API:")
                    print(json.dumps(p, indent=2))
                return True

    print(f"Main issuer '{config.issuer_did}' does NOT exist in list.", file=sys.stderr)
    return False

def create_issuer(config: Config):
    print(f"Creating main issuer '{config.issuer_did}'...")
    payload = {
        "roles": ["admin"],
        "serviceEndpoints": [
            {
                "type": "IssuerService",
                "serviceEndpoint": f"{base_url(config.issuer_domain)}/api/issuance/v1alpha/participants/{config.issuer_did_base64}",
                "id": "issuer-service-1"
            }
        ],
        "authentication": [f"{config.issuer_did}#key-1"],
        "active": True,
        "participantId": config.issuer_did,
        "participantType": config.issuer_did,
        "did": config.issuer_did,
        "key": {
            "keyId": f"{config.issuer_did}#key-1",
            "privateKeyAlias": "key-1",
            "keyGeneratorParams": {
                "algorithm": "EdDSA"
            }
        }
    }

    status, data = api_request(config, "POST", "/api/identity/v1alpha/participants/", data=payload)

    success = False
    if status in (200, 201):
        if isinstance(data, dict):
            if data.get("clientId") == config.issuer_did or data.get("did") == config.issuer_did:
                success = True
                print(f"Main issuer '{config.issuer_did}' created successfully.")

                new_key = data.get("apiKey")
                if new_key:
                    print(f"Note: Issuer created and new API key received: {new_key}")
                    print("The script will continue using the initial key. Update your config file manually if needed.")

    if not success:
        print(f"Failed to create main issuer. Status: {status}, Response: {data}", file=sys.stderr)
        return False
    return True

def query_attestations(config: Config):
    status, data = api_request(config, "POST", f"/api/admin/v1alpha/participants/{config.issuer_did_base64}/attestations/query", data={"limit": 100, "offset": 0}, domain=admin_url(config))
    return data if status == 200 else []

def query_credentials(config: Config):
    status, data = api_request(config, "POST", f"/api/admin/v1alpha/participants/{config.issuer_did_base64}/credentialdefinitions/query", data={"limit": 100, "offset": 0}, domain=admin_url(config))
    return data if status == 200 else []

def query_holders(config: Config):
    status, data = api_request(config, "POST", f"/api/admin/v1alpha/participants/{config.issuer_did_base64}/holders/query", data={"limit": 100, "offset": 0}, domain=admin_url(config))
    return data if status == 200 else []

def normalize_resource(data, resource_type):
    """Remove read-only/metadata fields that the server adds, to allow comparison."""
    if not isinstance(data, dict):
        return data

    clean = data.copy()
    fields_to_remove = ["createdAt", "lastModifiedAt", "participantContextId", "id", "anonymous"]

    # Handle field mapping differences between request and response
    if resource_type == "participant":
        if "holderName" in clean and "name" not in clean:
            clean["name"] = clean.pop("holderName")

    for field in fields_to_remove:
        clean.pop(field, None)

    # Recursively normalize values (e.g. string "true" vs boolean True)
    def normalize_values(obj):
        if isinstance(obj, dict):
            return {k: normalize_values(v) for k, v in obj.items()}
        elif isinstance(obj, list):
            return [normalize_values(i) for i in obj]
        elif isinstance(obj, str):
            if obj.lower() == "true": return True
            if obj.lower() == "false": return False
            try:
                # Try to see if it's a number that's returned as string or vice versa
                if "." in obj: return float(obj)
                return int(obj)
            except:
                pass
        return obj

    return normalize_values(clean)

def resources_differ(local_payload, server_payload, resource_type):
    """Compares normalized local and server payloads."""
    norm_local = normalize_resource(local_payload, resource_type)
    norm_server = normalize_resource(server_payload, resource_type)

    # Sort keys for consistent comparison
    local_str = json.dumps(norm_local, sort_keys=True)
    server_str = json.dumps(norm_server, sort_keys=True)

    return local_str != server_str

def process_definitions(config: Config, dir_path: Path, resource_type: str, existing_list: list):
    print(f"--- Processing all {resource_type} definitions ---")
    if not dir_path.exists():
        print(f"Warning: Directory {dir_path} not found. Skipping.", file=sys.stderr)
        return True

    success = True
    files_processed = 0

    # Defaults
    id_field = "id"
    api_path = f"/api/admin/v1alpha/participants/{config.issuer_did_base64}/{resource_type}s"
    can_put = False

    # Customizations
    if resource_type == "credential":
        api_path = f"/api/admin/v1alpha/participants/{config.issuer_did_base64}/credentialdefinitions"
        can_put = True
    elif resource_type == "participant":
        api_path = f"/api/admin/v1alpha/participants/{config.issuer_did_base64}/holders"
        id_field = "holderId"
        can_put = True

    for file in dir_path.glob("*.json"):
        files_processed += 1
        try:
            with open(file, 'r') as f:
                payload = json.load(f)

            res_id = payload.get(id_field)
            if not res_id:
                print(f"Error: No '{id_field}' found in {file}", file=sys.stderr)
                success = False
                continue

            # Find existing
            existing_item = next((item for item in existing_list if item.get(id_field) == res_id), None)

            if existing_item:
                if resources_differ(payload, existing_item, resource_type):
                    print(f"{resource_type.capitalize()} definition '{res_id}' differs from server.")
                    if config.sync:
                        if can_put:
                            print(f"Updating {resource_type} definition '{res_id}' via PUT...")
                            status, response = api_request(config, "PUT", api_path, data=payload, domain=admin_url(config))
                            if status in (200, 204):
                                print(f"{resource_type.capitalize()} definition '{res_id}' updated successfully.")
                            else:
                                print(f"Failed to update {resource_type} '{res_id}'. Status: {status}, Response: {response}", file=sys.stderr)
                                success = False
                        else:
                            # Must DELETE and POST
                            print(f"Replacing {resource_type} definition '{res_id}' (Delete & Recreate)...")
                            # Encode ID for path if it's an URL/DID
                            encoded_id = base64.b64encode(res_id.encode()).decode() if ":" in res_id else res_id
                            delete_path = f"{api_path}/{encoded_id}"

                            status, response = api_request(config, "DELETE", delete_path, domain=admin_url(config))
                            if status in (200, 204):
                                print(f"{resource_type.capitalize()} definition '{res_id}' deleted. Creating new version...")
                                status, response = api_request(config, "POST", api_path, data=payload, domain=admin_url(config))
                                if status in (200, 201):
                                    print(f"{resource_type.capitalize()} definition '{res_id}' recreated successfully.")
                                else:
                                    print(f"Failed to recreate {resource_type} '{res_id}' after deletion. Status: {status}, Response: {response}", file=sys.stderr)
                                    success = False
                            else:
                                print(f"Failed to delete {resource_type} '{res_id}' for replacement. Status: {status}, Response: {response}", file=sys.stderr)
                                success = False
                    else:
                        print(f"Warning: {resource_type.capitalize()} '{res_id}' differs but --sync is NOT set. Skipping.")
                else:
                    print(f"{resource_type.capitalize()} definition '{res_id}' matches server. Skipping.")
                continue

            # If not existing: Create
            print(f"Creating {resource_type} definition '{res_id}' from {file.name}...")
            status, response = api_request(config, "POST", api_path, data=payload, domain=admin_url(config))

            if status in (200, 201):
                 print(f"{resource_type.capitalize()} definition '{res_id}' created successfully.")
            elif (isinstance(response, str) and "already exists" in response.lower()) or (isinstance(response, dict) and "already exists" in str(response).lower()):
                 print(f"{resource_type.capitalize()} definition '{res_id}' already exists.")
            else:
                print(f"Failed to create {resource_type} '{res_id}'. Status: {status}, Response: {response}", file=sys.stderr)
                success = False

        except Exception as e:
            print(f"Error processing {file}: {e}", file=sys.stderr)
            success = False

    if files_processed == 0:
        print(f"Warning: No {resource_type} definition files found in {dir_path}.")

    return success

def list_resources(config: Config):
    """List all managed resources from the server."""
    print(f"--- Listing managed resources on '{config.issuer_domain}' ---\n")

    # 1. Issuers (Participants from Identity API)
    print("Issuers (Identity Hub):")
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
        print(f"  Error fetching issuers: {status} {participants}", file=sys.stderr)

    # Check if our target issuer exists before querying sub-resources
    issuer_exists = any(p.get("did") == config.issuer_did for p in participants) if isinstance(participants, list) else False
    if not issuer_exists:
        print(f"\nWarning: Target issuer '{config.issuer_did}' not found. Skipping its sub-resources.")
        return

    # 2. Attestations
    print(f"\nAttestation Definitions (for {config.issuer_did}):")
    attestations = query_attestations(config)
    if attestations:
        for a in attestations:
            print(f"  - {a.get('id')} ({a.get('attestationType')})")
            if config.verbose:
                print(json.dumps(a, indent=4))
    else:
        print("  (None found)")

    # 3. Credential Definitions
    print(f"\nCredential Definitions (for {config.issuer_did}):")
    credentials = query_credentials(config)
    if credentials:
        for c in credentials:
            print(f"  - {c.get('id')} ({c.get('credentialType')})")
            if config.verbose:
                print(json.dumps(c, indent=4))
    else:
        print("  (None found)")

    # 4. Participants (Holders)
    print(f"\nParticipants/Holders (for {config.issuer_did}):")
    holders = query_holders(config)
    if holders:
        for h in holders:
            name = h.get('name') or h.get('holderName') or "No name"
            print(f"  - {h.get('holderId')} [{name}]")
            if config.verbose:
                print(json.dumps(h, indent=4))
    else:
        print("  (None found)")

    print("\nListing complete.")

def check_definitions_exist(config: Config):
    print(f"Checking if all attestation, credential, and participant definitions exist for '{config.issuer_did}'...")

    all_exist = True

    # Check Attestations
    existing_attestations = query_attestations(config)
    for file in ATTESTATION_DEFS_DIR.glob("*.json"):
        try:
            with open(file, 'r') as f:
                res_id = json.load(f).get("id")
            if not any(item.get("id") == res_id for item in existing_attestations):
                print(f"Attestation definition '{res_id}' from {file.name} not found.", file=sys.stderr)
                all_exist = False
            else:
                print(f"Attestation definition '{res_id}' from {file.name} exists.")
        except:
            all_exist = False

    # Check Credentials
    existing_credentials = query_credentials(config)
    for file in CREDENTIAL_DEFS_DIR.glob("*.json"):
        try:
            with open(file, 'r') as f:
                res_id = json.load(f).get("id")
            if not any(item.get("id") == res_id for item in existing_credentials):
                print(f"Credential definition '{res_id}' from {file.name} not found.", file=sys.stderr)
                all_exist = False
            else:
                print(f"Credential definition '{res_id}' from {file.name} exists.")
        except:
            all_exist = False

    # Check Participants (Holders)
    existing_holders = query_holders(config)
    for file in PARTICIPANT_DEFS_DIR.glob("*.json"):
        try:
            with open(file, 'r') as f:
                res_id = json.load(f).get("holderId")
            if not any(h.get("holderId") == res_id or h.get("did") == res_id for h in existing_holders):
                print(f"Participant definition '{res_id}' from {file.name} not found.", file=sys.stderr)
                all_exist = False
            else:
                print(f"Participant definition '{res_id}' from {file.name} exists.")
        except:
            all_exist = False

    return all_exist

# --- CLI & Main ---

def run_setup_prompts(config: Config, config_file: Path):
    print("--- Interactive Setup ---")

    new_key = input(f"Enter ISSUER_KEY [{config.issuer_key}]: ").strip() or config.issuer_key
    new_domain = input(f"Enter ISSUER_DOMAIN [{config.issuer_domain}]: ").strip() or config.issuer_domain

    default_did = f"did:web:{new_domain}:issuer" if new_domain else config.issuer_did
    new_did = input(f"Enter ISSUER_DID [{default_did}]: ").strip() or default_did

    config.issuer_key = new_key
    config.issuer_domain = new_domain
    config.issuer_did = new_did

    print(f"Writing configuration to {config_file}...")
    save_config(config, config_file)
    print("Setup complete.")
    sys.exit(0)

def main():
    parser = argparse.ArgumentParser(description="Initialize issuer script (Python version)")
    parser.add_argument("--config", metavar="PATH", help="Path to YAML config file (default: config.yaml)")
    parser.add_argument("-c", "--check-only", action="store_true", help="Run in check-only mode")
    parser.add_argument("-l", "--list", action="store_true", help="List all managed resources from the server")
    parser.add_argument("-s", "--sync", action="store_true", help="Synchronize (update/replace) existing definitions if they differ")
    parser.add_argument("-v", "--verbose", action="store_true", help="Enable verbose output")
    parser.add_argument("--debug", action="store_true", help="Enable debug mode (show_curl-equivalents)")
    parser.add_argument("--setup", action="store_true", help="Interactive setup mode")
    parser.add_argument("--cert", metavar="PATH", help="Path to client certificate (PEM) for mTLS")
    parser.add_argument("--key", metavar="PATH", help="Path to client private key (PEM) for mTLS")
    parser.add_argument("--key-password", metavar="PW", help="Password to decrypt the private key")

    args = parser.parse_args()

    config = Config()
    config.verbose = args.verbose
    config.debug = args.debug
    config.check_only = args.check_only
    config.sync = args.sync
    config.list_mode = args.list

    config_file = Path(args.config) if args.config else CONFIG_FILE
    load_config(config, config_file)
    load_env(config)
    if config.x509_strict is False:
        print("Warning: strict X.509 certificate checks are disabled (ISSUER_SEEDER_X509_STRICT=false).", file=sys.stderr)

    # CLI args override config for mTLS
    if args.cert:
        config.client_cert = args.cert
    if args.key:
        config.client_key = args.key
    if args.key_password:
        config.client_key_password = args.key_password

    if args.setup:
        run_setup_prompts(config, config_file)

    print("Starting issuer initialization script (Python)...")

    if config.list_mode:
        list_resources(config)
        sys.exit(0)

    if config.check_only:
        all_exist = True
        if not check_issuer_exists(config):
            all_exist = False

        print("")
        if not check_definitions_exist(config):
            all_exist = False

        if all_exist:
            print("\nAll required resources exist.")
            sys.exit(0)
        else:
            print("\nSome required resources do NOT exist. Exiting with status 1.", file=sys.stderr)
            sys.exit(1)
    else:
        # Initialize Issuer
        if not check_issuer_exists(config):
            if not create_issuer(config):
                print("Fatal: Failed to define initial issuer.", file=sys.stderr)
                sys.exit(1)
        else:
            print("Skipping initial issuer definition as it already exists.")

        print("")
        existing_attestations = query_attestations(config)
        if not process_definitions(config, ATTESTATION_DEFS_DIR, "attestation", existing_attestations):
             print("Fatal: Failed to process all attestation definitions.", file=sys.stderr)
             sys.exit(1)

        print("")
        existing_credentials = query_credentials(config)
        if not process_definitions(config, CREDENTIAL_DEFS_DIR, "credential", existing_credentials):
             print("Fatal: Failed to process all credential definitions.", file=sys.stderr)
             sys.exit(1)

        print("")
        existing_holders = query_holders(config)
        if not process_definitions(config, PARTICIPANT_DEFS_DIR, "participant", existing_holders):
             print("Fatal: Failed to process all participant definitions.", file=sys.stderr)
             sys.exit(1)

    print("\nIssuer initialization script finished.")

if __name__ == "__main__":
    main()
