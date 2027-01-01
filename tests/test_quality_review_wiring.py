#!/usr/bin/env python3
"""Cover the euler quality and freeman test review wiring."""
import json
import re
import subprocess
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
WORKFLOW_PATH = ROOT / ".github" / "workflows" / "quality-review-pr.yml"
# agents-personas 1.19.1. Each uses: pin and personas_ref must name this commit.
PINNED_COMMIT = "e66cbfd223eecf1172cb9bcefe9e4f8038acb631"
WRAPPERS = {
    "review": "euler-quality-review.yml",
    "freeman": "freeman-tests-review.yml",
}
UPSTREAM_WORKFLOWS = ("Convention Sync Check", "Immutable Compliance")
RESOLVED_INPUTS = (
    "pr_number", "base_sha", "head_sha", "head_repo_url", "head_repo_full_name",
)
REVIEW_PERMISSIONS = {"checks": "write", "contents": "read", "pull-requests": "write"}
FULL_SHA = re.compile(r"[0-9a-f]{40}")
HEAD_SHA = "a" * 40
NODE_TIMEOUT_SECONDS = 15
REPOSITORY = {
    "full_name": "example-owner/example-repository",
    "clone_url": "https://github.com/example-owner/example-repository.git",
}
# The runner wraps the step script in an async function, as github-script does.
NODE_RUNNER = """
const [fixture, script] = JSON.parse(require("fs").readFileSync(0, "utf8"));
const outputs = {};
const core = {
  setOutput: (name, value) => { outputs[name] = value; },
  setFailed: (message) => { throw new Error(message); },
};
const context = { repo: { owner: "example-owner", repo: "example-repository" } };
const github = {
  rest: { pulls: { list: "pulls" }, actions: { listWorkflowRunsForRepo: "runs" } },
  paginate: async (method, params) => method === "pulls"
    ? fixture.pulls
    : fixture.runs.filter((run) => run.event === params.event),
};
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
new AsyncFunction("github", "context", "core", "process", script)(
  github, context, core, { env: { HEAD_SHA: fixture.head } },
).then(() => process.stdout.write(JSON.stringify(outputs)));
"""


def build_run(name: str, conclusion: str | None, run_id: int = 1) -> dict:
    """Return one upstream workflow run fixture."""
    event = "pull_request" if name == UPSTREAM_WORKFLOWS[0] else "pull_request_target"
    return {"id": run_id, "name": name, "event": event, "head_sha": HEAD_SHA,
            "conclusion": conclusion}


