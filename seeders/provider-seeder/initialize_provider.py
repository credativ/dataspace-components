#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0

import os
import sys
import json
import ssl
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
ASSETS_DIR = DEFS_DIR / "assets"
POLICIES_DIR = DEFS_DIR / "policies"
CONTRACTS_DIR = DEFS_DIR / "contracts"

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
        # Default values from seed_provider.sh
        self.api_key = os.getenv("PROVIDER_KEY", "changeit")
        self.management_url = os.getenv("PROVIDER_MANAGEMENT_URL", "https://edc-test.example.com/management")
        self.client_cert: Optional[str] = os.getenv("CLIENT_CERT") or None
        self.client_key: Optional[str] = os.getenv("CLIENT_KEY") or None
        self.client_key_password: Optional[str] = os.getenv("CLIENT_KEY_PASSWORD") or None
        self.x509_strict: Optional[bool] = parse_bool("PROVIDER_SEEDER_X509_STRICT", os.getenv("PROVIDER_SEEDER_X509_STRICT"))

        self.verbose = False
        self.debug = False
        self.check_only = False
        self.sync = False
        self.list_mode = False

def load_config(config: Config, config_file: Path):
    if not config_file.exists():
        return
    if config.verbose:
        print(f"Loading configuration from {config_file}")
    with open(config_file) as f:
        data = yaml.safe_load(f) or {}

    provider = data.get("provider", {})
    if not config.api_key or config.api_key == "changeit":
        config.api_key = provider.get("key", config.api_key)
    if not config.management_url or "edc-test.basyx-0" in config.management_url:
        config.management_url = provider.get("management_url", config.management_url)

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
                if key == "PROVIDER_KEY" and not config.api_key:
                    config.api_key = val
                elif key == "PROVIDER_MANAGEMENT_URL" and not config.management_url:
                    config.management_url = val
                elif key == "CLIENT_CERT" and not config.client_cert:
                    config.client_cert = val
                elif key == "CLIENT_KEY" and not config.client_key:
                    config.client_key = val
                elif key == "CLIENT_KEY_PASSWORD" and not config.client_key_password:
                    config.client_key_password = val
                elif key == "PROVIDER_SEEDER_X509_STRICT" and config.x509_strict is None:
                    config.x509_strict = parse_bool(key, val)

