
# Dependencies

```bash
helm upgrade --install cnpg \
  --namespace cnpg-system \
  --create-namespace \
  cnpg/cloudnative-pg
```

See: https://github.com/cloudnative-pg/charts

The Operator takes care of all PostgreSQL Clusters.
Therefore, it only has to be installed once per Kubernetes Cluster.

# Components 

## Dataspace core

The dataspace core has to be installed once per dataspace.

### Installation

```bash
cd ./dataspace-core
helm upgrade --install -n dataspace-core -f values/values.example.core.yaml dataspace-core .
```

### Seeding

The dataspace-core installation needs to be seeded.
See `seeders/issuer-seeder`.

Each participant must be defined.

## Connector/Identity-Hub

Each participant gets its own connector as well as an Identity Hub.

### Requirements

oAuth2 client in Keycloak.
The client password must be configured within the oAuth2 key of the participant's values file.

```bash
cd ./connector
helm upgrade --install -n participant-a edc .
```

### Seeding

The participant installation must be seeded.
See `seeders/participant-seeder`.

## Testing

The charts provide three layers of automated tests.

### Layer 1a: Required-Values Validation (no plugin)

Verifies that missing required fields in `dataspace-core` fail fast with a descriptive error message:

```bash
bash charts/test-required-values.sh
```

### Layer 1b: Structural Unit Tests

Renders templates locally (no cluster required) and asserts on ports, probes, selectors, conditionals, and helper logic.

Install the plugin once:
```bash
helm plugin install https://github.com/helm-unittest/helm-unittest --version v0.7.1 --verify=false
```

Run tests:
```bash
helm unittest charts/dataspace-core
helm unittest charts/connector
```

### Layer 2: In-Cluster Health Checks

After `helm install` or `helm upgrade`, curl-based test pods verify that all services are actually responding:

```bash
helm test <release-name> -n <namespace> --logs --timeout 5m
```

Test pods are located in `templates/tests/` of each chart and are picked up automatically by `helm test`.

Running this locally against a throwaway `kind` cluster, wired to freshly built
images instead of published ones, is automated by `make e2e` — see
[`docs/local-testing.md`](../docs/local-testing.md). `make charts-lint` automates
Layer 1a and 1b above in one command, no local `helm`/`ct` install required.

---

## Dashboard

The dashboard is deployed as part of the `connector` chart (`edcSystem.*` values).

### Requirements

**MongoDB Operator**

The MongoDB Community Operator needs to be installed in each namespace.
Skip CRD installation if another MongoDB installation already takes care of it.

Example
```bash
helm upgrade --install community-operator mongodb/community-operator --namespace participant-a --set community-operator-crds.enabled=false
```

### Installation

```bash
cd ./connector
helm upgrade --install -n participant-a --set edcSystem.enabled=true edc .
```
