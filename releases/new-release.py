#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0

"""Interactively scaffold a new release manifest under releases/.

Queries GHCR (via `gh api`) for the images that have actually been built and
proposes:
  - a `source` tag per image (defaults to the build `main` currently points at),
  - a `target` release version — each component carries its own product SemVer
    (independent of the upstream EDC version), defaulting to the next patch of
    its highest existing release tag, or 0.1.0 for the first release.

The `channel` decides the version shape: `stable` promotes a clean `X.Y.Z`, while
`preview`/`rc` append a running `-preview-N`/`-rc-N` pre-release suffix (N counts
up per base version, taken from the existing releases/<base>-<channel>-*.yaml
manifests). The suffix applies to both the manifest `version` (hence the chart
versions) and every image `target`, so a pre-release is version-wise distinct from
the eventual stable release.

The manifest's own `version` is also the chart version (both charts, in
lockstep), so charts are not listed separately.

After writing releases/<version>.yaml the scaffolder pins the charts to the
manifest (via hack/pin-charts.py) and commits the manifest AND the pinned charts
in a SINGLE, self-contained commit. Pushing the resulting `release-<version>`
tag then triggers the promote-release workflow, which retags the images in GHCR
and publishes both Helm charts at that version (the pins already rode in with the
commit) — there are no separate chart-*-v* tags.

Requirements: `gh` authenticated with the `read:packages` scope
(`gh auth refresh -s read:packages`).

Usage:
  releases/new-release.py                 # interactive
  releases/new-release.py --show           # print detected builds/suggestions and exit
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ORG = "credativ"
REPO_PATH = "dataspace-components"  # GHCR namespace under the org
REPO_ROOT = Path(__file__).resolve().parent.parent

# snapshot-*.yml tags images <UTC timestamp>-<branch>-<short SHA>, e.g.
# 20260909T143012Z-main-1a2b3c4d. LEGACY_SHA_RE also matches the older bare
# short-SHA tags still present in GHCR.
SNAPSHOT_RE = re.compile(r"^\d{8}T\d{6}Z-.+-[0-9a-f]{8}$")
LEGACY_SHA_RE = re.compile(r"^[0-9a-f]{8,40}$")
SEMVER_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
# A running pre-release label: <base X.Y.Z>-<channel>-<N>, e.g. 0.2.0-preview-1.
PRERELEASE_RE = re.compile(r"^(\d+\.\d+\.\d+)-(preview|rc)-(\d+)$")


def is_snapshot(tag):
    """True for an intermediate build tag (new timestamped form or legacy SHA)."""
    return bool(SNAPSHOT_RE.match(tag) or LEGACY_SHA_RE.match(tag))

# Component groups. Every image carries its own product SemVer (like tractusx-edc
# and sovity/edc-ce), independent of the upstream EDC version — that stays a
# metadatum in Chart.yaml's appVersion. The target defaults to the next SemVer
# patch of the highest existing release tag, or 0.1.0 for the first release.
# `shared_source: True` means the images are one build (one commit) and therefore
# share both the source snapshot tag and the target version.
GROUPS = [
    {
        "name": "EDC / Java images",
        "images": ["connector", "identity-hub", "issuerservice"],
        "shared_source": True,
    },
    {
        "name": "Dashboards",
        "images": ["edc-dashboard", "issuer-dashboard"],
        "shared_source": False,
    },
    {
        "name": "Seeders",
        "images": ["issuer-seeder", "participant-seeder"],
        "shared_source": True,
    },
]

# manifest chart name -> Chart.yaml path (relative to repo root)
CHARTS = {
    "edc-connector": "charts/connector/Chart.yaml",
    "dataspace-core": "charts/dataspace-core/Chart.yaml",
}


# ── GHCR access ──────────────────────────────────────────────────────────────
def gh_api(path):
    """Call `gh api <path>` and return parsed JSON, or raise with a clear hint."""
    proc = subprocess.run(
        ["gh", "api", "-H", "Accept: application/vnd.github+json", path],
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        err = proc.stderr.strip()
        if "read:packages" in err:
            sys.exit("error: gh token lacks the read:packages scope.\n"
                     "       run: gh auth refresh -s read:packages")
        sys.exit(f"error: gh api {path} failed:\n{err}")
    return json.loads(proc.stdout)


def git(*args, check=True):
    """Run a git command in the repo root; exit with its stderr on failure."""
    proc = subprocess.run(["git", *args], cwd=REPO_ROOT, capture_output=True, text=True)
    if check and proc.returncode != 0:
        sys.exit(f"error: git {' '.join(args)} failed:\n{proc.stderr.strip()}")
    return proc


def list_versions(image):
    """Return [(tags, created_at)] for an image's most recent GHCR versions."""
    enc = f"{REPO_PATH}%2F{image}"
    data = gh_api(f"/orgs/{ORG}/packages/container/{enc}/versions?per_page=100")
    out = []
    for v in data:
        tags = v.get("metadata", {}).get("container", {}).get("tags", []) or []
        if tags:
            out.append((tags, v.get("created_at", "")))
    return out


