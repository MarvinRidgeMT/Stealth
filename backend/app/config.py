import os
from pathlib import Path

DEFAULT_DB = "sqlite:///./data/motorprint.db"


def database_url() -> str:
    return os.environ.get("DATABASE_URL", DEFAULT_DB)


def ensure_sqlite_dir(url: str) -> None:
    if url.startswith("sqlite:///") and ":memory:" not in url:
        Path(url[len("sqlite:///"):]).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)


def cors_origins() -> list[str]:
    origins = ["http://localhost:3000", "http://127.0.0.1:3000"]
    extra = os.environ.get("FRONTEND_ORIGIN", "")
    origins += [o.strip().rstrip("/") for o in extra.split(",") if o.strip()]
    return origins
