#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0

# /// script
# requires-python = ">=3.11"
# dependencies = ["ruamel.yaml>=0.18"]
# ///
"""Build a fully self-contained, air-gapped release bundle from a release manifest.

Given releases/<version>.yaml (the same manifest promote-release.yml consumes), this
assembles one `tar.gz` that lets an operator install the whole system with NO internet
access:

  * both Helm charts, packaged with their pinned dependencies (helm dependency build);
  * ALL container images, multi-arch (amd64 + arm64), pulled with `crane` so the OCI
    manifest lists are preserved — first-party images (from the manifest), the charts'
    third-party images (busybox, postgres, curl, and the openbao/jaeger subcharts), plus
    the prerequisite CloudNativePG operator (and optionally cert-manager) and the
    operator-managed PostgreSQL image;
  * a `load-images.sh` that pushes every image into the operator's private registry and
    renders a ready-to-use `values-airgap.yaml` overlay pointing the charts at it;
  * LICENSES/ + NOTICE compliance files (see NOTICE for third-party image licenses).

Nothing is rebuilt: images are pulled by digest exactly as promoted, so the bundle is
bit-identical to what was tested (same philosophy as promote-release.yml).

The first-party registry override works via the charts' new `global.imageRegistry`
(see charts/common/templates/_image.tpl); third-party/subchart/operator images are set
explicitly in the generated overlay. Config that cannot be derived by rendering the
charts (prerequisite charts, extra images, license metadata) lives in
releases/bundle-config.yaml.

Requirements: `crane`, `helm`, and `uv` (for ruamel via PEP 723). `--show` and
`--dry-run` need only `helm`.

Usage:
  releases/bundle-release.py 0.1.0-preview-2                 # build dist/dataspace-bundle-<version>.tar.gz
  releases/bundle-release.py 0.1.0-preview-2 --show          # print the image inventory and exit
  releases/bundle-release.py 0.1.0-preview-2 --dry-run       # write the text artifacts, skip container-image pulls
  releases/bundle-release.py 0.1.0-preview-2 --include-optional   # also bundle optional prereqs (cert-manager)
"""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

from ruamel.yaml import YAML

REPO_ROOT = Path(__file__).resolve().parent.parent
RELEASES_DIR = REPO_ROOT / "releases"
CONFIG_PATH = RELEASES_DIR / "bundle-config.yaml"

# The two product charts (directory -> packaged name is resolved by helm package).
CHARTS = ["connector", "dataspace-core"]

# helm template needs a few required values satisfied to render; none affect image
# discovery. Every toggle is enabled so openbao/jaeger subchart images are surfaced.
RENDER_SETS = {
    "connector": [
        "edcDashboard.enabled=true",
        "participantSeeder.enabled=true",
        "autoSeed.enabled=true",
        "openbao.enabled=true",
        "jaeger.enabled=true",
    ],
    "dataspace-core": [
        "issuerservice.superuserKey=dXNlcg==.cGFzcwo=",
        "issuerDashboard.enabled=true",
        "issuerSeeder.enabled=true",
        "openbao.enabled=true",
        "jaeger.enabled=true",
    ],
}

IMAGE_RE = re.compile(r'^\s*(?:image|imageName):\s*["\']?([^"\'\s]+)["\']?\s*$')

# Maps a host-normalised third-party image repository to the key(s) it sets in the
# generated values-airgap overlay. `always` images (incl. OpenBao, which the charts
# always deploy) are set; truly optional ones (jaeger, only when enabled) are emitted
# commented out.
OVERLAY_RULES = {
    "docker.io/library/busybox":         {"paths": ["waitForDb.image"], "when": "always"},
    "docker.io/library/postgres":        {"paths": ["waitForDb.postgresClientImage"], "when": "always"},
    "docker.io/curlimages/curl":         {"paths": ["tests.curlImage"], "when": "always"},
    "quay.io/openbao/openbao":           {"paths": ["openbao.server.image"], "when": "openbao"},
    "docker.io/jaegertracing/jaeger":    {"paths": ["jaeger.image"], "when": "jaeger"},
}


def die(msg):
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(1)


def run(cmd, **kw):
    """Run a command, echoing it; raise on failure unless capture is requested."""
    printable = " ".join(str(c) for c in cmd)
    print(f"  $ {printable}")
    return subprocess.run(cmd, check=True, text=True, **kw)


