#!/usr/bin/env python3
"""Cover the foucault pull request security review wiring."""
import re
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
WORKFLOW_PATH = ROOT / ".github" / "workflows" / "security-review-pr.yml"
# agents-personas 1.19.1. The uses: pin and personas_ref must name this commit.
PINNED_COMMIT = "e66cbfd223eecf1172cb9bcefe9e4f8038acb631"
REUSABLE_WORKFLOW = (
    "abuzucom/agents-personas/.github/workflows/foucault-security-review.yml"
)
RESOLVED_INPUTS = (
    "pr_number", "base_sha", "head_sha", "head_repo_url", "head_repo_full_name",
)
FULL_SHA = re.compile(r"[0-9a-f]{40}")


class SecurityReviewWiringTest(unittest.TestCase):
    """Keep the foucault caller workflow pinned, scoped, and complete."""

    def setUp(self):
        self.text = WORKFLOW_PATH.read_text(encoding="utf-8")
        self.workflow = yaml.safe_load(self.text)

    def test_workflow_parses_and_exists(self):
        self.assertTrue(WORKFLOW_PATH.is_file())
        self.assertIsInstance(self.workflow, dict)

    def test_triggers_after_immutable_compliance(self):
        # PyYAML 1.1 parses a bare `on:` key as the boolean True, so match the
        # trigger block as raw text instead of indexing the parsed mapping.
        self.assertIn("workflow_run:", self.text)
        self.assertIn("workflows: [Immutable Compliance]", self.text)
        self.assertIn("types: [completed]", self.text)

    def test_review_commit_pinning(self):
        review_job = self.workflow["jobs"]["review"]
        uses = review_job["uses"]
        personas_ref = review_job["with"]["personas_ref"]
        self.assertEqual(uses, f"{REUSABLE_WORKFLOW}@{PINNED_COMMIT}")
        self.assertEqual(personas_ref, PINNED_COMMIT)
        self.assertTrue(FULL_SHA.fullmatch(PINNED_COMMIT))

    def test_review_job_maps_only_the_provider_secret(self):
        review_job = self.workflow["jobs"]["review"]
        self.assertEqual(
            review_job["secrets"],
            {"MODEL_API_KEY": "${{ secrets.OLLAMA_API_KEY }}"},
        )
        self.assertNotIn("secrets: inherit", self.text)

    def test_review_job_fails_closed_on_block_or_needs_human(self):
        review_job = self.workflow["jobs"]["review"]
        self.assertTrue(review_job["with"]["fail_on_block"])

    def test_fork_pull_requests_receive_no_provider_secret(self):
        fork_job = self.workflow["jobs"]["fork-review-skipped"]
        self.assertNotIn("secrets", fork_job)
        self.assertIn("same_repository == 'false'", fork_job["if"])

    def test_github_script_action_is_pinned_to_a_full_commit_sha(self):
        resolve_job = self.workflow["jobs"]["resolve-pr"]
        step = resolve_job["steps"][0]
        action, _, revision = step["uses"].partition("@")
        self.assertEqual(action, "actions/github-script")
        self.assertTrue(FULL_SHA.fullmatch(revision.split()[0]))

    def test_old_reviewer_absent(self):
        self.assertNotIn("abuzucom/foucault/", self.text)
        self.assertNotIn("audit_ref", self.text)
        self.assertNotIn("model_call_command", self.text)

    def test_review_passes_resolved_pull(self):
        review_inputs = self.workflow["jobs"]["review"]["with"]
        for name in RESOLVED_INPUTS:
            self.assertEqual(
                review_inputs[name],
                f"${{{{ needs.resolve-pr.outputs.{name} }}}}",
            )


if __name__ == "__main__":
    unittest.main()
