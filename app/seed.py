import hashlib
import secrets

import os

from app.db import connect, init_schema, reset_application_data


_startup_initialized = False


def initialize_application() -> None:
    """Initialize exactly once for each backend process start."""
    global _startup_initialized
    if _startup_initialized:
        return

    conn = connect()
    init_schema(conn)
    if os.getenv("RESET_DEMO_DATA", "").strip().lower() in {"1", "true", "yes"}:
        reset_application_data(conn)

    # Credentials are bootstrap configuration only. Uploaded workspaces are
    # intentionally kept in memory by the HTTP server and are never seeded.
    def password_hash(password: str) -> str:
        salt = secrets.token_bytes(16)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
        return f"pbkdf2_sha256$200000${salt.hex()}${digest.hex()}"

    users = [
        ("U-001", "alex", password_hash("intellstock123"), "Alex Mehta", "WAREHOUSE_MANAGER", "alex@intellstock.ai"),
        ("U-002", "admin", password_hash("123"), "IntellStock Administrator", "ADMIN", "admin@intellstock.ai"),
        ("U-003", "ravi", password_hash("proc123"), "Ravi Iyer", "PROCUREMENT_MANAGER", "ravi@intellstock.ai"),
        ("U-004", "neha", password_hash("ops123"), "Neha Kapoor", "OPERATOR", "neha@intellstock.ai"),
        ("U-005", "viewer", password_hash("view123"), "Arun Das", "VIEWER", "arun@intellstock.ai"),
    ]
    conn.executemany("INSERT OR IGNORE INTO users VALUES (?,?,?,?,?,?)", users)
    conn.commit()

    conn.close()
    _startup_initialized = True


def seed() -> None:
    """Backward-compatible alias for non-server callers."""
    initialize_application()
