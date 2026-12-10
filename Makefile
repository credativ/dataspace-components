# SPDX-License-Identifier: Apache-2.0

SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

# Local build / image / chart / e2e test entrypoint.
#
# Design goals (see /docs discussion in the PR that introduced this file):
#   - `build` and `images` run fully containerized: no host JDK/Node/Python
#     is required, only Docker. Every docker-run below uses the exact same
#     base image the repo's own Dockerfiles already use.
#   - `charts-lint` runs inside the official chart-testing image, so `ct`
#     doesn't need to be installed on the host either.
#   - `e2e` is the one layer that stays on host-installed kind/kubectl/helm
#     on purpose — containerizing kind itself ("kind-in-docker") needs the
#     host's Docker socket bind-mounted plus host networking to reach the
#     cluster API server from a sibling container, which is fragile for near
#     -zero benefit versus just using the static kind/kubectl/helm binaries
#     directly. Docker is unavoidably a host dependency for kind anyway.
#
# IMPORTANT: `make e2e` only verifies "Layer 2" in-cluster health (pods come
# up, `helm test` liveness probes pass) -- no VC issuance, no catalog/
# negotiation/transfer (see `make e2e-vc` / `make e2e-vc-transfer` for
# those). Even e2e-vc-transfer's transfer test stays short of the real
# dataspace business flow: it uses a synthetic in-cluster asset, not one
# backed by a real external BaSyx installation (Keycloak, AAS Environment/
# Registry/Discovery) per docs/quick-start.md -- that combination is out of
# scope to automate here.

IMAGE_TAG      ?= local
IMG_PREFIX     := ghcr.io/credativ/dataspace-components
# Official BaSyx Go Helm chart (test/demo AAS server for the dashboard's asset
# picker). Installed as a separate release from the published repo; BASYX_IMAGE
# is the Go AAS Environment image the overlay uses, pre-loaded into kind.
BASYX_REPO_URL     ?= https://eclipse-basyx.github.io/charts/
BASYX_CHART        ?= basyx/basyx
BASYX_CHART_VERSION ?= 3.11.1
BASYX_IMAGE        ?= eclipsebasyx/aasenvironment-go:1.0.9
# cert-manager: the BaSyx Go chart always renders an internal cert-manager Issuer.
CERT_MANAGER_VERSION ?= v1.16.2
# The Go AAS Environment crash-loops until the configurationService Job has
# bootstrapped the DB schema, so give it more headroom than HELM_TIMEOUT.
BASYX_TIMEOUT  ?= 12m
KIND_CLUSTER   ?= dataspace-components
CORE_NAMESPACE ?= dataspace-core
EDC_NAMESPACE  ?= participant-a
HELM_TIMEOUT   ?= 5m
# Auto-seeding (issuerSeeder/participantSeeder) is on by default in `make e2e`;
# set AUTO_SEED=false to disable it (e.g. `make e2e AUTO_SEED=false`).
AUTO_SEED      ?= true

# Helm release name of the `charts/connector` install for the primary e2e
# participant ("participant-a"). Parameterized (not just hardcoded "edc")
# so verify-vc-issuance/deploy-connector-b etc. can derive the same
# chart-fullname-based Service/Secret names for a second participant.
EDC_RELEASE      ?= edc

# In-cluster Service DNS + port for the seeder Jobs to reach the identity/admin
# APIs directly, bypassing Ingress (none is deployed by this Makefile). Ports
# come from each chart's Service definition (identity-hub: identity=7081;
# management=19193; issuerservice: identity=10015, issueradmin=10013).
IDENTITY_HUB_SVC := $(EDC_RELEASE)-edc-connector-identity-hub.$(EDC_NAMESPACE).svc.cluster.local:7081
EDC_MGMT_SVC     := $(EDC_RELEASE)-edc-connector.$(EDC_NAMESPACE).svc.cluster.local:19193
ISSUER_SVC       := dataspace-core.$(CORE_NAMESPACE).svc.cluster.local:10015
ISSUER_ADMIN_SVC := dataspace-core.$(CORE_NAMESPACE).svc.cluster.local:10013
CORE_HOSTNAME        := dataspace-core.example.com
EDC_HOSTNAME         := participant-a.example.com
E2E_PARTICIPANT_DID := did:web:$(EDC_HOSTNAME)
E2E_ISSUER_DID       := did:web:$(CORE_HOSTNAME):issuer

# `make e2e-vc-transfer` only: a second participant ("participant-b") so an
# asset can actually be exchanged between two independently-identified
# connectors (see docs/local-testing.md). Namespace/release/hostname mirror
# participant-a's own naming, suffixed "-b" / "b.".
EDC_NAMESPACE_B  ?= participant-b
EDC_RELEASE_B    ?= edc-b
EDC_HOSTNAME_B         := participant-b.example.com
E2E_PARTICIPANT_DID_B := did:web:$(EDC_HOSTNAME_B)
IDENTITY_HUB_SVC_B := $(EDC_RELEASE_B)-edc-connector-identity-hub.$(EDC_NAMESPACE_B).svc.cluster.local:7081
EDC_MGMT_SVC_B     := $(EDC_RELEASE_B)-edc-connector.$(EDC_NAMESPACE_B).svc.cluster.local:19193
ASSET_SOURCE_SVC   := e2e-asset-source.$(EDC_NAMESPACE).svc.cluster.local

# `make e2e-vc` only: real Ingress+TLS+DNS so EDC's did:web resolution
# actually works between the Issuer Service and Identity Hub, so a
# Verifiable Credential can actually be issued (not just requested). See
# docs/local-testing.md. INGRESS_MODE is switched to "public" only inside
# e2e-vc's own recipe (via recursive `$(MAKE) ... INGRESS_MODE=public`) -
# plain `make e2e` never needs to know this exists.
INGRESS_MODE     ?= bypass
CERT_DIR         := .e2e-certs
TLS_SECRET_NAME  := e2e-vc-tls
VC_POLL_TIMEOUT  ?= 180
VC_POLL_INTERVAL ?= 5
VERIFY_ISSUANCE  ?= true

ifeq ($(INGRESS_MODE),public)
# NOTE: the "\\." (not "\.") before "pem" is required so the shell passes a
# literal backslash-dot through to helm's --set-file parser. helm's strvals
# parser treats an unescaped "." as a nested-map separator; with only a
# single backslash, the shell consumes it before helm ever sees it, so helm
# silently builds customCaCertificates.e2e-ca.pem as a NESTED map instead of
# a flat key "e2e-ca.pem" - the cert content then lands in the rendered
# Secret as the string "map[pem:<content>]", which keytool-generator.sh
# can't parse, so the CA never gets imported into the JVM truststore. This
# broke did:web resolution with a PKIX path building error even though the
# customCaCertificates plumbing itself is otherwise correct end-to-end.
# The issuer dashboard shares the same public hostname as the issuer service,
# so its Ingress must use the same shared TLS cert. Without this, its Ingress
# falls back to the default "<host>-tls" secret (which is never created) and
# ingress-nginx serves its self-signed fake certificate for the shared host -
# breaking the issuer seeder's TLS verification against that hostname.
CORE_INGRESS_SET := --set ingress.tls=true --set ingress.className=nginx --set ingress.tlsCertificate=$(TLS_SECRET_NAME) --set issuerDashboard.ingress.tls=true --set issuerDashboard.ingress.tlsCertificate=$(TLS_SECRET_NAME) --set-file issuerservice.customCaCertificates.e2e-ca\\.pem=$(CERT_DIR)/ca.pem --set-file issuerSeeder.trustedCaCertPem=$(CERT_DIR)/ca.pem
# global.customCaCertificates (not identityHub.customCaCertificates) so the
# EDC connector pod itself also trusts the CA, not just its Identity Hub -
# each per-component *.customCaCertificates falls back to this global map
# when left unset (see charts/connector/values.yaml's own doc comment on
# `global.customCaCertificates`). Needed for `make e2e-vc-transfer`: unlike
# plain e2e-vc (only Identity Hub <-> Issuer Service talk did:web/HTTPS), a
# real DSP negotiation has the CONNECTOR itself dial the counterparty's
# protocol endpoint and its Identity Hub directly. ingress.hostname is set
# explicitly too - it otherwise defaults to the unrelated "connector.example
# .com" (never a problem for e2e-vc, which never exercises the connector's
# own /protocol or /management Ingress paths).
EDC_INGRESS_SET  := --set ingress.enabled=true --set ingress.tls=true --set ingress.className=nginx --set ingress.tlsCertificate=$(TLS_SECRET_NAME) --set ingress.hostname=$(EDC_HOSTNAME) --set identityHub.ingress.hostname=$(EDC_HOSTNAME) --set identityHub.ingress.tls=true --set-file global.customCaCertificates.e2e-ca\\.pem=$(CERT_DIR)/ca.pem --set-file participantSeeder.trustedCaCertPem=$(CERT_DIR)/ca.pem --set edc.trustedIssuers=$(E2E_ISSUER_DID)
EDC_INGRESS_SET_B := --set ingress.enabled=true --set ingress.tls=true --set ingress.className=nginx --set ingress.tlsCertificate=$(TLS_SECRET_NAME) --set ingress.hostname=$(EDC_HOSTNAME_B) --set identityHub.ingress.hostname=$(EDC_HOSTNAME_B) --set identityHub.ingress.tls=true --set-file global.customCaCertificates.e2e-ca\\.pem=$(CERT_DIR)/ca.pem --set-file participantSeeder.trustedCaCertPem=$(CERT_DIR)/ca.pem --set edc.trustedIssuers=$(E2E_ISSUER_DID)
else
CORE_INGRESS_SET := --set ingress.tls=false --set issuerSeeder.issuerHostname=$(ISSUER_SVC) --set issuerSeeder.adminDomain=http://$(ISSUER_ADMIN_SVC)
EDC_INGRESS_SET  := --set identityHub.ingress.hostname=$(IDENTITY_HUB_SVC) --set identityHub.ingress.tls=false --set ingress.enabled=false
EDC_INGRESS_SET_B := --set identityHub.ingress.hostname=$(IDENTITY_HUB_SVC_B) --set identityHub.ingress.tls=false --set ingress.enabled=false
endif

