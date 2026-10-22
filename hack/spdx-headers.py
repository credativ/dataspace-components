#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check (default) or add (--fix) SPDX-License-Identifier headers.

Covers all git-tracked source and config files whose format supports comments.
Generated or vendored files (SQL migrations, Gradle wrapper, JSON, Markdown, ...)
are skipped. Only the license identifier is added, no copyright line: some files
are derived from upstream projects and keep their original copyright notices.

Usage:
    python hack/spdx-headers.py          # exit 1 if a file lacks a header
    python hack/spdx-headers.py --fix    # add missing headers in place
"""

import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
TAG = "SPDX-License-Identifier: Apache-2.0"

HASH = f"# {TAG}"
SLASH = f"// {TAG}"
# Trim markers keep the rendered Helm output byte-identical.
HELM = f"{{{{- /* {TAG} */ -}}}}"

BY_SUFFIX = {
    ".ts": SLASH, ".tsx": SLASH, ".js": SLASH, ".kts": SLASH,
    ".py": HASH, ".sh": HASH, ".yaml": HASH, ".yml": HASH,
    ".toml": HASH, ".properties": HASH,
}
BY_NAME = {"Dockerfile": HASH, "Makefile": HASH}

EXCLUDE_PARTS = ("gradle/wrapper/",)


def header_for(path: str) -> str | None:
    if any(part in path for part in EXCLUDE_PARTS):
        return None
    p = Path(path)
    if "/templates/" in path and p.suffix in (".yaml", ".yml", ".tpl"):
        return HELM
    return BY_NAME.get(p.name) or BY_SUFFIX.get(p.suffix)


def insert_at(lines: list[str]) -> int:
    """Index after lines that must stay first (shebang, Dockerfile parser directive)."""
    if lines and (lines[0].startswith("#!") or lines[0].startswith("# syntax=")):
        return 1
    return 0


def add_header(text: str, header: str) -> str:
    lines = text.splitlines(keepends=True)
    i = insert_at(lines)
    block = [header + "\n"]
    if i < len(lines) and lines[i].strip():
        block.append("\n")
    return "".join(lines[:i] + block + lines[i:])


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files"], cwd=REPO_ROOT, check=True,
                         capture_output=True, text=True).stdout
    return out.splitlines()


def main() -> int:
    fix = "--fix" in sys.argv[1:]
    missing = []
    for path in tracked_files():
        header = header_for(path)
        full = REPO_ROOT / path
        if header is None or full.is_symlink() or not full.is_file():
            continue
        text = full.read_text(encoding="utf-8")
        if "SPDX-License-Identifier" in text:
            continue
        missing.append(path)
        if fix:
            full.write_text(add_header(text, header), encoding="utf-8")

    if not missing:
        print("All files have an SPDX-License-Identifier header.")
        return 0
    verb = "Added header to" if fix else "Missing header in"
    for path in missing:
        print(f"{verb} {path}")
    if fix:
        return 0
    print(f"\n{len(missing)} file(s) without header. Run: python hack/spdx-headers.py --fix",
          file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
