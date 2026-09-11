# common

A Helm library chart providing shared templates for use by the other charts in this repository.

**Chart type:** Library (cannot be deployed directly)  
**Chart version:** see [`Chart.yaml`](Chart.yaml)

## Overview

The `common` chart is a dependency of `dataspace-core` and `edc-connector`. It provides reusable template helpers:

| Template | Description |
|----------|-------------|
| `common.name` | Chart name (respects `nameOverride`) |
| `common.fullname` | Fully qualified release name (max 63 chars) |
| `common.labels` | Standard Kubernetes labels |
| `common.selectorLabels` | `app.kubernetes.io/name` + `instance` labels |
| `common.serviceAccountName` | Service account name resolution |
| `common.ingress` | Shared Ingress template |

## Usage as a Dependency

Add to your `Chart.yaml`:

```yaml
dependencies:
  - name: common
    version: "0.1.0"
    repository: file://../common
```

Then run:

```bash
helm dependency update
```

## Values

This library chart does not deploy any resources and defines no required values. The `values.yaml` serves as a reference schema for consuming charts.

| Value | Default | Description |
|-------|---------|-------------|
| `replicaCount` | `1` | Number of replicas |
| `image.repository` | `nginx` | Container image repository |
| `image.tag` | `""` | Image tag (defaults to chart `appVersion`) |
| `image.pullPolicy` | `IfNotPresent` | Image pull policy |
| `imagePullSecrets` | `[]` | Pull secrets for private registries |
| `serviceAccount.create` | `true` | Create a ServiceAccount |
| `ingress.enabled` | `false` | Enable Ingress |
| `httpRoute.enabled` | `false` | Enable Gateway API HTTPRoute |
| `autoscaling.enabled` | `false` | Enable HorizontalPodAutoscaler |
| `resources` | `{}` | CPU/memory requests and limits |