def image_facts(image):
    """Detected state for one image: the snapshot tag `main` points at, the
    recent snapshot tags (newest first), and any release-style tags already
    published."""
    versions = list_versions(image)
    main_tag = None
    snapshot_tags = []     # (tag, created) newest first
    semver_tags = []       # "X.Y.Z" release tags
    for tags, created in versions:
        snaps = [t for t in tags if is_snapshot(t)]
        if "main" in tags and snaps:
            main_tag = snaps[0]
        for t in tags:
            if is_snapshot(t):
                snapshot_tags.append((t, created))
            elif SEMVER_RE.match(t):
                semver_tags.append(t)
    return {
        "image": image,
        "main_tag": main_tag,
        "snapshot_tags": snapshot_tags,
        "semver_tags": semver_tags,
    }


# ── suggestion helpers ───────────────────────────────────────────────────────
def read_chart_field(chart_path, field):
    for line in (REPO_ROOT / chart_path).read_text().splitlines():
        m = re.match(rf'^{field}:\s*"?([^"#\s]+)"?', line)
        if m:
            return m.group(1)
    return None


def next_semver_patch(semver_tags):
    best = (0, 1, 0)  # default first release 0.1.0 when nothing exists
    have = False
    for t in semver_tags:
        m = SEMVER_RE.match(t)
        if m:
            have = True
            best = max(best, tuple(int(x) for x in m.groups()))
    if not have:
        return "0.1.0"
    a, b, c = best
    return f"{a}.{b}.{c + 1}"


def next_prerelease_number(base, channel):
    """Next free running number N for a <base>-<channel>-N pre-release, scanning
    the existing releases/*.yaml manifests (the local source of truth)."""
    best = 0
    for p in (REPO_ROOT / "releases").glob("*.yaml"):
        m = PRERELEASE_RE.match(p.stem)
        if m and m.group(1) == base and m.group(2) == channel:
            best = max(best, int(m.group(3)))
    return best + 1


def apply_channel_suffix(base_version, channel, n):
    """stable → base unchanged; preview/rc → <base>-<channel>-<n>.
    If base_version is already a suffixed pre-release, return it unchanged
    (guards against double-suffixing when a user types a full version)."""
    if PRERELEASE_RE.match(base_version):
        return base_version
    if channel in ("preview", "rc") and n is not None:
        return f"{base_version}-{channel}-{n}"
    return base_version


def default_version():
    """Suggest the next release SemVer. The release version is also the chart
    version (lockstep), so start from the highest existing releases/<X.Y.Z>.yaml
    and bump the patch; if none exist yet, fall back to the current chart
    version in Chart.yaml (0.1.0 at bootstrap)."""
    released = [p.stem for p in (REPO_ROOT / "releases").glob("*.yaml")
                if SEMVER_RE.match(p.stem)]
    if released:
        return next_semver_patch(released)
    return read_chart_field(CHARTS["edc-connector"], "version") or "0.1.0"


