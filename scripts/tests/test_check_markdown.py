from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "check_markdown.py"


class MarkdownCheckerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def check(self, markdown: str) -> subprocess.CompletedProcess[str]:
        (self.root / "index.md").write_text(markdown, encoding="utf-8")
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--root", str(self.root)],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_valid_local_link_passes(self) -> None:
        (self.root / "target.md").write_text("# Target\n", encoding="utf-8")
        result = self.check("[target](target.md)\n")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_file_fails_with_exit_one(self) -> None:
        result = self.check("[missing](missing.md)\n")
        self.assertEqual(result.returncode, 1)
        self.assertIn("broken local link: missing.md", result.stderr)

    def test_parentheses_in_filename_are_supported(self) -> None:
        (self.root / "x_(1).md").write_text("# Exists\n", encoding="utf-8")
        result = self.check("[parenthesized](x_(1).md)\n")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_links_in_backtick_and_tilde_fences_are_ignored(self) -> None:
        result = self.check(
            "```md\n[missing](gone.md)\n```\n"
            "~~~text\n[missing](gone-too.md)\n~~~\n"
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_valid_anchor_and_duplicate_heading_slug_pass(self) -> None:
        (self.root / "target.md").write_text(
            "# Café & Tea!\n# Café & Tea!\n", encoding="utf-8"
        )
        result = self.check(
            "# Same Page\n"
            "[same page](#same-page)\n"
            "[first](target.md#café--tea)\n"
            "[duplicate](target.md#café--tea-1)\n"
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_invalid_anchor_fails(self) -> None:
        (self.root / "target.md").write_text("# Present\n", encoding="utf-8")
        result = self.check("[wrong](target.md#nope)\n")
        self.assertEqual(result.returncode, 1)
        self.assertIn("broken local anchor: target.md#nope", result.stderr)

    def test_trailing_whitespace_is_detected_inside_and_outside_fence(self) -> None:
        result = self.check("line with space \n```text\ninside fence\t\n```\n")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.count("trailing whitespace"), 2)


if __name__ == "__main__":
    unittest.main()
