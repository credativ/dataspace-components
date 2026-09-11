# Local Testing (Makefile)

The root [`Makefile`](../Makefile) is the local entrypoint for building the whole
repository, building the deployable Docker images, and verifying that the Helm
charts actually reconcile with those images on a real cluster — without
needing a matching CI run.

## Design

- **`build` and `images` are fully containerized.** No host JDK, Node, or
  Python is required — every step runs via `docker run` against a
  bind-mounted subdirectory, using the exact same base images the repo's own
  Dockerfiles already use (`eclipse-temurin:17`, `node:24.10.0-trixie-slim`,
  `python:3.12-slim`). Docker is the only real host dependency for these two
  targets.
- **`charts-lint` runs inside the official chart-testing image**
  (`quay.io/helmpack/chart-testing:v3.14.0`, bundles a matching `helm` + `ct`
  + yamllint/yamale), so `ct` doesn't need to be installed on the host either.
- **`e2e` is the one layer that stays on host-installed `kind`/`kubectl`/`helm`
  on purpose.** Containerizing `kind` itself ("kind-in-docker") needs the
  host's Docker socket bind-mounted plus host networking to reach the
  cluster's API server from a sibling container — fragile for near-zero
  benefit, since these are static Go binaries with no host-version-drift
  problem (unlike the JDK/Node/Python toolchains). Docker is unavoidably a
  host dependency for `kind` anyway.

Named Docker volumes cache dependencies across runs (`dataspace-components-gradle-cache`
for Gradle, `dataspace-components-ct-cache` for the Helm repo cache and the
`helm-unittest` plugin), so only the *first* run of `build`/`images`/
`charts-lint` pays the full download cost.