# ── interactive prompts ──────────────────────────────────────────────────────
def ask(prompt, default=""):
    suffix = f" [{default}]" if default else ""
    try:
        val = input(f"{prompt}{suffix}: ").strip()
    except EOFError:
        val = ""
    return val or default


def choose_source(image, facts, group_default):
    """Prompt for a source tag; list recent snapshot builds as guidance."""
    default = group_default or facts["main_tag"] or ""
    recent = "\n      ".join(t for t, _ in facts["snapshot_tags"][:6]) or "(none built)"
    print(f"    recent builds:\n      {recent}")
    return ask(f"    {image} source", default)


def build_manifest(version, channel, images):
    """Render the manifest text, matching the aligned style of the examples.
    The chart versions are not listed — they are the release `version` (lockstep),
    applied by hack/pin-charts.py."""
    w = max(len(i) + 1 for i in images)  # width for "name:" column
    lines = [
        "# SPDX-License-Identifier: Apache-2.0",
        "",
        "# Release manifest. See releases/001-example.yaml and releases/README.md.",
        "",
        f'version: "{version}"',
        f"channel: {channel}",
        "",
        "images:",
    ]
    for name, (src, tgt) in images.items():
        key = f"{name}:".ljust(w)
        lines.append(f"  {key} {{ source: {src}, target: {tgt} }}")
    return "\n".join(lines) + "\n"


