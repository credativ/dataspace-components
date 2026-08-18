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
pods come up, `helm test` liveness probes pass. It does **not** exercise the
real dataspace business flow (catalog → negotiation → transfer), because that
additionally needs a real external BaSyx installation (Keycloak, AAS
Environment/Registry/Discovery) per [`docs/quick-start.md`](quick-start.md) —
out of scope to automate locally.

## Prerequisites

| Target | Needs on host |
|---|---|
| `build`, `images`, `charts-lint` | Docker only |
| `e2e`, `e2e-clean` | Docker + `kind` + `kubectl` + `helm` |

Every target fails fast with a clear error (`check-docker`/`check-tools`) if
a prerequisite is missing or the Docker daemon isn't reachable, rather than
running partway and failing confusingly later.

## Targets

### `make build`

Builds everything, mirroring what CI runs, just containerized:

| Step | Runs | Equivalent to |
|---|---|---|
| `gradle-build` | `./gradlew build` inside `eclipse-temurin:17`, `connector/` bind-mounted, Gradle cache in a named volume | `ci-connector.yml` |
| `npm-build` | `npm ci` inside `node:24.10.0-trixie-slim`, `dashboard/` bind-mounted | `ci-dashboard.yml` |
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
- Build output (`connector/*/build/`, `dashboard/node_modules/`) lands on the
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
| `dashboard` | — (self-contained) | `dashboard/Dockerfile` |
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
was being built: `charts/connector/tests/edc_system_toggle_test.yaml` didn't
set `edcSystem.mongodb.password`, which a prior hardening pass had made a
hard-required value — the test would have failed the next time anyone ran
it).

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
3. Installs CloudNativePG (cluster-scoped, once — both charts create `postgresql.cnpg.io/v1 Cluster` resources) and the MongoDB Community Operator (into `$(EDC_NAMESPACE)`, default `participant-a` — needed because `edcSystem.enabled=true` creates a `MongoDBCommunity` CR there; CRD install is skipped if the CRDs already exist, so re-runs are safe). Vault is **not** installed separately — it's a required chart dependency of both charts, deployed fresh by `helm install` itself.
4. `helm upgrade --install dataspace-core charts/dataspace-core` with the chart's own documented dev values file (`values/values.example.core.yaml`), a small `values/values.e2e.yaml` overlay with minimal seed definitions, and local image tags.
5. `helm upgrade --install edc charts/connector` with `edcSystem` (dashboard) and `participantSeeder` enabled, its own `values/values.e2e.yaml` overlay, local image tags, and `edcSystem.mongodb.password` set explicitly (it's a hard-required value with no default — the install fails immediately and clearly without it).
6. `helm test dataspace-core` and `helm test edc` — the actual pass/fail signal, driven by the `templates/tests/*.yaml` liveness hooks already shipped in each chart.

### Auto-seeding coverage

`AUTO_SEED` (default `true`) additionally exercises the issuerSeeder/participantSeeder
[auto-seeding](auto-seeding.md) hook Jobs, using the minimal definitions in
`charts/dataspace-core/values/values.e2e.yaml` / `charts/connector/values/values.e2e.yaml`:
one participant (`did:web:participant-a.e2e.local`), a `demo`-type attestation, a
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
**Not verified:** that a `MembershipCredential` is actually issued — the
credential request only triggers the *asynchronous* DCP issuance protocol,
during which the Identity Hub and Issuer Service resolve each other's
`did:web` DIDs over real HTTPS. Neither exists here (no Ingress, no TLS), so
the request is accepted but the credential never arrives; `GET .../credentials`
for the participant stays `[]`. This is the same scope boundary as the rest of
`make e2e` (see the top of this doc) — Layer 2 only, not the real business flow.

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
| `KIND_CLUSTER` | `dataspace-components` | Name of the kind cluster `make e2e` creates/uses |
| `CORE_NAMESPACE` | `dataspace-core` | Namespace `dataspace-core` is installed into |
| `EDC_NAMESPACE` | `participant-a` | Namespace the `connector` chart is installed into |
| `HELM_TIMEOUT` | `5m` | Timeout for every `--wait`/`helm test` call in `make e2e` |
| `AUTO_SEED` | `true` | Enables the issuerSeeder/participantSeeder auto-seeding hook Jobs in `make e2e` |

`make help` prints this same reference plus the scope-boundary reminder.
