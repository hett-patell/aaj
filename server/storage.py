"""SQLite identity and lifecycle: normal service opens cannot provision storage."""
from __future__ import annotations

import os
import re
import secrets
import sqlite3
import stat
from contextlib import closing, contextmanager
from pathlib import Path

# Pin the exact file and identity selected by successful startup. A missing
# mount, substituted database, or in-process path change is not a fresh diary.
_ready: dict[Path, tuple[int, int, str]] = {}
_ID = re.compile(r"[0-9a-f]{64}")
_REQUIRED_LEGACY_COLUMNS = {"id", "device_id", "date", "created_at", "transcript"}
_ID_TABLE = "aaj_database_identity"


def _path(path: Path) -> Path:
    # Preserve the configured path across symlink target changes.
    return Path(os.path.abspath(path))


def identity_path(path: Path) -> Path:
    return Path(str(_path(path)) + ".identity")


def _invalid() -> sqlite3.OperationalError:
    return sqlite3.OperationalError("Diary storage identity or availability check failed.")


def _valid_identity(identity: str) -> str:
    if not isinstance(identity, str) or not _ID.fullmatch(identity):
        raise _invalid()
    return identity


def _expected_identity() -> str | None:
    raw = os.environ.get("AAJ_DB_EXPECTED_ID", "").strip()
    return _valid_identity(raw) if raw else None


def _marker(path: Path) -> str | None:
    try:
        value = identity_path(path).read_text(encoding="ascii").strip()
    except FileNotFoundError:
        return None
    except (UnicodeError, OSError) as exc:
        raise _invalid() from exc
    return _valid_identity(value)


def _write_marker(path: Path, identity: str) -> None:
    # Exclusive creation under the startup lock. A failed/partial write is
    # deliberately invalid and needs operator investigation, not auto-reset.
    with os.fdopen(os.open(identity_path(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600),
                   "w", encoding="ascii") as handle:
        handle.write(identity + "\n")
        handle.flush()
        os.fsync(handle.fileno())


def _signature(path: Path) -> tuple[int, int]:
    st = path.stat()
    if not stat.S_ISREG(st.st_mode) or st.st_size == 0:
        raise _invalid()
    return st.st_dev, st.st_ino


def _identity(conn: sqlite3.Connection) -> str | None:
    exists = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
                          (_ID_TABLE,)).fetchone()
    if not exists:
        return None
    rows = conn.execute(f"SELECT id FROM {_ID_TABLE}").fetchall()
    if len(rows) != 1:
        raise _invalid()
    return _valid_identity(rows[0][0])


@contextmanager
def _startup_lock(path: Path):
    # Serializes provisioning / schema upgrades between independent workers.
    # It is never opened by normal requests or readiness probes.
    lock_path = Path(str(path) + ".identity.lock")
    with os.fdopen(os.open(lock_path, os.O_CREAT | os.O_RDWR, 0o600), "a+b") as lock:
        if os.name == "nt":  # pragma: no cover - Windows local development
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
            try:
                yield
            finally:
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def _open(path: Path, mode: str, isolation_level: str | None = "", timeout: float = 10.0):
    conn = sqlite3.connect(path.as_uri() + "?mode=" + mode, uri=True,
                           timeout=timeout, isolation_level=isolation_level)
    conn.row_factory = sqlite3.Row
    return conn


def _record_identity(conn: sqlite3.Connection, identity: str):
    conn.execute(f"CREATE TABLE {_ID_TABLE} (id TEXT NOT NULL PRIMARY KEY)")
    conn.execute(f"INSERT INTO {_ID_TABLE} VALUES (?)", (identity,))
    conn.commit()


def _prepare(path: Path, ensure_schema, restrict_permissions, *, create=False, adopt=False):
    # Startup must validate expected identity BEFORE any schema change.
    marker, expected = _marker(path), _expected_identity()
    if expected and marker and marker != expected:
        raise _invalid()
    with closing(_open(path, "rw")) as conn:
        db_id = _identity(conn)
        if not create and not db_id:
            columns = {r[1] for r in conn.execute("PRAGMA table_info(entries)")}
            if not _REQUIRED_LEGACY_COLUMNS.issubset(columns):
                raise _invalid()  # not a recognizable pre-identity Aaj diary
        if marker or expected:
            if db_id != (expected or marker):
                raise _invalid()
        elif db_id and not create and not adopt:
            # A post-upgrade backup must carry the matching external marker,
            # or an operator explicitly adopt it after confirming the restore.
            raise _invalid()
        before = path.stat()
        restrict_permissions(path)
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA secure_delete=ON")
        ensure_schema(conn)
        if not db_id:
            db_id = secrets.token_hex(32)
            _record_identity(conn, db_id)
        if marker is None:
            _write_marker(path, db_id)
        actual = _signature(path)
        if actual != (before.st_dev, before.st_ino):
            raise _invalid()
        restrict_permissions(path)
        return db_id, actual


def forget_ready(path: Path) -> None:
    _ready.pop(_path(path), None)


def prepare_existing(path: Path, ensure_schema, restrict_permissions, *, adopt=False) -> str:
    path = _path(path)
    forget_ready(path)
    _signature(path)  # No mkdir, lock file, or DB creation on missing volume.
    with _startup_lock(path):
        _signature(path)
        db_id, signature = _prepare(path, ensure_schema, restrict_permissions, adopt=adopt)
        _ready[path] = (*signature, db_id)
        return db_id


def provision_new(path: Path, ensure_schema, restrict_permissions) -> str:
    path = _path(path)
    # Parent directory must be intentionally created/configured by operator.
    if path.exists() or _marker(path) is not None or _expected_identity():
        raise _invalid()
    with _startup_lock(path):
        if path.exists() or _marker(path) is not None:
            raise _invalid()
        # Only this explicit, exclusive first-install command creates a DB.
        os.close(os.open(path, os.O_RDWR | os.O_CREAT | os.O_EXCL, 0o600))
        db_id, _ = _prepare(path, ensure_schema, restrict_permissions, create=True)
        return db_id


def open_ready(path: Path, restrict_permissions, isolation_level: str | None = "", *, readonly=False):
    path = _path(path)
    binding = _ready.get(path)
    if binding is None:
        raise _invalid()
    dev, inode, expected = binding
    if _signature(path) != (dev, inode) or _marker(path) != expected:
        raise _invalid()
    configured = _expected_identity()
    if configured is not None and configured != expected:
        raise _invalid()
    if not readonly:
        restrict_permissions(path)
    conn = _open(path, "ro" if readonly else "rw", isolation_level,
                 timeout=1.0 if readonly else 10.0)
    try:
        if _identity(conn) != expected or _signature(path) != (dev, inode):
            raise _invalid()
        if not readonly:
            conn.execute("PRAGMA busy_timeout=5000")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.execute("PRAGMA secure_delete=ON")
        return conn
    except BaseException:
        conn.close()
        raise
