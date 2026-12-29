"""Review the served artifact, local first visit and PWA update without real data or APIs."""
import hashlib
import json
import subprocess
from pathlib import Path

import pytest

from tools.release_receipt import landing_weight, receipt, sw_list

ROOT = Path(__file__).resolve().parents[1]


def test_candidate_is_the_artifact_served_by_fastapi(client):
    data = receipt(ROOT / "frontend/dist")
    assert data["precache_assets"] > 0 and len(data["bundle_sha256"]) == 64
    for route in ("/", "/landing"):
        response = client.get(route)
        assert response.status_code == 200
        assert hashlib.sha256(response.content).hexdigest() == data["index_sha256"]
    assert f'const VERSION = "{data["sw_version"]}";' in client.get("/sw.js").text


def test_partial_deploy_fails_and_receipt_tracks_contents(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text('<script type="module" src="/assets/app-x.js"></script>')
    (tmp_path / "sw.js").write_text(
        'const VERSION = "aaj-test-v1-11223344";\nconst BUILD_ASSETS = ["./assets/app-x.js"];\n'
        'const CORE_SHELL = ["./", "./boot.js?v=123",];\nconst OPTIONAL_ICONS = [];'
    )
    with pytest.raises(ValueError, match="asset list differs"):
        receipt(tmp_path)
    (tmp_path / "assets/app-x.js").write_text("// Aaj")
    with pytest.raises(ValueError, match="missing public file"):
        receipt(tmp_path)
    (tmp_path / "boot.js").write_text("// first theme")
    first = receipt(tmp_path)
    assert receipt(tmp_path) == first
    (tmp_path / "boot.js").write_text("// new theme")
    second = receipt(tmp_path)
    assert second["index_sha256"] == first["index_sha256"]
    assert second["bundle_sha256"] != first["bundle_sha256"]
    (tmp_path / "index.html").write_text('<script src="/assets/missing.js"></script>')
    with pytest.raises(ValueError, match="index references"):
        receipt(tmp_path)


def test_cold_landing_js_deduplicates_and_excludes_other_dynamic_routes(tmp_path):
    manifest = {
        "index.html": {"file": "index.js", "imports": ["shared"], "dynamicImports": ["diary"]},
        "src/pages/LandingPage.tsx": {"file": "landing.js", "imports": ["shared"]},
        "shared": {"file": "shared.js"}, "diary": {"file": "diary.js"},
    }
    (tmp_path / ".vite").mkdir()
    (tmp_path / ".vite/manifest.json").write_text(json.dumps(manifest))
    for p in ("boot.js", "index.js", "landing.js", "shared.js"):
        (tmp_path / p).write_bytes(b"x" * 100)
    sizes = landing_weight(tmp_path)
    assert sizes["landing_js_raw_bytes"] == 400
    assert 0 < sizes["landing_js_gzip6_bytes"] < 400


def test_mark_and_wordmark_for_both_themes_are_precached():
    sw = (ROOT / "frontend/dist/sw.js").read_text(encoding="utf-8")
    assert {f"./logo-{kind}-{mode}.svg" for kind in ("mark", "nav")
            for mode in ("light", "dark")}.issubset(sw_list(sw, "CORE_SHELL"))


def test_logo_content_only_edit_changes_sw_version(tmp_path):
    (tmp_path / "index.html").write_text("<!doctype html>")
    (tmp_path / "boot.js").write_text("// theme")
    mark = tmp_path / "logo-mark-dark.svg"
    mark.write_text("<svg><!-- first --></svg>")
    script = (f'import {{shellStamp}} from {json.dumps((ROOT / "frontend/scripts/shellStamp.mjs").as_uri())};'
              f'console.log(shellStamp(new URL({json.dumps(tmp_path.as_uri() + "/")}),'
              '["./assets/fixed.js"],"worker"));')

    def stamp():
        return subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT,
                              capture_output=True, text=True, check=True, timeout=10).stdout.strip()

    first = stamp()
    assert len(first) == 8 and stamp() == first
    mark.write_text("<svg><!-- new dark mark --></svg>")
    assert stamp() != first