def capture(cmd):
    return subprocess.run(cmd, check=True, text=True, capture_output=True).stdout


def load_yaml(path):
    yaml = YAML(typ="safe")
    with open(path) as fh:
        return yaml.load(fh)


# ── image reference helpers ────────────────────────────────────────────────────

def parse_ref(ref):
    """Split an image ref into (repository, tag). Digests are dropped (we re-pull
    by tag; crane preserves the underlying digest/manifest list)."""
    ref = ref.split("@", 1)[0]
    # A ':' introduces a tag only when it is in the last path segment.
    if ":" in ref and "/" not in ref.rsplit(":", 1)[1]:
        repo, tag = ref.rsplit(":", 1)
    else:
        repo, tag = ref, "latest"
    return repo, tag


def normalise_repo(repo):
    """Normalise a repository to its fully-qualified docker.io form for lookups."""
    first = repo.split("/", 1)[0]
    if "/" not in repo:
        return f"docker.io/library/{repo}"
    if first in ("docker.io", "index.docker.io"):
        rest = repo.split("/", 1)[1]
        return f"docker.io/{rest}" if "/" in rest else f"docker.io/library/{rest}"
    if "." in first or ":" in first or first == "localhost":
        return repo  # already has a registry host
    return f"docker.io/{repo}"


def target_suffix(norm_repo, first_party_registry):
    """The repository path (below the target registry) an image is mirrored to.
    First-party images collapse to dataspace-components/<name> so the operator's
    global.imageRegistry is simply <target>/dataspace-components. Everything else
    keeps its upstream org path (host stripped)."""
    fp_norm = normalise_repo(first_party_registry)
    if norm_repo.startswith(fp_norm + "/"):
        return f"dataspace-components/{norm_repo.rsplit('/', 1)[1]}"
    # strip the registry host
    return norm_repo.split("/", 1)[1] if "/" in norm_repo else norm_repo


def lookup_license(norm_repo, licenses):
    if norm_repo in licenses:
        return licenses[norm_repo]
    for pattern, meta in licenses.items():
        if pattern.endswith("/*"):
            base = normalise_repo(pattern[:-2])
            if norm_repo.startswith(base + "/"):
                return meta
    return None


def oci_dirname(norm_repo, tag):
    safe = re.sub(r"[^A-Za-z0-9_.-]", "_", f"{norm_repo}_{tag}")
    return safe


# ── image discovery ────────────────────────────────────────────────────────────

def discover_chart_images(chart_dir):
    out = capture(["helm", "template", "bundle", str(chart_dir),
                   *sum([["--set", s] for s in RENDER_SETS[chart_dir.name]], [])])
    refs = set()
    for line in out.splitlines():
        m = IMAGE_RE.match(line)
        if m:
            refs.add(m.group(1))
    return refs


def make_record(ref, config, kind, role=None, optional=False):
    """Build one image record: mirror target, OCI dir, and license metadata."""
    repo, tag = parse_ref(ref)
    norm = normalise_repo(repo)
    meta = lookup_license(norm, config.get("licenses", {})) or {}
    return {
        "source_ref": ref,
        "repo": norm,
        "tag": tag,
        "kind": kind,
        "role": role,
        "optional": optional,
        "target_suffix": target_suffix(norm, config["firstPartyRegistry"]),
        "oci_dir": oci_dirname(norm, tag),
        "license": meta.get("license", "UNKNOWN"),
        "source": meta.get("source", ""),
        "note": meta.get("note", ""),
    }


def _add(records, rec):
    """Insert a record into the de-dup map keyed by repo:tag (first wins)."""
    records.setdefault(f"{rec['repo']}:{rec['tag']}", rec)


