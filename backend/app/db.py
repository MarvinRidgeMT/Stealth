import logging
import sqlite3
import time
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import database_url, ensure_sqlite_dir

log = logging.getLogger("motorprint.db")


def retire_legacy_sqlite(url: str) -> str | None:
    """Patient ids changed from sequential integers to random strings (review R5). create_all() does not
    migrate, so a SQLite file with the old integer schema is renamed to <file>.legacy-<epoch> (kept, not
    deleted) and a fresh database is created. Returns the new path of the old file, or None."""
    if not url.startswith("sqlite:///") or ":memory:" in url:
        return None
    path = Path(url[len("sqlite:///"):]).expanduser()
    if not path.is_file():
        return None
    con = sqlite3.connect(path)
    try:
        cols = con.execute("PRAGMA table_info(patients)").fetchall()
    finally:
        con.close()
    legacy = any(c[1] == "id" and str(c[2]).upper() == "INTEGER" for c in cols)
    if not legacy:
        return None
    dest = path.with_name(f"{path.name}.legacy-{int(time.time())}")
    path.rename(dest)
    log.warning("Old integer-id database moved to %s; starting a fresh database at %s", dest, path)
    return str(dest)


URL = database_url()
ensure_sqlite_dir(URL)
retire_legacy_sqlite(URL)
_kwargs = {"connect_args": {"check_same_thread": False}} if URL.startswith("sqlite") else {}
engine = create_engine(URL, **_kwargs)

if URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _):  # enforce ON DELETE CASCADE in SQLite
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
