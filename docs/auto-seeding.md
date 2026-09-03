# Auto-Seeding

Auto-seeding initializes the Issuer Service and IdentityHub automatically after a Helm install or upgrade, without manual script invocation. Both seeder components run as Kubernetes `batch/v1` Jobs triggered by Helm's `post-install,post-upgrade` hook mechanism.

---

## How it works

When auto-seeding is enabled, Helm creates a Job after the chart's main resources are applied. The Job runs the seeder script in `--sync` mode, which:

1. Checks whether each defined resource already exists on the server.
2. Creates missing resources.
3. Updates existing resources that differ from the local definition (using `PUT` for participants and credentials, `DELETE`+`POST` for attestations).

The Job exits with code `0` on success and `1` on failure. Kubernetes retries failed pods according to `restartPolicy: OnFailure`.

---

## Issuer Seeder (`dataspace-core`)

The issuer seeder initializes the Issuer Service: it creates the main issuer identity and seeds attestation definitions, credential definitions, and participant (holder) records.

### Enabling

```yaml
# charts/dataspace-core/values.yaml
issuerSeeder:
  autoSeed:
    enabled: true
```

The seeder image tag defaults to the chart's `appVersion`. Override with `issuerSeeder.image.tag` if needed.

### Credentials injected into the Job

The Job receives the following environment variables from a Kubernetes Secret that is automatically created by the chart:

| Variable | Source |
|---|---|
| `ISSUER_KEY` | `issuerservice.superuserKey` |
| `ISSUER_DOMAIN` | derived from chart ingress values |
| `ISSUER_ADMIN_DOMAIN` | `issuerSeeder.adminDomain`, only set if non-empty |
| `ISSUER_DID` | derived from chart ingress values |

`issuerservice.superuserKey` is required for the chart regardless of seeding — no additional configuration is needed.

### Admin API domain override

The issuer service's admin API (attestations, credential definitions, holders —
everything under `/api/admin/...`) runs on a separate web context/port from the
identity API (`/api/identity/...`) that `ISSUER_DOMAIN` targets. In a real
deployment, an Ingress routes both paths through the same public hostname, so
`ISSUER_DOMAIN` alone is enough. If seeding without an Ingress in front (e.g. a
local test cluster, hitting the Service directly), set `issuerSeeder.adminDomain`
to the admin port's own reachable address:

```yaml
issuerSeeder:
  adminDomain: "http://<issuerservice-host>:<issueradmin-port>"
```

Leave it unset for any deployment where Ingress already routes both paths.

### Definitions

Definitions are declared directly in `values.yaml` and mounted into the Job container as ConfigMaps at `/app/definitions/<type>/`. Each list entry is serialized to a JSON file.

```yaml
issuerSeeder:
  autoSeed:
    enabled: true
  definitions:
    participants:
      - did: "did:web:example.com:connector-a"
        holderId: "did:web:example.com:connector-a"
        name: "Connector A"
    attestations:
      - id: "membership-attestation"
        attestationType: "database"
        configuration:
          tableName: "membership_attestations"
          dataSourceName: "membership"
          idColumn: "holder_id"
    credentials:
      - id: "membership-credential-def"
        credentialType: "MembershipCredential"
        attestations:
          - "membership-attestation"
        jsonSchema: "{}"
        jsonSchemaUrl: "https://example.com/schema/membership.json"
        mappings:
          - input: "membership_type"
            output: "credentialSubject.membershipType"
            required: "true"
          - input: "holder_id"
            output: "credentialSubject.holderIdentifier"
            required: true
        rules: []
        format: "VC1_0_JWT"
        validity: 31536000
```

Only definition types with at least one entry produce a ConfigMap and a volume mount. Empty lists are ignored.

#### Participant fields

| Field | Description |
|---|---|
| `did` | DID of the participant (e.g. `did:web:example.com:connector-a`) |
| `holderId` | Usually identical to `did` |
| `name` | Human-readable name |

#### Attestation fields

| Field | Description |
|---|---|
| `id` | Unique identifier for this attestation definition |
| `attestationType` | `demo` (always grants) or `database` (queries a DB table) |
| `configuration` | Type-specific config; for `database`: `tableName`, `dataSourceName`, `idColumn` |

#### Credential definition fields

| Field | Description |
|---|---|
| `id` | Unique identifier |
| `credentialType` | Verifiable Credential type string (e.g. `MembershipCredential`) |
| `attestations` | List of attestation definition IDs that gate issuance |
| `jsonSchema` | JSON Schema for the credential subject (use `"{}"` to skip validation) |
| `jsonSchemaUrl` | URL reference for the schema |
| `mappings` | List of `{input, output, required}` mappings from attestation data to credential subject fields |
| `rules` | Additional issuance rules (typically `[]`) |
| `format` | Credential format — `VC1_0_JWT` |
| `validity` | Validity period in seconds (e.g. `31536000` = 1 year) |