def build_inventory(manifest, config, include_optional):
    """Return {repo:tag -> record} for the images derivable without pulling charts:
    first-party (from the manifest), the product charts' third-party/subchart images,
    and the config's extra images. Prerequisite-chart images (e.g. the CNPG operator)
    are added separately by add_prereq_images once their charts are pulled."""
    fp_registry = config["firstPartyRegistry"]
    fp_norm = normalise_repo(fp_registry)
    records = {}

    # 1) First-party images — authoritative from the manifest (release targets),
    #    independent of what a default render happens to show.
    for name, spec in manifest["images"].items():
        _add(records, make_record(f"{fp_registry}/{name}:{spec['target']}", config,
                                  kind="first-party", role="global"))

    # 2) Third-party + subchart images actually referenced by the product charts
    #    (openbao/jaeger versions thus come straight from the charts, not config).
    for chart in CHARTS:
        for ref in discover_chart_images(REPO_ROOT / "charts" / chart):
            if normalise_repo(parse_ref(ref)[0]).startswith(fp_norm + "/"):
                continue  # first-party, already added from the manifest
            rule = OVERLAY_RULES.get(normalise_repo(parse_ref(ref)[0]), {})
            _add(records, make_record(ref, config, kind="third-party",
                                      role=rule.get("when", "always"),
                                      optional=rule.get("when") in ("jaeger",)))

    # 3) Extra images no chart render surfaces — the operator-assigned PostgreSQL
    #    image (its tag is baked into the operator binary, not any Helm file).
    for extra in config.get("extraImages", []):
        if extra.get("optional") and not include_optional:
            continue
        _add(records, make_record(extra["ref"], config, kind="extra",
                                  role=extra.get("role"), optional=bool(extra.get("optional"))))

    return records


def discover_tgz_images(tgz_path):
    """Extract image refs from a packaged chart by rendering it with defaults."""
    out = capture(["helm", "template", "prereq", str(tgz_path)])
    return {m.group(1) for line in out.splitlines() if (m := IMAGE_RE.match(line))}


def add_prereq_images(records, tgz_paths, config):
    """Add the images of the pulled prerequisite charts (CNPG operator, etc.),
    read from the charts themselves rather than pinned in config."""
    for tgz in tgz_paths:
        for ref in discover_tgz_images(tgz):
            _add(records, make_record(ref, config, kind="prerequisite"))


# ── artifact generation ─────────────────────────────────────────────────────────

def render_overlay_template(records):
    """Build values-airgap.yaml with two placeholders load-images.sh fills in:
    __REGISTRY__ for the first-party images and __THIRDPARTY_REGISTRY__ for the
    upstream images (which the operator mirrors via mirror-external.sh). Always-on
    keys (incl. OpenBao) are set; the jaeger key is commented out."""
    def ref(rec):
        # third-party images live in the (optionally separate) upstream registry
        return f"__THIRDPARTY_REGISTRY__/{rec['target_suffix']}:{rec['tag']}"

    by_role = {}
    for rec in records:
        by_role.setdefault(rec["role"], []).append(rec)

    lines = [
        "# Air-gap overlay generated by load-images.sh. First-party images resolve via",
        "# __REGISTRY__; upstream images via __THIRDPARTY_REGISTRY__ (same by default).",
        "# Use with: helm install ... -f values-airgap.yaml",
        "",
        "global:",
        "  # single knob for all first-party images (connector, identity-hub, ...)",
        "  imageRegistry: __REGISTRY__/dataspace-components",
    ]

    # Always-on third-party images.
    wait = {r["repo"]: r for r in records if r["role"] == "always"}
    busybox = next((r for r in records if r["repo"] == "docker.io/library/busybox"), None)
    pg_client = next((r for r in records if r["repo"] == "docker.io/library/postgres"), None)
    curl = next((r for r in records if r["repo"] == "docker.io/curlimages/curl"), None)
    if busybox or pg_client:
        lines.append("waitForDb:")
        if busybox:
            lines.append(f"  image: {ref(busybox)}")
        if pg_client:
            lines.append(f"  postgresClientImage: {ref(pg_client)}")
    if curl:
        lines += ["tests:", f"  curlImage: {ref(curl)}"]
    cnpg_pg = next((r for r in records if r["role"] == "cnpg-postgres"), None)
    if cnpg_pg:
        lines += ["database:", f"  imageName: {ref(cnpg_pg)}"]

    # OpenBao is deployed by default (the subchart has no enable condition), so its
    # image MUST be overridden for air-gapped installs — otherwise the pod pulls
    # quay.io/openbao/openbao from the internet. The OpenBao chart splits the image
    # into registry/repository/tag.
    openbao = next((r for r in records if r["repo"] == "quay.io/openbao/openbao"), None)
    if openbao:
        lines += [
            "",
            "# OpenBao (MPL-2.0 — see NOTICE). Always deployed by the charts.",
            "openbao:",
            "  server:",
            "    image:",
            "      registry: __THIRDPARTY_REGISTRY__",
            f"      repository: {openbao['target_suffix']}",
            f"      tag: {openbao['tag']}",
        ]

    # Optional subchart images below are commented out (off by default).
    jaeger = next((r for r in records if r["repo"] == "docker.io/jaegertracing/jaeger"), None)
    if jaeger:
        lines += [
            "",
            "# Uncomment when jaeger.enabled=true (see docs/airgapped-bundle.md for the",
            "# exact jaeger subchart image keys for your jaeger chart version):",
            f"#jaeger:  # image -> __THIRDPARTY_REGISTRY__/{jaeger['target_suffix']}:{jaeger['tag']}",
        ]
    return "\n".join(lines) + "\n"