def test_landing_and_diary_are_independent_code_branches():
    app = (ROOT / "frontend/src/App.tsx").read_text(encoding="utf-8")
    diary = (ROOT / "frontend/src/DiaryApp.tsx").read_text(encoding="utf-8")
    assert 'import("./DiaryApp")' in app
    assert "AajProvider" not in app
    assert "landing ? <Landing /> : <Diary />" in app and "<AajProvider>" in diary


def test_rendered_no_credit_judge_deep_links(tmp_path):
    esbuild = ROOT / "frontend/node_modules/.bin/esbuild"
    if not esbuild.is_file():
        pytest.skip("Install frontend dependencies for this React acceptance test")
    bundle = tmp_path / "judge-render.cjs"
    built = subprocess.run([str(esbuild), "tests/render_judge_landing.mjs", "--bundle", "--format=cjs",
                            "--platform=node", f"--outfile={bundle}"], cwd=ROOT, text=True,
                           capture_output=True, timeout=35)
    assert built.returncode == 0, built.stderr
    run = subprocess.run(["node", str(bundle)], cwd=ROOT, text=True, capture_output=True, timeout=30)
    assert run.returncode == 0, run.stderr


def test_health_declines_missing_or_invalid_db_without_creating_or_disclosing_it(client, tmp_path, monkeypatch):
    missing = tmp_path / "missing data ?#1.db"
    monkeypatch.setenv("AAJ_DB_PATH", str(missing))
    result = client.get("/health")
    assert result.status_code == 503 and result.json()["ok"] is False
    assert not missing.exists(), "a probe must not create a replacement empty diary"
    missing.write_bytes(b"fixture: not a database")
    result = client.get("/health")
    assert result.status_code == 503 and result.json()["database_readable"] is False
    assert result.headers["cache-control"] == "no-store"
    assert str(missing) not in result.text and "fixture:" not in result.text


def test_legacy_diary_survives_migration_online_backup_and_reopen(tmp_path, monkeypatch, device_a):
    import sqlite3
    from contextlib import closing
    from fastapi.testclient import TestClient
    from server import app as app_mod

    live = tmp_path / "legacy diary ?#1.db"
    backup = tmp_path / "restored diary.db"
    monkeypatch.setenv("AAJ_DB_PATH", str(live))
    monkeypatch.setenv("AAJ_SEED_PATH", str(tmp_path / "missing.json"))
    with closing(sqlite3.connect(live)) as old:
        old.execute("CREATE TABLE entries (id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, "
                    "date TEXT NOT NULL, created_at TEXT NOT NULL, transcript TEXT NOT NULL)")
        old.execute("INSERT INTO entries VALUES(7,?,?,?,?)", (device_a["X-Device-Id"], "2026-12-20",
                    "2026-12-20T12:00:00+05:30", "A synthetic pre-upgrade memory."))
        old.commit()

    with TestClient(app_mod.app) as app, closing(sqlite3.connect(live)) as source:
        assert source.execute("PRAGMA journal_mode").fetchone() == ("wal",)
        assert app.get("/health").json()["database_readable"] is True
        listed = app.get("/api/entries?include_sample=0", headers=device_a).json()
        assert [e["id"] for e in listed["entries"]] == [7]
        created = app.post("/api/entries/text", headers=device_a, json={
            "transcript":"A synthetic post-upgrade memory.", "delete_generation":listed["generation"]
        })
        assert created.status_code == 200
        before = app.get("/api/entries?include_sample=0", headers=device_a).json()
        with closing(sqlite3.connect(backup)) as target:
            source.backup(target)  # consistent snapshot while source WAL connection is live
            assert target.execute("PRAGMA quick_check").fetchone() == ("ok",)

    # A verified restore carries the matching persistent identity marker.
    app_mod.storage.identity_path(backup).write_bytes(app_mod.storage.identity_path(live).read_bytes())
    monkeypatch.setenv("AAJ_DB_PATH", str(backup))
    with TestClient(app_mod.app) as reopened:
        after = reopened.get("/api/entries?include_sample=0", headers=device_a).json()
        assert [(e["id"],e["transcript"]) for e in after["entries"]] == [
            (e["id"],e["transcript"]) for e in before["entries"]
        ]
        assert len(after["entries"]) == 2 and after["generation"] == before["generation"]
        assert reopened.get("/health").status_code == 200
