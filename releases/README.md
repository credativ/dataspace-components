# Releases

A **release** is one coordinated set of already-built, already-tested component
builds, published together under a single version. The images keep their own
versions; the charts are versioned in lockstep with the release. The release
records *which combination* belongs together and pins the charts to it.

This directory holds one **manifest** per release (`<version>.yaml`). The
manifest is the single source of truth; a contributor edits only that file.

## Why promotion, not rebuild

Every push to `main` builds a snapshot image tagged
`<UTC timestamp>-<branch>-<short SHA>` (`snapshot-*.yml`). That snapshot image is
the immutable build. A release does **not** rebuild it — the
[`promote-release.yml`](../.github/workflows/promote-release.yml) workflow
*retags* the existing snapshot build to a human-readable release version, so the
release is bit-identical to what was tested. See
[`docs/versioning.md`](../docs/versioning.md) for the overall scheme.

## Manifest format

```yaml
version: "0.1.0"           # release version = both charts' version (lockstep)
channel: stable            # stable → clean X.Y.Z, move `latest`;
                           # preview/rc → -preview-N/-rc-N suffix, don't move `latest`

images:
  # source = a snapshot tag built by snapshot-*.yml: <UTC timestamp>-<branch>-<short SHA>
  # target = the product SemVer to promote it to (first release: 0.1.0)
  connector:          { source: 20260909T143012Z-main-1a2b3c4d, target: 0.1.0 }
  identity-hub:       { source: 20260909T143012Z-main-1a2b3c4d, target: 0.1.0 }  # same tag: one build
  issuerservice:      { source: 20260909T143012Z-main-1a2b3c4d, target: 0.1.0 }
  edc-dashboard:      { source: 20260909T141500Z-main-5e6f7a8b, target: 0.1.0 }
  issuer-dashboard:   { source: 20260909T141500Z-main-5e6f7a8b, target: 0.1.0 }
  issuer-seeder:      { source: 20260909T142000Z-main-9c0d1e2f, target: 0.1.0 }
  participant-seeder: { source: 20260909T142000Z-main-9c0d1e2f, target: 0.1.0 }

# No `charts:` block — both charts take the release `version` above.
```

### Channels and pre-release suffixes

The `channel` shapes the version:

- `stable` — a clean `X.Y.Z`. The promoted images also receive the floating
  `latest` tag.
- `preview` / `rc` — the `version` **and** every image `target` carry a running
  `-preview-N` / `-rc-N` pre-release suffix, with `N` counting up per base version
  (`preview-1`, `preview-2`, …). `latest` is left untouched. This makes a
  pre-release version-wise distinct from the eventual stable release, and since
  the `version` carries the suffix so do the file name (`releases/<version>.yaml`),
  the git tag (`release-<version>`), and both charts' `Chart.yaml` `version:`.

A preview manifest for the next `0.2.0` therefore looks like:

```yaml
version: "0.2.0-preview-1"
channel: preview

images:
  connector:          { source: 20260909T143012Z-main-1a2b3c4d, target: 0.2.0-preview-1 }
  # …every target carries the same -preview-1 suffix…
```

The scaffolder (`releases/new-release.py`) computes `N` from the existing
`releases/<base>-<channel>-*.yaml` manifests and applies the suffix for you; when
writing a preview/rc manifest by hand, add it yourself. `0.2.0-preview-1` is a
valid SemVer 2.0 pre-release, so `crane`, `helm package`, and the promote/publish
workflows accept it unchanged.

## Versioning

