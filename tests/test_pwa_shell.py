"""Browser cache lifecycle contracts; no optional frontend/test dependencies."""
import subprocess
from pathlib import Path

import pytest


@pytest.mark.parametrize("worker", ["react", "legacy"])
def test_aaj_shell_release_isolation(worker):
    root = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        ["node", "tests/pwa_shell_cache.mjs", worker], cwd=root,
        capture_output=True, text=True, timeout=20,
    )
    assert result.returncode == 0, result.stdout + result.stderr
