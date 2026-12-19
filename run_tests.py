"""Runs every test. Usage:  python run_tests.py"""
import subprocess
import sys

TESTS = ["tests/test_no_cad.py", "tests/test_selfremove.py", "tests/test_iss.py", "tests/test_server.py"]
bad = [t for t in TESTS if subprocess.run([sys.executable, "-I", t]).returncode]
# the driving rules are JavaScript; test them when Node is around (it is on GitHub's builders)
import shutil
node = shutil.which("node")
if node:
    if subprocess.run([node, "tests/sim_test.mjs"]).returncode:
        bad.append("tests/sim_test.mjs")
else:
    print("node not found, skipped tests/sim_test.mjs")
print("ALL TESTS PASSED" if not bad else "FAILED: %s" % bad)
raise SystemExit(1 if bad else 0)
