"""Encrypted storage for proof images (Fernet, AES-128-CBC + HMAC).

The key comes from STAYCOVERED_KEY, or is generated once into the data dir
for local development. Images never sit on disk in plain form.
"""

from __future__ import annotations

import os
import uuid

from cryptography.fernet import Fernet

from .config import DATA_DIR, UPLOAD_DIR

_KEY_FILE = DATA_DIR / ".vault_key"


def _load_key() -> bytes:
    env = os.getenv("STAYCOVERED_KEY")
    if env:
        return env.encode()
    if _KEY_FILE.exists():
        return _KEY_FILE.read_bytes()
    key = Fernet.generate_key()
    _KEY_FILE.write_bytes(key)
    os.chmod(_KEY_FILE, 0o600)
    return key


_fernet = Fernet(_load_key())


def save(data: bytes) -> str:
    name = f"{uuid.uuid4().hex}.bin"
    (UPLOAD_DIR / name).write_bytes(_fernet.encrypt(data))
    return name


def load(name: str) -> bytes:
    path = (UPLOAD_DIR / name).resolve()
    if path.parent != UPLOAD_DIR.resolve():
        raise ValueError("bad path")
    return _fernet.decrypt(path.read_bytes())


def delete(name: str) -> None:
    path = (UPLOAD_DIR / name).resolve()
    if path.parent == UPLOAD_DIR.resolve() and path.exists():
        path.unlink()
