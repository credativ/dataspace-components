# Air-gapped release bundle

A **release bundle** is one self-contained `tar.gz` that installs the dataspace
components into an environment with **no internet access**. It contains both Helm
charts, every container image (multi-arch: `amd64` + `arm64`), the prerequisite
CloudNativePG operator, and everything needed to point the charts at a private
registry.

Nothing is rebuilt: the images are pulled by digest exactly as promoted for the
release, so the bundle is bit-identical to what was tested — the same philosophy as
[`promote-release.yml`](../.github/workflows/promote-release.yml). See
[`versioning.md`](versioning.md) for how releases are cut and
[`releases/README.md`](../releases/README.md) for the manifest format.

## How image redirection works

Every first-party image is referenced in the charts as `registry` + `repository`
(e.g. `ghcr.io/credativ/dataspace-components` + `connector`), rendered through the
`common.image` helper ([`charts/common/templates/_image.tpl`](../charts/common/templates/_image.tpl)).
Setting **`global.imageRegistry`** overrides the `registry` of **all** first-party
images at once:

```yaml
global:
  imageRegistry: registry.example.com/dataspace
# -> registry.example.com/dataspace/connector:<version>, …/identity-hub:<version>, …
```

Third-party images (busybox, the postgres client, the `helm test` curl image), the
operator-managed PostgreSQL image (`database.imageName`), and the optional
openbao/jaeger subchart images are **not** first-party, so they are set explicitly.
The bundle generates a `values-airgap.yaml` overlay that fills in every one of these
for your registry, so you normally never set them by hand.

## 1. Create the bundle

Run the generator against an existing release manifest (`releases/<version>.yaml`).
It redistributes third-party images — review the generated `NOTICE`/`LICENSES`
before distributing (see section 4).

```bash
releases/bundle-release.py 0.1.0-preview-2                 # -> dist/dataspace-bundle-<version>.tar.gz
releases/bundle-release.py 0.1.0-preview-2 --show          # just print the image inventory
releases/bundle-release.py 0.1.0-preview-2 --dry-run       # write text artifacts, skip pulls
releases/bundle-release.py 0.1.0-preview-2 --include-optional  # also bundle cert-manager
```

