import sqlite3
from contextlib import contextmanager
from pathlib import Path


SCHEMA_VERSION = 1


class Database:
    def __init__(self, path):
        self.path = Path(path)

    def connect(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 10000")
        return connection

    @contextmanager
    def transaction(self):
        connection = self.connect()
        try:
            connection.execute("BEGIN IMMEDIATE")
            with connection:
                yield connection
        finally:
            connection.close()

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = self.connect()
        try:
            connection.execute("PRAGMA journal_mode = WAL")
            current = connection.execute("PRAGMA user_version").fetchone()[0]
            if current > SCHEMA_VERSION:
                raise RuntimeError("Database schema is newer than this application")
            if current < 1:
                connection.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS users (
                        id TEXT PRIMARY KEY,
                        username TEXT NOT NULL CHECK(length(username) BETWEEN 1 AND 80),
                        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        password_hash TEXT NOT NULL,
                        avatar TEXT,
                        bio TEXT NOT NULL DEFAULT '',
                        birth_date TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        email_verified INTEGER NOT NULL DEFAULT 0 CHECK(email_verified IN (0, 1))
                    );
                    CREATE TABLE IF NOT EXISTS sessions (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        session_token_hash TEXT NOT NULL UNIQUE,
                        expires_at TEXT NOT NULL,
                        created_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
                    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
                    CREATE TABLE IF NOT EXISTS password_reset_tokens (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        token_hash TEXT NOT NULL UNIQUE,
                        expires_at TEXT NOT NULL,
                        used INTEGER NOT NULL DEFAULT 0 CHECK(used IN (0, 1)),
                        created_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS password_reset_expiry ON password_reset_tokens(expires_at);
                    CREATE TABLE IF NOT EXISTS email_change_tokens (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        pending_email TEXT NOT NULL COLLATE NOCASE,
                        token_hash TEXT NOT NULL UNIQUE,
                        expires_at TEXT NOT NULL,
                        used INTEGER NOT NULL DEFAULT 0 CHECK(used IN (0, 1)),
                        created_at TEXT NOT NULL
                    );
                    CREATE TABLE IF NOT EXISTS login_attempts (
                        identity_hash TEXT PRIMARY KEY,
                        attempts INTEGER NOT NULL,
                        window_started_at TEXT NOT NULL,
                        locked_until TEXT NOT NULL DEFAULT ''
                    );
                    CREATE TABLE IF NOT EXISTS user_data (
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        module TEXT NOT NULL CHECK(module IN ('finance', 'student', 'productivity')),
                        item_id TEXT NOT NULL,
                        payload TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        PRIMARY KEY(user_id, module, item_id)
                    );
                    CREATE INDEX IF NOT EXISTS user_data_module ON user_data(user_id, module);
                    CREATE TABLE IF NOT EXISTS legacy_imports (
                        migration_id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        imported_at TEXT NOT NULL
                    );
                    PRAGMA user_version = 1;
                    """
                )
        finally:
            connection.close()