**Scope boundary — read this before treating `make e2e` as a full test:**
it only reaches "Layer 2" health (see [`charts/README.md`](../charts/README.md#testing)) —
pods come up, `helm test` liveness probes pass. It does **not** exercise VC
issuance or the catalog → negotiation → transfer flow; see
[`make e2e-vc`](#make-e2e-vc) and [`make e2e-vc-transfer`](#make-e2e-vc-transfer)
below for those. Even `e2e-vc-transfer`'s transfer test stops short of the
*real* dataspace business flow: it uses a synthetic in-cluster asset, not one
backed by an actual external BaSyx installation (Keycloak, AAS
Environment/Registry/Discovery) per [`docs/quick-start.md`](quick-start.md) —
that combination stays out of scope to automate locally.

## Prerequisites

| Target | Needs on host |
|---|---|
| `build`, `images`, `charts-lint` | Docker only |
| `e2e`, `e2e-clean` | Docker + `kind` + `kubectl` + `helm` |
| `e2e-vc` | same as `e2e`, plus `openssl` (self-signed CA/cert generation) |
| `e2e-vc-transfer` | same as `e2e-vc` — no new host tool (`jq` runs inside a debug pod, not on the host) |

Every target fails fast with a clear error (`check-docker`/`check-tools`) if
a prerequisite is missing or the Docker daemon isn't reachable, rather than
running partway and failing confusingly later.

## Targets

### `make build`

Builds everything, mirroring what CI runs, just containerized:

| Step | Runs | Equivalent to |
|---|---|---|
| `gradle-build` | `./gradlew build` inside `eclipse-temurin:17`, `connector/` bind-mounted, Gradle cache in a named volume | `ci-connector.yml` |
| `npm-build` | `npm ci` inside `node:24.10.0-trixie-slim`, `edc-dashboard/` bind-mounted | `ci-edc-dashboard.yml` |
| `seeders-build` | per seeder (`issuer-seeder`, `participant-seeder`, `provider-seeder`): `pip install` + `python -m compileall -q .` inside `python:3.12-slim` | `ci-seeders.yml` |

**What it tests:** that the connector's Java modules compile and pass their
unit tests and Checkstyle, that `npm ci` resolves the dashboard's dependency
tree, and that each seeder's dependencies install and its source compiles
cleanly. It does **not** run the dashboard's own tests (it has none — see
[`CONTRIBUTING.md`](../CONTRIBUTING.md)) or start any service.

**Behavior:**
- Idempotent Gradle incremental build — a second run with nothing changed
  finishes in seconds (`UP-TO-DATE` everywhere).
- First run downloads the whole Gradle/npm/pip dependency universe into fresh
  containers; measured on this repo, a cold Gradle build (edc-connector,
  identity-hub, issuerservice, registrationservice, all extensions, ~40
  Gradle test suites) takes on the order of minutes, a warm-cache rebuild
  ~2 minutes.
- Build output (`connector/*/build/`, `edc-dashboard/node_modules/`) lands on the
  host via the bind mount, owned by the container's user. On this repo's
  Docker Desktop/Lima setups that has consistently come out owned by the
  host user; on native Linux hosts it can come out root-owned (the container
  runs as root by default) — `sudo chown -R $(whoami) connector` if that
  happens to bother a subsequent `git clean`/IDE reindex.
- The Python seeders' `pip install` is ephemeral (installed inside the
  throwaway container, not persisted) — it's a compile/resolve check only,
  matching CI's intent exactly, not a local dev environment setup.

### `make images`

Builds the 6 Docker images that are ever actually published or deployed by
this repo, tagged `<repo>:$(IMAGE_TAG)` (default `local`), single-arch (no
`buildx`/`--platform` — that's only needed for the real multi-arch `ghcr.io`
release pipeline):

| Image | Depends on | Dockerfile |
|---|---|---|
| `connector` | `build` (needs the jar) | `connector/Dockerfile` |
| `identity-hub` | `build` | `connector/identity-hub/src/main/docker/Dockerfile` |
| `issuerservice` | `build` | `connector/issuerservice/src/main/docker/Dockerfile` |
| `edc-dashboard` | — (self-contained) | `edc-dashboard/Dockerfile` |
| `issuer-dashboard` | — (self-contained) | `issuer-dashboard/Dockerfile` |
| `issuer-seeder` | — (self-contained) | `seeders/issuer-seeder/Dockerfile` |
| `participant-seeder` | — (self-contained) | `seeders/participant-seeder/Dockerfile` |

`dashboard` and the two seeders run their own `npm ci`/`pip install` *inside*
their Dockerfile, so `docker build` alone is already a clean, host-decoupled
build for them. The three Java images copy a prebuilt jar, so they trigger
`make build` first.

Deliberately excluded, on purpose, not by oversight: `registrationservice`
(has a Dockerfile but isn't in any publish workflow or deployed by any
chart — dead), `provider-seeder` (no Dockerfile, runs as a bare script), and
any `*/web/Dockerfile` (unused companion UIs).

**What it tests:** that each Dockerfile still builds cleanly against the
current source/jar, and implicitly (via the `build` dependency for the Java
images) that the jars it copies exist and are current. It does **not** start
or health-check any image — `docker run --rm <image>` will boot the JVM and
then fail on missing runtime configuration (Vault URL, issuer ID, etc.) that
only the Helm chart normally supplies; that's expected, not a bug, and is a
reasonable way to sanity-check an image manually.

**Behavior:** every layer is Docker's own build cache — unrelated source
changes elsewhere in the repo don't invalidate an image's layers; changing
one seeder's source only rebuilds that seeder's image.

### `make charts-lint`

Runs the Helm chart checks already documented in
[`charts/README.md`](../charts/README.md#testing) as "Layer 1a" and "Layer 1b",
now runnable with one command and no local `helm`/`ct` install:

| Step | Runs |
|---|---|
| `charts-repos` | adds/updates the `hashicorp` and `jaegertracing` Helm repos (chart dependencies) |
| `charts-deps` | `helm dependency update` for both `charts/connector` and `charts/dataspace-core` |
| `ct-lint` | `ct lint --config ct.yaml` (Layer 1a: schema validation, YAML lint) |
| `charts-required-values` | `bash charts/test-required-values.sh` (Layer 1a: asserts missing required values fail with a clear error, and that a fully-populated values file renders) |
| `charts-unittest` | `helm unittest charts/connector charts/dataspace-core` (Layer 1b: template-rendering assertions on ports, probes, selectors, conditionals, helper logic — installs the `helm-unittest` plugin into the cached container on first use) |

**What it tests:** pure template rendering — no cluster, no images, no
running pods. It catches broken YAML, missing required values, and template
logic regressions (this is exactly what caught a real bug while this target
was being built: `charts/connector/tests/edc_dashboard_toggle_test.yaml` asserts
the dashboard's Postgres wiring and CA-trust init containers, catching template
logic regressions the next time anyone touches the chart).

**Behavior:** the `helm` bundled in the chart-testing image is v3.16.4, not
the v4.x some hosts may have installed locally — flags that changed between
major versions (e.g. `helm plugin install --verify`) don't apply here. Both
repo-cache and plugin-install state persist in the `dataspace-components-ct-cache`
named volume, so only the first run pays the download cost.

### `make e2e`

The one target that does a **real deploy**, wired to the images `make images`
just built, verifying "Layer 2: In-Cluster Health Checks" from
[`charts/README.md`](../charts/README.md#testing) locally instead of only as
manual copy-paste commands against a pre-existing cluster:

1. `kind create cluster --name $(KIND_CLUSTER)` (default `dataspace-components`) — skipped if a cluster of that name already exists. Explicitly named, never the bare default `kind` cluster, so it can't clobber an unrelated kind cluster already on the machine.
2. `kind load docker-image` all 6 images into it (no registry pull needed — matches `pullPolicy: IfNotPresent`).
3. Installs CloudNativePG (cluster-scoped, once — both charts create `postgresql.cnpg.io/v1 Cluster` resources). No MongoDB operator is needed: the dashboard (`edcDashboard`) shares the connector's CNPG cluster via a declaratively-provisioned `Database`/`DatabaseRole`. Vault is **not** installed separately — it's a required chart dependency of both charts, deployed fresh by `helm install` itself.
4. `helm upgrade --install dataspace-core charts/dataspace-core` with the chart's own documented dev values file (`values/values.example.core.yaml`), a small `values/values.e2e.yaml` overlay with minimal seed definitions, and local image tags.
5. Installs the **official BaSyx Go** chart (`basyx/basyx` from `https://eclipse-basyx.github.io/charts/`) as a separate `basyx` release, using the lean `hack/basyx-values.e2e.yaml` overlay (only the unsecured Go AAS Environment — which bundles the AAS/Submodel/CD APIs — plus a single-instance CNPG database; Keycloak/web-UI/registries off), then seeds demo AAS content (`hack/basyx/demo/*.json`). This gives the dashboard's asset picker a real BaSyx server to browse. Prerequisites installed here: **cert-manager** (the Go chart always renders a cert-manager Issuer) and the shared cnpg operator; the Go AAS Environment image is pre-loaded into kind (`make basyx-image-load`).
6. `helm upgrade --install edc charts/connector` with `edcDashboard` (dashboard) and `participantSeeder` enabled, its own `values/values.e2e.yaml` overlay, and local image tags. The dashboard's Postgres database/role/credentials are provisioned automatically on the shared CNPG cluster — no database passwords to set; `edcDashboard.basyx.serverUrl` is pointed at the BaSyx Go AAS Environment (`http://basyx-aas-environment:8082/aas-environment` — the Go service serves its API under the `/aas-environment` context path).
7. `helm test dataspace-core` and `helm test edc` — the actual pass/fail signal, driven by the `templates/tests/*.yaml` liveness hooks already shipped in each chart.

### Auto-seeding coverage

`AUTO_SEED` (default `true`) additionally exercises the issuerSeeder/participantSeeder
[auto-seeding](auto-seeding.md) hook Jobs, using the minimal definitions in
`charts/dataspace-core/values/values.e2e.yaml` / `charts/connector/values/values.e2e.yaml`:
one participant (`did:web:participant-a.example.com`), a `membership`-type attestation, a
`MembershipCredential` definition, and a matching credential request. Set
`AUTO_SEED=false` to skip this (e.g. `make e2e AUTO_SEED=false`).

Both seeder Jobs are Helm `post-install,post-upgrade` hooks — `--wait` blocks on
them and a failing hook fails the whole `helm upgrade --install` command, so
"the install succeeded" already means "the seeder Job exited 0".

**Verified, and what this does/doesn't prove:** with `AUTO_SEED=true`, the
participant is actually registered as a holder on the issuer and as a
participant on the Identity Hub, the attestation and credential definition
are created on the issuer, and the credential request is accepted (all
confirmed by querying the REST APIs directly from an in-cluster debug pod).
**Not verified here:** that a `MembershipCredential` is actually issued — the
credential request only triggers the *asynchronous* DCP issuance protocol,
during which the Identity Hub and Issuer Service resolve each other's
`did:web` DIDs over real HTTPS. Neither exists in plain `make e2e` (no
Ingress, no TLS), so the request is accepted but the credential never
arrives; `GET .../credentials` for the participant stays `[]`. This is the
same scope boundary as the rest of `make e2e` (see the top of this doc) —
Layer 2 only, not the real business flow. **`make e2e-vc` below closes
exactly this gap** by standing up real Ingress/TLS/DNS and verifying the
credential actually appears.

Since the charts route the identity/admin APIs through a single public
Ingress hostname by default (no port, path-based routing), and `make e2e` has
no Ingress, the seeder Jobs are instead pointed directly at each Service's
own port via `--set`:
- `identityHub.ingress.hostname`/`identityHub.ingress.tls=false` — routes the
  participant seeder to the identity-hub Service directly (port 7081).
- `issuerSeeder.ingress.hostname`/`ingress.tls=false` — routes the issuer
  seeder's identity-API calls to the issuerservice Service (port 10015).
- `issuerSeeder.adminDomain` — the issuer's admin API (attestations/
  credentialdefinitions/holders) runs on a *separate* port (10013) from the
  identity API; this new value (see [`docs/auto-seeding.md`](auto-seeding.md))
  points the issuer seeder's admin-path calls at it directly. Only needed when
  bypassing Ingress like this — a real deployment leaves it unset.
- Both charts' Ingress resources are disabled (`ingress.enabled=false` /
  `issuerSeeder.ingress.enabled=false`) — otherwise Kubernetes rejects them,
  since a `host: name:port` value isn't a valid Ingress hostname.

This uncovered two real, pre-existing bugs in both seeder scripts (fixed
independently of `make e2e`): `PARTICIPANT_DOMAIN`/`ISSUER_DOMAIN` already
arrive from the chart with a scheme prefix (`https://...`), but both scripts
unconditionally re-prepended `https://`, producing a malformed
`https://https://...` URL whenever real seed definitions were used via Helm.

**What it tests:** that the chart and the freshly-built image actually agree
with each other and reconcile into healthy pods — wrong env var names, a
missing required Secret key, a broken liveness endpoint, or an image that
doesn't even start would all show up here. It does **not** test the real
dataspace business flow (see the scope boundary above) — only that
`isSystemHealthy: true` for each component's liveness probe.

**Behavior:**
- `kind load` refreshes a node's image cache but does **not** restart
  already-running pods — re-running `make e2e` against an *existing* cluster
  after a code change can silently keep testing the old image. Run
  `make e2e-clean e2e` for a guaranteed clean retest.
- Only `edc-connector`, `identity-hub`, and `issuerservice` currently ship a
  `templates/tests/*.yaml` liveness hook — dashboard/seeder pods are only
  checked via `helm --wait` Deployment/Job readiness, not an independent
  `helm test` probe.
- `HELM_TIMEOUT` (default `5m`, matching `charts/README.md`'s own example)
  covers every `--wait`/`helm test` call; a cold kind cluster doing CNPG
  bootstrap plus Vault's self-init loop for the first time can need more —
  override with `make e2e HELM_TIMEOUT=10m`.
- **Resource note, observed in practice:** a `kind` control-plane node is a
  full systemd + kubelet + containerd + etcd stack. On a memory-constrained
  Docker Desktop/Lima VM (this was hit at 6 GB total RAM with two other kind
  clusters already running), a third cluster can fail to boot in time with
  `could not find a log line that matches "...Multi-User System..."` — a
  resource-starvation symptom, not a bug in this target. Free RAM (e.g.
  `docker stop` other kind clusters' control-plane containers, not delete —
  they resume fine afterwards) or raise the VM's memory allocation if this
  happens.
- The dashboard adds no extra database pods: it uses the connector's existing
  shared CNPG cluster (one more logical database on the same instance), so there
  is nothing to size down for the single-node `kind` cluster.

### `make e2e-vc`

Opt-in, heavier sibling of `make e2e` that closes the one gap called out
above: it stands up just enough real Ingress/TLS/DNS infrastructure for the
Identity Hub and Issuer Service to resolve each other's `did:web` DIDs over
actual HTTPS, and verifies that a `MembershipCredential` is genuinely
*issued*, not just requested. Never folded into plain `make e2e` — it patches
the cluster-wide CoreDNS ConfigMap and installs a real `ingress-nginx`, both
meaningfully more invasive/fragile than anything else in this file. Assumes a
**fresh** `kind` cluster (see the "Behavior" note below).

1. `e2e-vc-certs` — generates one self-signed CA and one leaf certificate
   into a gitignored `.e2e-certs/` directory, and creates a matching
   `kubernetes.io/tls` Secret in the `dataspace-core`/`participant-a`
   namespaces. The certificate's SAN unconditionally covers all three
   hostnames used anywhere in this file (including `participant-b`'s,
   unused until `make e2e-vc-transfer` below) — one shared cert stays valid
   for both targets without regenerating it, and an unused extra SAN name is
   inert. The CA key never leaves `.e2e-certs/`; only the CA cert is later
   injected into the JVM truststores and the seeders' own trust config.
2. `ingress-nginx` — installs a ClusterIP-only `ingress-nginx` (no host
   networking needed; only in-cluster pods need to reach it).
3. `patch-coredns` — patches the `coredns` ConfigMap in `kube-system` with a
   `hosts` block resolving all three hostnames (again, participant-b's is
   unused here) to the ingress-nginx ClusterIP, then restarts CoreDNS. Must
   happen before any `dataspace-core`/`edc` pod starts (see "fresh cluster"
   note below).
4. `deploy-core`/`deploy-connector` with `INGRESS_MODE=public` — real
   Ingress + TLS + `customCaCertificates` (imported into each JVM's
   truststore by `keytool-generator.sh`) instead of `make e2e`'s direct
   Service+port routing.
5. `helm-test-core`/`helm-test-connector` — same Layer 2 liveness checks as
   `make e2e`.
6. `verify-vc-issuance` (skip with `VERIFY_ISSUANCE=false`) — polls the
   Identity Hub's `GET .../participants/{did}/credentials` from an in-cluster
   debug pod (default: every `VC_POLL_INTERVAL`s, up to `VC_POLL_TIMEOUT`s)
   until a `MembershipCredential` actually appears, using the participant
   seeder's own `PARTICIPANT_KEY` Secret. Exits non-zero with the last
   response body on timeout.

**Verified end-to-end**, including two real, pre-existing bugs this test
uncovered (both fixed — not just theoretical risks):

- **`--set-file` backslash-escaping bug (Makefile).** The chart's
  `customCaCertificates` map needs a flat key containing a literal dot
  (`e2e-ca.pem`), which Helm's own value parser supports via `\.`. But
  writing `customCaCertificates.e2e-ca\.pem` directly in a Makefile recipe
  line lets the **shell** consume that single backslash before Helm ever
  sees the argument — Helm then received an unescaped dot and built a
  *nested* map (`customCaCertificates.e2e-ca.pem` → `{e2e-ca: {pem: ...}}`)
  instead of a flat key. The rendered Secret ended up containing the literal
  string `map[pem:-----BEGIN CERTIFICATE-----...]` (Go's default map
  stringification) instead of the actual PEM text, so
  `keytool-generator.sh` (which only looks for `*.pem`/`*.crt` *files*)
  never imported it — the truststore silently kept only the JRE defaults.
  Symptom: `WebDidResolver` failed `did:web` resolution with `PKIX path
  building failed: unable to find valid certification path to requested
  target`, even though the CA-injection plumbing looked correct end-to-end
  in the chart templates. Fix: write `\\.` (not `\.`) in the Makefile so the
  shell reduces it to a literal `\.` that Helm's parser then sees and
  correctly escapes.
- **Missing `mappings` in the e2e credential definition.** The `membership`
  `AttestationSource` (`MembershipAttestationSourceFactory`/`MembershipAttestationSource.java`)
  returns `{"holderIdentifier": "<holder DID>"}`, but a credential definition
  with `mappings: []` gives the Issuer Service no field to project into
  `credentialSubject`, so issuance fails after its retry budget with
  `Missing credentialSubject in claims` (`IssuanceProcessManagerImpl`). This was
  never visible before the CA fix above, since DID resolution always failed
  first. `charts/dataspace-core/values/values.e2e.yaml` therefore maps
  `holderIdentifier` → `credentialSubject.holderIdentifier`, matching
  `seeders/issuer-seeder/definitions/credentials/membership-credential-def.json`.

**What it tests, and what it still doesn't:** a real, signed
`VC1_0_JWT` `MembershipCredential` appears for the seeded participant, issued
by the Issuer Service and readable back from the Identity Hub — the full DCP
issuance protocol, not just request acceptance. It does **not** test
revocation, re-issuance, or the real dataspace business flow (same scope
boundary as `make e2e`).

**Behavior:**
- **Requires a fresh cluster.** `patch-coredns` must complete before the
  first `dataspace-core`/`edc` pod starts — the JDK's DNS negative-cache
  means a pod that already failed to resolve a fake hostname can keep
  failing after CoreDNS is fixed, until it restarts. Run
  `make e2e-clean e2e-vc` rather than layering `e2e-vc` onto an
  already-running `make e2e` cluster.
- `deploy-core`/`deploy-connector`/`helm-test-core`/`helm-test-connector` are
  all `.PHONY` and reference each other as prerequisites — `e2e-vc` invokes
  all four as goals of **one** recursive `$(MAKE) INGRESS_MODE=public ...`
  call, never as separate `$(MAKE)` invocations. `.PHONY` "already built"
  tracking doesn't persist across separate `make` processes, so calling them
  separately would silently re-run `deploy-core` with whatever
  `INGRESS_MODE` that particular call happened to default to, undoing the
  public-mode install just made.
- `INGRESS_MODE` (default `bypass`) is what actually switches
  `deploy-core`/`deploy-connector` between `make e2e`'s direct-Service
  routing and `e2e-vc`'s real Ingress+TLS — plain `make e2e` never needs to
  know it exists.

### `make e2e-vc-transfer`

Opt-in, heavier sibling of `make e2e-vc` that closes its remaining gap: a
second participant (`participant-b`, its own release/namespace/hostname,
`edcDashboard`/dashboard disabled to save resources — not needed for
this test) and a real DSP **catalog → negotiation → transfer** between the
two connectors against a synthetic in-cluster `HttpData` asset, under three
ODRL policies. **Standalone, not layered on top of a prior `make e2e-vc`
run** — it has its own full prerequisite chain (`e2e-vc-certs-b`,
`ingress-nginx`, `patch-coredns`), which happens to re-run the exact same
`e2e-vc-certs`/`ingress-nginx`/`patch-coredns` steps described above (all
idempotent) rather than depending on the `e2e-vc` target itself. The only
addition is `e2e-vc-certs-b` (creates participant-b's namespace and applies
the already-3-hostname-covering TLS Secret there — no cert regeneration
needed, see above). Participant-b's deploy is bundled into the same single
recursive `$(MAKE)` call as core/participant-a, for the same
`.PHONY`-re-triggering reason described above.

1. Deploys `dataspace-core`, `participant-a`, and `participant-b`
   (`INGRESS_MODE=public`), runs `helm test` for all three, then verifies
   VC issuance for **both** participants (`verify-vc-issuance`, reused via
   its `VC_CHECK_*` override variables — see below).
2. `provision-assets` — creates a minimal static HTTP data source ("owned"
   by participant-a: an `nginx:alpine` pod serving one JSON file from a
   ConfigMap, plus a Service) and a shared curl+jq debug pod (`jq`: parses
   catalog/negotiation/transfer JSON; not preinstalled in `curlimages/curl`,
   the image `make e2e-vc` uses). Then provisions, via plain `curl` against
   participant-a's Management API (no Helm hook, no seeder script — chosen
   over wiring up the existing-but-unused `seeders/provider-seeder` for
   simplicity): one `Asset`, three `PolicyDefinition`s, and three matching
   `ContractDefinition`s —
   - `e2e-policy-open` / `e2e-cd-open`: bare `{"action":"use"}`, no
     constraint.
   - `e2e-policy-did-b` / `e2e-cd-did-b`: `HolderIdentifier eq` participant
     -b's real DID (see [`docs/edc-policies.md`](edc-policies.md)) as both
     access and contract policy.
   - `e2e-policy-did-wrong` / `e2e-cd-did-wrong`: access policy **open**
     (so the offer is still discoverable in the catalog) but contract
     policy gated on a DID participant-b does **not** hold — proves the
     negotiation is actively rejected, not just silently absent from the
     catalog.
3. `verify-asset-exchange` — from participant-b (consumer), fetches
   participant-a's catalog once, then for each of the three contract
   definitions: extracts the matching offer, submits a `ContractRequest`,
   polls until `FINALIZED`/`TERMINATED` and asserts the expected outcome;
   for the two `FINALIZED` scenarios, additionally drives a
   `HttpData-PULL` transfer to `STARTED`, fetches the EDR
   (`GET /v3/edrs/{id}/dataaddress`), and fetches the actual data through
   it, asserting the content matches.

**Verified end-to-end**, including three more undocumented-anywhere quirks
this test uncovered (all fixed in the Makefile, not just worked around):

- **Offer `@id` is not a plain string.** The catalog's `odrl:hasPolicy`
  offers have `@id` values shaped
  `base64(contractDefinitionId):base64(assetId):base64(uuid)` — matching a
  contract definition by prefix requires decoding the first segment
  (`split(":")[0] | @base64d` in `jq`), not a plain `startswith()`.
- **A catalog offer can't be resubmitted as-is.** `ContractRequestValidator`
  requires `assigner` (the provider's DID) and `target` (the asset id) on
  the policy object, and the offer's own `odrl:`-prefixed fields need a
  `"@context": "http://www.w3.org/ns/odrl.jsonld"` *on the policy object
  itself* — without it, JSON-LD expansion fails before EDC's own exception
  mapper ever runs, and the connector's Jetty returns a bare, completely
  unlogged HTML `400 Bad Request` (no exception, no log line at any level –
  confirmed by tailing the connector pod's logs live while reproducing it).
  Both are added back onto the extracted offer before submitting.
- **The Public Data API's token header has no `Bearer ` prefix,** unlike
  every other API in this stack (DSP, Management) — sending
  `Authorization: Bearer <token>` instead of `Authorization: <token>` to
  the EDR endpoint fails with `{"errors":["Failed to decode token"]}`.

**What it tests, and what it still doesn't:** a real, policy-gated DSP
negotiation and `HttpData-PULL` transfer between two independently-identified
connectors, including a genuine rejection path (not just catalog filtering).
It does **not** test provider-push transfers, re-negotiation/termination
flows, or (same boundary as everywhere else in this file) the real business
flow against actual BaSyx-backed assets.

**Behavior:**
- Same fresh-cluster requirement as `make e2e-vc` (run
  `make e2e-clean e2e-vc-transfer`), for the same CoreDNS negative-cache
  reason.
- `verify-vc-issuance`'s `VC_CHECK_NAMESPACE`/`VC_CHECK_DID`/`VC_CHECK_SVC`/
  `VC_CHECK_SECRET` variables (all default to participant-a's own values)
  exist specifically so this target can reuse it for participant-b without
  duplicating the polling logic — safe to call as a separate `$(MAKE)`
  invocation per participant, unlike `deploy-core`/`deploy-connector`,
  since it has no other `.PHONY` targets depending on it.
- `provision-assets`/`verify-asset-exchange` are idempotent re-run targets:
  re-provisioning tolerates `409 Conflict` (objects already exist) and both
  reuse an existing `e2e-asset-source`/`e2e-transfer-debug` pod instead of
  recreating it if one is already running.
- A **third full connector stack** (participant-b) on the same single-node
  `kind` cluster is a meaningfully heavier resource footprint than
  `make e2e-vc` — see the CPU "Resource note" above; disabling
  `edcDashboard` for participant-b (no dashboard) is a deliberate
  mitigation, not just a simplification.

### `make e2e-clean`

`kind delete cluster --name $(KIND_CLUSTER)` — always the explicit configured
name, never a bare `kind delete cluster` (which would hit kind's own default
cluster name and could delete an unrelated one).

### `make all` / `make test-all`

Runs `build images charts-lint e2e` in sequence. Equivalent to running every
target above once, in the order that satisfies their dependencies anyway.

## Overridable variables

Pass as `make TARGET VAR=value`:

| Variable | Default | Meaning |
|---|---|---|
| `IMAGE_TAG` | `local` | Tag used for all 6 locally-built images |
| `KIND_CLUSTER` | `dataspace-components` | Name of the kind cluster `make e2e`/`e2e-vc`/`e2e-vc-transfer` create/use |
| `CORE_NAMESPACE` | `dataspace-core` | Namespace `dataspace-core` is installed into |
| `EDC_NAMESPACE` | `participant-a` | Namespace the `connector` chart (participant-a) is installed into |
| `HELM_TIMEOUT` | `5m` | Timeout for every `--wait`/`helm test` call across all `e2e*` targets |
| `AUTO_SEED` | `true` | Enables the issuerSeeder/participantSeeder auto-seeding hook Jobs — applies to every `e2e*` target, including `e2e-vc-transfer`'s participant-b deploy |
| `INGRESS_MODE` | `bypass` | `bypass` = `make e2e`'s direct-Service routing; `public` = `make e2e-vc`/`e2e-vc-transfer`'s real Ingress+TLS. Only meaningful when passed explicitly to `deploy-core`/`deploy-connector`/`deploy-connector-b` |
| `VERIFY_ISSUANCE` | `true` | Skips the credential-polling step(s) when set to `false` — in `make e2e-vc-transfer` this skips both participants' checks |
| `VC_POLL_TIMEOUT` | `180` | Seconds `make e2e-vc`'s `verify-vc-issuance` polls before failing |
| `VC_POLL_INTERVAL` | `5` | Seconds between polls in `verify-vc-issuance` |
| `EDC_NAMESPACE_B` | `participant-b` | `e2e-vc-transfer` only, participant-b's namespace |
| `EDC_RELEASE` / `EDC_RELEASE_B` | `edc` / `edc-b` | `e2e-vc-transfer` only, the two `charts/connector` Helm release names |
| `ASSET_TRANSFER_TIMEOUT` | `90` | Seconds `verify-asset-exchange` polls a negotiation/transfer before failing |
| `ASSET_TRANSFER_INTERVAL` | `3` | Seconds between polls in `verify-asset-exchange` |

`make help` prints this same reference plus the scope-boundary reminder.