Requirements: [`crane`](https://github.com/google/go-containerregistry), `helm`, and
[`uv`](https://docs.astral.sh/uv/) (provides the script's one dependency via PEP 723).
`--show` / `--dry-run` need only `helm`. The image inventory (first-party +
third-party + prerequisites) is derived by rendering both charts and reading
[`releases/bundle-config.yaml`](../releases/bundle-config.yaml), which pins the
prerequisite charts, extra operator-managed images, and per-image license metadata.

The resulting `dataspace-bundle-<version>.tar.gz` (with a `.sha256`) contains:

| Path | Contents |
|---|---|
| `charts/` | both product charts (`edc-connector`, `dataspace-core`) with pinned deps |
| `prereqs/` | prerequisite charts (CloudNativePG operator; cert-manager if `--include-optional`) |
| `images/` | every image as an OCI layout, multi-arch (`amd64` + `arm64`) |
| `load-images.sh` | pushes all images to your registry + renders `values-airgap.yaml` |
| `values-airgap.yaml.tmpl` | overlay template (registry filled in on load) |
| `manifest.json` | full image inventory: ref, digest, arches, license, source |
| `LICENSES/`, `NOTICE` | license / compliance information |

## 2. Load the images into your registry

Transfer the `tar.gz` into the air-gapped environment, then:

```bash
tar xzf dataspace-bundle-0.1.0-preview-2.tar.gz
cd dataspace-bundle-0.1.0-preview-2

# Authenticate to your private registry (crane is required on the loading host).
crane auth login registry.example.com -u <user>

# Push every image and render values-airgap.yaml for this registry.
./load-images.sh --registry registry.example.com/dataspace
```

`load-images.sh` pushes each OCI layout under `<registry>/…` (first-party images to
`<registry>/dataspace-components/<name>`, third-party images keep their upstream org
path) and then writes `values-airgap.yaml` by substituting your registry into the
template — so the overlay and the pushed images always agree.

> The script uses `crane push`, which defaults to HTTPS. For a plain-HTTP registry
> (e.g. a local test registry on `localhost:5000`) `crane` needs `--insecure`; the
> script does not expose that flag, so either serve the registry over TLS or edit the
> `crane push` calls to add `--insecure`.

## 3. Install the charts (offline)

Install the CloudNativePG operator first (both charts create CNPG `Cluster`
resources), then the charts with the generated overlay. The overlay covers the
**product-chart** images; the **prerequisite** charts (CNPG operator, cert-manager)
are not covered by it, so repoint their images at your registry explicitly:

```bash
# CNPG operator image lives in the operator binary/chart, not the overlay:
helm install cnpg prereqs/cloudnative-pg-*.tgz -n cnpg-system --create-namespace \
  --set image.repository=registry.example.com/dataspace/cloudnative-pg/cloudnative-pg \
  --set image.tag=1.30.1   # match the tag in manifest.json

helm install edc-connector charts/edc-connector-*.tgz -f values-airgap.yaml
helm install dataspace-core charts/dataspace-core-*.tgz -f values-airgap.yaml \
  --set issuerservice.superuserKey=<base64(user).base64(pass)>
```

`values-airgap.yaml` sets `global.imageRegistry`, `waitForDb.image` /
`waitForDb.postgresClientImage`, `tests.curlImage`, `database.imageName`, and
`openbao.server.image`.

> The image tags for the prerequisite operators are listed in the bundle's
> `manifest.json`. cert-manager (if included) needs the same treatment for its
> controller/webhook/cainjector/startupapicheck images.

### OpenBao (always on) and Jaeger (optional)

OpenBao is deployed by **both** charts by default (there is no enable toggle), so its
image override is written **uncommented** into `values-airgap.yaml` — the
`openbao.server.image` is repointed at your registry automatically (the OpenBao chart
splits the image into `registry` / `repository` / `tag`). No action needed.

Jaeger is off by default; its overlay key is emitted **commented out** (with the
correct mirrored ref). Uncomment it and set `jaeger.enabled=true` to use it.

## 4. Licenses and compliance

The bundle ships `NOTICE` and `LICENSES/`, and `manifest.json` lists every image
with its license and upstream source. Points to review before redistribution:

- **OpenBao — MPL-2.0** (open source; the community fork of HashiCorp Vault). The
  license text must be carried with the redistributed image. Always bundled (OpenBao
  is deployed by default).
- **busybox — GPL-2.0-only** and the Alpine parts of the postgres image (busybox,
  musl): copyleft; the corresponding source is available upstream (see `NOTICE`).
- First-party images are Apache-2.0; their base images (`eclipse-temurin`, `node`,
  `python-slim`) contain GPL/LGPL OS components sourced from the upstream publishers.

Keep `releases/bundle-config.yaml` up to date: new images without a license entry are
flagged as `UNKNOWN` in the inventory and `NOTICE` so they are reviewed before
distribution.

## 5. Troubleshooting

- **OpenBao pod pulls `quay.io/...` / `ImagePullBackOff`** — regenerate the bundle with
  a current `bundle-release.py`; the overlay must contain an uncommented `openbao:`
  block. Confirm `values-airgap.yaml` repoints `openbao.server.image` at your registry.

- **CNPG operator or cert-manager pod `ErrImagePull`** — the overlay does not cover the
  prerequisite charts. Install them with the explicit image overrides shown in step 3.

- **Issuer Service crashes: `Could not store new API token: ... status 403` /
  `ServicePrincipal.getCredential() is null`** — the OpenBao self-init writes its token
  to the `<release>-openbao-credentials` Secret, which is **not** removed by
  `helm uninstall`. Reinstalling into a namespace that still holds a stale Secret makes
  the runtime use a token the fresh OpenBao rejects. Delete the namespace (or that
  Secret and the OpenBao PVC) before reinstalling.
