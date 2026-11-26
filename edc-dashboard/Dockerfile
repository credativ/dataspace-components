# syntax=docker/dockerfile:1
# SPDX-License-Identifier: Apache-2.0

# NOTE: the code doesn't work with node 25.0.0
ARG NODE_VERSION=24.10.0-trixie-slim

# ---------------------------------------------------------------------------
# Stage 1: install all deps and build the SPA + server bundle
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS build
ARG http_proxy
ARG https_proxy
ARG no_proxy
WORKDIR /app

# Install with the lockfile using only the workspace manifests first, so the
# dependency layer is cached across source-only changes.
COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN npm ci

COPY . .
RUN npm run build

# ---------------------------------------------------------------------------
# Stage 2: production-only node_modules (no build tooling)
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS deps
ARG http_proxy
ARG https_proxy
ARG no_proxy
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN npm ci --omit=dev

# ---------------------------------------------------------------------------
# Stage 3: minimal runtime image
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}
ARG APP_USER=edc-dashboard
ARG APP_UID=10100

ENV NODE_ENV=production \
    PORT=8080 \
    WEB_ROOT=/app/web

RUN addgroup --system "$APP_USER" \
 && adduser --system --shell /sbin/nologin --ingroup "$APP_USER" --home /app --uid "$APP_UID" "$APP_USER"

WORKDIR /app

# Production dependencies (hoisted to the workspace root node_modules).
COPY --from=deps /app/node_modules ./node_modules
# Server bundle + its package.json (so Node treats the bundle as ESM).
COPY --from=build /app/packages/server/dist ./packages/server/dist
COPY --from=build /app/packages/server/package.json ./packages/server/package.json
# Versioned DB migrations, applied on startup by the drizzle migrator.
COPY --from=build /app/packages/server/drizzle ./packages/server/drizzle
# Built SPA (index.html + assets), served by the server under BASE_PATH.
COPY --from=build /app/packages/web/dist ./web
# Curated policy-definition templates (may be overridden by a mounted ConfigMap).
COPY --from=build /app/policy-templates ./policy-templates

# Ship the Apache-2.0 license and NOTICE with the image. The files live in
# the repository root, outside this build context: pass it as the named
# context "repo" (docker build --build-context repo=. ...).
COPY --from=repo LICENSE NOTICE.md /licenses/
LABEL org.opencontainers.image.licenses="Apache-2.0"

USER "$APP_USER"

EXPOSE 8080

ENTRYPOINT ["node", "packages/server/dist/index.js"]
