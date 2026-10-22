#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0

set -euo pipefail

# ---------------------------------------------------------------------------
# create_dummy_asset.sh
# Creates a dummy asset, an empty policy, and a contract definition in EDC.
# ---------------------------------------------------------------------------

MANAGEMENT_URL="${PROVIDER_MANAGEMENT_URL:-http://localhost:19193/management}"
API_KEY="${PROVIDER_KEY:-password}"

ASSET_ID="dummy-asset"
POLICY_ID="dummy-policy"
CONTRACT_ID="dummy-contract"

# Load env file if present next to this script
ENV_FILE="$(dirname "$0")/provider_seeder/env"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  MANAGEMENT_URL="${PROVIDER_MANAGEMENT_URL:-$MANAGEMENT_URL}"
  API_KEY="${PROVIDER_KEY:-$API_KEY}"
fi

edc_post() {
  local path="$1"
  local body="$2"

  http_code=$(curl -sk -o /tmp/edc_response.json -w "%{http_code}" \
    -X POST "${MANAGEMENT_URL}${path}" \
    -H "Content-Type: application/json" \
    -H "x-api-key: ${API_KEY}" \
    -d "$body")

  response=$(cat /tmp/edc_response.json)
  echo "$http_code $response"
}

check_status() {
  local label="$1"
  local result="$2"
  local http_code="${result%% *}"

  if [[ "$http_code" == "200" || "$http_code" == "201" ]]; then
    echo "[OK] $label created (HTTP $http_code)"
  else
    echo "[ERROR] $label failed (HTTP $http_code): ${result#* }" >&2
    exit 1
  fi
}

echo "Management URL : $MANAGEMENT_URL"
echo "Asset ID       : $ASSET_ID"
echo "Policy ID      : $POLICY_ID"
echo "Contract ID    : $CONTRACT_ID"
echo ""

# --- 1. Asset ---
echo "Creating asset '$ASSET_ID'..."
result=$(edc_post "/v3/assets" '{
  "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
  "@id": "'"$ASSET_ID"'",
  "@type": "Asset",
  "properties": {
    "name": "Dummy Asset",
    "description": "A simple dummy asset created for testing purposes."
  },
  "dataAddress": {
    "@type": "DataAddress",
    "type": "HttpData",
    "baseUrl": "https://jsonplaceholder.typicode.com/todos/1"
  }
}')
check_status "Asset '$ASSET_ID'" "$result"

# --- 2. Policy (no rules) ---
echo "Creating policy '$POLICY_ID' (no rules)..."
result=$(edc_post "/v3/policydefinitions" '{
  "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
  "@type": "PolicyDefinition",
  "@id": "'"$POLICY_ID"'",
  "policy": {
    "@type": "Set"
  }
}')
check_status "Policy '$POLICY_ID'" "$result"

# --- 3. Contract definition ---
echo "Creating contract definition '$CONTRACT_ID'..."
result=$(edc_post "/v3/contractdefinitions" '{
  "@context": ["https://w3id.org/edc/connector/management/v0.0.1"],
  "@id": "'"$CONTRACT_ID"'",
  "@type": "ContractDefinition",
  "accessPolicyId": "'"$POLICY_ID"'",
  "contractPolicyId": "'"$POLICY_ID"'",
  "assetsSelector": {
    "@type": "Criterion",
    "operandLeft": "https://w3id.org/edc/v0.0.1/ns/id",
    "operator": "=",
    "operandRight": "'"$ASSET_ID"'"
  }
}')
check_status "Contract definition '$CONTRACT_ID'" "$result"

echo ""
echo "Done."