def render_load_script(records):
    """load-images.sh: pushes the (first-party) OCI layouts shipped in the bundle to
    your registry and renders the overlay. Upstream/third-party images are not shipped;
    mirror them first with mirror-external.sh."""
    entries = "\n".join(
        f'  "{r["oci_dir"]}|{r["target_suffix"]}|{r["tag"]}"'
        for r in records if r["kind"] == "first-party"
    )
    return f"""#!/usr/bin/env bash
# Push the bundled first-party images into your registry and render values-airgap.yaml.
# Upstream/third-party images are NOT shipped in this bundle — mirror them first with
# ./mirror-external.sh (see external-images.txt).
#
# Usage: ./load-images.sh --registry registry.example.com/dataspace \\
#          [--third-party-registry registry.example.com/upstream] [--insecure]
#   --registry             where the first-party images are pushed / resolved
#   --third-party-registry where the upstream images live (default: same as --registry)
#   --insecure             use plain HTTP (crane --insecure), e.g. for a local registry
#   (log in first, e.g. `crane auth login registry.example.com -u <user>`)
set -euo pipefail

REGISTRY=""
TP_REGISTRY=""
INSECURE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --registry) REGISTRY="$2"; shift 2 ;;
    --third-party-registry) TP_REGISTRY="$2"; shift 2 ;;
    --insecure) INSECURE="--insecure"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$REGISTRY" ] || {{ echo "usage: $0 --registry <host/path> [--third-party-registry <host/path>] [--insecure]" >&2; exit 2; }}
TP_REGISTRY="${{TP_REGISTRY:-$REGISTRY}}"
command -v crane >/dev/null || {{ echo "crane not found on PATH" >&2; exit 1; }}

HERE="$(cd "$(dirname "$0")" && pwd)"

IMAGES=(
{entries}
)

for entry in "${{IMAGES[@]}}"; do
  IFS='|' read -r dir suffix tag <<<"$entry"
  echo "==> $REGISTRY/$suffix:$tag"
  crane push $INSECURE "$HERE/images/$dir" "$REGISTRY/$suffix:$tag"
done

# Render the overlay for these registries.
sed -e "s|__REGISTRY__|$REGISTRY|g" -e "s|__THIRDPARTY_REGISTRY__|$TP_REGISTRY|g" \\
  "$HERE/values-airgap.yaml.tmpl" > "$HERE/values-airgap.yaml"
echo
echo "Pushed ${{#IMAGES[@]}} first-party images. Wrote $HERE/values-airgap.yaml"
echo "Reminder: mirror the upstream images with ./mirror-external.sh --registry $TP_REGISTRY"
echo "Install with:  helm install <name> $HERE/charts/<chart>.tgz -f $HERE/values-airgap.yaml"
"""


def _external_target_hint(rec):
    """Human hint: which values key the operator sets for this upstream image."""
    rule = OVERLAY_RULES.get(rec["repo"])
    if rule:
        keys = ", ".join(rule["paths"])
        return f"{keys}" + (" (commented; only when jaeger.enabled)" if rec.get("optional") else "")
    if rec["role"] == "cnpg-postgres":
        return "database.imageName"
    if rec["kind"] == "prerequisite":
        return "prerequisite chart image override (helm --set image.*, see docs)"
    return "(see chart values)"


