"""Real route rendering across locales without reading any saved browser data."""
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_real_route_render_matrix(tmp_path):
    esbuild = ROOT / "frontend/node_modules/.bin/esbuild"
    if not esbuild.exists():
        pytest.skip("Install frontend dependencies first")
    output = tmp_path / "render.cjs"
    subprocess.run([str(esbuild), "tests/viewport/render.tsx", "--bundle", "--platform=node", "--format=cjs",
                    "--loader:.css=empty", f"--outfile={output}"], cwd=ROOT, check=True, capture_output=True)
    result = subprocess.run(["node", str(output)], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
