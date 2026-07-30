# Versioning

This document describes the versioning strategy for container images and Helm charts in this project.
Both are built and published automatically by the GitLab CI pipeline on every commit.

---

## Container Image Tags

Every container image is tagged with a combination of three pieces of information:

```
<edc-version>-<branch>-<commit-sha>
```

| Component | Source | Example |
|-----------|--------|---------|
| `edc-version` | `edc` key in `connector/gradle/libs.versions.toml` | `0.14.1` |
| `branch` | `$CI_COMMIT_REF_SLUG` (lowercase, slashes replaced with dashes) | `development` |
| `commit-sha` | `$CI_COMMIT_SHORT_SHA` (7-character Git SHA) | `a1b2c3d` |

**Example tags:**

```
registry.example.com/project/edc-connector:0.14.1-development-a1b2c3d
registry.example.com/project/edc-connector:0.14.1-main-a1b2c3d
registry.example.com/project/edc-connector:0.14.1-feat-my-feature-a1b2c3d
```

The following images are built and tagged with this scheme:

- `edc-connector`
- `identity-hub`
- `issuerservice`
- `edc-system`
- `issuer-seeder`
- `participant-seeder`

---

## Helm Chart Versioning

Helm charts are packaged and pushed to the GitLab Container Registry as OCI artifacts after the
container images have been built successfully.

### Chart Version (`version`)

The chart `version` field in `Chart.yaml` follows SemVer 2.0 with a pre-release suffix:

```
<base-version>-<branch>.<commit-sha>
```

The base version (e.g. `0.1.0`) is read from `Chart.yaml` at build time and only changes when
chart templates or schema are intentionally updated.

**Example:**

```
0.1.0-development.a1b2c3d
```

### Application Version (`appVersion`)

The `appVersion` field is set to the container image tag for the given build:

```
0.14.1-development-a1b2c3d
```

This value is the single source of truth for which image version a chart revision deploys.

### OCI Registry Location

Charts are pushed to the same GitLab Container Registry used for images, under the `/charts` path:

```
oci://<registry>/<project-path>/charts/<chart-name>:<chart-version>
```

---

## Image Tags Derived from appVersion

The Helm chart templates derive the container image tag directly from `.Chart.AppVersion`:

```yaml
image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
```

This means no explicit image tag needs to be set during deployment. The tag is embedded in the
chart itself and consistent across all images in a given chart release.

To override the tag for a specific component (e.g. for local development), set `image.tag` in
your values:

```yaml
image:
  tag: "0.14.1-development-a1b2c3d"
```

Note: the `nginx` image used by the `dataspace-core` chart for DID document serving is a
third-party image and retains an explicit fixed tag in `values.yaml` independent of `appVersion`.

---

## Deploying a Specific Version

Pull and install a chart directly from the OCI registry using the chart version:

```bash
helm upgrade --install my-connector \
  oci://<registry>/<project-path>/charts/connector \
  --version 0.1.0-development.a1b2c3d \
  -f my-values.yaml
```

Because the image tag is derived from `appVersion`, no `--set image.tag=...` is required.

---

## Finding Available Versions

List all published chart versions (including pre-releases):

```bash
helm search repo <alias>/edc-connector --devel --versions
```

Inspect the metadata of a specific chart version without installing it:

```bash
helm show chart oci://<registry>/<project-path>/charts/connector --version 0.1.0-development.a1b2c3d
```

Pull the chart locally:

```bash
helm pull oci://<registry>/<project-path>/charts/connector --version 0.1.0-development.a1b2c3d
```
