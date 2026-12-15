#!/usr/bin/env python3
"""Check repository Markdown for broken local links and trailing whitespace."""

from __future__ import annotations

import argparse
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
ANGLE_LINK_RE = re.compile(r"(?<!!)\[[^\]]*\]\(|<((?:\.\.?/|/)[^>]+)>")
SKIP_DIRS = {".git", "node_modules", "dist", "coverage", "test-results", "playwright-report"}
FENCE_RE = re.compile(r"^ {0,3}(`{3,}|~{3,})")


def markdown_files(root: Path) -> list[Path]:
    return sorted(
        path
        for path in root.rglob("*.md")
        if not any(part in SKIP_DIRS for part in path.relative_to(root).parts)
    )


def link_targets(line: str) -> list[str]:
    """Return inline Markdown destinations, balancing parentheses in URLs."""
    targets: list[str] = []
    index = 0
    while index < len(line):
        match = ANGLE_LINK_RE.search(line, index)
        if match is None:
            break
        if match.group(1) is not None:
            targets.append(match.group(1))
            index = match.end()
            continue

        # The regex matched [label](. Scan the destination so parentheses in
        # filenames such as x_(1).md do not terminate the link early.
        cursor = match.end()
        depth = 0
        start = cursor
        while cursor < len(line):
            char = line[cursor]
            if char == "\\":
                cursor += 2
                continue
            if char == "(":
                depth += 1
            elif char == ")":
                if depth == 0:
                    break
                depth -= 1
            cursor += 1
        raw = line[start:cursor].strip()
        if raw.startswith("<") and ">" in raw:
            raw = raw[1 : raw.index(">")]
        else:
            raw = re.split(r"\s+['\"]", raw, maxsplit=1)[0]
        if raw:
            targets.append(raw.replace(r"\(", "(").replace(r"\)", ")"))
        index = cursor + 1
    return targets


def slugify(heading: str) -> str:
    heading = heading.lower()
    output: list[str] = []
    for char in heading:
        if char.isspace():
            output.append("-")
        elif char == "-" or not unicodedata.category(char).startswith("P"):
            output.append(char)
    return "".join(output)


def heading_anchors(content: str) -> set[str]:
    anchors: set[str] = set()
    counts: dict[str, int] = {}
    in_fence: tuple[str, int] | None = None
    for line in content.splitlines():
        fence = FENCE_RE.match(line)
        if fence:
            marker = fence.group(1)
            if in_fence is None:
                in_fence = (marker[0], len(marker))
            elif marker[0] == in_fence[0] and len(marker) >= in_fence[1]:
                in_fence = None
            continue
        if in_fence:
            continue
        match = re.match(r"^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$", line)
        if not match:
            continue
        base = slugify(match.group(1).strip())
        number = counts.get(base, 0)
        anchors.add(base if number == 0 else f"{base}-{number}")
        counts[base] = number + 1
    return anchors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT, help="repository root to scan")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    errors: list[str] = []
    files = markdown_files(root)

    for path in files:
        content = path.read_text(encoding="utf-8")
        relative = path.relative_to(root)
        anchors = heading_anchors(content)
        in_fence: tuple[str, int] | None = None
        for line_number, line in enumerate(content.splitlines(), start=1):
            if line.rstrip(" \t") != line:
                errors.append(f"{relative}:{line_number}: trailing whitespace")

            fence = FENCE_RE.match(line)
            if fence:
                marker = fence.group(1)
                if in_fence is None:
                    in_fence = (marker[0], len(marker))
                elif marker[0] == in_fence[0] and len(marker) >= in_fence[1]:
                    in_fence = None
                continue
            if in_fence:
                continue

            for target in link_targets(line):
                if not target or target.startswith(("mailto:",)):
                    continue
                parsed = urlsplit(target)
                if parsed.scheme or parsed.netloc:
                    continue

                local_target = unquote(parsed.path)
                candidate = (path.parent / local_target).resolve() if local_target else path
                if not candidate.exists():
                    errors.append(
                        f"{relative}:{line_number}: broken local link: {local_target or parsed.path}"
                    )
                    continue
                if parsed.fragment and candidate.suffix.lower() == ".md":
                    fragment = unquote(parsed.fragment)
                    target_anchors = (
                        anchors
                        if candidate == path
                        else heading_anchors(candidate.read_text(encoding="utf-8"))
                    )
                    if fragment not in target_anchors:
                        errors.append(
                            f"{relative}:{line_number}: broken local anchor: {local_target}#{fragment}"
                        )

    if errors:
        print("Markdown checks failed:", file=sys.stderr)
        print("\n".join(errors), file=sys.stderr)
        return 1

    print(f"Markdown checks passed for {len(files)} files.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