GRADLE_IMAGE := eclipse-temurin:17
NODE_IMAGE   := node:24.10.0-trixie-slim
PYTHON_IMAGE := python:3.13-slim
CT_IMAGE     := quay.io/helmpack/chart-testing:v3.14.0

GRADLE_CACHE_VOLUME := dataspace-components-gradle-cache
CT_CACHE_VOLUME      := dataspace-components-ct-cache

SEEDERS := issuer-seeder participant-seeder provider-seeder

DOCKER_RUN := docker run --rm

.PHONY: help
help:
	@echo "Targets:"
	@echo "  build          Build connector (Gradle), dashboard (npm), seeders (pip) - fully containerized"
	@echo "  images         Build the 7 deployable Docker images locally, tag :$(IMAGE_TAG)"
	@echo "  charts-lint    Lint + unittest the Helm charts (ct, helm-unittest, required-values)"
	@echo "  e2e            Spin up a local kind cluster, deploy dataspace-core + connector charts with"
	@echo "                 the freshly-built local images, deploy BaSyx + seed demo AAS content,"
	@echo "                 run 'helm test' (Layer 2 health checks only)"
	@echo "  e2e-vc         Build/load images and deploy core + connector with Ingress+TLS+DNS,"
	@echo "                 verify credential issuance (fresh cluster required; no BaSyx deployment)"
	@echo "  e2e-vc-transfer  Like e2e-vc, plus a second participant (participant-b) and a real"
	@echo "                 catalog->negotiation->transfer test under open/DID-gated policies"
	@echo "  e2e-clean      Tear down the local kind cluster"
	@echo "  all/test-all   build images charts-lint e2e"
	@echo ""
	@echo "Individual builds (Docker required; fully containerized):"
	@echo "  gradle-build              Build Java modules and run Gradle checks"
	@echo "  npm-build                 Install dashboard dependencies and build the dashboard"
	@echo "  seeders-build             Install seeder dependencies and check Python compilation"
	@echo "  image-connector           Build connector image (runs full 'build' first)"
	@echo "  image-identity-hub        Build Identity Hub image (runs full 'build' first)"
	@echo "  image-issuerservice       Build Issuer Service image (runs full 'build' first)"
	@echo "  image-edc-dashboard       Build EDC dashboard image"
	@echo "  image-issuer-dashboard    Build issuer dashboard image"
	@echo "  image-issuer-seeder       Build issuer seeder image"
	@echo "  image-participant-seeder  Build participant seeder image"
	@echo ""
	@echo "Individual chart checks (Docker required; fully containerized):"
	@echo "  charts-deps               Update chart dependencies (adds/updates Helm repos first)"
	@echo "  ct-lint                   Run chart-testing lint (updates chart dependencies first)"
	@echo "  charts-required-values    Check required-value validation and chart rendering"
	@echo "  charts-unittest           Run Helm unit tests (updates chart dependencies first)"
	@echo ""
	@echo "Deployment and health checks (Docker, kind, kubectl and helm required):"
	@echo "  kind-cluster              Create/reuse the kind cluster and select its kubectl context"
	@echo "  kind-load                 Load the 7 local images into kind (build images first)"
	@echo "  deploy-core               Deploy core; updates chart dependencies and installs CNPG"
	@echo "  deploy-connector          Deploy participant-a + dashboard (also deploys core)"
	@echo "  deploy-connector-b        Deploy participant-b without dashboard (also deploys core)"
	@echo "  helm-test-core            Deploy core, then run its Helm health tests"
	@echo "  helm-test-connector       Deploy participant-a + core, then test participant-a"
	@echo "  helm-test-connector-b     Deploy participant-b + core, then test participant-b"
	@echo "  deploy-basyx              Deploy BaSyx; installs CNPG/cert-manager and loads its image"
	@echo "  basyx-seed                Deploy BaSyx, then (re)seed demo AAS content"
	@echo "  Core/connector deploys need local images already loaded (make images kind-load)."
	@echo "  For an existing VC setup, pass INGRESS_MODE=public to deploy/helm-test targets;"
	@echo "  its Ingress, DNS and TLS certificates must already be configured."
	@echo ""
	@echo "Targeted VC/transfer checks (kubectl required; use the prepared cluster context):"
	@echo "  verify-vc-issuance         Poll for MembershipCredential; requires seeded e2e-vc setup"
	@echo "  provision-assets           Create synthetic source, asset, policies and contracts;"
	@echo "                             requires e2e-vc-transfer setup and local TLS CA"
	@echo "  verify-policy-templates    POST every dashboard policy template to the EDC;"
	@echo "                             requires provision-assets (debug pod)"
	@echo "  verify-asset-exchange       Provision assets, then test catalog/negotiation/transfer;"
	@echo "                             requires both participants with issued credentials"
	@echo ""
	@echo "Vars (override with make VAR=value ...):"
	@echo "  IMAGE_TAG=$(IMAGE_TAG) KIND_CLUSTER=$(KIND_CLUSTER) CORE_NAMESPACE=$(CORE_NAMESPACE)"
	@echo "  EDC_NAMESPACE=$(EDC_NAMESPACE) HELM_TIMEOUT=$(HELM_TIMEOUT) AUTO_SEED=$(AUTO_SEED)"
	@echo "  VERIFY_ISSUANCE=$(VERIFY_ISSUANCE) (e2e-vc/e2e-vc-transfer, set false to skip the poll while iterating)"
	@echo "  EDC_NAMESPACE_B=$(EDC_NAMESPACE_B) (e2e-vc-transfer only, participant-b's namespace)"
	@echo "  INGRESS_MODE=$(INGRESS_MODE) (use public when redeploying an existing VC setup)"
	@echo "  EDC_RELEASE=$(EDC_RELEASE) EDC_RELEASE_B=$(EDC_RELEASE_B)"
	@echo "  VC_POLL_TIMEOUT=$(VC_POLL_TIMEOUT) VC_POLL_INTERVAL=$(VC_POLL_INTERVAL) (seconds)"
	@echo "  ASSET_TRANSFER_TIMEOUT=$(ASSET_TRANSFER_TIMEOUT) ASSET_TRANSFER_INTERVAL=$(ASSET_TRANSFER_INTERVAL) (seconds)"
	@echo "  BASYX_CHART_VERSION=$(BASYX_CHART_VERSION) BASYX_IMAGE=$(BASYX_IMAGE) BASYX_TIMEOUT=$(BASYX_TIMEOUT)"
	@echo "  More setup details and VC_CHECK_* overrides: docs/local-testing.md"
	@echo ""
	@echo "NOTE: 'make e2e' only verifies pods come up healthy (Layer 2 liveness checks)."
	@echo "It does NOT exercise the real business flow, which needs an external BaSyx + Keycloak."
	@echo "AUTO_SEED=true (default) additionally seeds a participant + membership credential"
	@echo "definition and submits a credential request; it verifies the seeder Jobs succeed,"
	@echo "not that the async DCP credential issuance itself completes. AUTO_SEED=false skips this."

.PHONY: check-docker
check-docker:
	@command -v docker >/dev/null 2>&1 || { echo "ERROR: docker not found"; exit 1; }
	@docker info >/dev/null 2>&1 || { echo "ERROR: docker daemon not reachable - start Docker Desktop/Lima"; exit 1; }

.PHONY: check-tools
check-tools: check-docker
	@command -v kind    >/dev/null 2>&1 || { echo "ERROR: kind not found (brew install kind)"; exit 1; }
	@command -v kubectl >/dev/null 2>&1 || { echo "ERROR: kubectl not found"; exit 1; }
	@command -v helm    >/dev/null 2>&1 || { echo "ERROR: helm not found"; exit 1; }

#
# build - fully containerized, no host JDK/Node/Python needed
#

.PHONY: build gradle-build npm-build seeders-build

build: gradle-build npm-build seeders-build

gradle-build: check-docker
	docker volume create $(GRADLE_CACHE_VOLUME) >/dev/null
	$(DOCKER_RUN) \
		-v "$(CURDIR)/connector:/workspace" \
		-v "$(GRADLE_CACHE_VOLUME):/root/.gradle" \
		-w /workspace \
		$(GRADLE_IMAGE) \
		./gradlew build

