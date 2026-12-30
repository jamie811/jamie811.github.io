"""Deployment state tests: a fake Docker CLI only; never contacts a daemon."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

A = "ghcr.io/jamie811/techlog-admin@sha256:" + "a" * 64
B = "ghcr.io/jamie811/techlog-admin@sha256:" + "b" * 64
FAKE = r'''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
p = Path(os.environ["FAKE_STATE"])
state = json.loads(p.read_text()) if p.exists() else {}
args = sys.argv[1:]
with open(os.environ["FAKE_LOG"], "a") as f:
    f.write(json.dumps(args) + "\n")
if args[0] == "pull":
    sys.exit(int(args[1] == os.getenv("FAIL_PULL")))
if args[0] == "inspect":
    print(state["image"])
    sys.exit(0)
assert args[0] == "compose"
assert args[args.index("--project-name") + 1] == "blog-admin"
cmd = args[args.index("-f") + 2]
if cmd == "ps":
    if state.get("image"): print("fake-container")
elif cmd == "up":
    image = os.environ["ADMIN_IMAGE"]
    state["image"] = image
    p.write_text(json.dumps(state))
    sys.exit(int(image == os.getenv("FAIL_UP")))
elif cmd == "rm":
    p.write_text("{}")
else:
    raise AssertionError(args)
'''

class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        for file in ("deploy.sh", "compose.yml"):
            shutil.copy(Path(__file__).parent / file, self.dir)
        docker = self.dir / "docker"
        docker.write_text(FAKE)
        docker.chmod(0o700)
        self.state = self.dir / "fake.json"
        self.log = self.dir / "docker.log"
        self.images = self.dir / ".state" / "images"
        self.auth = self.dir / "auth.json"
        self.auth.write_text("{}")
        self.env = dict(os.environ, ADMIN_AUTH_FILE=str(self.auth), PATH=str(self.dir) + ":" + os.environ["PATH"],
                        FAKE_STATE=str(self.state), FAKE_LOG=str(self.log))

    def run_deploy(self, *args, fail=False, **env):
        result = subprocess.run(["bash", str(self.dir / "deploy.sh"), *args],
                                env=dict(self.env, **env), capture_output=True, text=True)
        self.assertEqual(result.returncode != 0, fail, result.stdout + result.stderr)
        return result

    def test_success_rollback(self):
        self.run_deploy("deploy", A)
        self.run_deploy("deploy", B)
        self.assertEqual(self.images.read_text().splitlines(), [B, A])
        self.run_deploy("deploy", B)
        self.assertEqual(self.images.read_text().splitlines(), [B, A])
        self.run_deploy("rollback")
        self.assertEqual(self.images.read_text().splitlines(), [A, B])
        self.assertEqual(json.loads(self.state.read_text())["image"], A)

    def test_failed_pull(self):
        self.run_deploy("deploy", A)
        self.log.write_text("")
        self.run_deploy("deploy", B, fail=True, FAIL_PULL=B)
        self.assertNotIn('"up"', self.log.read_text())
        self.assertEqual(self.images.read_text().splitlines(), [A, ""])

    def test_failed_update_restores(self):
        self.run_deploy("deploy", A)
        self.run_deploy("deploy", B, fail=True, FAIL_UP=B)
        self.assertEqual(json.loads(self.state.read_text())["image"], A)
        self.assertEqual(self.images.read_text().splitlines(), [A, ""])

    def test_failed_first_deploy(self):
        self.run_deploy("deploy", A, fail=True, FAIL_UP=A)
        self.assertEqual(json.loads(self.state.read_text()), {})
        self.assertFalse(self.images.exists())

    def test_missing_auth_leaves_service_unchanged(self):
        self.run_deploy("deploy", A)
        self.auth.unlink()
        self.log.write_text("")
        self.run_deploy("deploy", B, fail=True)
        self.assertEqual(self.log.read_text(), "")
        self.assertEqual(self.images.read_text().splitlines(), [A, ""])

    def test_invalid_digest(self):
        self.run_deploy("deploy", "ghcr.io/jamie811/techlog-admin:latest", fail=True)
        self.assertFalse(self.log.exists())

    def test_unmanaged_refused(self):
        self.state.write_text(json.dumps({"image": A}))
        self.run_deploy("deploy", B, fail=True)
        self.assertNotIn('"pull"', self.log.read_text())
        self.assertFalse(self.images.exists())

    def test_state_mismatch_refused(self):
        self.run_deploy("deploy", A)
        self.state.write_text(json.dumps({"image": B}))
        self.log.write_text("")
        self.run_deploy("deploy", B, fail=True)
        self.assertNotIn('"pull"', self.log.read_text())

if __name__ == "__main__":
    unittest.main()