class QualityReviewWiringTest(unittest.TestCase):
    """Keep both reviews pinned, gated, and scoped."""

    def setUp(self) -> None:
        self.text = WORKFLOW_PATH.read_text(encoding="utf-8")
        self.workflow = yaml.safe_load(self.text)
        self.jobs = self.workflow["jobs"]

    def resolve_pull(self, runs: list[dict], pull_count: int = 1,
                     head_repository: dict = REPOSITORY) -> dict:
        """Run the real resolve script against fixture API answers."""
        pull = {"number": 7, "head": {"sha": HEAD_SHA, "repo": head_repository},
                "base": {"sha": "b" * 40, "repo": REPOSITORY}}
        fixture = {"head": HEAD_SHA, "pulls": [pull] * pull_count, "runs": runs}
        script = self.jobs["resolve"]["steps"][0]["with"]["script"]
        result = subprocess.run(
            ["node", "-e", NODE_RUNNER], input=json.dumps([fixture, script]),
            capture_output=True, text=True, encoding="utf-8",
            timeout=NODE_TIMEOUT_SECONDS, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_upstream_workflow_names_exist(self) -> None:
        # A workflow_run trigger that names a missing workflow never fires.
        names = {
            yaml.safe_load(path.read_text(encoding="utf-8"))["name"]
            for path in WORKFLOW_PATH.parent.glob("*.yml")
        }
        # PyYAML parses a bare `on:` key as the boolean True.
        trigger = self.workflow[True]["workflow_run"]
        self.assertEqual(trigger["workflows"], list(UPSTREAM_WORKFLOWS))
        self.assertEqual(trigger["types"], ["completed"])
        self.assertLessEqual(set(UPSTREAM_WORKFLOWS), names)

    def test_review_commit_pinning(self) -> None:
        self.assertTrue(FULL_SHA.fullmatch(PINNED_COMMIT))
        for job_name, wrapper in WRAPPERS.items():
            with self.subTest(job=job_name):
                job = self.jobs[job_name]
                self.assertEqual(
                    job["uses"],
                    f"abuzucom/agents-personas/.github/workflows/{wrapper}@{PINNED_COMMIT}")
                self.assertEqual(job["with"]["personas_ref"], PINNED_COMMIT)

    def test_review_inputs_and_secret(self) -> None:
        for job_name in WRAPPERS:
            with self.subTest(job=job_name):
                job = self.jobs[job_name]
                for name in RESOLVED_INPUTS:
                    self.assertEqual(
                        job["with"][name], f"${{{{ needs.resolve.outputs.{name} }}}}")
                self.assertIs(job["with"]["fail_on_block"], True)
                self.assertEqual(
                    job["secrets"], {"MODEL_API_KEY": "${{ secrets.OLLAMA_API_KEY }}"})

    def test_reviews_wait_for_upstream(self) -> None:
        for job_name in WRAPPERS:
            with self.subTest(job=job_name):
                condition = self.jobs[job_name]["if"]
                for output in ("found", "same_repository", "tests_passed", "compliance_passed"):
                    self.assertIn(f"needs.resolve.outputs.{output} == 'true'", condition)

    def test_verdict_check_never_skips(self) -> None:
        # A planted check run must not suppress a review.
        self.assertNotIn("github.rest.checks", self.text)
        for job_name in WRAPPERS:
            self.assertNotIn("reviewed", self.jobs[job_name]["if"])

    def test_running_review_finishes(self) -> None:
        # A later event on the same head must not cancel a running review.
        concurrency = self.workflow["concurrency"]
        self.assertIs(concurrency["cancel-in-progress"], False)
        self.assertIn("github.event.workflow_run.head_sha", concurrency["group"])

    def test_least_privilege_permissions(self) -> None:
        self.assertEqual(self.workflow["permissions"], {"contents": "read"})
        self.assertNotIn("write", self.jobs["resolve"]["permissions"].values())
        for job_name in WRAPPERS:
            self.assertEqual(self.jobs[job_name]["permissions"], REVIEW_PERMISSIONS)

    def test_both_upstream_runs_pass(self) -> None:
        outputs = self.resolve_pull([build_run(name, "success") for name in UPSTREAM_WORKFLOWS])
        self.assertEqual(outputs["found"], "true")
        self.assertEqual(outputs["pr_number"], "7")
        self.assertEqual(outputs["head_sha"], HEAD_SHA)
        self.assertEqual(outputs["tests_passed"], "true")
        self.assertEqual(outputs["compliance_passed"], "true")

    def test_unfinished_upstream_blocks_review(self) -> None:
        for conclusion in (None, "failure", "cancelled"):
            with self.subTest(conclusion=conclusion):
                outputs = self.resolve_pull([
                    build_run(UPSTREAM_WORKFLOWS[0], "success", run_id=1),
                    build_run(UPSTREAM_WORKFLOWS[0], conclusion, run_id=2),
                    build_run(UPSTREAM_WORKFLOWS[1], "success"),
                ])
                self.assertEqual(outputs["tests_passed"], "false")
                self.assertEqual(outputs["compliance_passed"], "true")

    def test_fork_head_withholds_reviews(self) -> None:
        runs = [build_run(name, "success") for name in UPSTREAM_WORKFLOWS]
        cases = (
            ("example-owner/example-repository", "true"),
            ("Example-Owner/Example-Repository", "true"),
            ("outside-owner/example-repository", "false"),
        )
        for full_name, expected in cases:
            with self.subTest(full_name=full_name):
                outputs = self.resolve_pull(
                    runs, head_repository={**REPOSITORY, "full_name": full_name})
                self.assertEqual(outputs["same_repository"], expected)

    def test_closed_pull_starts_nothing(self) -> None:
        self.assertEqual(self.resolve_pull([], pull_count=0), {"found": "false"})


if __name__ == "__main__":
    unittest.main()
