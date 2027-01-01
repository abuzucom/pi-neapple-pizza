#!/usr/bin/env python3
"""Cover the pi harness workflow that builds and tests the TypeScript packages."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOW = ROOT / ".github" / "workflows" / "pi-harness.yml"
PINNED_ACTION = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+@[0-9a-f]{40}$")
REQUIRED_COMMANDS = (
    "sudo apt-get install --yes --no-install-recommends ripgrep fd-find",
    "npm --prefix packages/env run build:daemon",
    "npm ci --ignore-scripts",
    "node scripts/hydrate-pinned-model-catalog.mjs",
    "npm run build:offline",
    "node scripts/biome-check.mjs",
    "npx --no-install tsc --noEmit",
    "npm run test:scripts",
    "npm run test --workspace packages --if-present",
    "npm --prefix apps/p2 test",
)


def used_actions(text: str) -> list[str]:
    """Return every action reference without its trailing version comment."""
    references = []
    for line in text.splitlines():
        entry = line.strip().removeprefix("- ")
        if entry.startswith("uses:"):
            references.append(entry.removeprefix("uses:").split("#", 1)[0].strip())
    return references


def run_lines(text: str) -> list[str]:
    """Return every single-line run command."""
    entries = (line.strip().removeprefix("- ") for line in text.splitlines())
    return [entry.removeprefix("run:").strip() for entry in entries if entry.startswith("run:")]


class PiHarnessWorkflowTest(unittest.TestCase):
    """The workflow runs every TypeScript check without extra privileges."""

    def setUp(self):
        """Read the workflow once per test."""
        self.text = WORKFLOW.read_text(encoding="utf-8")

    def test_runs_every_required_command(self):
        """Each required command appears as its own run step."""
        commands = run_lines(self.text)
        for command in REQUIRED_COMMANDS:
            with self.subTest(command=command):
                self.assertIn(command, commands)

    def test_checks_never_rewrite_files(self):
        """A write flag would hide a formatting failure."""
        self.assertNotIn("--write", self.text)

    def test_uses_no_live_model_catalog(self):
        """A live catalog is unverified and changes results between runs."""
        self.assertNotIn("hydrate:model-data", self.text)
        self.assertNotIn("generate-models", self.text)

    def test_uses_an_untrusted_event_with_read_only_access(self):
        """Pull request code runs without a write token."""
        self.assertIn("  pull_request:\n", self.text)
        self.assertNotIn("pull_request_target", self.text)
        self.assertIn("permissions:\n  contents: read\n", self.text)
        self.assertNotIn("write", self.text)
        # A job could otherwise widen the workflow's grant with a block of its own.
        self.assertEqual(self.text.count("permissions:"), 1)

    def test_runs_on_pushed_work_branches(self):
        """A work branch gets a result before its pull request exists."""
        self.assertIn("  push:\n    branches: [ 'fix/**', 'chore/**' ]\n", self.text)

    def test_pins_actions_and_drops_checkout_credentials(self):
        """Every action pins a full revision and checkout keeps no token."""
        references = used_actions(self.text)
        self.assertTrue(references)
        for reference in references:
            with self.subTest(reference=reference):
                self.assertRegex(reference, PINNED_ACTION)
        checkouts = [entry for entry in references if entry.startswith("actions/checkout@")]
        self.assertEqual(len(checkouts), self.text.count("persist-credentials: false"))


if __name__ == "__main__":
    unittest.main()
