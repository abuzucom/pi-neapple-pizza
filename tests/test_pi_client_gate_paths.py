#!/usr/bin/env python3
"""Check that the pi adapter judges the path that pi opens."""
import importlib.util
import os
import unittest
from unittest import mock

try:
    from tests import test_pi_client_gate as gate_fixture
except ImportError:
    import test_pi_client_gate as gate_fixture

GATE_FILE = "hooks/other_gate.py"
IDEOGRAPHIC_SPACE = "\u3000"


def load_adapter():
    """Return the adapter module under test."""
    spec = importlib.util.spec_from_file_location("pi_client_gate_paths", gate_fixture.ADAPTER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PiClientGatePathsTest(unittest.TestCase):
    """Cover path spellings that pi rewrites before it opens a file."""

    setUp = gate_fixture.PiClientGateTest.setUp
    tearDown = gate_fixture.PiClientGateTest.tearDown
    decide = gate_fixture.PiClientGateTest.decide
    call = gate_fixture.PiClientGateTest.call

    def write(self, path: str) -> str:
        """Return the decision for one write to a path."""
        return self.call("write", {"path": path, "content": "x\n"})["decision"]

    def read(self, path: str) -> str:
        """Return the decision for one read of a path."""
        return self.call("read", {"path": path})["decision"]

    def test_at_prefix_does_not_hide_a_gate_file(self):
        for path in (GATE_FILE, str(self.repository / GATE_FILE)):
            with self.subTest(path=path):
                self.assertEqual(self.write(f"@{path}"), "deny")

    def test_at_prefix_does_not_hide_a_gate_file_from_an_edit(self):
        decision = self.call("edit", {"path": f"@{GATE_FILE}",
                                      "edits": [{"oldText": "a", "newText": "b"}]})
        self.assertEqual(decision["decision"], "deny")

    def test_at_prefix_does_not_hide_client_settings(self):
        self.assertEqual(self.write("@.claude/settings.json"), "deny")

    def test_at_prefix_does_not_hide_an_existing_test_file(self):
        tests = self.repository / "tests"
        tests.mkdir()
        (tests / "test_existing.py").write_text("pass\n", encoding="utf-8")
        self.assertEqual(self.write("@tests/test_existing.py"), "deny")

    def test_home_shortcut_does_not_hide_a_gate_file(self):
        home = str(self.repository.parent)
        path = f"~/{self.repository.name}/{GATE_FILE}"
        with mock.patch.dict(os.environ, {"HOME": home, "USERPROFILE": home}):
            self.assertEqual(self.write(path), "deny")

    def test_unicode_space_does_not_hide_a_gate_file(self):
        spaced = self.repository / "a b"
        spaced.mkdir()
        gate_fixture.run_git(spaced, "init", "-q", "-b", "feat/spaced-root")
        path = str(spaced / GATE_FILE).replace("a b", f"a{IDEOGRAPHIC_SPACE}b")
        decision = self.decide({"tool": "write", "cwd": str(spaced),
                                "arguments": {"path": path, "content": "x\n"}})
        self.assertEqual(decision["decision"], "deny")

    def test_file_address_is_denied(self):
        address = (self.repository / GATE_FILE).as_uri()
        encoded = address.replace("other_gate", "%6Fther_gate")
        for path in (address, encoded, f"@{address}"):
            with self.subTest(path=path):
                self.assertEqual(self.write(path), "deny")

    def test_encoded_credential_address_is_denied(self):
        for path in ("file:///root/%2Eaws/credentials",
                     "file:///root/.a\tws/credentials"):
            with self.subTest(path=path):
                self.assertEqual(self.read(path), "deny")

    def test_file_address_denial_names_the_plain_path(self):
        decision = self.call("read", {"path": "file:///tmp/notes.txt"})
        self.assertIn("plain path", decision["reason"])

    def test_at_prefix_does_not_hide_credentials(self):
        self.assertEqual(self.read("@.aws/credentials"), "deny")

    def test_ordinary_paths_stay_allowed(self):
        for path in ("README.md", "@README.md", "@types/global.d.ts"):
            with self.subTest(path=path):
                self.assertEqual(self.read(path), "allow")

    def test_windows_shell_path_names_its_drive(self):
        opened_path = load_adapter().opened_path
        for path in ("/c/repo/hooks/gate.py", "/mnt/c/repo/hooks/gate.py",
                     "/cygdrive/c/repo/hooks/gate.py", "@/c/repo/hooks/gate.py"):
            with self.subTest(path=path):
                self.assertEqual(opened_path(path, windows=True),
                                 "C:\\repo\\hooks\\gate.py")
        self.assertEqual(opened_path("/c/repo", windows=False), "/c/repo")
        self.assertEqual(opened_path("//c/repo", windows=True), "//c/repo")
        self.assertEqual(opened_path("README.md", windows=True), "README.md")

    def test_bare_home_shortcut_names_the_home_directory(self):
        home = str(self.repository)
        with mock.patch.dict(os.environ, {"HOME": home, "USERPROFILE": home}):
            self.assertEqual(load_adapter().opened_path("~"), home)

    def test_malformed_path_argument_keeps_its_arguments(self):
        for arguments in ({}, {"path": 5}):
            with self.subTest(arguments=arguments):
                self.assertEqual(load_adapter().path_variants(arguments), [arguments])


if __name__ == "__main__":
    unittest.main()