---

## Participant Seeder (`edc-connector`)

The participant seeder registers a connector's DID as a participant in the IdentityHub and submits credential requests to the Issuer Service.

### Enabling

```yaml
# charts/connector/values.yaml
participantSeeder:
  autoSeed:
    enabled: true
```

### Credentials injected into the Job

| Variable | Source |
|---|---|
| `PARTICIPANT_KEY` | `identityHub.superuserKey` |
| `PARTICIPANT_DOMAIN` | Identity Hub URL, derived from chart ingress values |
| `PARTICIPANT_EDC_DOMAIN` | the connector's own public URL, derived from `ingress.hostname`/`ingress.subpath`/`ingress.tls` |
| `PARTICIPANT_DID` | `edc.participent_id` or derived |
| `ISSUER_DID` | `participantSeeder.issuerDID` or `edc.trustedIssuers` |

If the connector's issuer DID differs from `edc.trustedIssuers`, set it explicitly:

```yaml
participantSeeder:
  autoSeed:
    enabled: true
  issuerDID: "did:web:issuer.example.com:issuer"
```

### Definitions

Credential requests are declared in `values.yaml` and mounted into the Job container as a ConfigMap at `/app/definitions/requests/`. Each list entry is serialized to a JSON file and submitted to the Issuer Service to request a Verifiable Credential for this participant.

```yaml
participantSeeder:
  autoSeed:
    enabled: true
  definitions:
    requests:
      - holderPid: "credential-request-1"
        issuerDid: "${ISSUER_DID}"
        credentials:
          - format: "VC1_0_JWT"
            type: "MembershipCredential"
            id: "membership-credential-def"
      - holderPid: "credential-request-2"
        issuerDid: "${ISSUER_DID}"
        credentials:
          - format: "VC1_0_JWT"
            type: "DemoCredential"
            id: "demo-credential-def-1"
```

`${ISSUER_DID}` is a placeholder that the seeder script substitutes at runtime with the value of the `ISSUER_DID` environment variable injected by the chart.

If `requests` is empty (the default), no ConfigMap or volume mount is created.

#### Request fields

| Field | Description |
|---|---|
| `holderPid` | Unique identifier for this credential request (e.g. `credential-request-1`) |
| `issuerDid` | DID of the issuer — use `"${ISSUER_DID}"` to reference the injected env variable |
| `credentials` | List of credentials to request |
| `credentials[].format` | Credential format — `VC1_0_JWT` |
| `credentials[].type` | Credential type string matching a definition on the issuer (e.g. `MembershipCredential`) |
| `credentials[].id` | ID of the credential definition on the issuer |

---

## Deployment order

Both Jobs use `helm.sh/hook-weight: "0"` and run after their respective chart's resources are ready. Since the issuer seeder (`dataspace-core`) and the participant seeder (`edc-connector`) are separate Helm releases, they deploy independently and may run concurrently.

If the participant seeder depends on the issuer being fully initialized first (e.g. to request credentials that require an existing attestation), deploy `dataspace-core` before `edc-connector`, or wait for the issuer seeder Job to complete before triggering the connector release.

---

## Hook delete policy

The default policy is `before-hook-creation,hook-succeeded`:

| Policy | Effect |
|---|---|
| `before-hook-creation` | Deletes the previous Job before creating a new one on upgrade. Prevents conflicts. |
| `hook-succeeded` | Deletes the Job pod after a successful run, keeping the cluster clean. |

On failure the pod is **not** deleted, allowing log inspection. Change the policy with:

```yaml
issuerSeeder:
  autoSeed:
    hookDeletePolicy: before-hook-creation
```

---

## Troubleshooting

### Inspect a failed Job

```bash
# List seeder jobs
kubectl get jobs -n <namespace> | grep seeder

# Show pod logs
kubectl logs -n <namespace> -l app.kubernetes.io/component=seed-job

# Describe a specific job for event history
kubectl describe job -n <namespace> <release>-dataspace-core-issuer-seeder-seed
kubectl describe job -n <namespace> <release>-edc-connector-participant-seeder-seed
```

### Force re-run without upgrade

Delete the completed or failed Job — the next `helm upgrade` will create a fresh one:

```bash
# Issuer seeder
kubectl delete job -n <namespace> <release>-dataspace-core-issuer-seeder-seed
helm upgrade <release> charts/dataspace-core ...

# Participant seeder
kubectl delete job -n <namespace> <release>-edc-connector-participant-seeder-seed
helm upgrade <release> charts/connector ...
```

### Definitions not applied

If the seeder reports that a resource already exists but differs, and `--sync` did not update it, check whether the definition JSON matches what the server returns. The script normalizes types and strips read-only fields (`createdAt`, `lastModifiedAt`, `id` for some resources) before comparing. Use the [Issuer Seeder Dashboard](seeding.md) to inspect the current server state.