def suggestions():
    """Gather GHCR facts for every image (no prompts)."""
    return {img: image_facts(img) for g in GROUPS for img in g["images"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--show", action="store_true",
                    help="print detected builds and suggestions, then exit")
    args = ap.parse_args()

    facts = suggestions()

    def group_target_default(group):
        # Next SemVer patch over every release tag in the group (0.1.0 if none).
        semvers = [t for img in group["images"] for t in facts[img]["semver_tags"]]
        return next_semver_patch(semvers)

    if args.show:
        for g in GROUPS:
            print(f"# {g['name']} -> target suggestion {group_target_default(g)}")
            for img in g["images"]:
                f = facts[img]
                print(f"    {img}: main={f['main_tag']} "
                      f"builds={[t for t,_ in f['snapshot_tags'][:3]]} "
                      f"releases={f['semver_tags'][:5]}")
        print(f"# charts (lockstep with the release version): "
              f"{', '.join(CHARTS)}")
        return

    print("Scaffolding a new release. Empty input accepts the [default].\n")
    print("The release version is also the chart version (both charts, lockstep).")
    channel = ask("Channel (stable/preview/rc)", "stable")
    base_version = ask("Release version (base X.Y.Z)", default=default_version())
    n = next_prerelease_number(base_version, channel) if channel in ("preview", "rc") else None
    version = apply_channel_suffix(base_version, channel, n)
    if n is not None:
        print(f"  → {channel} release {version} (running number {n})")
    manifest_path = REPO_ROOT / "releases" / f"{version}.yaml"
    if manifest_path.exists():
        if ask(f"{manifest_path.name} exists — overwrite? (y/N)", "N").lower() != "y":
            sys.exit("aborted.")

    images = {}
    for g in GROUPS:
        print(f"\n{g['name']}:")
        tgt_default = group_target_default(g)
        if g["shared_source"]:
            # One build → one shared source snapshot tag and one shared target.
            tags = {facts[i]["main_tag"] for i in g["images"]}
            if len(tags) > 1:
                print(f"  WARNING: images in this group point 'main' at different "
                      f"builds {tags} — they should be one build.")
            label = "/".join(g["images"])
            src = choose_source(label, facts[g["images"][0]], facts[g["images"][0]]["main_tag"])
            tgt = apply_channel_suffix(ask(f"    {label} target", tgt_default), channel, n)
            for img in g["images"]:
                images[img] = (src, tgt)
        else:
            for img in g["images"]:
                src = choose_source(img, facts[img], None)
                tgt = apply_channel_suffix(ask(f"    {img} target", tgt_default), channel, n)
                images[img] = (src, tgt)

    text = build_manifest(version, channel, images)
    print("\n" + "─" * 60)
    print(text.rstrip())
    print("─" * 60)
    if ask(f"Write releases/{version}.yaml? (Y/n)", "Y").lower() == "n":
        sys.exit("aborted.")
    manifest_path.write_text(text)
    print(f"\nWrote {manifest_path.relative_to(REPO_ROOT)}")
    offer_release(version, manifest_path)


def pin_charts(manifest_path):
    """Pin the charts to the manifest's targets in the working tree by running
    hack/pin-charts.py, so the manifest and the chart pins land in one commit.
    Returns the repo-relative chart files that were touched (to stage)."""
    rel = str(manifest_path.relative_to(REPO_ROOT))
    # Prefer `uv run`: pin-charts.py declares ruamel.yaml via PEP 723 inline
    # metadata, so uv provisions it in an ephemeral env with no manual install.
    # Fall back to the current interpreter when uv is absent (works if ruamel is
    # already importable).
    if shutil.which("uv"):
        cmd = ["uv", "run", "hack/pin-charts.py", rel]
    else:
        cmd = [sys.executable, "hack/pin-charts.py", rel]
    proc = subprocess.run(
        cmd, cwd=REPO_ROOT, capture_output=True, text=True,
    )
    if proc.returncode != 0:
        err = proc.stderr.strip()
        if "ruamel" in err:
            sys.exit("error: hack/pin-charts.py needs ruamel.yaml.\n"
                     "       install uv (https://docs.astral.sh/uv/) so it is\n"
                     "       provisioned automatically, or run:\n"
                     '       pip install "ruamel.yaml>=0.18"')
        sys.exit(f"error: hack/pin-charts.py failed:\n{err}")
    if proc.stdout.strip():
        print(proc.stdout.rstrip())
    # Each chart's Chart.yaml (version bump) plus its sibling values.yaml (tags).
    files = []
    for chart_yaml in CHARTS.values():
        files.append(chart_yaml)
        files.append(str(Path(chart_yaml).parent / "values.yaml"))
    return files


def offer_release(version, manifest_path):
    """Optionally pin the charts to the manifest, commit both together, and
    create/push a release-<version> tag. The pinned charts ride in the SAME
    commit as the manifest (atomic); pushing the tag then only promotes the
    images in GHCR."""
    tag = f"release-{version}"
    rel = str(manifest_path.relative_to(REPO_ROOT))
    print(f"\nThe charts will be pinned to this manifest in the same commit, so it is\n"
          f"self-contained. Pushing the tag {tag} then triggers promote-release.yml,\n"
          "which only retags the images in GHCR.")

    if ask(f"Pin charts, commit {manifest_path.name}, and create tag {tag}? (y/N)", "N").lower() != "y":
        print(f"Skipped. To release later:\n"
              f"  uv run hack/pin-charts.py {rel}\n"
              f"  git add {rel} charts/ && git commit -m 'chore(release): add manifest and pin charts for {version}'\n"
              f"  git tag {tag} && git push origin HEAD {tag}")
        return

    if git("rev-parse", "-q", "--verify", f"refs/tags/{tag}", check=False).returncode == 0:
        sys.exit(f"error: tag {tag} already exists — bump the version or delete the tag.")

    chart_files = pin_charts(manifest_path)
    git("add", "--", rel, *chart_files)
    git("commit", "-m", f"chore(release): add manifest and pin charts for {version}",
        "--", rel, *chart_files)
    git("tag", tag)
    branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    print(f"Created commit (manifest + pinned charts) + tag {tag} on {branch}.")

    if ask("Push now to start the release? (y/N)", "N").lower() != "y":
        print(f"Not pushed. When ready:\n  git push origin {branch} {tag}")
        return

    git("push", "origin", branch)
    git("push", "origin", tag)
    print(f"Pushed {branch} + {tag}. promote-release.yml will promote the images for {tag}.")


if __name__ == "__main__":
    main()
