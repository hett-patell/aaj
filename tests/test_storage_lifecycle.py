from tests.conftest import make_entry


def test_sample_restore_persists_and_keeps_personal_data(client, device_a, device_b):
    own = make_entry(client, device_a, "My own memory")
    assert client.post("/api/sample/clear", headers=device_b).is_success
    assert client.post("/api/sample/clear", headers=device_a).is_success
    cleared = client.get("/api/entries", headers=device_a).json()
    assert cleared["sample_cleared"] and [e["id"] for e in cleared["entries"]] == [own["id"]]
    for _ in range(2):
        assert client.post("/api/sample/restore", headers=device_a).json()["sample_cleared"] is False
        restored = client.get("/api/entries", headers=device_a).json()
        assert not restored["sample_cleared"] and any(e["is_sample"] for e in restored["entries"])
        assert [e["id"] for e in restored["entries"] if not e["is_sample"]] == [own["id"]]
    assert client.get("/api/entries", headers=device_b).json()["sample_cleared"]
    assert [e["id"] for e in client.get("/api/export", headers=device_a).json()["entries"]] == [own["id"]]


def test_browser_queue_recovery_and_export_contract(tmp_path):
    from pathlib import Path
    import shutil
    import subprocess
    import pytest
    root = Path(__file__).resolve().parents[1]
    esbuild = root / "frontend/node_modules/.bin/esbuild"
    if not esbuild.exists() or not shutil.which("node"):
        pytest.skip("frontend dependencies missing")
    output = tmp_path / "storage-scope.mjs"
    subprocess.run([str(esbuild), str(root / "tests/storage_scope.mjs"), "--bundle", "--platform=node",
                    "--format=esm", f"--outfile={output}"], check=True, timeout=30)
    subprocess.run(["node", str(output)], check=True, timeout=15)
