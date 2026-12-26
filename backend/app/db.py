import logging
import sqlite3
import time
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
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
if URL.startswith("sqlite"):
    _kwargs = {"connect_args": {"check_same_thread": False}}
else:
    # Hosted Postgres sleeps and drops idle connections, and its pooler doesn't keep prepared statements.
    _kwargs = {"pool_pre_ping": True, "pool_size": 2, "max_overflow": 3, "pool_recycle": 240,
               "connect_args": {"prepare_threshold": None, "connect_timeout": 15}}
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


def add_missing_columns(eng=None) -> list[str]:
    """create_all() never alters existing tables. Adds the columns introduced after the first deploy
    (patients.validation_cohort, sessions.client_id + its unique index) to an existing database. Idempotent."""
    eng = eng or engine
    insp = inspect(eng)
    done = []
    with eng.begin() as con:
        if insp.has_table("patients"):
            cols = {c["name"] for c in insp.get_columns("patients")}
            if "validation_cohort" not in cols:
                con.execute(text("ALTER TABLE patients ADD COLUMN validation_cohort BOOLEAN NOT NULL DEFAULT FALSE"))
                done.append("patients.validation_cohort")
        if insp.has_table("sessions"):
            cols = {c["name"] for c in insp.get_columns("sessions")}
            if "client_id" not in cols:
                con.execute(text("ALTER TABLE sessions ADD COLUMN client_id VARCHAR(64)"))
                done.append("sessions.client_id")
            con.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_patient_client "
                             "ON sessions (patient_id, client_id)"))
    if done:
        log.warning("Added columns to the existing database: %s", ", ".join(done))
    return done
