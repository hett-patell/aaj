"""Intentional first installation / verified restore; never a startup command."""
import argparse
import sqlite3

from . import app, storage


def main():
    parser = argparse.ArgumentParser(description="Provision Aaj SQLite storage at AAJ_DB_PATH.")
    parser.add_argument("--adopt-existing", action="store_true",
                        help="Bind an existing, operator-verified diary/backup to this configured path.")
    args = parser.parse_args()
    try:
        method = storage.prepare_existing if args.adopt_existing else storage.provision_new
        kwargs = {"adopt": True} if args.adopt_existing else {}
        identity = method(app._db_path(), app._ensure_schema, app._restrict_sqlite_permissions, **kwargs)
    except (sqlite3.Error, OSError):
        parser.exit(1, "Storage was not provisioned. Check the configured volume, existing diary and identity marker; do not overwrite them.\n")
    print("Aaj database identity (keep with deployment configuration):", identity)


if __name__ == "__main__":
    main()