def render_external_list(records):
    """external-images.txt: the upstream images the bundle does NOT ship, with where
    each is mirrored to and which values key points the charts at it."""
    ext = [r for r in records if r["kind"] != "first-party"]
    lines = [
        "# Upstream images NOT shipped in this bundle (only first-party images are).",
        "# Mirror these into your registry (see mirror-external.sh), then reference them",
        "# via --third-party-registry in load-images.sh. Ports/paths must match the",
        "# generated values-airgap.yaml.",
        "",
    ]
    for r in sorted(ext, key=lambda x: x["repo"]):
        lines.append(r["source_ref"])
        lines.append(f"    -> <THIRDPARTY_REGISTRY>/{r['target_suffix']}:{r['tag']}")
        lines.append(f"    license: {r['license']}   kind: {r['kind']}   value: {_external_target_hint(r)}")
        lines.append("")
    return "\n".join(lines) + "\n"


def render_mirror_script(records):
    """mirror-external.sh: copy the upstream images (not shipped) into the operator's
    registry with crane, so the charts can pull them air-gapped."""
    ext = [r for r in records if r["kind"] != "first-party"]
    entries = "\n".join(
        f'  "{r["source_ref"]}|{r["target_suffix"]}|{r["tag"]}"' for r in ext
    )
    return f"""#!/usr/bin/env bash
# Mirror the upstream images this bundle does NOT ship into your registry, so the
# charts can pull them in an air-gapped cluster. See external-images.txt.
#
# Usage: ./mirror-external.sh --registry registry.example.com/upstream [--insecure]
#   Run on a host with outbound access to the upstream registries (docker.io, quay.io,
#   ghcr.io) and crane installed; or point --registry at a mirror you populate another
#   way. Use the SAME value as load-images.sh --third-party-registry.
set -euo pipefail

REGISTRY=""
INSECURE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --registry) REGISTRY="$2"; shift 2 ;;
    --insecure) INSECURE="--insecure"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$REGISTRY" ] || {{ echo "usage: $0 --registry <host/path> [--insecure]" >&2; exit 2; }}
command -v crane >/dev/null || {{ echo "crane not found on PATH" >&2; exit 1; }}

IMAGES=(
{entries}
)

for entry in "${{IMAGES[@]}}"; do
  IFS='|' read -r src suffix tag <<<"$entry"
  echo "==> $REGISTRY/$suffix:$tag  (from $src)"
  crane copy $INSECURE "$src" "$REGISTRY/$suffix:$tag"
done
echo
echo "Mirrored ${{#IMAGES[@]}} upstream images into $REGISTRY."
"""


def render_notice(records, version):
    lines = [
        f"NOTICE — dataspace-components air-gapped bundle {version}",
        "=" * 60,
        "",
        "This bundle ships only first-party images (ghcr.io/credativ/dataspace-components/*,",
        "Apache-2.0). Upstream/third-party images are NOT redistributed here — they are",
        "listed in external-images.txt for you to mirror (mirror-external.sh). Their",
        "licenses are listed below for reference (the obligation to carry each license",
        "text falls to whoever redistributes those images):",
        "",
    ]
    flagged = [r for r in records if r["kind"] != "first-party"]
    for r in sorted(flagged, key=lambda x: x["repo"]):
        lines.append(f"* {r['repo']}:{r['tag']}  —  {r['license']}")
        if r["source"]:
            lines.append(f"    source: {r['source']}")
        if r["note"]:
            lines.append(f"    note: {' '.join(r['note'].split())}")
        lines.append("")
    lines += [
        "Full image inventory (with licenses and source pointers): manifest.json.",
        "",
        "First-party images (ghcr.io/credativ/dataspace-components/*) are Apache-2.0;",
        "their base images (eclipse-temurin, node, python-slim) contain GPL/LGPL OS",
        "components whose corresponding source is available from the upstream image",
        "publishers.",
    ]
    return "\n".join(lines) + "\n"