npm-build: check-docker
	# Anonymous volume for node_modules so the Linux container's install does not
	# clobber the host's platform-specific binaries (rollup/esbuild) in a
	# bind-mounted node_modules (npm optional-deps are per-platform).
	$(DOCKER_RUN) \
		-v "$(CURDIR)/edc-dashboard:/workspace" \
		-v /workspace/node_modules \
		-w /workspace \
		$(NODE_IMAGE) \
		sh -c "npm ci && npm run build"

seeders-build: check-docker
	@for s in $(SEEDERS); do \
		echo "==> seeders/$$s"; \
		extra=""; \
		if [ -f "$(CURDIR)/seeders/$$s/web/requirements.txt" ]; then extra="-r web/requirements.txt"; fi; \
		$(DOCKER_RUN) \
			-v "$(CURDIR)/seeders/$$s:/workspace" \
			-w /workspace \
			$(PYTHON_IMAGE) \
			sh -c "pip install --no-cache-dir -r requirements.txt $$extra && python -m compileall -q ." ; \
	done

#
# images - the 7 images that are ever actually published/deployed.
# Deliberately excludes provider-seeder (no Dockerfile) and */web/Dockerfile
# (unused companion UIs).
#

.PHONY: images image-connector image-identity-hub image-issuerservice \
        image-edc-dashboard image-issuer-dashboard image-issuer-seeder image-participant-seeder

images: image-connector image-identity-hub image-issuerservice \
        image-edc-dashboard image-issuer-dashboard image-issuer-seeder image-participant-seeder

# The three Java runtime images copy a prebuilt jar (ARG JAR=...), so they
# depend on the containerized Gradle build above having produced it first.
# Build context is always connector/ (never the module subdir) - Dockerfile
# COPY paths are relative to that root.
# Every image also gets the repository root as named context "repo", from
# which the Dockerfiles copy LICENSE and NOTICE.md (needs BuildKit).

image-connector: build check-docker
	docker build --build-context repo=. -f connector/Dockerfile -t $(IMG_PREFIX)/connector:$(IMAGE_TAG) connector

image-identity-hub: build check-docker
	docker build --build-context repo=. -f connector/identity-hub/src/main/docker/Dockerfile \
		-t $(IMG_PREFIX)/identity-hub:$(IMAGE_TAG) connector

image-issuerservice: build check-docker
	docker build --build-context repo=. -f connector/issuerservice/src/main/docker/Dockerfile \
		-t $(IMG_PREFIX)/issuerservice:$(IMAGE_TAG) connector

# dashboard and the two seeders run their own npm ci / pip install *inside*
# their Dockerfile - already fully self-contained, no build pre-step needed.

image-edc-dashboard: check-docker
	docker build --build-context repo=. -f edc-dashboard/Dockerfile -t $(IMG_PREFIX)/edc-dashboard:$(IMAGE_TAG) edc-dashboard

image-issuer-dashboard: check-docker
	docker build --build-context repo=. -f issuer-dashboard/Dockerfile -t $(IMG_PREFIX)/issuer-dashboard:$(IMAGE_TAG) issuer-dashboard

image-issuer-seeder: check-docker
	docker build --build-context repo=. -f seeders/issuer-seeder/Dockerfile \
		-t $(IMG_PREFIX)/issuer-seeder:$(IMAGE_TAG) seeders/issuer-seeder

image-participant-seeder: check-docker
	docker build --build-context repo=. -f seeders/participant-seeder/Dockerfile \
		-t $(IMG_PREFIX)/participant-seeder:$(IMAGE_TAG) seeders/participant-seeder

#
# charts-lint - containerized via the official chart-testing image (bundles
# a matching helm + ct + yamllint/yamale), so ct doesn't need to be
# installed on the host either.
#

.PHONY: charts-lint charts-repos charts-deps ct-lint charts-required-values charts-unittest

CT_RUN := $(DOCKER_RUN) --user root \
	-v "$(CURDIR):/workdir" \
	-v "$(CT_CACHE_VOLUME):/root" \
	-w /workdir \
	$(CT_IMAGE)

charts-lint: charts-repos charts-deps ct-lint charts-required-values charts-unittest

charts-repos: check-docker
	docker volume create $(CT_CACHE_VOLUME) >/dev/null
	$(CT_RUN) sh -c "\
		helm repo add openbao https://openbao.github.io/openbao-helm >/dev/null 2>&1 || true; \
		helm repo add jaegertracing https://jaegertracing.github.io/helm-charts >/dev/null 2>&1 || true; \
		helm repo update openbao jaegertracing"

charts-deps: charts-repos
	$(CT_RUN) sh -c "helm dependency update charts/connector && helm dependency update charts/dataspace-core"

ct-lint: charts-deps
	$(CT_RUN) ct lint --config ct.yaml

charts-required-values: check-docker
	$(CT_RUN) bash charts/test-required-values.sh

charts-unittest: charts-deps
	$(CT_RUN) sh -c "\
		helm plugin list 2>/dev/null | grep -q '^unittest' || \
		helm plugin install https://github.com/helm-unittest/helm-unittest --version v0.7.1; \
		helm unittest charts/connector && helm unittest charts/dataspace-core"

#
# e2e - real local deploy against a kind cluster, wired to the freshly
# built local images. kind/kubectl/helm stay host-installed on purpose (see
# header comment). Only verifies Layer 2 in-cluster health checks.
#

.PHONY: e2e e2e-clean kind-cluster kind-load basyx-image-load basyx-repo cert-manager deploy-basyx basyx-seed \
        cluster-prereqs cnpg-operator \
        deploy-core deploy-connector helm-test-core helm-test-connector \
        deploy-connector-b helm-test-connector-b

e2e: check-tools images kind-cluster kind-load basyx-image-load cluster-prereqs charts-deps \
     deploy-core deploy-basyx basyx-seed deploy-connector helm-test-core helm-test-connector
	@echo ""
	@echo "e2e OK - Layer 2 in-cluster health checks passed on kind cluster '$(KIND_CLUSTER)'."
	@echo "NOTE: this does NOT exercise the real business flow (needs external BaSyx + Keycloak)."

kind-cluster: check-tools
	@kind get clusters 2>/dev/null | grep -qx '$(KIND_CLUSTER)' || \
		kind create cluster --name $(KIND_CLUSTER)
	kubectl config use-context kind-$(KIND_CLUSTER)

kind-load: kind-cluster
	kind load docker-image $(IMG_PREFIX)/connector:$(IMAGE_TAG)          --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/identity-hub:$(IMAGE_TAG)       --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/issuerservice:$(IMAGE_TAG)      --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/edc-dashboard:$(IMAGE_TAG)          --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/issuer-dashboard:$(IMAGE_TAG)   --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/issuer-seeder:$(IMAGE_TAG)      --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/participant-seeder:$(IMAGE_TAG) --name $(KIND_CLUSTER)

# Pull the AAS Environment image pinned by the BaSyx overlay and load it into the
# kind node, so the test/demo AAS server starts without the node needing registry
# access at deploy time (the overlay sets pullPolicy: IfNotPresent).
basyx-image-load: kind-cluster
	docker image inspect $(BASYX_IMAGE) >/dev/null 2>&1 || docker pull $(BASYX_IMAGE)
	kind load docker-image $(BASYX_IMAGE) --name $(KIND_CLUSTER)

basyx-repo:
	helm repo add basyx $(BASYX_REPO_URL) >/dev/null 2>&1 || true
	helm repo update basyx

# cert-manager (cluster-scoped, install once) — required because the BaSyx Go
# chart always renders a cert-manager Issuer.
cert-manager: kind-cluster
	helm repo add jetstack https://charts.jetstack.io >/dev/null 2>&1 || true
	helm repo update jetstack
	helm upgrade --install cert-manager jetstack/cert-manager \
		--namespace cert-manager --create-namespace \
		--version $(CERT_MANAGER_VERSION) --set crds.enabled=true \
		--wait --timeout $(HELM_TIMEOUT)

# Install the official BaSyx Go chart (lean overlay: only the unsecured Go AAS
# Environment + a single-instance CNPG database) as its own release into the
# connector's namespace, so the dashboard reaches it at basyx-aas-environment:8082.
#
# Installed WITHOUT `helm --wait`: the Go AAS Environment crash-loops until the
# configurationService Job has bootstrapped the DB schema, which trips the
# Deployment's own progressDeadlineSeconds (600s) regardless of the helm timeout.
# Instead we wait for the schema Job, then restart the AAS Environment so it
# comes up cleanly on a fresh start.
deploy-basyx: kind-cluster cnpg-operator cert-manager basyx-repo basyx-image-load
	helm upgrade --install basyx $(BASYX_CHART) --version $(BASYX_CHART_VERSION) \
		--namespace $(EDC_NAMESPACE) --create-namespace \
		-f hack/basyx-values.e2e.yaml \
		--timeout $(BASYX_TIMEOUT)
	kubectl wait --for=condition=complete job/basyx-configuration \
		-n $(EDC_NAMESPACE) --timeout=$(BASYX_TIMEOUT)
	kubectl rollout restart deployment/basyx-aas-environment -n $(EDC_NAMESPACE)
	kubectl rollout status deployment/basyx-aas-environment -n $(EDC_NAMESPACE) --timeout=180s

