# Air-gapped release bundle

A **release bundle** is one `tar.gz` that installs the dataspace components into an
environment with **no internet access**. It ships **our own artifacts only** — both
Helm charts and the **first-party** container images (multi-arch: `amd64` + `arm64`) —
plus everything needed to point the charts at a private registry.

Upstream/third-party images (OpenBao, CloudNativePG, cert-manager, busybox, postgres,
curl, jaeger) are **not** redistributed in the bundle. They are listed in
`external-images.txt` and mirrored into your registry with `mirror-external.sh`, so you
pull them from their sources (or your own mirror) rather than receiving copies from us.

Nothing is rebuilt: the first-party images are pulled by digest exactly as promoted for
the release, so they are bit-identical to what was tested — the same philosophy as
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

Upstream images (OpenBao, busybox, the postgres client, the `helm test` curl image,
the operator-managed PostgreSQL image via `database.imageName`, and the optional jaeger
image) are not first-party, so they are set explicitly. The generated
`values-airgap.yaml` overlay fills in every one of these for you.

The overlay uses **two** placeholders, so first-party and upstream images may live in
the same registry (the default) or in separate ones:

- `__REGISTRY__` → `global.imageRegistry` (first-party images)
- `__THIRDPARTY_REGISTRY__` → the upstream image keys

`load-images.sh --registry <A> [--third-party-registry <B>]` substitutes both; if you
omit `--third-party-registry` it defaults to `<A>` (everything in one registry).

## 1. Create the bundle

Run the generator against an existing release manifest (`releases/<version>.yaml`).
It bundles only first-party images; upstream images are listed for mirroring, not
copied in. Review the generated `NOTICE`/`LICENSES` before distributing (see section 4).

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
| `images/` | the **first-party** images as OCI layouts, multi-arch (`amd64` + `arm64`) |
| `load-images.sh` | pushes the first-party images + renders `values-airgap.yaml` |
| `external-images.txt` | upstream images NOT shipped, with mirror target + values key |
| `mirror-external.sh` | copies those upstream images into your registry (`crane`) |
| `values-airgap.yaml.tmpl` | overlay template (registries filled in on load) |
| `manifest.json` | full image inventory: ref, digest, arches, license, source |
| `LICENSES/`, `NOTICE` | license / compliance information |

## 2. Load the images into your registry

Transfer the `tar.gz` into the air-gapped environment, then load two sets of images:
the first-party images shipped in the bundle, and the upstream images you mirror.

```bash
tar xzf dataspace-bundle-0.1.0-preview-2.tar.gz
cd dataspace-bundle-0.1.0-preview-2
crane auth login registry.example.com -u <user>

# a) Mirror the upstream images (OpenBao, CNPG, cert-manager, busybox, postgres, curl)
#    into your registry. Run where the upstream registries are reachable, or point
#    --registry at a mirror you populate another way. See external-images.txt.
./mirror-external.sh --registry registry.example.com/upstream

# b) Push the bundled first-party images and render values-airgap.yaml. Use the same
#    upstream location as (a); omit --third-party-registry to put everything in one.
./load-images.sh --registry registry.example.com/dataspace \
  --third-party-registry registry.example.com/upstream
```

`load-images.sh` pushes the first-party OCI layouts to `<registry>/dataspace-components/<name>`
and writes `values-airgap.yaml`, substituting `__REGISTRY__` and
`__THIRDPARTY_REGISTRY__` — so the overlay and the pushed/mirrored images always agree.
`mirror-external.sh` copies each upstream image to `<third-party-registry>/<upstream-path>`.

> Both scripts accept `--insecure` for a plain-HTTP registry (e.g. a local test registry
> on `localhost:5000`); otherwise `crane` uses HTTPS.

## 3. Install (offline) — runbook

This runbook installs the issuer plus one participant with in-cluster seeding (no
ingress). Steps 3.1–3.4 are verified end-to-end on a kind cluster + private registry;
the caveats at the end call out what is **not** yet covered (participant-side credential
request, full cross-participant credential exchange, cert-manager).

> Use **fresh namespaces**. The OpenBao self-init Secret survives `helm uninstall`, so a
> reinstall into a dirty namespace fails with a `403` (see Troubleshooting). Also size
> the cluster generously — the full set (CNPG operator + Postgres + OpenBao + the EDC
> runtimes) needs several GB of RAM.

### 3.1 Prerequisite operators (repoint their images)

The overlay only covers the **product-chart** images. The prerequisite charts (CNPG
operator, cert-manager) are not covered, so set their images to the upstream registry
explicitly (tags are in `manifest.json` / `external-images.txt`):

```bash
helm install cnpg prereqs/cloudnative-pg-*.tgz -n cnpg-system --create-namespace \
  --set image.repository=registry.example.com/upstream/cloudnative-pg/cloudnative-pg \
  --set image.tag=1.30.1
# cert-manager (only if you need it) — repeat --set for its controller/webhook/
# cainjector/startupapicheck images. (Not covered by the verified runbook.)
```

### 3.2 Issuer (dataspace-core)

