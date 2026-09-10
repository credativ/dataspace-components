# Quick-Start Guide

From zero to the first data transfer via Kubernetes.

---

## Prerequisites

| Requirement | Description |
|---|---|
| **BaSyx installation** | Running external BaSyx instance: Keycloak, AAS Environment, AAS Registry, Submodel Registry, AAS Discovery |
| **kubectl + Helm 3** | For the Kubernetes deployment |

---

## 1. Install Cluster Operators

Install CloudNativePG (PostgreSQL) once per cluster. All components — the EDC
runtimes, the Identity Hub, the Issuer Service, and the Dashboard — are backed by
PostgreSQL clusters provisioned by CloudNativePG:

```bash
# CloudNativePG
helm upgrade --install cnpg \
  --namespace cnpg-system --create-namespace \
  cnpg/cloudnative-pg
```

## 2. Deploy Dataspace Core

Once per dataspace. Create a Keycloak OAuth2 client for the Issuer Service beforehand.

```bash
cd charts/dataspace-core
helm upgrade --install dataspace-core . \
  -n dataspace-core \
  --create-namespace \
  -f values/values.example.core.yaml
```

Required values in the values file:

```yaml
issuerservice:
  superuserKey: "<base64(user).base64(password)>"  # required

issuerSeeder:
  autoSeed:
    enabled: true          # triggers seeding job after helm install
  definitions:
    participants:
      - did: "did:web:<issuer-domain>:connector-a"
        holderId: "did:web:<issuer-domain>:connector-a"
        name: "Connector A"
    credentials:
      - id: "membership-credential-def"
        credentialType: "MembershipCredential"
        attestations: ["membership-attestation"]
        format: "VC1_0_JWT"
        validity: 31536000
```

Monitor the seeding job:

```bash
kubectl logs -n dataspace-core \
  -l app.kubernetes.io/component=seed-job --follow
```

## 3. Deploy Connector + Identity Hub

Once per participant (provider and consumer each). Create a Keycloak OAuth2 client beforehand.

```bash
cd charts/connector
helm upgrade --install edc . \
  -n participant-a \
  --create-namespace \
  --set edc.participent_id="did:web:<connector-domain>" \
  --set edc.x_api_key="<api-key>" \
  --set edc.oauth2Token="<keycloak-client-secret>" \
  --set identityHub.superuserKey="<base64(user).base64(password)>"
```

Key values (see `values.yaml` for the full list):

```yaml
edc:
  participent_id: "did:web:<connector-domain>"
  x_api_key: "<api-key>"
  oauth2Token: "<keycloak-client-secret>"

identityHub:
  superuserKey: "<base64(user).base64(password)>"  # required

participantSeeder:
  autoSeed:
    enabled: true
  definitions:
    requests:
      - holderPid: "membership-credential-request"
        issuerDid: "${ISSUER_DID}"
        credentials:
          - format: "VC1_0_JWT"
            type: "MembershipCredential"
            id: "membership-credential-def"
```

## 4. Deploy the Dashboard

The dashboard is deployed as part of the `connector` chart. It is configured under the
`edcDashboard.*` Helm values (below), runs from the `edc-dashboard` image, and stores its data in a
dedicated `edcdashboard` database on the connector's shared CloudNativePG cluster:

```bash
cd charts/connector
helm upgrade --install edc . \
  -n participant-a \
  --set edcDashboard.enabled=true \
  --set edcDashboard.initialUser.email=admin@example.com \
  --set edcDashboard.initialUser.password=changeme
```

Required values:

```yaml
edcDashboard:
  initialUser:
    email: admin@example.com
    password: changeme
```

The initial admin user is created automatically on first startup (only if the
dashboard's `users` table in PostgreSQL is empty). See
[`docs/edc-dashboard/init-user.md`](edc-dashboard/init-user.md) for details.

## 5. Verify the Deployment

```bash
kubectl get pods -n dataspace-core
kubectl get pods -n participant-a
helm test edc -n participant-a --logs --timeout 5m
```

---

## First Data Transfer

After a successful deployment and seeding:

1. **Open the dashboard** — `http://localhost:8080` (or the Ingress URL)
2. **Log in** with the configured admin user
3. **Query the catalog** — go to `Catalog`, enter the provider URL, the provider's assets appear
4. **Start negotiation** — select an asset → `Negotiate` → a contract agreement is created
5. **Initiate transfer** — `Transfers` → `Initiate` → select the agreement → start transfer
6. **Retrieve data** — once status is `STARTED`: fetch the EDR token and load data from the AAS endpoint

---

## Troubleshooting

| Problem | Cause | Solution |
|---|---|---|
| Contract negotiation fails | MembershipCredential missing in Identity Hub | Re-run the participant seeder Job: delete it and `helm upgrade` (see [auto-seeding.md](auto-seeding.md#force-re-run-without-upgrade)) |
| Seeding job fails (K8s) | Issuer Service not yet ready | Check `kubectl logs -l app.kubernetes.io/component=seed-job`, restart the job after resolving |
| Dashboard shows no assets | Wrong `ASSET_URL` or API key | Check the dashboard's env vars / `edcDashboard` Helm values; inspect provider connector logs |
| OAuth2 error during transfer | Wrong Keycloak client secret | Fix `edc.oauth2Token` (the Keycloak client secret) in the Helm chart |

Further documentation: [`docs/architecture.md`](architecture.md) · [`docs/edc-policies.md`](edc-policies.md) · [`docs/auto-seeding.md`](auto-seeding.md)
