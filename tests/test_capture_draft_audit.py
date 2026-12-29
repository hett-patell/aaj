"""Fast offline check of composition, fulfilment and PWA-update state on a diary change."""
from pathlib import Path
import subprocess

import pytest


def test_capture_draft_lifecycle_and_update_guard(tmp_path):
    root = Path(__file__).resolve().parents[1]
    esbuild = root / "frontend/node_modules/.bin/esbuild"
    if not esbuild.exists():
        pytest.skip("Install frontend dependencies first")
    out = tmp_path / "draft-audit.mjs"
    subprocess.run([str(esbuild), "tests/capture_draft_audit.mjs", "--bundle", "--platform=node",
                    "--format=esm", f"--outfile={out}"], cwd=root, check=True, timeout=30)
    subprocess.run(["node", str(out)], cwd=root, check=True, timeout=15)
