# Contributing

Thanks for your interest in contributing to Dataspace Components.

## Getting started

1. Fork the repository and create a feature branch.
2. Make your change in the relevant component directory (`connector/`, `edc-dashboard/`, `seeders/`, `charts/`).
3. Add or update tests where applicable.
4. Open a pull request against `main`.

## Development

Each component builds independently:

| Component | Build |
|---|---|
| `connector/` | `./gradlew build` |
| `edc-dashboard/` | `npm ci` (no test script defined yet) |
| `seeders/*` | `pip install -r requirements.txt` |
| `charts/*` | `helm unittest charts/<chart>`, `ct lint` |

CI runs per component based on which paths changed (see `.github/workflows/`).

Alternatively, `make build`, `make images`, `make charts-lint`, and `make e2e`
run all of the above (plus a real local Kubernetes deploy) fully
containerized — no local JDK/Node/Python/`helm`/`ct` install required, only
Docker (and `kind`/`kubectl`/`helm` for `make e2e`). See
[`docs/local-testing.md`](docs/local-testing.md).

## Commit messages

Use clear, descriptive commit messages. Prefixing with a type (`fix:`, `feat:`, `docs:`, `chore:`) is encouraged but not required.

## Releases and snapshots

Releases are manifest-based: a `releases/<version>.yaml` records which built images belong together, and pushing the `release-<version>` tag runs **Promote release**, which retags the images to the release SemVer and publishes both Helm charts at that version (the charts are pinned in the release commit; there are no separate `chart-*-v*` tags). See [`docs/versioning.md`](docs/versioning.md) and [`releases/README.md`](releases/README.md) for the full procedure.

Every merge to `main` additionally publishes **snapshot** builds of the changed component: images tagged `<UTC timestamp>-<branch>-<short SHA>` (plus a moving `main` tag) and charts versioned `X.Y.Z-<UTC timestamp>.<branch>.g<short SHA>`. See [`docs/versioning.md`](docs/versioning.md) for the full artifact/version overview.

## Security

Do not open a public issue for security vulnerabilities — see [`SECURITY.md`](SECURITY.md).

## License

By contributing, you agree that your contributions will be licensed under the Apache License 2.0 (see [`LICENSE`](LICENSE)).

New source and config files need an `SPDX-License-Identifier: Apache-2.0` header. CI checks this with [`hack/spdx-headers.py`](hack/spdx-headers.py); run `python hack/spdx-headers.py --fix` to add missing headers.