# Seed demo AAS content (hack/basyx/demo/*.json) into the running BaSyx so the
# dashboard's asset picker has shells/submodels to browse.
basyx-seed: deploy-basyx
	kubectl create configmap basyx-demo-seed -n $(EDC_NAMESPACE) \
		--from-file=hack/basyx/demo/ --dry-run=client -o yaml | kubectl apply -f -
	kubectl delete job basyx-demo-seed -n $(EDC_NAMESPACE) --ignore-not-found
	kubectl apply -n $(EDC_NAMESPACE) -f hack/basyx/seed-job.yaml
	kubectl wait --for=condition=complete job/basyx-demo-seed -n $(EDC_NAMESPACE) --timeout=300s

e2e-clean: check-tools
	kind delete cluster --name $(KIND_CLUSTER)

cluster-prereqs: kind-cluster cnpg-operator

# Cluster-scoped, install once. Needed because both
# charts/connector/templates/identityHub/postgres.cluster.yaml and
# charts/dataspace-core/templates/postgres.cluster.yaml create
# postgresql.cnpg.io/v1 Cluster resources. The dashboard (edcDashboard) shares
# the connector's CNPG cluster via a Database/DatabaseRole CR, so no separate
# database operator is required.
cnpg-operator: kind-cluster
	helm repo add cnpg https://cloudnative-pg.github.io/charts >/dev/null 2>&1 || true
	helm repo update cnpg
	helm upgrade --install cnpg cnpg/cloudnative-pg \
		--namespace cnpg-system --create-namespace \
		--wait --timeout $(HELM_TIMEOUT)

# Vault is NOT a prerequisite here - it's a required Helm chart dependency
# of both charts themselves, deployed fresh by `helm install` once
# `helm dependency update` (charts-deps) has fetched it. No ingress
# controller / cert-manager needed either - the templates/tests/*.yaml
# liveness hooks curl in-cluster Service DNS directly, not via Ingress.

deploy-core: charts-deps cluster-prereqs
	helm upgrade --install dataspace-core charts/dataspace-core \
		--namespace $(CORE_NAMESPACE) --create-namespace \
		-f charts/dataspace-core/values/values.example.core.yaml \
		-f charts/dataspace-core/values/values.e2e.yaml \
		--set image.tag=$(IMAGE_TAG) \
		--set issuerSeeder.image.tag=$(IMAGE_TAG) \
		--set issuerSeeder.autoSeed.enabled=$(AUTO_SEED) \
		--set issuerDashboard.enabled=true \
		--set issuerDashboard.image.tag=$(IMAGE_TAG) \
		--set issuerDashboard.issuerDomain=http://$(ISSUER_SVC) \
		--set issuerDashboard.adminDomain=http://$(ISSUER_ADMIN_SVC) \
		$(CORE_INGRESS_SET) \
		--wait --timeout $(HELM_TIMEOUT)

# The dashboard (edcDashboard) shares the connector's CNPG Postgres cluster via a
# declaratively-provisioned Database/DatabaseRole - no MongoDB or extra database
# operator, and no per-deploy database sizing flags needed.
deploy-connector: charts-deps cluster-prereqs deploy-core
	helm upgrade --install $(EDC_RELEASE) charts/connector \
		--namespace $(EDC_NAMESPACE) --create-namespace \
		-f charts/connector/values/values.e2e.yaml \
		--set image.tag=$(IMAGE_TAG) \
		--set identityHub.image.tag=$(IMAGE_TAG) \
		--set edcDashboard.enabled=true \
		--set edcDashboard.image.tag=$(IMAGE_TAG) \
		--set edcDashboard.edcProvider.baseURL=http://edc-edc-connector:19193 \
		--set edcDashboard.basyx.serverUrl=http://basyx-aas-environment:8082/aas-environment \
		--set participantSeeder.enabled=true \
		--set participantSeeder.image.tag=$(IMAGE_TAG) \
		--set participantSeeder.autoSeed.enabled=$(AUTO_SEED) \
		--set edc.participent_id=$(E2E_PARTICIPANT_DID) \
		--set participantSeeder.issuerDID=$(E2E_ISSUER_DID) \
		$(EDC_INGRESS_SET) \
		--wait --timeout $(HELM_TIMEOUT)

helm-test-core: deploy-core
	helm test dataspace-core -n $(CORE_NAMESPACE) --logs --timeout $(HELM_TIMEOUT)

helm-test-connector: deploy-connector
	helm test $(EDC_RELEASE) -n $(EDC_NAMESPACE) --logs --timeout $(HELM_TIMEOUT)

# `make e2e-vc-transfer` only: participant-b, deployed the same way as
# participant-a above but into its own release/namespace/hostname. No
# edcDashboard/dashboard (edcDashboard.enabled=false) - not needed for the
# asset-exchange test and the single-node kind cluster is already tight on
# CPU with two full connector+identity-hub+openbao stacks running (see the
# "Resource note" in docs/local-testing.md).
deploy-connector-b: charts-deps cluster-prereqs deploy-core
	helm upgrade --install $(EDC_RELEASE_B) charts/connector \
		--namespace $(EDC_NAMESPACE_B) --create-namespace \
		-f charts/connector/values/values.e2e.yaml \
		--set image.tag=$(IMAGE_TAG) \
		--set identityHub.image.tag=$(IMAGE_TAG) \
		--set edcDashboard.enabled=false \
		--set participantSeeder.enabled=true \
		--set participantSeeder.image.tag=$(IMAGE_TAG) \
		--set participantSeeder.autoSeed.enabled=$(AUTO_SEED) \
		--set edc.participent_id=$(E2E_PARTICIPANT_DID_B) \
		--set participantSeeder.issuerDID=$(E2E_ISSUER_DID) \
		$(EDC_INGRESS_SET_B) \
		--wait --timeout $(HELM_TIMEOUT)

helm-test-connector-b: deploy-connector-b
	helm test $(EDC_RELEASE_B) -n $(EDC_NAMESPACE_B) --logs --timeout $(HELM_TIMEOUT)

#
# e2e-vc - real Ingress+TLS+DNS so did:web resolution works between the
# Issuer Service and Identity Hub, and a Verifiable Credential can actually
# be ISSUED, not just requested. Meaningfully heavier/more fragile than
# `e2e` (a cluster-wide CoreDNS patch, a real ingress-nginx install, a
# generated self-signed CA) - kept as a separate opt-in target on purpose,
# never folded into plain `make e2e`. Assumes a FRESH cluster: the JDK's
# small DNS negative-cache means a pod that already failed to resolve the
# fake hostnames before patch-coredns ran can keep failing until restarted.
#

.PHONY: e2e-vc e2e-vc-certs e2e-vc-certs-b ingress-nginx patch-coredns verify-vc-issuance

e2e-vc: check-tools images kind-cluster kind-load cluster-prereqs charts-deps \
        e2e-vc-certs ingress-nginx patch-coredns
	# deploy-core/deploy-connector/helm-test-core/helm-test-connector are all
	# .PHONY, so they MUST run as goals of a single recursive make invocation
	# here, not as separate $(MAKE) calls - each of those .PHONY targets is
	# also a *prerequisite* of another (helm-test-core depends on deploy-core,
	# deploy-connector depends on deploy-core), and .PHONY "already built"
	# tracking does not persist across separate make processes. A second,
	# separate `$(MAKE) helm-test-core INGRESS_MODE=public` call would see
	# deploy-core as "not yet built" in ITS OWN process and re-run it - with
	# whatever INGRESS_MODE that particular call happened to be given,
	# silently redeploying and undoing the public-mode install just made.
	$(MAKE) INGRESS_MODE=public deploy-core deploy-connector helm-test-core helm-test-connector
	@if [ "$(VERIFY_ISSUANCE)" != "false" ]; then $(MAKE) verify-vc-issuance; fi
	@echo ""
	@echo "e2e-vc OK on kind cluster '$(KIND_CLUSTER)'."