def save_config(config: Config, config_file: Path):
    data = {
        "provider": {
            "key": config.api_key,
            "management_url": config.management_url,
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
    if config.client_cert and config.client_key:
        ctx.load_cert_chain(
            certfile=config.client_cert,
            keyfile=config.client_key,
            password=config.client_key_password,
        )
    return ctx


def do_request(req: request.Request, config: Config):
    ctx = make_ssl_context(config)
    opener = request.build_opener(request.HTTPSHandler(context=ctx))
    return opener.open(req)


def api_request(config: Config, method, path, data=None):
    url = f"{config.management_url}{path}"

    req_headers = {
        "Content-Type": "application/json",
        "x-api-key": config.api_key
    }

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

def get_resource_path(resource_type):
    mapping = {
        "asset": "/v3/assets",
        "policy": "/v3/policydefinitions",
        "contract": "/v3/contractdefinitions"
    }
    return mapping.get(resource_type)

def check_resource_exists(config: Config, resource_type, resource_id):
    base_path = get_resource_path(resource_type)
    status, data = api_request(config, "GET", f"{base_path}/{resource_id}")

    if status == 200:
        if config.verbose:
            print(f"  Verbose: {resource_type.capitalize()} '{resource_id}' details:")
            print(json.dumps(data, indent=2))
        return True
    return False

def process_definitions(config: Config, dir_path: Path, resource_type: str):
    print(f"--- Processing {resource_type} definitions ---")
    if not dir_path.exists():
        print(f"Warning: Directory {dir_path} not found. Skipping.")
        return True

    success = True
    base_path = get_resource_path(resource_type)

    for file in dir_path.glob("*.json"):
        try:
            with open(file, 'r') as f:
                payload = json.load(f)

            res_id = payload.get("@id")
            if not res_id:
                print(f"Error: No '@id' found in {file}", file=sys.stderr)
                success = False
                continue

            exists = check_resource_exists(config, resource_type, res_id)

            if exists:
                if config.sync:
                    print(f"Updating {resource_type} '{res_id}' (Sync mode)...")
                    # EDC v3 supports PUT for these resources, but policydefinitions require the ID in the path
                    update_path = f"{base_path}/{res_id}" if resource_type == "policy" else base_path
                    status, response = api_request(config, "PUT", update_path, data=payload)
                    if status in (200, 204):
                        print(f"{resource_type.capitalize()} '{res_id}' updated successfully.")
                    else:
                        print(f"Failed to update {resource_type} '{res_id}'. Status: {status}, Response: {response}", file=sys.stderr)
                        success = False
                else:
                    print(f"{resource_type.capitalize()} '{res_id}' already exists. Skipping.")
                continue

            # Create
            print(f"Creating {resource_type} '{res_id}' from {file.name}...")
            status, response = api_request(config, "POST", base_path, data=payload)

            if status in (200, 201):
                print(f"{resource_type.capitalize()} '{res_id}' created successfully.")
            else:
                print(f"Failed to create {resource_type} '{res_id}'. Status: {status}, Response: {response}", file=sys.stderr)
                success = False

        except Exception as e:
            print(f"Error processing {file}: {e}", file=sys.stderr)
            success = False

    return success

def list_resources(config: Config):
    print(f"--- Listing Provider resources on '{config.management_url}' ---\n")

    for r_type in ["asset", "policy", "contract"]:
        print(f"{r_type.capitalize()}s:")
        base_path = get_resource_path(r_type)
        # Query spec to get all
        query = {
            "@context": { "@vocab": "https://w3id.org/edc/v0.0.1/ns/" },
            "@type": "QuerySpec"
        }
        status, items = api_request(config, "POST", f"{base_path}/request", data=query)

        if status == 200 and isinstance(items, list):
            if not items:
                print("  (None found)")
            for item in items:
                i_id = item.get("@id", "N/A")
                print(f"  - {i_id}")
                if config.verbose:
                    print(json.dumps(item, indent=4))
        else:
            print(f"  Error fetching {r_type}s: {status} {items}", file=sys.stderr)
        print("")

# --- CLI & Main ---

def run_setup_prompts(config: Config, config_file: Path):
    print("--- Interactive Setup for Provider ---")

    new_key = input(f"Enter PROVIDER_KEY [{config.api_key}]: ").strip() or config.api_key
    new_url = input(f"Enter PROVIDER_MANAGEMENT_URL [{config.management_url}]: ").strip() or config.management_url

    config.api_key = new_key
    config.management_url = new_url

    print(f"Writing configuration to {config_file}...")
    save_config(config, config_file)
    print("Setup complete.")
    sys.exit(0)

def main():
    parser = argparse.ArgumentParser(description="Initialize provider script (Python version)")
    parser.add_argument("--config", metavar="PATH", help="Path to YAML config file (default: config.yaml)")
    parser.add_argument("-c", "--check-only", action="store_true", help="Run in check-only mode")
    parser.add_argument("-l", "--list", action="store_true", help="List all managed resources from the server")
    parser.add_argument("-s", "--sync", action="store_true", help="Synchronize (update) existing definitions if they differ")
    parser.add_argument("-v", "--verbose", action="store_true", help="Enable verbose output")
    parser.add_argument("--debug", action="store_true", help="Enable debug mode")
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
        print("Warning: strict X.509 certificate checks are disabled (PROVIDER_SEEDER_X509_STRICT=false).", file=sys.stderr)

    # CLI args override config for mTLS
    if args.cert:
        config.client_cert = args.cert
    if args.key:
        config.client_key = args.key
    if args.key_password:
        config.client_key_password = args.key_password

    if args.setup:
        run_setup_prompts(config, config_file)

    if config.list_mode:
        list_resources(config)
        sys.exit(0)

    print("Starting provider initialization script (Python)...")

    if config.check_only:
        # Just check for existence of all files
        all_ok = True
        for r_type, d_path in [("asset", ASSETS_DIR), ("policy", POLICIES_DIR), ("contract", CONTRACTS_DIR)]:
            for file in d_path.glob("*.json"):
                with open(file, 'r') as f:
                    res_id = json.load(f).get("@id")
                if check_resource_exists(config, r_type, res_id):
                    print(f"{r_type.capitalize()} '{res_id}' exists.")
                else:
                    print(f"{r_type.capitalize()} '{res_id}' does NOT exist.")
                    all_ok = False
        sys.exit(0 if all_ok else 1)

    # Execution order: Assets -> Policies -> Contracts
    if not process_definitions(config, ASSETS_DIR, "asset"):
        sys.exit(1)
    print("")
    if not process_definitions(config, POLICIES_DIR, "policy"):
        sys.exit(1)
    print("")
    if not process_definitions(config, CONTRACTS_DIR, "contract"):
        sys.exit(1)

    print("\nProvider initialization script finished.")

if __name__ == "__main__":
    main()
