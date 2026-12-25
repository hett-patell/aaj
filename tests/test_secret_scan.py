from pathlib import Path

from tools import secret_scan


def test_secret_scanner_skips_only_directories_inside_scan_root(tmp_path):
    # A repository checked out under a parent named "build" must still be scanned.
    root = tmp_path / "build" / "repo"
    root.mkdir(parents=True)
    target = root / "config.txt"
    target.write_text("ordinary configuration", encoding="utf-8")
    nested = root / "node_modules" / "package" / "config.txt"
    nested.parent.mkdir(parents=True)
    nested.write_text("ignored dependency content", encoding="utf-8")

    files = list(secret_scan.iter_files(root))
    assert files == [target]