# One self-signed CA + one leaf cert (SAN covers all three fake hostnames,
# including EDC_HOSTNAME_B - unconditionally, even for plain `make e2e-vc`,
# since an unused extra SAN name is inert and this keeps one shared cert
# valid for `make e2e-vc-transfer` too without regenerating it). The CA
# key never leaves $(CERT_DIR); only the CA cert is later injected into each
# chart's customCaCertificates (JVM trust store) and the seeders' own CA
# trust. Re-run is idempotent: the CA is kept if it already exists, only the
# (cheap, short-lived) leaf cert is regenerated.
# Both certificates carry the extensions RFC 5280 requires (CA: critical
# basicConstraints, keyUsage, subjectKeyIdentifier; leaf: authorityKeyIdentifier,
# which can only be added when signing ([v3_leaf]), not in the CSR ([v3_req])).
# The seeders verify with ssl.VERIFY_X509_STRICT (the default since Python
# 3.13) and reject certificates without them. A CA from an older run that
# lacks keyUsage is regenerated, and the final `openssl verify -x509_strict`
# fails this target early instead of the seeder Job later.
e2e-vc-certs: kind-cluster
	@mkdir -p $(CERT_DIR)
	@if [ -f $(CERT_DIR)/ca.pem ] && \
		! openssl x509 -in $(CERT_DIR)/ca.pem -noout -ext keyUsage 2>/dev/null | grep -q 'Certificate Sign'; then \
		echo "Existing e2e CA lacks keyUsage - regenerating"; \
		rm -f $(CERT_DIR)/ca.pem $(CERT_DIR)/ca.key $(CERT_DIR)/ca.srl; \
	fi
	@if [ ! -f $(CERT_DIR)/ca.pem ]; then \
		openssl genrsa -out $(CERT_DIR)/ca.key 4096; \
		openssl req -x509 -new -nodes -key $(CERT_DIR)/ca.key -sha256 -days 3650 \
			-subj "/CN=dataspace-components-e2e-vc-ca" -out $(CERT_DIR)/ca.pem \
			-addext "basicConstraints=critical,CA:TRUE" \
			-addext "keyUsage=critical,keyCertSign,cRLSign" \
			-addext "subjectKeyIdentifier=hash"; \
	fi
	@printf '%s\n' \
		"[req]" "distinguished_name=req_distinguished_name" "req_extensions=v3_req" "prompt=no" \
		"[req_distinguished_name]" "CN=$(CORE_HOSTNAME)" \
		"[v3_req]" "subjectAltName=@alt_names" \
		"[v3_leaf]" "subjectAltName=@alt_names" "basicConstraints=CA:FALSE" \
		"subjectKeyIdentifier=hash" "authorityKeyIdentifier=keyid,issuer" \
		"[alt_names]" "DNS.1=$(CORE_HOSTNAME)" "DNS.2=$(EDC_HOSTNAME)" "DNS.3=$(EDC_HOSTNAME_B)" \
		> $(CERT_DIR)/leaf.cnf
	openssl genrsa -out $(CERT_DIR)/leaf.key 2048
	openssl req -new -key $(CERT_DIR)/leaf.key -out $(CERT_DIR)/leaf.csr -config $(CERT_DIR)/leaf.cnf
	openssl x509 -req -in $(CERT_DIR)/leaf.csr -CA $(CERT_DIR)/ca.pem -CAkey $(CERT_DIR)/ca.key \
		-CAcreateserial -out $(CERT_DIR)/leaf.pem -days 825 -sha256 \
		-extensions v3_leaf -extfile $(CERT_DIR)/leaf.cnf
	openssl verify -x509_strict -CAfile $(CERT_DIR)/ca.pem $(CERT_DIR)/leaf.pem
	cat $(CERT_DIR)/leaf.pem $(CERT_DIR)/ca.pem > $(CERT_DIR)/leaf-fullchain.pem
	kubectl create namespace $(CORE_NAMESPACE) --dry-run=client -o yaml | kubectl apply -f -
	kubectl create namespace $(EDC_NAMESPACE)  --dry-run=client -o yaml | kubectl apply -f -
	kubectl -n $(CORE_NAMESPACE) create secret tls $(TLS_SECRET_NAME) \
		--cert=$(CERT_DIR)/leaf-fullchain.pem --key=$(CERT_DIR)/leaf.key --dry-run=client -o yaml | kubectl apply -f -
	kubectl -n $(EDC_NAMESPACE) create secret tls $(TLS_SECRET_NAME) \
		--cert=$(CERT_DIR)/leaf-fullchain.pem --key=$(CERT_DIR)/leaf.key --dry-run=client -o yaml | kubectl apply -f -

# `make e2e-vc-transfer` only: participant-b's namespace + the same TLS
# secret (the leaf cert generated above already covers EDC_HOSTNAME_B's SAN
# unconditionally, so no cert regeneration is needed here).
e2e-vc-certs-b: e2e-vc-certs
	kubectl create namespace $(EDC_NAMESPACE_B) --dry-run=client -o yaml | kubectl apply -f -
	kubectl -n $(EDC_NAMESPACE_B) create secret tls $(TLS_SECRET_NAME) \
		--cert=$(CERT_DIR)/leaf-fullchain.pem --key=$(CERT_DIR)/leaf.key --dry-run=client -o yaml | kubectl apply -f -

# ClusterIP only - no kind extraPortMappings needed, since only in-cluster
# pods (Identity Hub <-> Issuer Service) need to reach it, not the host.
# Admission webhook disabled: sidesteps a well-known kind-specific
# webhook-cert race, at zero cost for a ClusterIP-only install.
# allow-snippet-annotations + annotations-risk-level=Critical: kept as
# defensive hardening even though no annotation in this repo's own values
# currently needs it (the example values used to ship an
# nginx.ingress.kubernetes.io/configuration-snippet, removed - see
# charts/README.md's "Ingress controller requirements"). Modern ingress-nginx
# classifies configuration-snippet/server-snippet as "Critical" risk and
# rejects it by default - and, critically, does NOT just drop the one
# annotation, it silently generates an INCOMPLETE config for the WHOLE
# Ingress object (most paths missing), with only an easy-to-miss "contains
# risky annotation" line in the controller's own logs. Whoever adds such an
# annotation to this chart again will hit the exact same silent-partial-
# config bug without this - allow-snippet-annotations=true alone is NOT
# enough on its own in current ingress-nginx, annotations-risk-level must
# also be raised.
ingress-nginx: kind-cluster
	helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx >/dev/null 2>&1 || true
	helm repo update ingress-nginx
	helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
		--namespace ingress-nginx --create-namespace \
		--set controller.service.type=ClusterIP \
		--set controller.ingressClassResource.name=nginx \
		--set controller.ingressClassResource.default=true \
		--set controller.admissionWebhooks.enabled=false \
		--set controller.config.allow-snippet-annotations="true" \
		--set controller.config.annotations-risk-level="Critical" \
		--wait --timeout $(HELM_TIMEOUT)

# Must complete before the first dataspace-core/edc pod ever starts (see
# header comment on JDK DNS negative-caching). Idempotent: re-applying with
# a changed ClusterIP (e.g. after ingress-nginx was reinstalled) replaces
# the previous patch cleanly via the BEGIN/END marker block.
patch-coredns: ingress-nginx
	@ip=$$(kubectl -n ingress-nginx get svc ingress-nginx-controller -o jsonpath='{.spec.clusterIP}'); \
	echo "ingress-nginx ClusterIP: $$ip"; \
	current=$$(kubectl -n kube-system get configmap coredns -o jsonpath='{.data.Corefile}'); \
	clean=$$(printf '%s\n' "$$current" | awk '/# BEGIN e2e-vc-hosts/{skip=1} /# END e2e-vc-hosts/{skip=0; next} !skip'); \
	echo "$$clean" | grep -q '^[[:space:]]*ready[[:space:]]*$$' || \
		{ echo "ERROR: coredns Corefile has no 'ready' anchor line - inspect manually"; exit 1; }; \
	patched=$$(printf '%s\n' "$$clean" | awk -v ip="$$ip" -v h1="$(CORE_HOSTNAME)" -v h2="$(EDC_HOSTNAME)" -v h3="$(EDC_HOSTNAME_B)" '\
		/^[[:space:]]*ready[[:space:]]*$$/ { print; \
			print "    # BEGIN e2e-vc-hosts"; print "    hosts {"; \
			print "        " ip " " h1 " " h2 " " h3; print "        fallthrough"; \
			print "    }"; print "    # END e2e-vc-hosts"; next } \
		{ print }'); \
	printf '%s\n' "$$patched" > $(CERT_DIR)/Corefile.patched
	kubectl -n kube-system create configmap coredns \
		--from-file=Corefile=$(CERT_DIR)/Corefile.patched --dry-run=client -o yaml | kubectl apply -f -
	kubectl -n kube-system rollout restart deployment coredns
	kubectl -n kube-system rollout status deployment coredns --timeout=60s

# Which participant to check - overridden by `make e2e-vc-transfer` to reuse
# this same target for participant-b (`$(MAKE) verify-vc-issuance
# VC_CHECK_NAMESPACE=... VC_CHECK_DID=... VC_CHECK_SVC=... VC_CHECK_SECRET=...`).
# A leaf target with no other .PHONY targets depending on it, so - unlike
# deploy-core/deploy-connector - calling it via a separate recursive $(MAKE)
# invocation per participant is safe (see the e2e-vc header comment on why
# that pattern is otherwise dangerous).
VC_CHECK_NAMESPACE ?= $(EDC_NAMESPACE)
VC_CHECK_DID       ?= $(E2E_PARTICIPANT_DID)
VC_CHECK_SVC       ?= $(IDENTITY_HUB_SVC)
VC_CHECK_SECRET    ?= $(EDC_RELEASE)-edc-connector-participant-seeder-config

