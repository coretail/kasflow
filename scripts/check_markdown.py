#!/usr/bin/env python3
"""Check repository Markdown for broken local links and trailing whitespace."""

from __future__ import annotations

import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
LINK_RE = re.compile(r"(?<!!)\[[^\]]*\]\(([^)]+)\)|<((?:\.\.?/|/)[^>]+)>")
SKIP_DIRS = {".git", "node_modules", "dist", "coverage", "test-results", "playwright-report"}


def markdown_files() -> list[Path]:
    return sorted(
        path
        for path in ROOT.rglob("*.md")
        if not any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts)
    )


def main() -> int:
    errors: list[str] = []
    files = markdown_files()

    for path in files:
        content = path.read_text(encoding="utf-8")
        relative = path.relative_to(ROOT)
        for line_number, line in enumerate(content.splitlines(), start=1):
            if line.rstrip(" \t") != line:
                errors.append(f"{relative}:{line_number}: trailing whitespace")

            for match in LINK_RE.finditer(line):
                target = (match.group(1) or match.group(2) or "").strip()
                if not target or target.startswith(("#", "mailto:")):
                    continue
                parsed = urlsplit(target)
                if parsed.scheme or parsed.netloc:
                    continue

                local_target = unquote(parsed.path)
                if not local_target:
                    continue
                candidate = (path.parent / local_target).resolve()
                if not candidate.exists():
                    errors.append(
                        f"{relative}:{line_number}: broken local link: {local_target}"
                    )

    if errors:
        print("Markdown checks failed:", file=sys.stderr)
        print("\n".join(errors), file=sys.stderr)
        return 1

    print(f"Markdown checks passed for {len(files)} files.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
