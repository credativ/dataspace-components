# Build, Release & Versioning

This document is the single source of truth for **how the container images and Helm
charts in this repository are built, versioned, and published, and where to find which
artifact in which version** — for both tagged releases and intermediate (snapshot)
builds off `main`.

Everything is built by GitHub Actions workflows in
[`.github/workflows/`](../.github/workflows/) and published to the GitHub Container
Registry (GHCR) under `ghcr.io/credativ/dataspace-components/`. For building the same
artifacts locally, see [`local-testing.md`](local-testing.md); for the pipeline diagram,
see [`architecture.md`](architecture.md#5-cicd-pipeline).

---

## The three kinds of workflow

| Category | Trigger | Purpose | Publishes? |
|---|---|---|---|
| **CI** (`ci-*.yml`, `secret-scan.yml`) | push / PR to `main` (path-filtered) | Lint, build, test, secret scan | No |
| **Snapshot** (`snapshot-*.yml`) | push to `main` (path-filtered) | Intermediate builds off the tip of `main` | Yes — SHA-tagged |
| **Publish** (`publish-*.yml`) | push of a component git **tag** | Tagged releases | Yes — SemVer-tagged |

Only the Snapshot and Publish workflows push artifacts to GHCR. Both can also be started
manually via **workflow_dispatch** (for a publish workflow, select the target
`*-v*` tag as the ref, since the version is derived from `github.ref_name`).

The two publishing paths — from a source change to a tagged artifact in GHCR — look like
this (using the connector image as the example; every component follows the same shape):

```mermaid
flowchart TD
    Change["Source change<br/>(e.g. connector/**)"]

    Change --> Merge["Merge to main"]
    Change --> TagStep["Bump version, then<br/>push git tag connector-vX.Y.Z"]

    Merge --> Snap["snapshot-connector.yml<br/>(build + buildx amd64/arm64)"]
    TagStep --> Pub["publish-connector.yml<br/>(build + buildx amd64/arm64)"]

    Snap -->|"tag: &lt;short-sha&gt; + main"| Reg[("ghcr.io/credativ/<br/>dataspace-components")]
    Pub -->|"tag: X.Y.Z (+ latest<br/>for final releases)"| Reg

    SnapTag["Intermediate build:<br/>connector:1a2b3c4d, connector:main"]
    PubTag["Release build:<br/>connector:X.Y.Z, connector:latest"]

    Reg -.-> SnapTag
    Reg -.-> PubTag
```

Charts follow the same two paths via `snapshot-charts.yml` / `publish-charts.yml`, differing
only in the artifact: `helm push` of an OCI chart versioned `X.Y.Z-main.g<sha>` (snapshot)
or clean `X.Y.Z` (release, validated against `Chart.yaml`).

---

## Artifact overview

All artifacts live under `ghcr.io/credativ/dataspace-components/`. The **release** and
**snapshot** columns show the tag(s) each build produces.

### Container images

| Image | Built from | Release tags | Snapshot tags |
|---|---|---|---|
| `connector` | `connector-v*` git tag / `connector/**` on main | `X.Y.Z` (+ `latest`) | `<short-sha>`, `main` |
| `identity-hub` | same as `connector` | `X.Y.Z` (+ `latest`) | `<short-sha>`, `main` |
| `issuerservice` | same as `connector` | `X.Y.Z` (+ `latest`) | `<short-sha>`, `main` |
| `dashboard` | `dashboard-v*` git tag / `dashboard/**` on main | `X.Y.Z` (+ `latest`) | `<short-sha>`, `main` |
| `issuer-seeder` | `issuer-seeder-v*` git tag / `seeders/**` on main | `X.Y.Z` (+ `latest`) | `<short-sha>`, `main` |
| `participant-seeder` | `participant-seeder-v*` git tag / `seeders/**` on main | `X.Y.Z` (+ `latest`) | `<short-sha>`, `main` |

The three Java images (`connector`, `identity-hub`, `issuerservice`) are all built from a
single `connector-v*` tag (release) or any `connector/**` change on `main` (snapshot).
All images are multi-arch (`linux/amd64` + `linux/arm64`).

> **Not published as images:** `seeders/provider-seeder` runs as a bare script (no
> Dockerfile); `connector/registrationservice/` and the `seeders/*/web/` Dockerfiles are
> not wired into any workflow. See [`local-testing.md`](local-testing.md).

### Helm charts (OCI)

| Chart (`Chart.yaml` name) | Directory | Release tag → version | Snapshot version |
|---|---|---|---|
| `edc-connector` | `charts/connector` | `chart-connector-vX.Y.Z` → `X.Y.Z` | `X.Y.Z-main.g<short-sha>` |
| `dataspace-core` | `charts/dataspace-core` | `chart-dataspace-core-vX.Y.Z` → `X.Y.Z` | `X.Y.Z-main.g<short-sha>` |

`charts/common` is a **library chart** consumed via `file://` by the two application
charts; it is never published on its own. Note the connector chart's directory
(`charts/connector`) differs from its published name (`edc-connector`).

---

## Container images in detail

### Release images

Pushing a component tag runs the matching `publish-*.yml` workflow, which builds the
image(s) and pushes them with a **clean SemVer** tag (the `<component>-v` prefix is
stripped) plus `latest`:

```bash
git tag connector-v0.14.1
git push origin connector-v0.14.1
# → ghcr.io/credativ/dataspace-components/connector:0.14.1        (+ :latest)
#   ghcr.io/credativ/dataspace-components/identity-hub:0.14.1     (+ :latest)
#   ghcr.io/credativ/dataspace-components/issuerservice:0.14.1    (+ :latest)
```

`latest` is moved **only for final releases**. A pre-release tag (a version with a `-`
suffix, e.g. `connector-v0.15.0-rc1`) publishes `0.15.0-rc1` but does **not** update
`latest`.

### Snapshot images

Every push to `main` that touches a component's sources triggers the matching
`snapshot-*.yml` workflow, which rebuilds and pushes the image tagged with the **short
commit SHA** (8 hex chars — the same form the charts' `values.yaml` pin) and a moving
`main` tag:

```
ghcr.io/credativ/dataspace-components/connector:1a2b3c4d   # exact commit
ghcr.io/credativ/dataspace-components/connector:main       # tip of main (moving)
```

Use a `<short-sha>` tag to pin a reproducible intermediate build; use `main` to always
track the latest commit on `main`.

---

## Helm charts in detail

Charts are packaged and pushed as **OCI artifacts** by `publish-charts.yml` (release) and
`snapshot-charts.yml` (snapshot). Both push under the `/charts` path in GHCR.

### Release charts

```bash
# Chart.yaml `version:` must equal the tag's version, or the workflow fails fast.
git tag chart-connector-v0.1.0
git push origin chart-connector-v0.1.0
# → oci://ghcr.io/credativ/dataspace-components/charts/edc-connector:0.1.0
```

The workflow parses the chart *directory* from the tag (`chart-connector-v*` →
`charts/connector`), validates that the tag's version matches the chart's `Chart.yaml`
`version:` field, runs `helm dependency build` (honouring the committed `Chart.lock`), and
`helm package`s the version from `Chart.yaml`.

### Snapshot charts

Every push to `main` under `charts/**` repackages both application charts with a
pre-release version derived from the chart version plus the short SHA, and pushes them to
the same OCI location:

```
oci://ghcr.io/credativ/dataspace-components/charts/edc-connector:0.1.0-main.g1a2b3c4d
oci://ghcr.io/credativ/dataspace-components/charts/dataspace-core:0.1.0-main.g1a2b3c4d
```

The SHA is prefixed with `g` (git-describe convention) so the SemVer pre-release
identifier is always valid.

### This is an OCI registry, not an HTTP chart repo

There is **no** classic HTTP chart repository and no `index.yaml`, so **`helm repo add`
does not apply**. Reference charts directly by their `oci://` URL with `helm pull`,
`helm show`, `helm install`, or `helm upgrade`.

---

## Versioning scheme

Each chart's `Chart.yaml` declares two independent versions, both bumped intentionally by
editing the file:

| Field | Meaning | Current value |
|---|---|---|
| `version` | The Helm chart's own SemVer, bumped when chart templates/schema change | `0.1.0` |
| `appVersion` | The packaged application's own product SemVer (independent of the upstream Eclipse EDC version, which is a metadatum tracked in a comment next to the field) | `0.1.0` |

The container image tags are set explicitly in `values.yaml` (defaulting to the
moving `main` tag), so `appVersion` is informational and no longer the image-tag
default. Chart templates still fall back to `.Chart.AppVersion` only if an
`image.tag` is emptied:

```yaml
image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
```

Override `image.tag` to pin a specific published image (a release SemVer or a
snapshot tag). The same override exists for `identityHub`, `edcSystem` (the
dashboard), and `participantSeeder` in the connector chart:

```yaml
image:
  tag: "0.1.0"                          # a released image tag (product SemVer)
# or
image:
  tag: "20260909T143012Z-main-1a2b3c4d" # a snapshot image
```

---

## How to release

1. Bump the relevant version(s): the image sources for an image release, or a chart's
   `Chart.yaml` `version:` for a chart release.
2. Merge to `main` (CI + the snapshot builds run automatically).
3. Push the component tag:
   - Images: `connector-vX.Y.Z`, `dashboard-vX.Y.Z`, `issuer-seeder-vX.Y.Z`,
     `participant-seeder-vX.Y.Z`.
   - Charts: `chart-connector-vX.Y.Z`, `chart-dataspace-core-vX.Y.Z` — the version must
     match the chart's `Chart.yaml`.
4. The matching `publish-*.yml` workflow builds and pushes the artifact(s).

---

## Finding and consuming versions

Inspect a chart version without installing it:

```bash
helm show chart oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0
```

Pull a chart (release or snapshot):

```bash
helm pull oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0
helm pull oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0-main.g1a2b3c4d
```

Install / upgrade directly from the OCI registry:

```bash
helm upgrade --install my-connector \
  oci://ghcr.io/credativ/dataspace-components/charts/edc-connector \
  --version 0.1.0 \
  -f my-values.yaml
```

Because the image tag defaults to `appVersion`, no `--set image.tag=...` is required
unless you want a different image than the chart's `appVersion` points at (e.g. a
snapshot SHA).
