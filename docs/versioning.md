# Build, Release & Versioning

This document is the single source of truth for **how the container images and Helm
charts in this repository are built, versioned, and published, and where to find which
artifact in which version** — for both tagged releases and intermediate (snapshot)
builds off `main`.

Everything is built by GitHub Actions workflows in
[`.github/workflows/`](../.github/workflows/) and published to the GitHub Container
Registry (GHCR) under `ghcr.io/credativ/dataspace-components/`. For the release manifest
format and the contributor-facing procedure, see [`../releases/README.md`](../releases/README.md);
for building artifacts locally, see [`local-testing.md`](local-testing.md); for the
pipeline diagram, see [`architecture.md`](architecture.md#5-cicd-pipeline). To ship a
release into an environment with no internet access, see
[`airgapped-bundle.md`](airgapped-bundle.md).

---

## TL;DR — cutting a release

A release **promotes** an already-built, already-tested snapshot build to a release
version — it never rebuilds. Steps:

```bash
# 1. Scaffold the release. Reads the built images from GHCR, proposes
#    source/target versions, writes releases/<version>.yaml, pins the charts to it
#    (hack/pin-charts.py), and commits the manifest + pinned charts together, then
#    offers to create + push the release-<version> tag.
#    Requires gh with the read:packages scope: gh auth refresh -s read:packages
releases/new-release.py                 # interactive
releases/new-release.py --show          # just print detected builds + suggestions

# 2. Get the release commit (manifest + pinned charts) onto main the usual way —
#    open a PR for the scaffolder's branch, review the diff, merge.

# 3. Push the release-<version> tag (the scaffolder can do this for you). This runs
#    the "Promote release" workflow, which does the whole release: it retags the
#    source snapshot images to the release version in GHCR, then publishes both
#    Helm charts (already pinned in the commit) at that version. No chart-*-v* tags.
git push origin release-<version>       # if not already pushed by the scaffolder
```

- `<version>` is a SemVer, e.g. `0.1.0`. It is the release version **and** both charts'
  version (lockstep).
- Each **image** has its own product SemVer; you set the per-image `target` in the
  manifest (the scaffolder proposes the next patch, or `0.1.0` for a first release).
- Set `channel: stable` in the manifest for a clean `X.Y.Z` that also moves `latest`
  onto the promoted images. `channel: preview`/`rc` instead give the `version` and
  every image `target` a running `-preview-N`/`-rc-N` pre-release suffix (N per base
  version, e.g. `0.2.0-preview-1`) and leave `latest` untouched — the scaffolder
  applies the suffix.

---

## The workflow kinds

| Category | Trigger | Purpose | Publishes? |
|---|---|---|---|
| **CI** (`ci-*.yml`, `secret-scan.yml`) | push / PR to `main` (path-filtered) | Lint, build, test, secret scan | No |
| **Snapshot** (`snapshot-*.yml`) | push to `main` (path-filtered) | Intermediate builds off the tip of `main` | Yes — snapshot-tagged |
| **Promote** (`promote-release.yml`) | push of a `release-*` git tag | Retag the snapshot images to the release version, then publish both charts (already pinned in the commit) | Yes — images (retag) + charts |

```mermaid
flowchart TD
    Change["Source change on main"] --> Snap["snapshot-*.yml<br/>build + push (amd64/arm64)"]
    Snap -->|"tag: &lt;timestamp&gt;-&lt;branch&gt;-&lt;sha&gt; + main"| Reg[("ghcr.io/credativ/<br/>dataspace-components")]

    Commit["release commit<br/>releases/&lt;version&gt;.yaml + pinned charts<br/>(new-release.py)"]
    Commit -->|"merge to main"| Main[("main")]
    Commit -->|"push release-&lt;version&gt; tag"| Promote["promote-release.yml"]
    Promote -->|"A. retag source → X.Y.Z (+ latest if stable)"| Reg
    Promote -->|"B. helm push charts/*:X.Y.Z (after A)"| Reg
```

Snapshot and Promote/Publish workflows can also be started manually via
**workflow_dispatch** (for Promote, select the target `release-*` tag as the ref, or pass
the version explicitly).

Images are only ever built by the snapshot workflows; a release reuses one of those
builds by retagging it. There is no rebuild-from-tag path for images.

---

## Snapshot builds

Every push to `main` that touches a component's sources triggers the matching
`snapshot-*.yml` workflow. It rebuilds the artifact and pushes it under an **immutable,
self-describing snapshot tag** plus a moving `main` tag. The tag is computed once per
workflow run (in a `meta` job) and shared by every build in that run, so coupled
artifacts — the three Java images, both seeders, both charts — always carry an identical
snapshot tag and cannot drift apart.

**Images** are tagged `<UTC timestamp>-<branch>-<short SHA>`:

```
ghcr.io/credativ/dataspace-components/connector:20260909T143012Z-main-1a2b3c4d
ghcr.io/credativ/dataspace-components/connector:main   # tip of main (moving)
```

**Charts** embed the same information as a valid SemVer pre-release,
`X.Y.Z-<UTC timestamp>.<branch>.g<short SHA>`:

```
oci://ghcr.io/credativ/dataspace-components/charts/edc-connector:0.1.0-20260909T143012Z.main.g1a2b3c4d
```

The timestamp is UTC ISO-8601 basic form (`YYYYMMDDTHHMMSSZ`) so tags sort
chronologically; slashes in branch names become `-` (image) or are part of a
dot-identifier (chart); the short SHA is prefixed with `g` in charts (git-describe
convention) so the SemVer identifier is never a bare number with a leading zero.

Use a snapshot tag to pin a reproducible intermediate build; use `main` to always track
the latest commit on `main` (the charts' `values.yaml` default the image tags to `main`).

---

## Releases: promotion, not rebuild

A release does **not** rebuild anything. The charts are pinned to the manifest's
targets **in the release commit itself** — `releases/new-release.py` runs
`hack/pin-charts.py` and commits the manifest together with the charts'
`values.yaml` image tags and both charts' `Chart.yaml` `version:` set to the
release version. When the `release-<version>` tag is pushed, the
`promote-release.yml` workflow runs the whole release. First it reads that manifest
and, for each image, **retags** the existing snapshot build (`source`) to its
release version (`target`) in GHCR —
the released image is bit-identical to the snapshot that was tested (it does not
touch the charts; that already happened in the commit). Then it **publishes** both
Helm charts at the release version — the charts were pinned in the tagged commit,
so this job only packages and pushes them, gated on the image promotion so a
published chart never references a tag that does not yet exist.

Guarantees enforced by the workflow:

- The `source` snapshot tag must exist in GHCR (fail fast otherwise).
- The `target` release tag must **not** already exist — release tags are immutable; bump
  the target instead of overwriting.
- `latest` moves onto the promoted images only when the manifest's `channel` is `stable`.
- Chart publishing runs only after the images are promoted, and fails fast if a chart's
  `Chart.yaml` version disagrees with the release version.

The `channel` also shapes the version. `stable` releases carry a clean `X.Y.Z`.
`preview`/`rc` releases carry a running `-preview-N`/`-rc-N` SemVer pre-release
suffix (N counts up per base version, sourced from the existing
`releases/<base>-<channel>-*.yaml` manifests) on both the `version` and every image
`target`, so a pre-release is version-wise distinct from the eventual stable release
(e.g. `0.2.0-preview-1` → `0.2.0-preview-2` → … → `0.2.0`). The suffix rides through
untouched: `hack/pin-charts.py` pins the charts to it, `crane` retags the images to
it, and the chart publish uses it verbatim as the OCI chart version.

The manifest format and the full procedure live in
[`../releases/README.md`](../releases/README.md).

The charts are published by the same `release-<version>` tag, in the `publish-charts`
job of `promote-release.yml` (after the images are promoted): it validates each
chart's `Chart.yaml` version against the release version, runs `helm dependency
build` (honouring the committed `Chart.lock`), and `helm push`es the OCI chart.
There are no separate `chart-*-v*` tags.

---

## Versioning scheme

Each **image** carries its own product SemVer (like
[tractusx-edc](https://github.com/eclipse-tractusx/tractusx-edc) and
[sovity/edc-ce](https://github.com/sovity/edc-ce)), starting at `0.1.0`, bumped on its own
cadence, and set per-image in the release manifest. It is **independent of the upstream
Eclipse EDC version**.

The **charts** are versioned in lockstep with the release: the release `version` is both
charts' `Chart.yaml` `version:`. That version — carried by `releases/<version>.yaml`, the
`release-<version>` tag, and both `Chart.yaml` files — is
what a consumer installs and perceives as "the version of the system"; the images are
internal building blocks the charts pin.

Each `Chart.yaml` declares:

| Field | Meaning |
|---|---|
| `version` | The chart version, set in lockstep with the release version |
| `appVersion` | The packaged application's own product version. The upstream Eclipse EDC version is a metadatum kept in a comment next to the field |

For the current values, see each chart's `Chart.yaml` (they are the single source of truth).

Container image tags are set explicitly in `values.yaml` (defaulting to the moving `main`
tag), so `appVersion` is informational and no longer the image-tag default. Templates
still fall back to `.Chart.AppVersion` only if an `image.tag` is emptied:

```yaml
image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
```

Override `image.tag` to pin a specific published image (a release SemVer or a snapshot
tag). The same override exists for `identityHub`, `edcDashboard` (the dashboard), and
`participantSeeder` in the connector chart:

```yaml
image:
  tag: "0.1.0"                          # a released image tag (product SemVer)
# or
image:
  tag: "20260909T143012Z-main-1a2b3c4d" # a snapshot image
```

---

## Artifact overview

All artifacts live under `ghcr.io/credativ/dataspace-components/`.

### Container images

| Image | Built on main from | Release tag | Snapshot tags |
|---|---|---|---|
| `connector` | `connector/**` | `X.Y.Z` (+ `latest` if stable) | `<timestamp>-<branch>-<sha>`, `main` |
| `identity-hub` | same as `connector` | `X.Y.Z` (+ `latest`) | `<timestamp>-<branch>-<sha>`, `main` |
| `issuerservice` | same as `connector` | `X.Y.Z` (+ `latest`) | `<timestamp>-<branch>-<sha>`, `main` |
| `edc-dashboard` | `edc-dashboard/**` | `X.Y.Z` (+ `latest`) | `<timestamp>-<branch>-<sha>`, `main` |
| `issuer-dashboard` | `issuer-dashboard/**` | `X.Y.Z` (+ `latest`) | `<timestamp>-<branch>-<sha>`, `main` |
| `issuer-seeder` | `seeders/**` | `X.Y.Z` (+ `latest`) | `<timestamp>-<branch>-<sha>`, `main` |
| `participant-seeder` | `seeders/**` | `X.Y.Z` (+ `latest`) | `<timestamp>-<branch>-<sha>`, `main` |

The three Java images (`connector`, `identity-hub`, `issuerservice`) are built together
from one `connector/**` change and share a snapshot tag. All images are multi-arch
(`linux/amd64` + `linux/arm64`).

The `X.Y.Z` release tag is a clean SemVer for `stable` releases; for `preview`/`rc`
releases it carries a running pre-release suffix (`X.Y.Z-preview-N` / `X.Y.Z-rc-N`),
and `latest` is not moved.

> **Not published as images:** `seeders/provider-seeder` runs as a bare script (no
> Dockerfile); `connector/registrationservice/` and the `seeders/*/web/` Dockerfiles are
> not wired into any workflow. See [`local-testing.md`](local-testing.md).

### Helm charts (OCI)

| Chart (`Chart.yaml` name) | Directory | Published version | Snapshot version |
|---|---|---|---|
| `edc-connector` | `charts/connector` | `X.Y.Z` (via the `release-<version>` tag) | `X.Y.Z-<timestamp>.<branch>.g<sha>` |
| `dataspace-core` | `charts/dataspace-core` | `X.Y.Z` (via the `release-<version>` tag) | `X.Y.Z-<timestamp>.<branch>.g<sha>` |

Both charts are published together by the `release-<version>` tag (the
`publish-charts` job of `promote-release.yml`); there are no per-chart
`chart-*-v*` tags. `charts/common` is a **library chart** consumed via `file://`
by the two application charts; it is never published on its own. Note the
connector chart's directory (`charts/connector`) differs from its published name
(`edc-connector`).

Like the images, the chart release version is a clean `X.Y.Z` for `stable` releases
and carries the `-preview-N` / `-rc-N` suffix for `preview`/`rc` releases (e.g.
`0.2.0-preview-1`).

---

## Finding and consuming versions

Charts are OCI artifacts — there is **no** classic HTTP chart repository and no
`index.yaml`, so `helm repo add` does not apply. Reference charts directly by their
`oci://` URL.

Inspect a chart version without installing it:

```bash
helm show chart oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0
```

Pull a chart (release or snapshot):

```bash
helm pull oci://ghcr.io/credativ/dataspace-components/charts/edc-connector --version 0.1.0
helm pull oci://ghcr.io/credativ/dataspace-components/charts/edc-connector \
  --version 0.1.0-20260909T143012Z.main.g1a2b3c4d
```

Install / upgrade directly from the OCI registry:

```bash
helm upgrade --install my-connector \
  oci://ghcr.io/credativ/dataspace-components/charts/edc-connector \
  --version 0.1.0 \
  -f my-values.yaml
```

The chart's `values.yaml` defaults the image tags to `main`. Override `image.tag` to pin a
specific released image (a product SemVer) or a snapshot tag.