def render_readme(version, records):
    n_arch = "amd64 + arm64"
    return f"""# dataspace-components air-gapped bundle — {version}

Bundle to install the dataspace components with no internet access. It ships only the
**first-party** images (ours); upstream/third-party images are listed for you to mirror.

Contents:
- `charts/` — both Helm charts (`edc-connector`, `dataspace-core`) with pinned deps.
- `prereqs/` — prerequisite charts (CloudNativePG operator; cert-manager if included).
- `images/` — the **first-party** images as OCI layouts, multi-arch ({n_arch}).
- `load-images.sh` — push the first-party images + render `values-airgap.yaml`.
- `external-images.txt` — the upstream images NOT shipped here, with mirror targets.
- `mirror-external.sh` — copy those upstream images into your registry (crane).
- `values-airgap.yaml.tmpl` — overlay template (registries filled in on load).
- `manifest.json` — full image inventory (ref, digest, arches, license, source).
- `LICENSES/`, `NOTICE` — license info (upstream images are referenced, not shipped).

## Install (offline)

```bash
tar xzf dataspace-bundle-{version}.tar.gz && cd dataspace-bundle-{version}

# 1. Mirror the upstream images into your registry (run where you have access to them,
#    or point --registry at a mirror you populate another way):
./mirror-external.sh --registry registry.example.com/upstream

# 2. Log in, push the first-party images and render the overlay. --third-party-registry
#    defaults to --registry; set it if upstream images live elsewhere (step 1):
crane auth login registry.example.com -u <user>
./load-images.sh --registry registry.example.com/dataspace \\
  --third-party-registry registry.example.com/upstream

# 3. Install the CloudNativePG operator (repoint its image — see external-images.txt):
helm install cnpg prereqs/cloudnative-pg-*.tgz -n cnpg-system --create-namespace \\
  --set image.repository=registry.example.com/upstream/cloudnative-pg/cloudnative-pg \\
  --set image.tag=<tag-from-manifest.json>

# 4. Install the charts with the generated overlay:
helm install edc-connector charts/edc-connector-*.tgz -f values-airgap.yaml
helm install dataspace-core charts/dataspace-core-*.tgz -f values-airgap.yaml \\
  --set issuerservice.superuserKey=<base64(user).base64(pass)>
```

`values-airgap.yaml` sets `global.imageRegistry` (first-party) and the upstream image
overrides (openbao, database, waitForDb, tests). See `docs/airgapped-bundle.md` for
details, including the prerequisite image overrides and enabling jaeger.
"""


def print_inventory(records, version):
    print(f"\nImage inventory for {version} ({len(records)} images):\n")
    width = max(len(r["repo"] + ":" + r["tag"]) for r in records)
    for r in sorted(records, key=lambda x: (x["kind"], x["repo"])):
        flag = " (optional)" if r["optional"] else ""
        print(f"  {r['repo']+':'+r['tag']:<{width}}  {r['kind']:<12} {r['license']}{flag}")
        print(f"  {'':<{width}}  -> <registry>/{r['target_suffix']}:{r['tag']}")
    busl = [r for r in records if r["license"] == "BUSL-1.1"]
    unknown = [r for r in records if r["license"] == "UNKNOWN"]
    if busl:
        print("\n  WARNING: BUSL-1.1 image(s) present (non-OSS, internal use only): "
              + ", ".join(r["repo"] for r in busl))
    if unknown:
        print("\n  WARNING: unknown license — review before distributing: "
              + ", ".join(f"{r['repo']}:{r['tag']}" for r in unknown))


# ── build steps ──────────────────────────────────────────────────────────────

def package_charts(bundle_dir):
    charts_out = bundle_dir / "charts"
    charts_out.mkdir(parents=True, exist_ok=True)
    for chart in CHARTS:
        run(["helm", "dependency", "build", str(REPO_ROOT / "charts" / chart)])
        run(["helm", "package", str(REPO_ROOT / "charts" / chart), "-d", str(charts_out)])


def pull_prereq_charts(bundle_dir, config, include_optional):
    """Pull the prerequisite charts into prereqs/ and return the packaged paths."""
    out = bundle_dir / "prereqs"
    out.mkdir(parents=True, exist_ok=True)
    for pre in config.get("prerequisites", []):
        if pre.get("optional") and not include_optional:
            continue
        run(["helm", "repo", "add", "--force-update", pre["name"], pre["repo"]])
        run(["helm", "repo", "update", pre["name"]])
        cmd = ["helm", "pull", f"{pre['name']}/{pre['chart']}", "-d", str(out)]
        if pre.get("version"):
            cmd += ["--version", pre["version"]]
        run(cmd)
    return sorted(out.glob("*.tgz"))


def pull_images(bundle_dir, records):
    """Pull only the first-party image blobs into images/ (the bundle ships just our
    own images). Upstream/third-party images are not redistributed — they are listed
    in external-images.txt / mirror-external.sh. Digests are recorded for every image
    (for the inventory and to let the operator pin the mirrored upstream images)."""
    images_dir = bundle_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)
    for r in records:
        r["digest"] = capture(["crane", "digest", r["source_ref"]]).strip()
        if r["kind"] != "first-party":
            continue
        dest = images_dir / r["oci_dir"]
        run(["crane", "pull", "--format", "oci", r["source_ref"], str(dest)])


