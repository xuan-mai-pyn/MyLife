import os
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def load_env_file():
    env_file = ROOT / ".env"
    if not env_file.is_file():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip("\"'")
        if key and key.replace("_", "").isalnum() and key not in os.environ:
            os.environ[key] = value


@dataclass(frozen=True)
class Config:
    database_path: Path
    app_base_url: str
    server_host: str
    server_port: int
    session_days: int
    smtp_host: str
    smtp_port: int
    smtp_username: str
    smtp_password: str
    smtp_from: str
    smtp_starttls: bool
    secure_cookies: bool
    login_attempt_limit: int
    login_lock_minutes: int

    @classmethod
    def from_env(cls):
        load_env_file()
        database_path = Path(os.environ.get("MYLIFE_DATABASE_PATH", ROOT / "storage" / "mylife.sqlite3"))
        if not database_path.is_absolute():
            database_path = ROOT / database_path
        server_port = int(os.environ.get("PORT", "4173"))
        if not 1 <= server_port <= 65535:
            raise ValueError("PORT phải nằm trong khoảng 1 đến 65535.")
        return cls(
            database_path=database_path,
            app_base_url=os.environ.get("MYLIFE_BASE_URL", "").rstrip("/"),
            server_host=os.environ.get("MYLIFE_HOST", "auto").strip(),
            server_port=server_port,
            session_days=max(1, int(os.environ.get("MYLIFE_SESSION_DAYS", "14"))),
            smtp_host=os.environ.get("SMTP_HOST", ""),
            smtp_port=int(os.environ.get("SMTP_PORT", "587")),
            smtp_username=os.environ.get("SMTP_USERNAME", ""),
            smtp_password=os.environ.get("SMTP_PASSWORD", ""),
            smtp_from=os.environ.get("SMTP_FROM", ""),
            smtp_starttls=os.environ.get("SMTP_STARTTLS", "true").lower() == "true",
            secure_cookies=os.environ.get("MYLIFE_SECURE_COOKIES", "auto").lower() == "true",
            login_attempt_limit=max(3, int(os.environ.get("MYLIFE_LOGIN_ATTEMPTS", "5"))),
            login_lock_minutes=max(1, int(os.environ.get("MYLIFE_LOGIN_LOCK_MINUTES", "15"))),
        )
