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
# up, `helm test` liveness probes pass). It does NOT exercise the real
# dataspace business flow (catalog -> negotiation -> transfer) -- that needs
# a real external BaSyx installation (Keycloak, AAS Environment/Registry/
# Discovery) per docs/quick-start.md, which is out of scope to automate here.

IMAGE_TAG      ?= local
IMG_PREFIX     := ghcr.io/credativ/dataspace-components
KIND_CLUSTER   ?= dataspace-components
CORE_NAMESPACE ?= dataspace-core
EDC_NAMESPACE  ?= participant-a
HELM_TIMEOUT   ?= 5m
# Auto-seeding (issuerSeeder/participantSeeder) is on by default in `make e2e`;
# set AUTO_SEED=false to disable it (e.g. `make e2e AUTO_SEED=false`).
AUTO_SEED      ?= true

# In-cluster Service DNS + port for the seeder Jobs to reach the identity/admin
# APIs directly, bypassing Ingress (none is deployed by this Makefile). Ports
# come from each chart's Service definition (identity-hub: identity=7081;
# issuerservice: identity=10015, issueradmin=10013).
IDENTITY_HUB_SVC := edc-edc-connector-identity-hub.$(EDC_NAMESPACE).svc.cluster.local:7081
ISSUER_SVC       := dataspace-core.$(CORE_NAMESPACE).svc.cluster.local:10015
ISSUER_ADMIN_SVC := dataspace-core.$(CORE_NAMESPACE).svc.cluster.local:10013
E2E_PARTICIPANT_DID := did:web:participant-a.e2e.local
E2E_ISSUER_DID       := did:web:dataspace-core.example.com:issuer

GRADLE_IMAGE := eclipse-temurin:17
NODE_IMAGE   := node:24.10.0-trixie-slim
PYTHON_IMAGE := python:3.12-slim
CT_IMAGE     := quay.io/helmpack/chart-testing:v3.14.0

GRADLE_CACHE_VOLUME := dataspace-components-gradle-cache
CT_CACHE_VOLUME      := dataspace-components-ct-cache

SEEDERS := issuer-seeder participant-seeder provider-seeder

DOCKER_RUN := docker run --rm

.PHONY: help
help:
	@echo "Targets:"
	@echo "  build          Build connector (Gradle), dashboard (npm), seeders (pip) - fully containerized"
	@echo "  images         Build the 6 deployable Docker images locally, tag :$(IMAGE_TAG)"
	@echo "  charts-lint    Lint + unittest the Helm charts (ct, helm-unittest, required-values)"
	@echo "  e2e            Spin up a local kind cluster, deploy dataspace-core + connector charts with"
	@echo "                 the freshly-built local images, run 'helm test' (Layer 2 health checks only)"
	@echo "  e2e-clean      Tear down the local kind cluster"
	@echo "  all/test-all   build images charts-lint e2e"
	@echo ""
	@echo "Vars (override with make VAR=value ...):"
	@echo "  IMAGE_TAG=$(IMAGE_TAG) KIND_CLUSTER=$(KIND_CLUSTER) CORE_NAMESPACE=$(CORE_NAMESPACE)"
	@echo "  EDC_NAMESPACE=$(EDC_NAMESPACE) HELM_TIMEOUT=$(HELM_TIMEOUT) AUTO_SEED=$(AUTO_SEED)"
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
	$(DOCKER_RUN) \
		-v "$(CURDIR)/dashboard:/workspace" \
		-w /workspace \
		$(NODE_IMAGE) \
		npm ci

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
# images - the 6 images that are ever actually published/deployed.
# Deliberately excludes registrationservice (dead, not in any publish
# workflow or chart), provider-seeder (no Dockerfile), and */web/Dockerfile
# (unused companion UIs).
#

.PHONY: images image-connector image-identity-hub image-issuerservice \
        image-dashboard image-issuer-seeder image-participant-seeder

images: image-connector image-identity-hub image-issuerservice \
        image-dashboard image-issuer-seeder image-participant-seeder

# The three Java runtime images copy a prebuilt jar (ARG JAR=...), so they
# depend on the containerized Gradle build above having produced it first.
# Build context is always connector/ (never the module subdir) - Dockerfile
# COPY paths are relative to that root.

image-connector: build check-docker
	docker build -f connector/Dockerfile -t $(IMG_PREFIX)/connector:$(IMAGE_TAG) connector

image-identity-hub: build check-docker
	docker build -f connector/identity-hub/src/main/docker/Dockerfile \
		-t $(IMG_PREFIX)/identity-hub:$(IMAGE_TAG) connector

image-issuerservice: build check-docker
	docker build -f connector/issuerservice/src/main/docker/Dockerfile \
		-t $(IMG_PREFIX)/issuerservice:$(IMAGE_TAG) connector

# dashboard and the two seeders run their own npm ci / pip install *inside*
# their Dockerfile - already fully self-contained, no build pre-step needed.

