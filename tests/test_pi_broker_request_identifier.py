#!/usr/bin/env python3
"""Cover the request identifier that the policy broker returns.

A client sends one identifier with each request. The broker returns it with
the decision, so the client can match an answer to its own request.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BROKER = ROOT / "broker" / "pi_broker.py"
TIMEOUT_SECONDS = 120
IDENTIFIER = "0b6f4c1e-5c0e-4d43-9f0a-3f1f0f8c8a11"


class RequestIdentifierTest(unittest.TestCase):
    """The broker returns a valid identifier and refuses a malformed one."""

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.state = Path(temporary.name).resolve()
        self.run_broker("pin")

    def run_broker(self, command: str, request: dict = None) -> dict:
        """Run one broker command and return its answer."""
        environment = dict(os.environ, PI_BROKER_STATE=str(self.state))
        result = subprocess.run(
            [sys.executable, str(BROKER), command], input=json.dumps(request or {}),
            capture_output=True, text=True, encoding="utf-8", timeout=TIMEOUT_SECONDS,
            env=environment, cwd=str(ROOT), check=False)
        return json.loads(result.stdout)

    def decide(self, **fields: object) -> dict:
        """Answer one request for a tool that has no inspection path."""
        request = {"tool": "web_search", "arguments": {"query": "anything"}, "cwd": str(ROOT)}
        return self.run_broker("decide", dict(request, **fields))

    def read_records(self) -> list:
        """Return every audit record."""
        text = (self.state / "decisions.jsonl").read_text(encoding="utf-8")
        return [json.loads(line) for line in text.splitlines()]

    def test_answer_returns_identifier(self):
        self.assertEqual(self.decide(requestId=IDENTIFIER)["requestId"], IDENTIFIER)

    def test_answer_omits_absent_identifier(self):
        self.assertNotIn("requestId", self.decide())

    def test_identifier_keeps_request_digest(self):
        named = self.decide(requestId=IDENTIFIER)
        plain = self.decide()
        self.assertEqual(named["record"], plain["record"])
        self.assertEqual([record["request"] for record in self.read_records()],
                         [plain["record"], plain["record"]])

    def test_malformed_identifier_denies(self):
        for value in ("", "x" * 129, "line\nbreak", 7, None, ["x"]):
            with self.subTest(value=value):
                answer = self.decide(requestId=value)
                self.assertEqual(answer["decision"], "deny")
                self.assertIn("request identifier", answer["reason"])
                self.assertNotIn("requestId", answer)


if __name__ == "__main__":
    unittest.main()