# The real pass/fail signal: polls the Identity Hub directly (in-cluster
# Service DNS + plain HTTP, deliberately bypassing the new public Ingress -
# this checks whether EDC's internal issuance state machine finished, not
# whether the Ingress path also works) until the MembershipCredential
# actually appears, instead of trusting that the seeder Job merely exited 0.
verify-vc-issuance:
	@did_b64=$$(printf '%s' "$(VC_CHECK_DID)" | base64 | tr -d '\n'); \
	api_key=$$(kubectl -n $(VC_CHECK_NAMESPACE) get secret $(VC_CHECK_SECRET) \
		-o jsonpath='{.data.PARTICIPANT_KEY}' | base64 -d); \
	kubectl run e2e-vc-check -n $(VC_CHECK_NAMESPACE) --image=curlimages/curl:latest --restart=Never \
		--command -- sleep $(VC_POLL_TIMEOUT) >/dev/null; \
	kubectl wait --for=condition=Ready pod/e2e-vc-check -n $(VC_CHECK_NAMESPACE) --timeout=60s; \
	elapsed=0; ok=false; \
	while [ $$elapsed -lt $(VC_POLL_TIMEOUT) ]; do \
		body=$$(kubectl exec -n $(VC_CHECK_NAMESPACE) e2e-vc-check -- curl -sS \
			-H "x-api-key: $$api_key" \
			"http://$(VC_CHECK_SVC)/api/identity/v1alpha/participants/$$did_b64/credentials" 2>/dev/null || echo '[]'); \
		echo "  [$${elapsed}s] $$body"; \
		case "$$body" in *MembershipCredential*) ok=true; break ;; esac; \
		sleep $(VC_POLL_INTERVAL); elapsed=$$((elapsed+$(VC_POLL_INTERVAL))); \
	done; \
	kubectl delete pod e2e-vc-check -n $(VC_CHECK_NAMESPACE) --ignore-not-found --wait=false; \
	if [ "$$ok" != "true" ]; then echo "TIMEOUT: no MembershipCredential after $(VC_POLL_TIMEOUT)s for $(VC_CHECK_DID)"; exit 1; fi; \
	echo "VC issuance verified for $(VC_CHECK_DID)"

#
# e2e-vc-transfer - adds participant-b on top of e2e-vc's core+participant-a,
# then drives a REAL DSP catalog -> negotiation -> transfer flow between them
# against a synthetic in-cluster HttpData asset, under three ODRL policies:
# open access, DID-gated (participant-b's real DID - expect success), and
# DID-gated against a DID participant-b does NOT hold (expect the negotiation
# to be explicitly rejected, not just silently absent from the catalog).
# JSON request shapes below were extracted directly from the pinned EDC
# 0.14.1 management-api jars' embedded @Schema examples (CatalogRequestSchema
# / ContractRequestSchema / TransferRequestSchema / DataAddressSchema), not
# guessed - none of this is documented anywhere else in this repo. See
# docs/local-testing.md and docs/edc-policies.md (HolderIdentifier).
#

.PHONY: e2e-vc-transfer provision-assets verify-policy-templates verify-asset-exchange

ASSET_TRANSFER_TIMEOUT  ?= 90
ASSET_TRANSFER_INTERVAL ?= 3
# A syntactically valid but otherwise made-up DID: nothing needs to resolve
# it - the HolderIdentifier check only ever compares it against the string
# claim inside participant-b's own presented MembershipCredential, which can
# never equal this value. Proves the gate actually filters, not just exists.
WRONG_DID := did:web:not-a-real-participant.example.com

# Dashboard policy templates (edc-dashboard/policy-templates). They are sent
# to the EDC unmodified, so the e2e flow uses the shipped files directly:
# verify-policy-templates checks that each one is accepted, provision-assets /
# verify-asset-exchange check that they gate negotiations and the catalog.
POLICY_TEMPLATES_DIR := edc-dashboard/policy-templates
# Shell function for recipes: render <template> <policy-id> [<partner-did>]
# substitutes the placeholders the dashboard fills in and compacts the result
# (jq runs in the e2e-transfer-debug pod - no host jq required).
RENDER_POLICY_TEMPLATE = render() { \
		sed -e "s|\$${POLICY_ID}|$$2|g" -e "s|\$${PARTNER_DID}|$${3:-}|g" "$$1" \
			| kubectl exec -i -n $(EDC_NAMESPACE) e2e-transfer-debug -- jq -c .; \
	};

e2e-vc-transfer: check-tools images kind-cluster kind-load cluster-prereqs charts-deps \
        e2e-vc-certs-b ingress-nginx patch-coredns
	# Same single-recursive-$(MAKE)-call requirement as e2e-vc's own recipe
	# (see the .PHONY re-triggering comment there) - now bundling participant
	# -b's deploy/test targets into the very same call too.
	$(MAKE) INGRESS_MODE=public deploy-core deploy-connector deploy-connector-b \
		helm-test-core helm-test-connector helm-test-connector-b
	@if [ "$(VERIFY_ISSUANCE)" != "false" ]; then \
		$(MAKE) verify-vc-issuance; \
		$(MAKE) verify-vc-issuance VC_CHECK_NAMESPACE=$(EDC_NAMESPACE_B) VC_CHECK_DID=$(E2E_PARTICIPANT_DID_B) \
			VC_CHECK_SVC=$(IDENTITY_HUB_SVC_B) VC_CHECK_SECRET=$(EDC_RELEASE_B)-edc-connector-participant-seeder-config; \
	fi
	$(MAKE) provision-assets
	$(MAKE) verify-policy-templates
	$(MAKE) verify-asset-exchange
	@echo ""
	@echo "e2e-vc-transfer OK on kind cluster '$(KIND_CLUSTER)'."