Each **image** carries its own product SemVer, starting at `0.1.0` and bumped on
its own cadence — the same approach as
[tractusx-edc](https://github.com/eclipse-tractusx/tractusx-edc) and
[sovity/edc-ce](https://github.com/sovity/edc-ce). The version is **not** tied to
the upstream Eclipse EDC version; that stays a metadatum in each chart's
`Chart.yaml` `appVersion` (as a comment).

The **charts** are not versioned individually: both take the manifest's own
`version` (lockstep). That version is what a consumer installs and perceives as
"the version of the system"; the images are internal building blocks it pins. So
`releases/<version>.yaml`, the git tag `release-<version>`, and both charts'
`Chart.yaml` `version:` all carry the same number.

The mapping from image name to the `values.yaml` key it pins lives in
[`hack/pin-charts.py`](../hack/pin-charts.py), not the manifest, so contributors
never touch chart internals:

| Image | Chart file | Key |
|---|---|---|
| `connector` | `charts/connector/values.yaml` | `.image.tag` |
| `identity-hub` | `charts/connector/values.yaml` | `.identityHub.image.tag` |
| `edc-dashboard` | `charts/connector/values.yaml` | `.edcDashboard.image.tag` |
| `participant-seeder` | `charts/connector/values.yaml` | `.participantSeeder.image.tag` |
| `issuerservice` | `charts/dataspace-core/values.yaml` | `.image.tag` |
| `issuer-seeder` | `charts/dataspace-core/values.yaml` | `.issuerSeeder.image.tag` |
| `issuer-dashboard` | `charts/dataspace-core/values.yaml` | `.issuerDashboard.image.tag` |

> The three Java images (`connector`, `identity-hub`, `issuerservice`) are built
> together from one commit and must share a `source` snapshot tag
> (`snapshot-connector.yml` computes it once so they cannot drift apart).

## Cutting a release

1. Create the manifest and pin the charts. Run the interactive scaffolder, which
   reads the already-built images from GHCR, pre-fills sensible `source`/`target`
   suggestions, writes the manifest, then pins the charts to it
   (`hack/pin-charts.py`) and commits the manifest **and** the pinned charts in
   one self-contained commit, offering to create the `release-<version>` tag:
   ```bash
   releases/new-release.py          # writes releases/<version>.yaml + pins charts
   releases/new-release.py --show   # just print detected builds + suggestions
   ```
   (requires `gh` with the `read:packages` scope —
   `gh auth refresh -s read:packages`. The pin step needs `ruamel.yaml`;
   install [`uv`](https://docs.astral.sh/uv/) and it is provisioned
   automatically via the script's PEP 723 metadata — no manual pip install.)
   Or copy [`releases/001-example.yaml`](001-example.yaml) to
   `releases/<version>.yaml` by hand, set each `source`/`target`, and run
   `uv run hack/pin-charts.py releases/<version>.yaml` yourself before committing.
2. Get the release commit onto `main` the usual way (open a PR for the branch the
   scaffolder committed to, review the manifest + chart diff, merge). Because the
   pin already rode in with the commit, no separate auto-PR is opened.
3. Push the `release-<version>` tag (the scaffolder can do this for you). This
   triggers **Promote release**, which does the whole release: it retags the
   images in GHCR, then publishes both Helm charts at `<version>` (the charts were
   pinned in the release commit; the publish job is gated on the image promotion).
   There are no separate `chart-*-v*` tags. To run it manually instead, use
   Actions → Run workflow on the tag, or pass the version explicitly.

## Air-gapped bundle

To install a release into an environment with no internet access, build a
self-contained bundle from its manifest:

```bash
releases/bundle-release.py <version>          # -> dist/dataspace-bundle-<version>.tar.gz
releases/bundle-release.py <version> --show   # just print the image inventory
```

The bundle packages both charts and the **first-party** images (multi-arch) and pushes
them via `load-images.sh`. Upstream images are **not** redistributed: they are listed in
`external-images.txt` and mirrored with `mirror-external.sh`. The rendered
`values-airgap.yaml` overlay points first-party images at `__REGISTRY__` and upstream
images at `__THIRDPARTY_REGISTRY__` (same by default, separable via
`--third-party-registry`). See [`docs/airgapped-bundle.md`](../docs/airgapped-bundle.md)
for the full procedure and [`bundle-config.yaml`](bundle-config.yaml) for the
prerequisite/image/license config.

## Safety notes

- **Immutable targets.** The workflow refuses to overwrite an existing release
  tag — bump the `target` (and the release `version`) instead of reusing one.
- **Source builds must exist.** Every `source` must be a snapshot tag actually
  present in GHCR; the workflow fails fast otherwise.
