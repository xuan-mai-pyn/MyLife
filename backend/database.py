import sqlite3
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory


SCHEMA_VERSION = 1
BACKUP_METADATA_TABLE = "mylife_backup_metadata"
BACKUP_TABLE_COLUMNS = {
    "users": {"id", "username", "email", "password_hash", "avatar", "bio", "birth_date", "created_at", "updated_at", "email_verified"},
    "sessions": {"id", "user_id", "session_token_hash", "expires_at", "created_at"},
    "password_reset_tokens": {"id", "user_id", "token_hash", "expires_at", "used", "created_at"},
    "email_change_tokens": {"id", "user_id", "pending_email", "token_hash", "expires_at", "used", "created_at"},
    "login_attempts": {"identity_hash", "attempts", "window_started_at", "locked_until"},
    "user_data": {"user_id", "module", "item_id", "payload", "updated_at"},
    "legacy_imports": {"migration_id", "user_id", "imported_at"},
    BACKUP_METADATA_TABLE: {"schema_version", "owner_user_id"},
}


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

    def create_user_backup(self, user_id):
        with TemporaryDirectory(prefix="mylife-backup-") as temporary_directory:
            backup_path = Path(temporary_directory) / "backup.sqlite3"
            source = self.connect()
            destination = sqlite3.connect(backup_path)
            try:
                source.backup(destination)
                destination.execute("PRAGMA foreign_keys = ON")
                destination.execute("BEGIN IMMEDIATE")
                owner = destination.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
                if owner is None:
                    raise ValueError("Tài khoản không tồn tại.")

                for table in (
                    "sessions",
                    "password_reset_tokens",
                    "email_change_tokens",
                    "login_attempts",
                    "legacy_imports",
                ):
                    destination.execute(f"DELETE FROM {table}")
                destination.execute("DELETE FROM user_data WHERE user_id != ?", (user_id,))
                destination.execute("DELETE FROM users WHERE id != ?", (user_id,))
                destination.execute(
                    f"""CREATE TABLE {BACKUP_METADATA_TABLE} (
                        schema_version INTEGER NOT NULL,
                        owner_user_id TEXT NOT NULL
                    )"""
                )
                destination.execute(
                    f"INSERT INTO {BACKUP_METADATA_TABLE}(schema_version, owner_user_id) VALUES (?, ?)",
                    (SCHEMA_VERSION, user_id),
                )
                destination.commit()
            except Exception:
                destination.rollback()
                raise
            finally:
                source.close()
                destination.close()
            return backup_path.read_bytes()

    def read_user_backup(self, backup_path, user_id):
        uri = f"{backup_path.resolve().as_uri()}?mode=ro&immutable=1"
        connection = None
        try:
            connection = sqlite3.connect(uri, uri=True)
            connection.row_factory = sqlite3.Row
            tables = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
                )
            }
            if tables != set(BACKUP_TABLE_COLUMNS):
                raise ValueError("Cấu trúc tệp sao lưu không tương thích.")
            if connection.execute("PRAGMA user_version").fetchone()[0] != SCHEMA_VERSION:
                raise ValueError("Phiên bản cơ sở dữ liệu trong tệp sao lưu không tương thích.")
            for table, expected_columns in BACKUP_TABLE_COLUMNS.items():
                columns = {
                    row[1] for row in connection.execute(f"PRAGMA table_info({table})")
                }
                if not expected_columns.issubset(columns):
                    raise ValueError("Cấu trúc tệp sao lưu không tương thích.")

            integrity = connection.execute("PRAGMA integrity_check")
            if any(row[0] != "ok" for row in integrity):
                raise ValueError("Tệp sao lưu bị lỗi toàn vẹn.")
            if connection.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("Tệp sao lưu có quan hệ dữ liệu không hợp lệ.")

            metadata = connection.execute(
                f"SELECT schema_version, owner_user_id FROM {BACKUP_METADATA_TABLE}"
            ).fetchall()
            owners = connection.execute("SELECT id FROM users").fetchall()
            if (
                len(metadata) != 1
                or metadata[0]["schema_version"] != SCHEMA_VERSION
                or metadata[0]["owner_user_id"] != user_id
                or len(owners) != 1
                or owners[0]["id"] != user_id
            ):
                raise ValueError("Tệp sao lưu không thuộc tài khoản đang đăng nhập.")

            for table in ("sessions", "password_reset_tokens", "email_change_tokens", "login_attempts", "legacy_imports"):
                if connection.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone():
                    raise ValueError("Tệp sao lưu chứa dữ liệu ngoài phạm vi hỗ trợ.")
            return connection.execute(
                "SELECT module, item_id, payload, updated_at FROM user_data WHERE user_id = ? ORDER BY module, item_id",
                (user_id,),
            ).fetchall()
        except sqlite3.Error as error:
            raise ValueError("Tệp sao lưu không phải cơ sở dữ liệu SQLite hợp lệ.") from error
        finally:
            if connection is not None:
                connection.close()
