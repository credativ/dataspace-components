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

Releases are tag-based, one tag prefix per component (e.g. `connector-v0.2.0`, `edc-dashboard-v0.1.1`, `chart-connector-v0.1.0`). Maintainers create these tags after merging; pushing a tag triggers the corresponding image/chart publish workflow, which publishes a clean-SemVer-tagged artifact (e.g. image tag `0.2.0`, `+ latest` for final releases).

Every merge to `main` additionally publishes **snapshot** builds of the changed component: images tagged with the short commit SHA (plus a moving `main` tag) and charts versioned `X.Y.Z-main.g<sha>`. See [`docs/versioning.md`](docs/versioning.md) for the full artifact/version overview.

## Security

Do not open a public issue for security vulnerabilities — see [`SECURITY.md`](SECURITY.md).

## License

By contributing, you agree that your contributions will be licensed under the Apache License 2.0 (see [`LICENSE`](LICENSE)).
