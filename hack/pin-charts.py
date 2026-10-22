#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0

# /// script
# requires-python = ">=3.11"
# dependencies = ["ruamel.yaml>=0.18"]
# ///
"""Pin the Helm charts to the image tags declared in a release manifest.

Reads releases/<version>.yaml and rewrites the `tag:` values in the charts'
values.yaml, plus sets every chart's `Chart.yaml` `version:` to the manifest's
own `version` (the charts are versioned in lockstep with the release). Uses
ruamel.yaml in round-trip mode so comments, blank lines and formatting are
preserved — the resulting diff touches only the changed scalars, which keeps the
release PR reviewable.

The script declares its one dependency (ruamel.yaml) via PEP 723 inline metadata,
so `uv run hack/pin-charts.py <manifest>` provisions it automatically with no
manual pip install. Running it under a plain interpreter still works if ruamel is
already importable.

Usage: uv run hack/pin-charts.py releases/0.1.0.yaml
       python hack/pin-charts.py releases/0.1.0.yaml   # if ruamel is installed
"""
import sys
from pathlib import Path
from ruamel.yaml import YAML

# image name -> (values.yaml path, dotted key of its `tag:` field).
# This stable mapping lives here, not in the manifest, so contributors never
# touch chart internals.
IMAGE_PINS = {
    "connector":          ("charts/connector/values.yaml",      ["image", "tag"]),
    "identity-hub":       ("charts/connector/values.yaml",      ["identityHub", "image", "tag"]),
    "edc-dashboard":      ("charts/connector/values.yaml",      ["edcDashboard", "image", "tag"]),
    "participant-seeder": ("charts/connector/values.yaml",      ["participantSeeder", "image", "tag"]),
    "issuerservice":      ("charts/dataspace-core/values.yaml", ["image", "tag"]),
    "issuer-seeder":      ("charts/dataspace-core/values.yaml", ["issuerSeeder", "image", "tag"]),
    "issuer-dashboard":   ("charts/dataspace-core/values.yaml", ["issuerDashboard", "image", "tag"]),
}

# Every chart's Chart.yaml gets its `version:` set to the manifest's `version`.
CHART_FILES = [
    "charts/connector/Chart.yaml",
    "charts/dataspace-core/Chart.yaml",
]


def set_nested(doc, keys, value):
    node = doc
    for k in keys[:-1]:
        node = node[k]
    node[keys[-1]] = value


def make_yaml(sequence, offset):
    y = YAML()  # round-trip mode preserves comments/formatting
    y.preserve_quotes = True
    y.width = 4096  # never re-wrap long lines
    y.indent(mapping=2, sequence=sequence, offset=offset)
    return y


def main(manifest_path):
    # The two file kinds use different block-sequence styles, and ruamel can
    # only honour one per instance:
    #   - values.yaml: non-indented sequences (`  - name:`, k8s style) → default
    #   - Chart.yaml:  indented sequences under `dependencies:` → sequence=4/offset=2
    # Using the wrong one re-indents every list and inflates the diff.
    yaml_values = make_yaml(sequence=2, offset=0)
    yaml_charts = make_yaml(sequence=4, offset=2)

    manifest = yaml_values.load(Path(manifest_path).read_text())
    images = manifest["images"]
    release_version = str(manifest["version"])

    # Group edits by file so each values.yaml is loaded/dumped exactly once.
    edits_by_file = {}
    for name, (path, keys) in IMAGE_PINS.items():
        if name not in images:
            continue
        target = str(images[name]["target"])
        edits_by_file.setdefault(path, []).append((keys, target))

    for path, edits in edits_by_file.items():
        p = Path(path)
        doc = yaml_values.load(p.read_text())
        for keys, target in edits:
            set_nested(doc, keys, target)
            print(f"{path}: {'.'.join(keys)} = {target}")
        with p.open("w") as fh:
            yaml_values.dump(doc, fh)

    for path in CHART_FILES:
        p = Path(path)
        doc = yaml_charts.load(p.read_text())
        doc["version"] = release_version
        with p.open("w") as fh:
            yaml_charts.dump(doc, fh)
        print(f"{path}: version = {release_version}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: pin-charts.py <manifest.yaml>")
    main(sys.argv[1])