Create `issuer-values.yaml` — no ingress; the seeder reaches the issuer over the
in-cluster Service (HTTP), so seeding needs no ingress/TLS/DNS:

```yaml
ingress: { enabled: false, tls: false }
issuerservice:
  # Standard superuser the issuerservice seeds. Must match, or seeding gets a 401
  # "ParticipantContext 'user' does not exist" — this is super-user / super-secret-key.
  superuserKey: "c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo="
issuerSeeder:
  enabled: true
  autoSeed: { enabled: true }
  ingress: { enabled: false }
  issuerHostname: "dataspace-core.issuer.svc.cluster.local:10015"     # in-cluster identity API
  adminDomain: "http://dataspace-core.issuer.svc.cluster.local:10013" # in-cluster admin API
  definitions:
    participants:
      - { did: "did:web:participant-a.example.com", holderId: "did:web:participant-a.example.com", name: "participant-a" }
    attestations:
      - { id: membership-attestation, attestationType: membership, configuration: {} }
    credentials:
      - id: membership-credential-def
        credentialType: MembershipCredential
        attestations: [membership-attestation]
        jsonSchema: "{}"
        jsonSchemaUrl: ""
        mappings: [ { input: holderIdentifier, output: credentialSubject.holderIdentifier, required: true } ]
        rules: []
        format: VC1_0_JWT
        validity: 31536000
```

```bash
helm install dataspace-core charts/dataspace-core-*.tgz -n issuer --create-namespace \
  -f values-airgap.yaml -f issuer-values.yaml --wait --timeout 300s
```

### 3.3 Participant (edc-connector) — one per participant

```bash
helm install edc charts/edc-connector-*.tgz -n participant-a --create-namespace \
  -f values-airgap.yaml \
  --set ingress.enabled=false \
  --set edc.trustedIssuers=did:web:connector.example.com:issuer \
  --wait --timeout 300s
```

> `edc.trustedIssuers` must equal the issuer's actual DID. Without an ingress hostname
> the issuer DID defaults to `did:web:connector.example.com:issuer`; for a real
> deployment set `ingress.hostname` on the issuer and use the matching DID here.

### 3.4 Verify

```bash
kubectl get pods -n issuer -n participant-a
# Every image must resolve to your registry (no ghcr.io / quay.io / docker.io):
kubectl get pods -A -o jsonpath='{range .items[*]}{range .spec.containers[*]}{.image}{"\n"}{end}{end}' | sort -u
```

A successful run leaves all pods `Ready` (pulling only from your registry) and the
issuer seeder Job completed (it registers the participant + the MembershipCredential
definition via the in-cluster admin API).