image-dashboard: check-docker
	docker build -f dashboard/Dockerfile -t $(IMG_PREFIX)/dashboard:$(IMAGE_TAG) dashboard

image-issuer-seeder: check-docker
	docker build -f seeders/issuer-seeder/Dockerfile \
		-t $(IMG_PREFIX)/issuer-seeder:$(IMAGE_TAG) seeders/issuer-seeder

image-participant-seeder: check-docker
	docker build -f seeders/participant-seeder/Dockerfile \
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
		helm repo add hashicorp https://helm.releases.hashicorp.com >/dev/null 2>&1 || true; \
		helm repo add jaegertracing https://jaegertracing.github.io/helm-charts >/dev/null 2>&1 || true; \
		helm repo update hashicorp jaegertracing"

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

.PHONY: e2e e2e-clean kind-cluster kind-load cluster-prereqs cnpg-operator \
        mongo-operator deploy-core deploy-connector helm-test-core helm-test-connector

e2e: check-tools images kind-cluster kind-load cluster-prereqs charts-deps \
     deploy-core deploy-connector helm-test-core helm-test-connector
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
	kind load docker-image $(IMG_PREFIX)/dashboard:$(IMAGE_TAG)          --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/issuer-seeder:$(IMAGE_TAG)      --name $(KIND_CLUSTER)
	kind load docker-image $(IMG_PREFIX)/participant-seeder:$(IMAGE_TAG) --name $(KIND_CLUSTER)

e2e-clean: check-tools
	kind delete cluster --name $(KIND_CLUSTER)

cluster-prereqs: kind-cluster cnpg-operator mongo-operator

# Cluster-scoped, install once. Needed because both
# charts/connector/templates/identityHub/postgres.cluster.yaml and
# charts/dataspace-core/templates/postgres.cluster.yaml create
# postgresql.cnpg.io/v1 Cluster resources.
cnpg-operator: kind-cluster
	helm repo add cnpg https://cloudnative-pg.github.io/charts >/dev/null 2>&1 || true
	helm repo update cnpg
	helm upgrade --install cnpg cnpg/cloudnative-pg \
		--namespace cnpg-system --create-namespace \
		--wait --timeout $(HELM_TIMEOUT)

# Needed in EDC_NAMESPACE because edcSystem.enabled=true creates a
# MongoDBCommunity CR there. CRDs are installed once cluster-wide; skipped
# on subsequent (re-)runs if they already exist.
mongo-operator: kind-cluster
	helm repo add mongodb https://mongodb.github.io/helm-charts >/dev/null 2>&1 || true
	helm repo update mongodb
	kubectl create namespace $(EDC_NAMESPACE) --dry-run=client -o yaml | kubectl apply -f -
	@if kubectl get crd mongodbcommunity.mongodbcommunity.mongodb.com >/dev/null 2>&1; then \
		crds=false; else crds=true; fi; \
	helm upgrade --install community-operator mongodb/community-operator \
		--namespace $(EDC_NAMESPACE) \
		--set community-operator-crds.enabled=$$crds \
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
		--set ingress.tls=false \
		--set issuerSeeder.ingress.enabled=false \
		--set issuerSeeder.ingress.hostname=$(ISSUER_SVC) \
		--set issuerSeeder.adminDomain=http://$(ISSUER_ADMIN_SVC) \
		--wait --timeout $(HELM_TIMEOUT)

deploy-connector: charts-deps cluster-prereqs deploy-core
	helm upgrade --install edc charts/connector \
		--namespace $(EDC_NAMESPACE) --create-namespace \
		-f charts/connector/values/values.e2e.yaml \
		--set image.tag=$(IMAGE_TAG) \
		--set identityHub.image.tag=$(IMAGE_TAG) \
		--set edcSystem.enabled=true \
		--set edcSystem.image.tag=$(IMAGE_TAG) \
		--set edcSystem.mongodb.password=changeit \
		--set participantSeeder.enabled=true \
		--set participantSeeder.image.tag=$(IMAGE_TAG) \
		--set participantSeeder.autoSeed.enabled=$(AUTO_SEED) \
		--set edc.participent_id=$(E2E_PARTICIPANT_DID) \
		--set participantSeeder.issuerDID=$(E2E_ISSUER_DID) \
		--set identityHub.ingress.hostname=$(IDENTITY_HUB_SVC) \
		--set identityHub.ingress.tls=false \
		--set ingress.enabled=false \
		--wait --timeout $(HELM_TIMEOUT)

helm-test-core: deploy-core
	helm test dataspace-core -n $(CORE_NAMESPACE) --logs --timeout $(HELM_TIMEOUT)

helm-test-connector: deploy-connector
	helm test edc -n $(EDC_NAMESPACE) --logs --timeout $(HELM_TIMEOUT)

#
# top-level
#

.PHONY: all test-all
all: build images charts-lint e2e
test-all: all