# A minimal static HTTP data source "owned" by participant-a, standing in
# for a real backend (BaSyx AAS, a database, ...) - plain imperative kubectl
# resources, not part of any chart, matching the same unmanaged-one-off
# style as verify-vc-issuance's own debug pods. Also creates a shared
# curl+jq debug pod (jq: parses catalog/negotiation/transfer JSON responses;
# not preinstalled in curlimages/curl) reused by verify-asset-exchange.
provision-assets:
	kubectl -n $(EDC_NAMESPACE) create configmap e2e-asset-data \
		--from-literal=data.json='{"message":"hello from e2e-asset-1"}' \
		--dry-run=client -o yaml | kubectl apply -f -
	kubectl -n $(EDC_NAMESPACE) get pod e2e-asset-source >/dev/null 2>&1 || \
		kubectl -n $(EDC_NAMESPACE) run e2e-asset-source --image=nginx:alpine --restart=Never \
			--overrides='{"apiVersion":"v1","spec":{"containers":[{"name":"e2e-asset-source","image":"nginx:alpine","volumeMounts":[{"name":"data","mountPath":"/usr/share/nginx/html"}]}],"volumes":[{"name":"data","configMap":{"name":"e2e-asset-data"}}]}}'
	kubectl -n $(EDC_NAMESPACE) wait --for=condition=Ready pod/e2e-asset-source --timeout=60s
	kubectl -n $(EDC_NAMESPACE) get svc e2e-asset-source >/dev/null 2>&1 || \
		kubectl -n $(EDC_NAMESPACE) expose pod e2e-asset-source --port=80 --name=e2e-asset-source
	# verify-asset-exchange deletes the debug pod with --wait=false; a rerun
	# right after it would otherwise reuse the still-terminating pod and lose
	# it mid-run.
	@if [ -n "$$(kubectl -n $(EDC_NAMESPACE) get pod e2e-transfer-debug -o jsonpath='{.metadata.deletionTimestamp}' 2>/dev/null)" ]; then \
		echo "e2e-transfer-debug is terminating, waiting for it to be gone..."; \
		kubectl -n $(EDC_NAMESPACE) wait --for=delete pod/e2e-transfer-debug --timeout=120s; \
	fi
	kubectl -n $(EDC_NAMESPACE) get pod e2e-transfer-debug >/dev/null 2>&1 || \
		kubectl -n $(EDC_NAMESPACE) run e2e-transfer-debug --image=alpine:3.20 --restart=Never \
			--command -- sh -c "apk add --no-cache curl jq >/tmp/apk.log 2>&1; sleep 3600"
	kubectl -n $(EDC_NAMESPACE) wait --for=condition=Ready pod/e2e-transfer-debug --timeout=60s
	# Pod "Ready" only means the container's process started, not that the
	# apk install running inside it has finished - poll for the actual
	# binaries instead of guessing a fixed sleep.
	@elapsed=0; \
	until kubectl exec -n $(EDC_NAMESPACE) e2e-transfer-debug -- sh -c "command -v curl && command -v jq" >/dev/null 2>&1; do \
		elapsed=$$((elapsed+2)); \
		if [ $$elapsed -ge 60 ]; then \
			echo "ERROR: curl/jq not available in e2e-transfer-debug after 60s - apk log:"; \
			kubectl exec -n $(EDC_NAMESPACE) e2e-transfer-debug -- cat /tmp/apk.log 2>&1; \
			exit 1; \
		fi; \
		sleep 2; \
	done
	# The final data-fetch step in verify-asset-exchange calls the PUBLIC
	# Ingress endpoint (https://$(EDC_HOSTNAME)/public) directly, unlike every
	# other call here which stays on internal Service DNS - it needs the CA
	# too.
	kubectl cp $(CERT_DIR)/ca.pem $(EDC_NAMESPACE)/e2e-transfer-debug:/tmp/ca.pem
	@mgmt=http://$(EDC_MGMT_SVC)/management; \
	dbg() { kubectl exec -n $(EDC_NAMESPACE) e2e-transfer-debug -- "$$@"; }; \
	dbgi() { kubectl exec -i -n $(EDC_NAMESPACE) e2e-transfer-debug -- "$$@"; }; \
	post() { \
		path="$$1"; body="$$2"; \
		code=$$(dbg curl -sS -o /dev/null -w '%{http_code}' -X POST "$$mgmt/v3/$$path" \
			-H "x-api-key: changeit" -H "Content-Type: application/json" -d "$$body"); \
		echo "  POST /v3/$$path -> $$code"; \
		case "$$code" in 200|201|204|409) ;; *) \
			echo "FAILED provisioning /v3/$$path - response body:"; \
			dbg curl -sS -X POST "$$mgmt/v3/$$path" -H "x-api-key: changeit" -H "Content-Type: application/json" -d "$$body"; \
			exit 1 ;; \
		esac; \
	}; \
	post assets \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@id":"e2e-asset-1","@type":"Asset","properties":{"name":"e2e test asset"},"dataAddress":{"@type":"DataAddress","type":"HttpData","baseUrl":"http://$(ASSET_SOURCE_SVC)/data.json"}}'; \
	post policydefinitions \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@type":"PolicyDefinition","@id":"e2e-policy-open","policy":{"@type":"Set","permission":[{"action":"use"}]}}'; \
	post policydefinitions \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@type":"PolicyDefinition","@id":"e2e-policy-did-b","policy":{"@type":"Set","permission":[{"action":"use","constraint":{"leftOperand":"HolderIdentifier","operator":"eq","rightOperand":"$(E2E_PARTICIPANT_DID_B)"}}]}}'; \
	post policydefinitions \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@type":"PolicyDefinition","@id":"e2e-policy-did-wrong","policy":{"@type":"Set","permission":[{"action":"use","constraint":{"leftOperand":"HolderIdentifier","operator":"eq","rightOperand":"$(WRONG_DID)"}}]}}'; \
	post contractdefinitions \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@id":"e2e-cd-open","@type":"ContractDefinition","accessPolicyId":"e2e-policy-open","contractPolicyId":"e2e-policy-open","assetsSelector":{"@type":"Criterion","operandLeft":"https://w3id.org/edc/v0.0.1/ns/id","operator":"=","operandRight":"e2e-asset-1"}}'; \
	post contractdefinitions \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@id":"e2e-cd-did-b","@type":"ContractDefinition","accessPolicyId":"e2e-policy-did-b","contractPolicyId":"e2e-policy-did-b","assetsSelector":{"@type":"Criterion","operandLeft":"https://w3id.org/edc/v0.0.1/ns/id","operator":"=","operandRight":"e2e-asset-1"}}'; \
	post contractdefinitions \
		'{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@id":"e2e-cd-did-wrong","@type":"ContractDefinition","accessPolicyId":"e2e-policy-open","contractPolicyId":"e2e-policy-did-wrong","assetsSelector":{"@type":"Criterion","operandLeft":"https://w3id.org/edc/v0.0.1/ns/id","operator":"=","operandRight":"e2e-asset-1"}}'; \
	$(RENDER_POLICY_TEMPLATE) \
	tpl=$(POLICY_TEMPLATES_DIR); \
	post policydefinitions "$$(render $$tpl/free-for-all.json e2e-tpl-free)"; \
	post policydefinitions "$$(render $$tpl/require-membership.json e2e-tpl-member)"; \
	post policydefinitions "$$(render $$tpl/require-membership.json e2e-tpl-member-neg \
		| dbgi jq -c '.policy.permission[0].constraint.rightOperand = "inactive"')"; \
	post policydefinitions "$$(render $$tpl/require-partner-did.json e2e-tpl-did-b $(E2E_PARTICIPANT_DID_B))"; \
	post policydefinitions "$$(render $$tpl/require-partner-did.json e2e-tpl-did-wrong $(WRONG_DID))"; \
	cd_tpl() { \
		post contractdefinitions '{"@context":["https://w3id.org/edc/connector/management/v0.0.1"],"@id":"'"$$1"'","@type":"ContractDefinition","accessPolicyId":"'"$$2"'","contractPolicyId":"'"$$3"'","assetsSelector":{"@type":"Criterion","operandLeft":"https://w3id.org/edc/v0.0.1/ns/id","operator":"=","operandRight":"e2e-asset-1"}}'; \
	}; \
	cd_tpl e2e-cd-tpl-free           e2e-policy-open      e2e-tpl-free; \
	cd_tpl e2e-cd-tpl-member         e2e-policy-open      e2e-tpl-member; \
	cd_tpl e2e-cd-tpl-member-neg     e2e-policy-open      e2e-tpl-member-neg; \
	cd_tpl e2e-cd-tpl-did-b          e2e-policy-open      e2e-tpl-did-b; \
	cd_tpl e2e-cd-tpl-did-wrong      e2e-policy-open      e2e-tpl-did-wrong; \
	cd_tpl e2e-cd-tpl-acc-did-b      e2e-tpl-did-b        e2e-policy-open; \
	cd_tpl e2e-cd-tpl-acc-did-wrong  e2e-tpl-did-wrong    e2e-policy-open; \
	cd_tpl e2e-cd-tpl-acc-member-neg e2e-tpl-member-neg   e2e-policy-open; \
	echo "provisioning OK"

