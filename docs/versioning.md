# Versioning

This document describes the versioning and release strategy for the container images and
Helm charts in this project. Both are built and published by GitHub Actions workflows in
[`.github/workflows/`](../.github/workflows/), triggered by pushing a git tag.

---

## Container Images

Container images are published to the GitHub Container Registry (GHCR) under
`ghcr.io/credativ/dataspace-components/<image>`. Each publish workflow triggers on a
component-specific git tag and pushes two tags per image: the git tag name
(`github.ref_name`) and `latest`. Builds are multi-arch (`linux/amd64` + `linux/arm64`).

| Image | Workflow | Triggering git tag |
|-------|----------|--------------------|
| `connector` | [`publish-connector.yml`](../.github/workflows/publish-connector.yml) | `connector-v*` |
| `identity-hub` | `publish-connector.yml` | `connector-v*` |
| `issuerservice` | `publish-connector.yml` | `connector-v*` |
| `dashboard` | [`publish-dashboard.yml`](../.github/workflows/publish-dashboard.yml) | `dashboard-v*` |
| `issuer-seeder` | [`publish-seeders.yml`](../.github/workflows/publish-seeders.yml) | `issuer-seeder-v*` |
| `participant-seeder` | `publish-seeders.yml` | `participant-seeder-v*` |

The three Java images (`connector`, `identity-hub`, `issuerservice`) are built from a single
`connector-v*` tag; `dashboard` and each seeder have their own tag prefix.

**Example — releasing the connector images:**

```bash
git tag connector-v0.14.1
git push origin connector-v0.14.1
# → ghcr.io/credativ/dataspace-components/connector:connector-v0.14.1
#   ghcr.io/credativ/dataspace-components/connector:latest
#   (same for identity-hub and issuerservice)
```

The image tag is the literal git tag string (`github.ref_name`), so choose a tag name that
carries the version you want to publish.

---

## Helm Charts

Helm charts are packaged and pushed to GHCR as OCI artifacts by
[`publish-charts.yml`](../.github/workflows/publish-charts.yml), triggered by a
`chart-<name>-v*` git tag. The chart directory is parsed from the tag (e.g.
`chart-connector-v0.1.0` → `charts/connector`), then `helm package` uses the version from
that chart's `Chart.yaml`.

### Chart Version (`version`) and Application Version (`appVersion`)

Both are declared in each chart's `Chart.yaml` and changed intentionally by editing the file:

| Field | Meaning | Current value |
|-------|---------|---------------|
| `version` | The Helm chart's own SemVer, bumped when chart templates/schema change | `0.1.0` |
| `appVersion` | The packaged EDC version, used as the default image tag | `0.14.1` |

The chart artifact is named after the chart's `Chart.yaml` `name:` field — note this differs
from the directory name for the connector chart (directory `charts/connector`, chart name
`edc-connector`).

### OCI Registry Location

Charts are pushed under the `/charts` path in GHCR:

```
oci://ghcr.io/credativ/dataspace-components/charts/<chart-name>:<version>
# e.g. oci://ghcr.io/credativ/dataspace-components/charts/edc-connector:0.1.0
#      oci://ghcr.io/credativ/dataspace-components/charts/dataspace-core:0.1.0
```

---

## Image Tags Derived from appVersion

The chart templates derive each container image tag from `.Chart.AppVersion` by default:

```yaml
image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
```

So no explicit image tag needs to be set during deployment — the tag defaults to the chart's
`appVersion`. To override the tag for a specific component (e.g. for local development or to
pin a specific published image tag), set `image.tag` in your values:

```yaml
image:
  tag: "connector-v0.14.1"
```

The same `image.tag` override exists for `identityHub`, `edcSystem` (the dashboard), and
`participantSeeder` in the connector chart.

---

## Deploying a Specific Version

Pull and install a chart directly from the OCI registry using the chart version:

```bash
helm upgrade --install my-connector \
  oci://ghcr.io/credativ/dataspace-components/charts/edc-connector \
  --version 0.1.0 \
  -f my-values.yaml
```

Because the image tag defaults to `appVersion`, no `--set image.tag=...` is required unless you
want to deploy a different image than the one the chart's `appVersion` points at.

---

## Finding Available Versions

Inspect the metadata of a chart version without installing it:

```bash
helm show chart oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0
```

Pull the chart locally:

```bash
helm pull oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0
```
