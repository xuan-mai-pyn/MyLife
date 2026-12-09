import hashlib
import json
import logging
import re
import secrets
import sqlite3
import tempfile
import uuid
from datetime import date, datetime, timedelta, timezone
from http import cookies
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

from .config import Config, ROOT
from .database import Database
from .email_service import EmailService
from .security import (
    hash_password,
    password_error,
    random_token,
    token_hash,
    valid_email,
    validate_avatar,
    validate_module_record,
    verify_password,
)

logger = logging.getLogger("mylife")
MODULES = {"finance", "student", "productivity"}
SESSION_COOKIE = "mylife_session"
CSRF_COOKIE = "mylife_csrf"
MAX_JSON_BYTES = 8 * 1024 * 1024
MAX_BACKUP_BYTES = 64 * 1024 * 1024
MAX_RECORDS_PER_MODULE = 5000


class APIError(Exception):
    def __init__(self, status, message, code="request_error"):
        super().__init__(message)
        self.status = status
        self.message = message
        self.code = code


def utc_now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso_time(value):
    return value.isoformat().replace("+00:00", "Z")


def parse_iso(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def public_user(row):
    return {
        "id": row["id"],
        "username": row["username"],
        "email": row["email"],
        "avatar": row["avatar"],
        "bio": row["bio"],
        "birth_date": row["birth_date"],
        "email_verified": bool(row["email_verified"]),
        "created_at": row["created_at"],
    }


class MyLifeApplication:
    def __init__(self, config=None, mailer=None):
        self.config = config or Config.from_env()
        self.database = Database(self.config.database_path)
        self.database.initialize()
        self.mailer = mailer or EmailService(self.config)
        self._dummy_password_hash = hash_password("MyLife-invalid-password-dummy")
        self.network_status = lambda: {
            "status": "offline",
            "local_url": None,
            "lan_ip": None,
            "port": self.config.server_port,
            "lan_url": None,
            "lan_status": "offline",
            "error": "",
        }
        self.network_refresh = None

    def configure_network(self, status_provider, refresh_callback):
        self.network_status = status_provider
        self.network_refresh = refresh_callback

    def __call__(self, environ, start_response):
        try:
            method = environ.get("REQUEST_METHOD", "GET").upper()
            path = unquote(urlparse(environ.get("PATH_INFO", "/")).path)
            if path.startswith("/api/"):
                return self.handle_api(environ, start_response, method, path)
            return self.serve_static(environ, start_response, method, path)
        except APIError as error:
            return self.respond(start_response, error.status, {"error": {"code": error.code, "message": error.message}})
        except Exception:
            logger.exception("Unhandled request error")
            return self.respond(start_response, 500, {"error": {"code": "internal_error", "message": "Đã xảy ra lỗi máy chủ."}})

    def handle_api(self, environ, start_response, method, path):
        method_map = {
            "/api/health": {"GET"},
            "/api/auth/csrf": {"GET"},
            "/api/auth/register": {"POST"},
            "/api/auth/login": {"POST"},
            "/api/auth/logout": {"POST"},
            "/api/auth/me": {"GET"},
            "/api/auth/forgot-password": {"POST"},
            "/api/auth/reset-password": {"POST"},
            "/api/auth/verify-email": {"POST"},
            "/api/auth/change-password": {"POST"},
            "/api/profile": {"GET", "PUT"},
            "/api/profile/avatar": {"POST"},
            "/api/backup": {"GET"},
            "/api/backup/restore": {"POST"},
            "/api/data/migrate-legacy": {"POST"},
            "/api/server/status": {"GET"},
            "/api/server/refresh": {"POST"},
        }
        if path in method_map and method not in method_map[path]:
            return self.method_not_allowed(start_response, method_map[path])
        if path == "/api/health" and method == "GET":
            return self.respond(start_response, 200, {"data": {"status": "ok"}})
        if path == "/api/auth/csrf" and method == "GET":
            jar = self.cookie_jar(environ)
            token = jar.get(CSRF_COOKIE).value if jar.get(CSRF_COOKIE) else ""
            if not re.fullmatch(r"[A-Za-z0-9_-]{32,100}", token):
                token = random_token()
            cookie = self.cookie_header(environ, CSRF_COOKIE, token, http_only=False, max_age=86400)
            return self.respond(start_response, 200, {"data": {"csrf_token": token}}, [("Set-Cookie", cookie)])

        if method in {"POST", "PUT", "PATCH", "DELETE"}:
            self.check_csrf(environ)

        if path == "/api/auth/register" and method == "POST":
            return self.register(environ, start_response)
        if path == "/api/auth/login" and method == "POST":
            return self.login(environ, start_response)
        if path == "/api/auth/logout" and method == "POST":
            return self.logout(environ, start_response)
        if path == "/api/auth/me" and method == "GET":
            user = self.authenticated_user(environ)
            return self.respond(start_response, 200, {"data": {"user": public_user(user)}})
        if path == "/api/auth/forgot-password" and method == "POST":
            return self.forgot_password(environ, start_response)
        if path == "/api/auth/reset-password" and method == "POST":
            return self.reset_password(environ, start_response)
        if path == "/api/auth/verify-email" and method == "POST":
            return self.verify_email(environ, start_response)

        user = self.authenticated_user(environ)
        if path == "/api/backup" and method == "GET":
            return self.download_backup(start_response, user)
        if path == "/api/backup/restore" and method == "POST":
            return self.restore_backup(environ, start_response, user)
        if path == "/api/server/status" and method == "GET":
            return self.respond(start_response, 200, {"data": self.network_status()})
        if path == "/api/server/refresh" and method == "POST":
            if not self.network_refresh:
                raise APIError(503, "Quản lý máy chủ chưa sẵn sàng.", "server_unavailable")
            return self.respond(start_response, 200, {"data": self.network_refresh()})
        if path == "/api/auth/change-password" and method == "POST":
            return self.change_password(environ, start_response, user)
        if path == "/api/profile" and method == "GET":
            with self.database.transaction() as connection:
                pending = connection.execute(
                    """SELECT pending_email FROM email_change_tokens
                       WHERE user_id = ? AND used = 0 AND expires_at > ?
                       ORDER BY created_at DESC LIMIT 1""",
                    (user["id"], iso_time(utc_now())),
                ).fetchone()
            return self.respond(start_response, 200, {"data": {"user": public_user(user), "pending_email": pending["pending_email"] if pending else None}})
        if path == "/api/profile" and method == "PUT":
            return self.update_profile(environ, start_response, user)
        if path == "/api/profile/avatar" and method == "POST":
            return self.update_avatar(environ, start_response, user)
        if path == "/api/data/migrate-legacy" and method == "POST":
            return self.migrate_legacy(environ, start_response, user)

        match = re.fullmatch(r"/api/data/(finance|student|productivity)(?:/([^/]+))?", path)
        if match:
            module, item_id = match.groups()
            allowed = {"GET", "DELETE"} if item_id is None else {"PUT", "DELETE"}
            if method not in allowed:
                return self.method_not_allowed(start_response, allowed)
            if method == "GET" and item_id is None:
                return self.get_module_data(start_response, user, module)
            if method == "DELETE" and item_id is None:
                return self.clear_module_data(start_response, user, module)
            if method == "PUT" and item_id:
                return self.put_module_data(environ, start_response, user, module, item_id)
            if method == "DELETE" and item_id:
                return self.delete_module_data(start_response, user, module, item_id)
        raise APIError(404, "Không tìm thấy API.", "not_found")

    def method_not_allowed(self, start_response, methods):
        body = {"error": {"code": "method_not_allowed", "message": "Phương thức không được hỗ trợ."}}
        return self.respond(start_response, 405, body, [("Allow", ", ".join(sorted(methods)))])

    def register(self, environ, start_response):
        data = self.json_body(environ)
        username = self.string(data, "username", 1, 80)
        email = self.string(data, "email", 1, 254).strip().lower()
        password = data.get("password")
        if not valid_email(email):
            raise APIError(400, "Email không hợp lệ.", "invalid_email")
        message = password_error(password)
        if message:
            raise APIError(400, message, "weak_password")
        now = iso_time(utc_now())
        user_id = str(uuid.uuid4())
        try:
            with self.database.transaction() as connection:
                connection.execute(
                    """INSERT INTO users
                       (id, username, email, password_hash, created_at, updated_at, email_verified)
                       VALUES (?, ?, ?, ?, ?, ?, 1)""",
                    (user_id, username, email, hash_password(password), now, now),
                )
                user = connection.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
                session_token = self.create_session(connection, user_id)
        except sqlite3.IntegrityError as error:
            if "users.email" in str(error).lower() or "unique" in str(error).lower():
                raise APIError(409, "Email này đã được đăng ký.", "email_exists") from error
            raise
        return self.auth_response(environ, start_response, 201, user, session_token)

    def login(self, environ, start_response):
        data = self.json_body(environ)
        email = data.get("email", "")
        password = data.get("password", "")
        if not isinstance(email, str) or not valid_email(email) or not isinstance(password, str):
            raise APIError(400, "Email hoặc mật khẩu không chính xác.", "invalid_credentials")
        normalized_email = email.strip().lower()
        identity = hashlib.sha256(
            (normalized_email + "\0" + environ.get("REMOTE_ADDR", "")).encode("utf-8")
        ).hexdigest()
        now = utc_now()
        failed = False
        with self.database.transaction() as connection:
            attempt = connection.execute(
                "SELECT * FROM login_attempts WHERE identity_hash = ?", (identity,)
            ).fetchone()
            if attempt and attempt["locked_until"] and parse_iso(attempt["locked_until"]) > now:
                raise APIError(429, "Đăng nhập tạm thời bị khóa. Vui lòng thử lại sau.", "login_locked")
            user = connection.execute("SELECT * FROM users WHERE email = ?", (normalized_email,)).fetchone()
            valid = verify_password(password, user["password_hash"] if user else self._dummy_password_hash)
            if not user or not valid:
                self.record_login_failure(connection, identity, attempt, now)
                failed = True
            else:
                connection.execute("DELETE FROM login_attempts WHERE identity_hash = ?", (identity,))
                session_token = self.create_session(connection, user["id"])
        if failed:
            raise APIError(401, "Email hoặc mật khẩu không chính xác.", "invalid_credentials")
        return self.auth_response(environ, start_response, 200, user, session_token)

    def record_login_failure(self, connection, identity, attempt, now):
        if attempt and not attempt["locked_until"]:
            within_window = now - parse_iso(attempt["window_started_at"]) < timedelta(minutes=self.config.login_lock_minutes)
            count = attempt["attempts"] + 1 if within_window else 1
            started = attempt["window_started_at"] if within_window else iso_time(now)
        else:
            count = 1
            started = iso_time(now)
        locked_until = (
            iso_time(now + timedelta(minutes=self.config.login_lock_minutes))
            if count >= self.config.login_attempt_limit
            else ""
        )
        connection.execute(
            """INSERT INTO login_attempts(identity_hash, attempts, window_started_at, locked_until)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(identity_hash) DO UPDATE SET
               attempts = excluded.attempts,
               window_started_at = excluded.window_started_at,
               locked_until = excluded.locked_until""",
            (identity, count, started, locked_until),
        )

    def logout(self, environ, start_response):
        jar = self.cookie_jar(environ)
        token = jar.get(SESSION_COOKIE).value if jar.get(SESSION_COOKIE) else ""
        if token:
            with self.database.transaction() as connection:
                connection.execute("DELETE FROM sessions WHERE session_token_hash = ?", (token_hash(token),))
        headers = [
            ("Set-Cookie", self.cookie_header(environ, SESSION_COOKIE, "", http_only=True, max_age=0)),
        ]
        return self.respond(start_response, 200, {"data": {"logged_out": True}}, headers)

    def forgot_password(self, environ, start_response):
        data = self.json_body(environ)
        email = data.get("email", "")
        if not isinstance(email, str) or not valid_email(email):
            raise APIError(400, "Nhập địa chỉ email hợp lệ.", "invalid_email")
        token = random_token()
        now = utc_now()
        with self.database.transaction() as connection:
            user = connection.execute(
                "SELECT id, email FROM users WHERE email = ?", (email.strip().lower(),)
            ).fetchone()
            if user:
                connection.execute(
                    "UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0",
                    (user["id"],),
                )
                connection.execute(
                    """INSERT INTO password_reset_tokens
                       (id, user_id, token_hash, expires_at, used, created_at)
                       VALUES (?, ?, ?, ?, 0, ?)""",
                    (
                        str(uuid.uuid4()),
                        user["id"],
                        token_hash(token),
                        iso_time(now + timedelta(minutes=30)),
                        iso_time(now),
                    ),
                )
        if user:
            url = f"{self.email_base_url(environ)}/reset-password?token={quote(token)}"
            self.send_mail(user["email"], "Đặt lại mật khẩu MyLife", f"Mở liên kết sau để đặt lại mật khẩu (hết hạn sau 30 phút):\n\n{url}\n")
        return self.respond(
            start_response,
            200,
            {"data": {"message": "Nếu địa chỉ này đã đăng ký, hướng dẫn đặt lại mật khẩu sẽ được gửi qua email."}},
        )

    def reset_password(self, environ, start_response):
        data = self.json_body(environ)
        token = data.get("token")
        password = data.get("password")
        if not isinstance(token, str) or len(token) < 32 or len(token) > 200:
            raise APIError(400, "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.", "invalid_reset_token")
        error = password_error(password)
        if error:
            raise APIError(400, error, "weak_password")
        now = utc_now()
        with self.database.transaction() as connection:
            reset = connection.execute(
                """SELECT * FROM password_reset_tokens
                   WHERE token_hash = ? AND used = 0""",
                (token_hash(token),),
            ).fetchone()
            if not reset or parse_iso(reset["expires_at"]) <= now:
                raise APIError(400, "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.", "invalid_reset_token")
            connection.execute(
                "UPDATE password_reset_tokens SET used = 1 WHERE id = ? AND used = 0",
                (reset["id"],),
            )
            connection.execute(
                "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
                (hash_password(password), iso_time(now), reset["user_id"]),
            )
            connection.execute("DELETE FROM sessions WHERE user_id = ?", (reset["user_id"],))
            connection.execute(
                "UPDATE password_reset_tokens SET used = 1 WHERE user_id = ?",
                (reset["user_id"],),
            )
        headers = [("Set-Cookie", self.cookie_header(environ, SESSION_COOKIE, "", http_only=True, max_age=0))]
        return self.respond(start_response, 200, {"data": {"message": "Đã đổi mật khẩu. Hãy đăng nhập lại."}}, headers)

    def change_password(self, environ, start_response, user):
        data = self.json_body(environ)
        current = data.get("current_password", "")
        password = data.get("password")
        if not isinstance(current, str) or not verify_password(current, user["password_hash"]):
            raise APIError(400, "Mật khẩu hiện tại không chính xác.", "current_password_invalid")
        error = password_error(password)
        if error:
            raise APIError(400, error, "weak_password")
        if verify_password(password, user["password_hash"]):
            raise APIError(400, "Mật khẩu mới phải khác mật khẩu hiện tại.", "password_unchanged")
        jar = self.cookie_jar(environ)
        session = jar.get(SESSION_COOKIE)
        current_hash = token_hash(session.value) if session else ""
        with self.database.transaction() as connection:
            connection.execute(
                "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
                (hash_password(password), iso_time(utc_now()), user["id"]),
            )
            connection.execute(
                "DELETE FROM sessions WHERE user_id = ? AND session_token_hash != ?",
                (user["id"], current_hash),
            )
        return self.respond(start_response, 200, {"data": {"message": "Đã đổi mật khẩu thành công."}})

    def update_profile(self, environ, start_response, user):
        data = self.json_body(environ)
        username = self.string(data, "username", 1, 80)
        bio = data.get("bio", user["bio"])
        birth_date = data.get("birth_date", user["birth_date"])
        if not isinstance(bio, str) or len(bio) > 500:
            raise APIError(400, "Giới thiệu tối đa 500 ký tự.", "invalid_profile")
        if not isinstance(birth_date, str) or (birth_date and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", birth_date)):
            raise APIError(400, "Ngày sinh không hợp lệ.", "invalid_profile")
        if birth_date:
            try:
                parsed_birth_date = date.fromisoformat(birth_date)
            except ValueError as error:
                raise APIError(400, "Ngày sinh không hợp lệ.", "invalid_profile") from error
            if parsed_birth_date > utc_now().date():
                raise APIError(400, "Ngày sinh không thể ở tương lai.", "invalid_profile")
        requested_email = data.get("email", user["email"])
        if not isinstance(requested_email, str) or not valid_email(requested_email):
            raise APIError(400, "Email không hợp lệ.", "invalid_email")
        requested_email = requested_email.strip().lower()
        now = utc_now()
        pending_email = None
        if requested_email != user["email"].lower():
            with self.database.transaction() as connection:
                existing = connection.execute("SELECT id FROM users WHERE email = ?", (requested_email,)).fetchone()
                if existing and existing["id"] != user["id"]:
                    raise APIError(409, "Email này đã được sử dụng.", "email_exists")
                pending = connection.execute(
                    """SELECT id FROM email_change_tokens
                       WHERE pending_email = ? AND used = 0 AND expires_at > ? AND user_id != ?""",
                    (requested_email, iso_time(now), user["id"]),
                ).fetchone()
                if pending:
                    raise APIError(409, "Email này đang chờ xác thực bởi tài khoản khác.", "email_pending")
                connection.execute(
                    "UPDATE email_change_tokens SET used = 1 WHERE user_id = ? AND used = 0",
                    (user["id"],),
                )
                token = random_token()
                connection.execute(
                    """INSERT INTO email_change_tokens
                       (id, user_id, pending_email, token_hash, expires_at, used, created_at)
                       VALUES (?, ?, ?, ?, ?, 0, ?)""",
                    (
                        str(uuid.uuid4()), user["id"], requested_email, token_hash(token),
                        iso_time(now + timedelta(minutes=30)), iso_time(now),
                    ),
                )
                pending_email = requested_email
            url = f"{self.email_base_url(environ)}/verify-email?token={quote(token)}"
            email_sent = self.send_mail(requested_email, "Xác nhận email MyLife", f"Xác nhận email mới bằng liên kết (hết hạn sau 30 phút):\n\n{url}\n")
        else:
            email_sent = True
        with self.database.transaction() as connection:
            connection.execute(
                "UPDATE users SET username = ?, bio = ?, birth_date = ?, updated_at = ? WHERE id = ?",
                (username, bio, birth_date, iso_time(now), user["id"]),
            )
            updated = connection.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        return self.respond(start_response, 200, {"data": {"user": public_user(updated), "pending_email": pending_email, "email_sent": email_sent}})

    def verify_email(self, environ, start_response):
        data = self.json_body(environ)
        token = data.get("token")
        if not isinstance(token, str) or len(token) > 200:
            raise APIError(400, "Liên kết xác thực không hợp lệ hoặc đã hết hạn.", "invalid_email_token")
        now = utc_now()
        try:
            with self.database.transaction() as connection:
                email_token = connection.execute(
                    """SELECT * FROM email_change_tokens
                       WHERE token_hash = ? AND used = 0""",
                    (token_hash(token),),
                ).fetchone()
                if not email_token or parse_iso(email_token["expires_at"]) <= now:
                    raise APIError(400, "Liên kết xác thực không hợp lệ hoặc đã hết hạn.", "invalid_email_token")
                connection.execute(
                    "UPDATE email_change_tokens SET used = 1 WHERE id = ?",
                    (email_token["id"],),
                )
                connection.execute(
                    "UPDATE users SET email = ?, email_verified = 1, updated_at = ? WHERE id = ?",
                    (email_token["pending_email"], iso_time(now), email_token["user_id"]),
                )
        except sqlite3.IntegrityError as error:
            raise APIError(409, "Email này đã được sử dụng.", "email_exists") from error
        return self.respond(start_response, 200, {"data": {"message": "Đã xác thực email."}})

    def update_avatar(self, environ, start_response, user):
        data = self.json_body(environ)
        try:
            avatar = validate_avatar(data.get("avatar"))
        except ValueError as error:
            raise APIError(400, str(error), "invalid_avatar") from error
        with self.database.transaction() as connection:
            connection.execute(
                "UPDATE users SET avatar = ?, updated_at = ? WHERE id = ?",
                (avatar, iso_time(utc_now()), user["id"]),
            )
            updated = connection.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        return self.respond(start_response, 200, {"data": {"user": public_user(updated)}})

    def get_module_data(self, start_response, user, module):
        with self.database.transaction() as connection:
            rows = connection.execute(
                "SELECT payload FROM user_data WHERE user_id = ? AND module = ? ORDER BY updated_at",
                (user["id"], module),
            ).fetchall()
        return self.respond(start_response, 200, {"data": [json.loads(row["payload"]) for row in rows]})

    def put_module_data(self, environ, start_response, user, module, item_id):
        data = self.json_body(environ)
        try:
            validate_module_record(module, data, item_id)
            payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        except (ValueError, TypeError) as error:
            raise APIError(400, str(error), "invalid_record") from error
        if len(payload.encode("utf-8")) > 256_000:
            raise APIError(413, "Bản ghi quá lớn.", "record_too_large")
        with self.database.transaction() as connection:
            connection.execute(
                """INSERT INTO user_data(user_id, module, item_id, payload, updated_at)
                   VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(user_id, module, item_id) DO UPDATE SET
                   payload = excluded.payload, updated_at = excluded.updated_at""",
                (user["id"], module, item_id, payload, iso_time(utc_now())),
            )
        return self.respond(start_response, 200, {"data": data})

    def delete_module_data(self, start_response, user, module, item_id):
        with self.database.transaction() as connection:
            connection.execute(
                "DELETE FROM user_data WHERE user_id = ? AND module = ? AND item_id = ?",
                (user["id"], module, item_id),
            )
        return self.respond(start_response, 200, {"data": {"deleted": True}})

    def clear_module_data(self, start_response, user, module):
        with self.database.transaction() as connection:
            connection.execute("DELETE FROM user_data WHERE user_id = ? AND module = ?", (user["id"], module))
        return self.respond(start_response, 200, {"data": {"cleared": True}})

    def download_backup(self, start_response, user):
        try:
            content = self.database.create_user_backup(user["id"])
        except ValueError as error:
            raise APIError(404, "Không thể tạo bản sao lưu cho tài khoản này.", "backup_unavailable") from error
        filename = f"mylife-backup-{utc_now().strftime('%Y%m%dT%H%M%SZ')}.sqlite3"
        headers = [
            ("Content-Type", "application/vnd.sqlite3"),
            ("Content-Length", str(len(content))),
            ("Content-Disposition", f'attachment; filename="{filename}"'),
            ("Cache-Control", "no-store"),
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            ("Referrer-Policy", "same-origin"),
        ]
        start_response("200 OK", headers)
        return [content]

    def restore_backup(self, environ, start_response, user):
        content = self.backup_body(environ)
        try:
            with tempfile.TemporaryDirectory(prefix="mylife-restore-") as temporary_directory:
                backup_path = Path(temporary_directory) / "uploaded.sqlite3"
                backup_path.write_bytes(content)
                rows = self.database.read_user_backup(backup_path, user["id"])
                records = []
                counts = {module: 0 for module in MODULES}
                for row in rows:
                    module = row["module"]
                    if module not in MODULES:
                        raise ValueError("Tệp sao lưu chứa module không hợp lệ.")
                    counts[module] += 1
                    if counts[module] > MAX_RECORDS_PER_MODULE:
                        raise ValueError("Tệp sao lưu chứa quá nhiều bản ghi.")
                    record = json.loads(row["payload"])
                    validate_module_record(module, record, row["item_id"])
                    records.append((module, row["item_id"], row["payload"], row["updated_at"]))
        except OSError as error:
            logger.exception("Could not stage uploaded backup")
            raise APIError(500, "Không thể xử lý tệp sao lưu.", "backup_processing_failed") from error
        except (sqlite3.Error, UnicodeDecodeError, json.JSONDecodeError, TypeError) as error:
            raise APIError(400, "Tệp sao lưu không hợp lệ hoặc không tương thích.", "invalid_backup") from error
        except ValueError as error:
            raise APIError(400, str(error) or "Tệp sao lưu không hợp lệ.", "invalid_backup") from error

        with self.database.transaction() as connection:
            if not connection.execute("SELECT 1 FROM users WHERE id = ?", (user["id"],)).fetchone():
                raise APIError(401, "Phiên đăng nhập không còn hợp lệ.", "unauthorized")
            connection.execute("DELETE FROM user_data WHERE user_id = ?", (user["id"],))
            connection.executemany(
                """INSERT INTO user_data(user_id, module, item_id, payload, updated_at)
                   VALUES (?, ?, ?, ?, ?)""",
                [(user["id"], module, item_id, payload, updated_at) for module, item_id, payload, updated_at in records],
            )
        return self.respond(start_response, 200, {"data": {"restored": len(records)}})

    def backup_body(self, environ):
        try:
            length = int(environ.get("CONTENT_LENGTH") or "0")
        except ValueError as error:
            raise APIError(400, "Độ dài tệp không hợp lệ.", "invalid_backup") from error
        if length <= 0:
            raise APIError(400, "Tệp sao lưu đang trống.", "invalid_backup")
        if length > MAX_BACKUP_BYTES:
            raise APIError(413, "Kích thước tệp sao lưu vượt quá 64 MiB.", "backup_too_large")
        if environ.get("CONTENT_TYPE", "").split(";", 1)[0].strip().lower() != "application/octet-stream":
            raise APIError(415, "Tệp sao lưu phải được gửi dưới dạng dữ liệu nhị phân.", "unsupported_media_type")
        content = environ["wsgi.input"].read(length)
        if len(content) != length or not content.startswith(b"SQLite format 3\x00"):
            raise APIError(400, "Tệp tải lên không phải bản sao lưu SQLite hợp lệ.", "invalid_backup")
        return content

    def migrate_legacy(self, environ, start_response, user):
        data = self.json_body(environ)
        migration_id = data.get("migration_id")
        modules = data.get("modules")
        if not isinstance(migration_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{16,100}", migration_id):
            raise APIError(400, "Mã chuyển dữ liệu không hợp lệ.", "invalid_migration")
        if not isinstance(modules, dict) or set(modules) - MODULES:
            raise APIError(400, "Dữ liệu chuyển đổi không hợp lệ.", "invalid_migration")
        for module, records in modules.items():
            if not isinstance(records, list) or len(records) > MAX_RECORDS_PER_MODULE:
                raise APIError(400, "Số lượng bản ghi chuyển đổi không hợp lệ.", "invalid_migration")
            for record in records:
                try:
                    item_id = record.get("id") if isinstance(record, dict) else ""
                    validate_module_record(module, record, item_id)
                except (ValueError, TypeError) as error:
                    raise APIError(400, "Có bản ghi cũ không hợp lệ.", "invalid_migration") from error
        with self.database.transaction() as connection:
            claim = connection.execute(
                "SELECT user_id FROM legacy_imports WHERE migration_id = ?", (migration_id,)
            ).fetchone()
            if claim:
                if claim["user_id"] != user["id"]:
                    raise APIError(409, "Dữ liệu trình duyệt này đã được gắn với một tài khoản khác.", "migration_claimed")
                return self.respond(start_response, 200, {"data": {"already_imported": True, "imported": 0}})
            now = iso_time(utc_now())
            connection.execute(
                "INSERT INTO legacy_imports(migration_id, user_id, imported_at) VALUES (?, ?, ?)",
                (migration_id, user["id"], now),
            )
            imported = 0
            for module, records in modules.items():
                for record in records:
                    try:
                        payload = json.dumps(record, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                    except (ValueError, TypeError) as error:
                        raise APIError(400, "Có bản ghi cũ không hợp lệ.", "invalid_migration") from error
                    if len(payload.encode("utf-8")) > 256_000:
                        raise APIError(413, "Bản ghi cũ quá lớn.", "record_too_large")
                    connection.execute(
                        """INSERT INTO user_data(user_id, module, item_id, payload, updated_at)
                           VALUES (?, ?, ?, ?, ?)
                           ON CONFLICT(user_id, module, item_id) DO NOTHING""",
                        (user["id"], module, record["id"], payload, now),
                    )
                    imported += connection.execute("SELECT changes()").fetchone()[0]
        return self.respond(start_response, 200, {"data": {"already_imported": False, "imported": imported}})

    def authenticated_user(self, environ):
        jar = self.cookie_jar(environ)
        cookie = jar.get(SESSION_COOKIE)
        if not cookie:
            raise APIError(401, "Vui lòng đăng nhập để tiếp tục.", "authentication_required")
        now = iso_time(utc_now())
        connection = self.database.connect()
        try:
            row = connection.execute(
                """SELECT users.* FROM sessions
                   JOIN users ON users.id = sessions.user_id
                   WHERE sessions.session_token_hash = ? AND sessions.expires_at > ?""",
                (token_hash(cookie.value), now),
            ).fetchone()
        finally:
            connection.close()
        if not row:
            with self.database.transaction() as connection:
                connection.execute("DELETE FROM sessions WHERE session_token_hash = ?", (token_hash(cookie.value),))
            raise APIError(401, "Vui lòng đăng nhập để tiếp tục.", "authentication_required")
        return row

    def create_session(self, connection, user_id):
        token = random_token()
        now = utc_now()
        connection.execute(
            """INSERT INTO sessions(id, user_id, session_token_hash, expires_at, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (
                str(uuid.uuid4()),
                user_id,
                token_hash(token),
                iso_time(now + timedelta(days=self.config.session_days)),
                iso_time(now),
            ),
        )
        return token

    def auth_response(self, environ, start_response, status, user, token):
        response_user = public_user(user)
        headers = [
            ("Set-Cookie", self.cookie_header(environ, SESSION_COOKIE, token, http_only=True, max_age=self.config.session_days * 86400)),
        ]
        return self.respond(start_response, status, {"data": {"user": response_user}}, headers)

    def send_mail(self, recipient, subject, text):
        try:
            sent = bool(self.mailer.send(recipient, subject, text))
            if not sent:
                logger.warning("SMTP is not configured; account email action was not delivered")
            return sent
        except Exception:
            logger.warning("Account email delivery failed")
            return False

    def email_base_url(self, environ):
        scheme = environ.get("wsgi.url_scheme", "http")
        host = environ.get("HTTP_HOST", "")
        request_url = f"{scheme}://{host}".rstrip("/")
        network = self.network_status()
        if request_url in {network.get("local_url"), network.get("lan_url")}:
            return request_url
        if self.config.app_base_url:
            return self.config.app_base_url
        return network.get("local_url") or "http://localhost:4173"

    def check_csrf(self, environ):
        jar = self.cookie_jar(environ)
        cookie = jar.get(CSRF_COOKIE)
        header = environ.get("HTTP_X_CSRF_TOKEN", "")
        if not cookie or not header or not secrets.compare_digest(cookie.value, header):
            raise APIError(403, "Yêu cầu không hợp lệ. Hãy tải lại trang và thử lại.", "csrf_failed")
        origin = environ.get("HTTP_ORIGIN")
        host = environ.get("HTTP_HOST")
        if origin and host:
            parsed = urlparse(origin)
            if parsed.netloc.lower() != host.lower():
                raise APIError(403, "Nguồn yêu cầu không được phép.", "origin_rejected")
        if environ.get("HTTP_SEC_FETCH_SITE") == "cross-site":
            raise APIError(403, "Nguồn yêu cầu không được phép.", "origin_rejected")

    def cookie_jar(self, environ):
        jar = cookies.SimpleCookie()
        jar.load(environ.get("HTTP_COOKIE", ""))
        return jar

    def cookie_header(self, environ, name, value, http_only, max_age):
        secure = self.config.secure_cookies or environ.get("wsgi.url_scheme") == "https"
        parts = [f"{name}={value}", "Path=/", "SameSite=Strict", f"Max-Age={max_age}"]
        if http_only:
            parts.append("HttpOnly")
        if secure:
            parts.append("Secure")
        return "; ".join(parts)

    def json_body(self, environ):
        try:
            length = int(environ.get("CONTENT_LENGTH") or "0")
        except ValueError as error:
            raise APIError(400, "Độ dài yêu cầu không hợp lệ.", "invalid_request") from error
        if length <= 0 or length > MAX_JSON_BYTES:
            raise APIError(413 if length > MAX_JSON_BYTES else 400, "Kích thước yêu cầu không hợp lệ.", "invalid_request")
        if not environ.get("CONTENT_TYPE", "").lower().startswith("application/json"):
            raise APIError(415, "Yêu cầu phải sử dụng JSON.", "unsupported_media_type")
        try:
            body = environ["wsgi.input"].read(length)
            data = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise APIError(400, "JSON không hợp lệ.", "invalid_json") from error
        if not isinstance(data, dict):
            raise APIError(400, "JSON phải là một đối tượng.", "invalid_json")
        return data

    def string(self, data, key, minimum, maximum):
        value = data.get(key)
        if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
            raise APIError(400, f"Trường {key} không hợp lệ.", "invalid_field")
        return value.strip()

    def respond(self, start_response, status, payload, extra_headers=None):
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        headers = [
            ("Content-Type", "application/json; charset=utf-8"),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            ("Referrer-Policy", "same-origin"),
            ("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' https://unpkg.com https://cdn.jsdelivr.net; connect-src 'self'; frame-ancestors 'none'"),
        ]
        if extra_headers:
            headers.extend(extra_headers)
        phrases = {200: "OK", 201: "Created", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 413: "Payload Too Large", 415: "Unsupported Media Type", 429: "Too Many Requests", 500: "Internal Server Error", 503: "Service Unavailable"}
        start_response(f"{status} {phrases.get(status, 'Error')}", headers)
        return [body]

    def serve_static(self, environ, start_response, method, path):
        if method not in {"GET", "HEAD"}:
            return self.respond(start_response, 405, {"error": {"code": "method_not_allowed", "message": "Phương thức không được hỗ trợ."}})
        relative = path.lstrip("/") or "index.html"
        target = (ROOT / relative).resolve()
        if target != ROOT and ROOT not in target.parents:
            return self.respond(start_response, 403, {"error": {"code": "forbidden", "message": "Không được phép truy cập."}})
        public_file = target == ROOT / "index.html"
        public_directory = any(
            target == ROOT / directory or ROOT / directory in target.parents
            for directory in ("src", "assets")
        )
        if not (public_file or public_directory):
            blocked_prefix = path.startswith(("/backend/", "/storage/", "/tests/", "/.git/"))
            target = ROOT / "index.html" if not Path(path).suffix and not blocked_prefix else None
        if target is None:
            return self.respond(start_response, 404, {"error": {"code": "not_found", "message": "Không tìm thấy tệp."}})
        if not target.is_file():
            target = ROOT / "index.html"
        content_types = {
            ".html": "text/html; charset=utf-8",
            ".js": "text/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".ico": "image/x-icon",
        }
        try:
            content = target.read_bytes()
        except OSError:
            return self.respond(start_response, 404, {"error": {"code": "not_found", "message": "Không tìm thấy tệp."}})
        headers = [
            ("Content-Type", content_types.get(target.suffix.lower(), "application/octet-stream")),
            ("Content-Length", str(len(content))),
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            ("Referrer-Policy", "same-origin"),
            ("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' https://unpkg.com https://cdn.jsdelivr.net; connect-src 'self'; frame-ancestors 'none'"),
        ]
        start_response("200 OK", headers)
        return [b"" if method == "HEAD" else content]


def create_app(config=None, mailer=None):
    return MyLifeApplication(config=config, mailer=mailer)


_application = None


def application(environ, start_response):
    global _application
    if _application is None:
        _application = create_app()
    return _application(environ, start_response)