# The dashboard's policy templates are plain files posted verbatim to the
# Management API - nothing else in the e2e flow uses them, so a template the
# EDC rejects would otherwise go unnoticed. Renders every template (known
# placeholders substituted, any other placeholder fails the check) and POSTs it
# to participant-a's Management API; anything but 200 fails. Each policy is
# deleted before and after, so reruns stay idempotent. Reuses the
# e2e-transfer-debug pod created by provision-assets.
verify-policy-templates:
	@mgmt=http://$(EDC_MGMT_SVC)/management/v3/policydefinitions; \
	dbg() { kubectl exec -n $(EDC_NAMESPACE) e2e-transfer-debug -- "$$@"; }; \
	$(RENDER_POLICY_TEMPLATE) \
	for tpl in $(POLICY_TEMPLATES_DIR)/*.json; do \
		name=$$(basename "$$tpl" .json); id="e2e-tplcheck-$$name"; \
		body=$$(render "$$tpl" "$$id" "$(E2E_PARTICIPANT_DID_B)") || { \
			echo "FAILED: $$tpl is not valid JSON"; exit 1; }; \
		if printf '%s' "$$body" | grep -q '\$${'; then \
			echo "FAILED: $$tpl has a placeholder unknown to this check: $$(printf '%s' "$$body" | grep -o '\$${[A-Z0-9_]*}' | sort -u | tr '\n' ' ')"; \
			exit 1; \
		fi; \
		dbg curl -sS -o /dev/null -X DELETE "$$mgmt/$$id" -H "x-api-key: changeit" || true; \
		resp=$$(dbg curl -sS -w '\n%{http_code}' -X POST "$$mgmt" \
			-H "x-api-key: changeit" -H "Content-Type: application/json" -d "$$body"); \
		code=$$(printf '%s' "$$resp" | tail -n1); \
		echo "  $$name.json -> POST /v3/policydefinitions -> $$code"; \
		if [ "$$code" != "200" ]; then \
			echo "FAILED: EDC rejected policy template $$tpl - response body:"; \
			printf '%s\n' "$$resp" | sed '$$d'; \
			exit 1; \
		fi; \
		dbg curl -sS -o /dev/null -X DELETE "$$mgmt/$$id" -H "x-api-key: changeit"; \
	done; \
	echo "policy templates OK"

# The real pass/fail signal for the asset-exchange test: drives participant
# -b's Management API (consumer) through a full DSP catalog -> negotiation
# -> (for the two non-rejected scenarios) transfer against participant-a
# (provider), for each of the three contract definitions provisioned above.
# Two undocumented-anywhere quirks found by testing directly against a live
# cluster, both handled below: (1) the catalog's own odrl:hasPolicy offers
# omit "assigner"/"target" and any @context for their "odrl:"-prefixed
# fields - ContractRequestValidator rejects a negotiation without them, and
# a missing @context for the "odrl:" prefix used in those fields makes
# Jetty itself reject the request with a bare, unlogged HTML 400 (JSON-LD
# expansion fails before EDC's own exception mapper ever sees it) - both are
# added back in before submitting. (2) the Public Data API expects the RAW
# EDR token in the Authorization header, NOT "Bearer "-prefixed like the
# DSP/Management APIs - a "Bearer " prefix here fails with "Failed to
# decode token".
# The e2e-cd-tpl-* scenarios use policies rendered from the dashboard policy
# templates: as contract policy they must let participant-b's negotiation
# through (free-for-all, require-membership, require-partner-did with b's DID)
# or reject it (require-partner-did with WRONG_DID, require-membership with
# rightOperand "inactive" - a negative control proving the constraint is
# evaluated); as access policy they must show or hide the offer in the
# catalog. Negotiation only - the transfer path is already covered above.
verify-asset-exchange: provision-assets
	@dbg() { kubectl exec -n $(EDC_NAMESPACE) e2e-transfer-debug -- "$$@"; }; \
	dbgi() { kubectl exec -i -n $(EDC_NAMESPACE) e2e-transfer-debug -- "$$@"; }; \
	mgmt_b=http://$(EDC_MGMT_SVC_B)/management; \
	provider_addr=https://$(EDC_HOSTNAME)/protocol; \
	catalog_req='{"@context":{"@vocab":"https://w3id.org/edc/v0.0.1/ns/"},"@type":"CatalogRequest","counterPartyAddress":"'"$$provider_addr"'","counterPartyId":"$(E2E_PARTICIPANT_DID)","protocol":"dataspace-protocol-http"}'; \
	catalog=$$(dbg curl -sS -X POST "$$mgmt_b/v3/catalog/request" -H "x-api-key: changeit" -H "Content-Type: application/json" -d "$$catalog_req"); \
	echo "catalog fetched ($$(echo "$$catalog" | dbgi jq -c '.["dcat:dataset"] | if type=="array" then length else 1 end' 2>/dev/null || echo '?') dataset(s))"; \
	overall_ok=true; \
	run_scenario() { \
		cd_id="$$1"; expect_state="$$2"; expect_transfer="$$3"; \
		echo ""; echo "=== scenario: $$cd_id (expect negotiation $$expect_state) ==="; \
		offer=$$(echo "$$catalog" | dbgi jq -c --arg cd "$$cd_id" \
			'(.["dcat:dataset"] | if type=="array" then . else [.] end)[] | (.["odrl:hasPolicy"] | if type=="array" then . else [.] end)[] | select((.["@id"] | split(":")[0] | @base64d) == $$cd)' \
			| head -n1); \
		if [ -z "$$offer" ]; then echo "FAIL: no offer for $$cd_id found in participant-b's catalog"; overall_ok=false; return; fi; \
		neg_req=$$(echo "$$offer" | dbgi jq -c --arg addr "$$provider_addr" \
			--arg assigner "$(E2E_PARTICIPANT_DID)" --arg target "e2e-asset-1" \
			'{"@context":{"@vocab":"https://w3id.org/edc/v0.0.1/ns/"},"@type":"ContractRequest","counterPartyAddress":$$addr,"protocol":"dataspace-protocol-http","policy": (. + {"@context":"http://www.w3.org/ns/odrl.jsonld","assigner":$$assigner,"target":$$target})}'); \
		neg_id=$$(dbg curl -sS -X POST "$$mgmt_b/v3/contractnegotiations" -H "x-api-key: changeit" -H "Content-Type: application/json" -d "$$neg_req" | dbgi jq -r '.["@id"]'); \
		if [ -z "$$neg_id" ] || [ "$$neg_id" = "null" ]; then echo "FAIL: negotiation POST did not return an id"; overall_ok=false; return; fi; \
		echo "negotiation $$neg_id started, polling..."; \
		elapsed=0; state=""; \
		while [ $$elapsed -lt $(ASSET_TRANSFER_TIMEOUT) ]; do \
			state=$$(dbg curl -sS "$$mgmt_b/v3/contractnegotiations/$$neg_id" -H "x-api-key: changeit" | dbgi jq -r '.state // .["edc:state"] // empty'); \
			echo "  [$${elapsed}s] state=$$state"; \
			case "$$state" in FINALIZED|TERMINATED) break ;; esac; \
			sleep $(ASSET_TRANSFER_INTERVAL); elapsed=$$((elapsed+$(ASSET_TRANSFER_INTERVAL))); \
		done; \
		if [ "$$state" != "$$expect_state" ]; then echo "FAIL: expected negotiation state $$expect_state, got '$$state'"; overall_ok=false; return; fi; \
		echo "PASS: negotiation reached $$state as expected"; \
		if [ "$$expect_transfer" != "true" ]; then return; fi; \
		agreement_id=$$(dbg curl -sS "$$mgmt_b/v3/contractnegotiations/$$neg_id" -H "x-api-key: changeit" | dbgi jq -r '.contractAgreementId // .["edc:contractAgreementId"]'); \
		xfer_req='{"@context":{"@vocab":"https://w3id.org/edc/v0.0.1/ns/"},"@type":"TransferRequest","protocol":"dataspace-protocol-http","counterPartyAddress":"'"$$provider_addr"'","contractId":"'"$$agreement_id"'","transferType":"HttpData-PULL","dataDestination":{"type":"HttpData"}}'; \
		xfer_id=$$(dbg curl -sS -X POST "$$mgmt_b/v3/transferprocesses" -H "x-api-key: changeit" -H "Content-Type: application/json" -d "$$xfer_req" | dbgi jq -r '.["@id"]'); \
		if [ -z "$$xfer_id" ] || [ "$$xfer_id" = "null" ]; then echo "FAIL: transfer POST did not return an id"; overall_ok=false; return; fi; \
		echo "transfer $$xfer_id started, polling..."; \
		elapsed=0; tstate=""; \
		while [ $$elapsed -lt $(ASSET_TRANSFER_TIMEOUT) ]; do \
			tstate=$$(dbg curl -sS "$$mgmt_b/v3/transferprocesses/$$xfer_id" -H "x-api-key: changeit" | dbgi jq -r '.state // .["edc:state"] // empty'); \
			echo "  [$${elapsed}s] state=$$tstate"; \
			case "$$tstate" in STARTED|COMPLETED) break ;; TERMINATED) break ;; esac; \
			sleep $(ASSET_TRANSFER_INTERVAL); elapsed=$$((elapsed+$(ASSET_TRANSFER_INTERVAL))); \
		done; \
		if [ "$$tstate" != "STARTED" ] && [ "$$tstate" != "COMPLETED" ]; then echo "FAIL: transfer did not reach STARTED/COMPLETED (got '$$tstate')"; overall_ok=false; return; fi; \
		edr=$$(dbg curl -sS "$$mgmt_b/v3/edrs/$$xfer_id/dataaddress" -H "x-api-key: changeit"); \
		endpoint=$$(echo "$$edr" | dbgi jq -r '.endpoint // .["edc:endpoint"]'); \
		token=$$(echo "$$edr" | dbgi jq -r '.authorization // .["edc:authorization"]'); \
		if [ -z "$$endpoint" ] || [ "$$endpoint" = "null" ]; then echo "FAIL: no EDR endpoint returned"; overall_ok=false; return; fi; \
		data=$$(dbg curl -sS --cacert /tmp/ca.pem -H "Authorization: $$token" "$$endpoint"); \
		echo "fetched data: $$data"; \
		case "$$data" in *"hello from e2e-asset-1"*) echo "PASS: transferred data matches expected content" ;; *) echo "FAIL: unexpected transferred data"; overall_ok=false ;; esac; \
	}; \
	check_catalog() { \
		cd_id="$$1"; expect="$$2"; \
		offer=$$(echo "$$catalog" | dbgi jq -c --arg cd "$$cd_id" \
			'(.["dcat:dataset"] | if type=="array" then . else [.] end)[] | (.["odrl:hasPolicy"] | if type=="array" then . else [.] end)[] | select((.["@id"] | split(":")[0] | @base64d) == $$cd)' \
			| head -n1); \
		if [ -n "$$offer" ]; then got=visible; else got=hidden; fi; \
		echo ""; echo "=== catalog: $$cd_id (expect $$expect) ==="; \
		if [ "$$got" = "$$expect" ]; then echo "PASS: offer $$got in participant-b's catalog as expected"; \
		else echo "FAIL: offer $$got in participant-b's catalog, expected $$expect"; overall_ok=false; fi; \
	}; \
	run_scenario e2e-cd-open FINALIZED true; \
	run_scenario e2e-cd-did-b FINALIZED true; \
	run_scenario e2e-cd-did-wrong TERMINATED false; \
	run_scenario e2e-cd-tpl-free FINALIZED false; \
	run_scenario e2e-cd-tpl-member FINALIZED false; \
	run_scenario e2e-cd-tpl-member-neg TERMINATED false; \
	run_scenario e2e-cd-tpl-did-b FINALIZED false; \
	run_scenario e2e-cd-tpl-did-wrong TERMINATED false; \
	check_catalog e2e-cd-tpl-acc-did-b visible; \
	check_catalog e2e-cd-tpl-acc-did-wrong hidden; \
	check_catalog e2e-cd-tpl-acc-member-neg hidden; \
	kubectl delete pod e2e-transfer-debug -n $(EDC_NAMESPACE) --ignore-not-found --wait=false; \
	echo ""; \
	if [ "$$overall_ok" != "true" ]; then echo "verify-asset-exchange: FAILED"; exit 1; fi; \
	echo "verify-asset-exchange: all scenarios passed"

#
# top-level
#

.PHONY: all test-all
all: build images charts-lint e2e
test-all: all