> The **full credential flow** (participant requests a credential, the issuer resolves
> the participant's `did:web` and issues it) additionally needs **ingress + DNS** so the
> `did:web` documents resolve. ingress-nginx is not part of the bundle; section 6 shows a
> complete, working setup (ingress-nginx + a CoreDNS host mapping + `did:web` over HTTP)
> used to verify the end-to-end flow locally.

`values-airgap.yaml` sets `global.imageRegistry`, `waitForDb.image` /
`waitForDb.postgresClientImage`, `tests.curlImage`, `database.imageName`, and
`openbao.server.image`.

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

- **participant-seeder: `SSL: CERTIFICATE_VERIFY_FAILED` / self-signed certificate** —
  the seeder is reaching the Identity Hub over HTTPS and hits ingress-nginx's default
  cert. For an HTTP setup set `identityHub.ingress.tls=false` (and
  `identityHub.didWebUseHttps=false`).

- **seeder: `SSL: CERTIFICATE_VERIFY_FAILED` / `Missing Authority Key Identifier`** —
  the seeders apply strict RFC 5280 checks, and the certificate chain of your own CA
  lacks a required extension. Reissue the certificates or set
  `issuerSeeder.x509Strict=false` / `participantSeeder.x509Strict=false`; see
  [Certificate verification fails](auto-seeding.md#certificate-verification-fails).

## 6. Reproduce the end-to-end test locally (kind)

This runs the whole flow on a local [`kind`](https://kind.sigs.k8s.io/) cluster: the
**first-party images come from a local private registry** (built from the bundle), while
**all third-party images are pulled from the internet**. It exercises the full credential
flow (the issuer issues a `MembershipCredential` to a participant over `did:web`).

Requirements on the host: `docker`, `kind`, `kubectl`, `helm`, `crane`, plus internet
access. `bundle-release.py` also needs `uv` (or ruamel.yaml).

### 6.1 kind cluster + local registry

```bash
# local registry on localhost:5001, reachable from the kind node via a containerd mirror
docker run -d --restart=always -p 127.0.0.1:5001:5000 --name kind-registry registry:2
cat <<'EOF' | kind create cluster --name airgap-test --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
containerdConfigPatches:
- |-
  [plugins."io.containerd.grpc.v1.cri".registry.mirrors."localhost:5001"]
    endpoint = ["http://kind-registry:5000"]
EOF
docker network connect kind kind-registry
kubectl config use-context kind-airgap-test
```

### 6.2 Build the bundle and load the first-party images

```bash
releases/bundle-release.py 0.1.0-preview-2 --include-optional
cd dist/dataspace-bundle-0.1.0-preview-2
./load-images.sh --registry localhost:5001/ds --insecure   # pushes only first-party
```

(We do **not** run `mirror-external.sh` here — third-party images come from the internet.)

### 6.3 Prerequisites from the internet + DNS

```bash
helm repo add cnpg https://cloudnative-pg.github.io/charts && helm repo update cnpg
helm upgrade --install cnpg cnpg/cloudnative-pg -n cnpg-system --create-namespace --wait

helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx && helm repo update ingress-nginx
helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx -n ingress-nginx --create-namespace \
  --set controller.service.type=ClusterIP --set controller.ingressClassResource.name=nginx \
  --set controller.ingressClassResource.default=true --set controller.admissionWebhooks.enabled=false --wait

# Point the did:web hostnames at the ingress ClusterIP via a CoreDNS hosts block:
IP=$(kubectl -n ingress-nginx get svc ingress-nginx-controller -o jsonpath='{.spec.clusterIP}')
cur=$(kubectl -n kube-system get configmap coredns -o jsonpath='{.data.Corefile}')
printf '%s\n' "$cur" | awk -v ip="$IP" '
  /^[[:space:]]*ready[[:space:]]*$/ { print;
    print "    hosts {"; print "        " ip " dataspace-core.example.com participant-a.example.com";
    print "        fallthrough"; print "    }"; next } { print }' > /tmp/Corefile
kubectl -n kube-system create configmap coredns --from-file=Corefile=/tmp/Corefile --dry-run=client -o yaml | kubectl apply -f -
kubectl -n kube-system rollout restart deployment coredns
```

### 6.4 Install issuer + participant

First-party images resolve to `localhost:5001/ds/...`; third-party keys are left at their
chart defaults (internet). `did:web` runs over HTTP via the ingress.

```bash
cat > /tmp/issuer-values.yaml <<'EOF'
global: { imageRegistry: localhost:5001/ds/dataspace-components }
ingress: { enabled: true, tls: false, className: nginx, hostname: dataspace-core.example.com }
issuerservice:
  superuserKey: "c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo="
  didWebUseHttps: false
issuerSeeder:
  enabled: true
  autoSeed: { enabled: true }
  definitions:
    participants:
      - { did: "did:web:participant-a.example.com", holderId: "did:web:participant-a.example.com", name: "participant-a" }
    attestations:
      - { id: membership-attestation, attestationType: membership, configuration: {} }
    credentials:
      - id: membership-credential-def
        credentialType: MembershipCredential
        attestations: [membership-attestation]
        jsonSchema: "{}"
        jsonSchemaUrl: ""
        mappings: [ { input: holderIdentifier, output: credentialSubject.holderIdentifier, required: true } ]
        rules: []
        format: VC1_0_JWT
        validity: 31536000
EOF

cat > /tmp/participant-values.yaml <<'EOF'
global: { imageRegistry: localhost:5001/ds/dataspace-components }
ingress: { enabled: true, tls: false, className: nginx, hostname: participant-a.example.com }
identityHub:
  didWebUseHttps: false
  ingress: { hostname: participant-a.example.com, tls: false }
edc: { trustedIssuers: "did:web:dataspace-core.example.com:issuer" }
participantSeeder:
  enabled: true
  autoSeed: { enabled: true }
  issuerDID: "did:web:dataspace-core.example.com:issuer"
  definitions:
    requests:
      - holderPid: membership-request
        issuerDid: "${ISSUER_DID}"
        credentials: [ { format: VC1_0_JWT, type: MembershipCredential, id: membership-credential-def } ]
EOF

helm install dataspace-core charts/dataspace-core-*.tgz -n issuer --create-namespace \
  -f /tmp/issuer-values.yaml --wait --timeout 300s
helm install edc charts/edc-connector-*.tgz -n participant-a --create-namespace \
  -f /tmp/participant-values.yaml --wait --timeout 300s
```

### 6.5 Verify

```bash
kubectl get pods -A | grep -E 'issuer|participant-a|cnpg|ingress-nginx'

# First-party from localhost:5001/ds, everything else (incl. the CNPG operator) upstream:
kubectl get pods -A -o jsonpath='{range .items[*]}{range .spec.containers[*]}{.image}{"\n"}{end}{end}' | sort -u

# The issued MembershipCredential in participant-a's Identity Hub (state 500 = ISSUED):
B64=$(printf 'did:web:participant-a.example.com' | base64)
kubectl run credq --rm -it --restart=Never --image=curlimages/curl:8.7.1 -n participant-a --command -- curl -s -H "x-api-key: c3VwZXItdXNlcg==.c3VwZXItc2VjcmV0LWtleQo=" "http://edc-edc-connector-identity-hub:7081/api/identity/v1alpha/participants/$B64/credentials"
```

### 6.6 Clean up

```bash
kind delete cluster --name airgap-test
docker rm -f kind-registry
```