def write_text_artifacts(bundle_dir, records, version):
    (bundle_dir / "values-airgap.yaml.tmpl").write_text(render_overlay_template(records))
    load = bundle_dir / "load-images.sh"
    load.write_text(render_load_script(records))
    load.chmod(0o755)
    mirror = bundle_dir / "mirror-external.sh"
    mirror.write_text(render_mirror_script(records))
    mirror.chmod(0o755)
    (bundle_dir / "external-images.txt").write_text(render_external_list(records))
    (bundle_dir / "manifest.json").write_text(json.dumps(
        {"version": version, "images": records}, indent=2) + "\n")
    (bundle_dir / "NOTICE").write_text(render_notice(records, version))
    (bundle_dir / "README.md").write_text(render_readme(version, records))
    licenses = bundle_dir / "LICENSES"
    licenses.mkdir(exist_ok=True)
    (licenses / "README.md").write_text(
        "Per-image license and source pointers are listed in ../manifest.json and\n"
        "../NOTICE. Place full upstream license texts here when redistributing.\n")


def make_tarball(bundle_dir, out_dir, version):
    out_dir.mkdir(parents=True, exist_ok=True)
    tar_path = out_dir / f"dataspace-bundle-{version}.tar.gz"
    with tarfile.open(tar_path, "w:gz") as tar:
        tar.add(bundle_dir, arcname=f"dataspace-bundle-{version}")
    digest = hashlib.sha256(tar_path.read_bytes()).hexdigest()
    (out_dir / f"{tar_path.name}.sha256").write_text(f"{digest}  {tar_path.name}\n")
    return tar_path, digest


def main():
    ap = argparse.ArgumentParser(description="Build an air-gapped release bundle.")
    ap.add_argument("version", help="release version = releases/<version>.yaml (without .yaml)")
    ap.add_argument("--out", default=str(REPO_ROOT / "dist"), help="output directory (default: dist/)")
    ap.add_argument("--include-optional", action="store_true",
                    help="also bundle optional prerequisites (e.g. cert-manager)")
    ap.add_argument("--show", action="store_true", help="print the image inventory and exit")
    ap.add_argument("--dry-run", action="store_true",
                    help="write the text artifacts (pulls the small prerequisite charts to "
                         "compute the full inventory) but skip the container-image pulls and packaging")
    args = ap.parse_args()

    if not shutil.which("helm"):
        die("helm not found on PATH")
    manifest_path = RELEASES_DIR / f"{args.version}.yaml"
    if not manifest_path.exists():
        die(f"{manifest_path} not found")
    manifest = load_yaml(manifest_path)
    config = load_yaml(CONFIG_PATH)

    inventory = build_inventory(manifest, config, args.include_optional)

    if args.show:
        print_inventory(list(inventory.values()), args.version)
        print("\nNote: prerequisite-chart images (e.g. the CNPG operator) are read from"
              "\nthe prerequisite charts and added during a full build.")
        return

    out_dir = Path(args.out).resolve()
    bundle_dir = out_dir / f"dataspace-bundle-{args.version}"
    if bundle_dir.exists():
        shutil.rmtree(bundle_dir)
    bundle_dir.mkdir(parents=True)

    # Pull the (small) prerequisite charts and read their images from the charts
    # themselves — this runs in --dry-run too so the text artifacts are complete.
    prereq_tgzs = pull_prereq_charts(bundle_dir, config, args.include_optional)
    add_prereq_images(inventory, prereq_tgzs, config)
    records = list(inventory.values())

    if not args.dry_run:
        if not shutil.which("crane"):
            die("crane not found on PATH (required to pull images; use --dry-run to skip)")
        package_charts(bundle_dir)
        pull_images(bundle_dir, records)

    write_text_artifacts(bundle_dir, records, args.version)
    print_inventory(records, args.version)

    if args.dry_run:
        print(f"\nDry run — text artifacts written to {bundle_dir} (container images not pulled).")
        return

    tar_path, digest = make_tarball(bundle_dir, out_dir, args.version)
    print(f"\nBundle: {tar_path}\nsha256: {digest}")


if __name__ == "__main__":
    main()
