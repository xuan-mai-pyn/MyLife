import json
import re
import sqlite3
import tempfile
import unittest
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import unquote
from wsgiref.util import setup_testing_defaults

from backend.app import create_app
from backend.config import Config
from backend.security import token_hash


class FakeMailer:
    def __init__(self):
        self.messages = []

    def send(self, recipient, subject, text):
        self.messages.append((recipient, subject, text))
        return True


class WSGIClient:
    def __init__(self, app):
        self.app = app
        self.cookies = {}
        self.csrf = ""
        self.remote_addr = "127.0.0.1"

    def request(self, method, path, body=None, csrf=True, raw_body=None, content_type="application/json"):
        if raw_body is None:
            raw_body = json.dumps(body).encode("utf-8") if body is not None else b""
        environ = {}
        setup_testing_defaults(environ)
        environ.update({
            "REQUEST_METHOD": method,
            "PATH_INFO": path.split("?", 1)[0],
            "QUERY_STRING": path.partition("?")[2],
            "CONTENT_TYPE": content_type,
            "CONTENT_LENGTH": str(len(raw_body)),
            "wsgi.input": __import__("io").BytesIO(raw_body),
            "HTTP_HOST": "testserver",
            "HTTP_ORIGIN": "http://testserver",
            "REMOTE_ADDR": self.remote_addr,
            "HTTP_COOKIE": "; ".join(f"{key}={value}" for key, value in self.cookies.items()),
        })
        if csrf and method in {"POST", "PUT", "PATCH", "DELETE"}:
            environ["HTTP_X_CSRF_TOKEN"] = self.csrf
        result = {}

        def start_response(status, headers):
            result["status"] = int(status.split(" ", 1)[0])
            result["headers"] = headers

        response_body = b"".join(self.app(environ, start_response))
        self.last_headers = result["headers"]
        for header, value in result["headers"]:
            if header.lower() == "set-cookie":
                from http.cookies import SimpleCookie
                jar = SimpleCookie()
                jar.load(value)
                for key, morsel in jar.items():
                    if morsel["max-age"] == "0":
                        self.cookies.pop(key, None)
                    else:
                        self.cookies[key] = morsel.value
        if response_body:
            try:
                payload = json.loads(response_body)
            except (json.JSONDecodeError, UnicodeDecodeError):
                try:
                    payload = {"body": response_body.decode("utf-8")}
                except UnicodeDecodeError:
                    payload = {"body": response_body}
        else:
            payload = {}
        if path == "/api/auth/csrf" and result["status"] == 200:
            self.csrf = payload["data"]["csrf_token"]
        return result["status"], payload

    def bootstrap(self):
        return self.request("GET", "/api/auth/csrf")


class AuthenticationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        config = replace(Config.from_env(), database_path=Path(self.temp_dir.name) / "test.sqlite3")
        self.mailer = FakeMailer()
        self.app = create_app(config, self.mailer)
        self.client_a = WSGIClient(self.app)
        self.client_b = WSGIClient(self.app)
        self.client_a.bootstrap()
        self.client_b.bootstrap()
        self.user_a = self.register(self.client_a, "alice@example.test")
        self.user_b = self.register(self.client_b, "bob@example.test")

    def tearDown(self):
        self.temp_dir.cleanup()

    def register(self, client, email):
        status, response = client.request("POST", "/api/auth/register", {
            "username": email.split("@")[0],
            "email": email,
            "password": "StrongPass123!"
        })
        self.assertEqual(status, 201)
        return response["data"]["user"]

    def test_registration_duplicate_and_password_hash(self):
        status, response = self.client_a.request("POST", "/api/auth/register", {
            "username": "Alice",
            "email": "alice@example.test",
            "password": "StrongPass123!"
        })
        self.assertEqual(status, 409)
        self.assertEqual(response["error"]["code"], "email_exists")
        status, _ = self.client_a.request("POST", "/api/auth/register", {
            "username": "Bad",
            "email": "bad@example.test",
            "password": "weak"
        })
        self.assertEqual(status, 400)
        connection = sqlite3.connect(self.app.database.path)
        try:
            password_hash = connection.execute(
                "SELECT password_hash FROM users WHERE email = ?",
                ("alice@example.test",),
            ).fetchone()[0]
            session_hash = connection.execute(
                "SELECT session_token_hash FROM sessions WHERE user_id = ?",
                (self.user_a["id"],),
            ).fetchone()[0]
        finally:
            connection.close()
        self.assertTrue(password_hash.startswith("scrypt$"))
        self.assertNotEqual(password_hash, "StrongPass123!")
        session_token = self.client_a.cookies["mylife_session"]
        self.assertEqual(session_hash, token_hash(session_token))
        self.assertNotEqual(session_hash, session_token)

    def test_login_persists_session_and_locks_after_failed_attempts(self):
        client = WSGIClient(self.app)
        client.bootstrap()
        status, response = client.request("POST", "/api/auth/login", {
            "email": "alice@example.test",
            "password": "WrongPassword123!"
        })
        self.assertEqual(status, 401)
        self.assertEqual(response["error"]["message"], "Email hoặc mật khẩu không chính xác.")
        status, response = client.request("POST", "/api/auth/login", {
            "email": "alice@example.test",
            "password": "StrongPass123!"
        })
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["user"]["id"], self.user_a["id"])
        status, response = client.request("GET", "/api/auth/me")
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["user"]["email"], "alice@example.test")

        limited = WSGIClient(self.app)
        limited.bootstrap()
        limited.remote_addr = "192.0.2.55"
        for _ in range(self.app.config.login_attempt_limit):
            status, _ = limited.request("POST", "/api/auth/login", {
                "email": "alice@example.test",
                "password": "WrongPassword123!"
            })
        self.assertEqual(status, 401)
        status, _ = limited.request("POST", "/api/auth/login", {
            "email": "alice@example.test",
            "password": "StrongPass123!"
        })
        self.assertEqual(status, 429)

    def test_csrf_logout_and_protected_api(self):
        anonymous = WSGIClient(self.app)
        anonymous.bootstrap()
        status, _ = anonymous.request("GET", "/api/data/finance")
        self.assertEqual(status, 401)
        status, _ = anonymous.request("POST", "/api/data/finance/entry", {"id": "entry"}, csrf=False)
        self.assertEqual(status, 403)
        status, response = self.client_a.request("POST", "/api/auth/logout", {})
        self.assertEqual(status, 200)
        status, _ = self.client_a.request("GET", "/api/auth/me")
        self.assertEqual(status, 401)

    def test_network_status_and_refresh_require_authentication_and_csrf(self):
        state = {
            "status": "online",
            "local_url": "http://127.0.0.1:4173",
            "lan_ip": "192.168.1.20",
            "port": 4173,
            "lan_url": "http://192.168.1.20:4173",
            "lan_status": "online",
            "error": "",
        }
        self.app.configure_network(lambda: state, lambda: state)
        anonymous = WSGIClient(self.app)
        anonymous.bootstrap()
        status, _ = anonymous.request("GET", "/api/server/status")
        self.assertEqual(status, 401)
        status, _ = anonymous.request("POST", "/api/server/refresh", {})
        self.assertEqual(status, 401)
        status, response = self.client_a.request("GET", "/api/server/status")
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["lan_url"], "http://192.168.1.20:4173")
        status, _ = self.client_a.request("POST", "/api/server/refresh", {}, csrf=False)
        self.assertEqual(status, 403)
        status, response = self.client_a.request("POST", "/api/server/refresh", {})
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["lan_ip"], "192.168.1.20")

    def test_email_links_use_only_a_known_server_origin(self):
        state = {
            "local_url": "http://127.0.0.1:4173",
            "lan_url": "http://192.168.1.20:4173",
        }
        self.app.configure_network(lambda: state, lambda: state)
        self.assertEqual(
            self.app.email_base_url({"wsgi.url_scheme": "http", "HTTP_HOST": "192.168.1.20:4173"}),
            "http://192.168.1.20:4173",
        )
        self.assertEqual(
            self.app.email_base_url({"wsgi.url_scheme": "http", "HTTP_HOST": "attacker.example"}),
            "http://127.0.0.1:4173",
        )

    def test_records_are_isolated_by_user(self):
        record = {
            "id": "entry-1",
            "type": "transaction",
            "title": "Rent",
            "amount": 900,
            "txType": "expense",
            "category": "Housing",
            "date": "2026-01-02",
            "note": "",
        }
        status, _ = self.client_a.request("PUT", "/api/data/finance/entry-1", record)
        self.assertEqual(status, 200)
        status, response = self.client_b.request("GET", "/api/data/finance")
        self.assertEqual(status, 200)
        self.assertEqual(response["data"], [])
        status, response = self.client_b.request("DELETE", "/api/data/finance/entry-1")
        self.assertEqual(status, 200)
        status, response = self.client_a.request("GET", "/api/data/finance")
        self.assertEqual(response["data"], [record])

    def test_module_records_are_validated_and_private_files_are_not_served(self):
        status, response = self.client_a.request("PUT", "/api/data/finance/entry-2", {
            "id": "entry-2",
            "type": "transaction",
            "title": "Bad amount",
            "amount": -1,
            "txType": "expense",
            "category": "Food",
            "date": "2026-01-02",
            "note": ""
        })
        self.assertEqual(status, 400)
        self.assertEqual(response["error"]["code"], "invalid_record")
        status, _ = self.client_a.request("GET", "/storage/mylife.sqlite3")
        self.assertEqual(status, 404)
        status, _ = self.client_a.request("GET", "/finance")
        self.assertEqual(status, 200)

    def test_password_reset_is_single_use_and_revokes_sessions(self):
        second_session = WSGIClient(self.app)
        second_session.bootstrap()
        second_session.request("POST", "/api/auth/login", {
            "email": "bob@example.test",
            "password": "StrongPass123!"
        })
        status, _ = self.client_b.request("POST", "/api/auth/forgot-password", {"email": "bob@example.test"})
        self.assertEqual(status, 200)
        token = re.search(r"token=([A-Za-z0-9_-]+)", self.mailer.messages[-1][2]).group(1)
        status, _ = self.client_b.request("POST", "/api/auth/reset-password", {
            "token": unquote(token),
            "password": "NewStrongPass456!"
        })
        self.assertEqual(status, 200)
        status, _ = self.client_b.request("POST", "/api/auth/reset-password", {
            "token": unquote(token),
            "password": "OtherStrongPass789!"
        })
        self.assertEqual(status, 400)
        status, _ = second_session.request("GET", "/api/auth/me")
        self.assertEqual(status, 401)
        status, _ = second_session.request("POST", "/api/auth/login", {
            "email": "bob@example.test",
            "password": "NewStrongPass456!"
        })
        self.assertEqual(status, 200)

    def test_profile_email_verification_and_password_change(self):
        status, response = self.client_a.request("PUT", "/api/profile", {
            "username": "Alice Cooper",
            "email": "alice.new@example.test",
            "bio": "Hello",
            "birth_date": "2000-01-02"
        })
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["user"]["email"], "alice@example.test")
        self.assertEqual(response["data"]["pending_email"], "alice.new@example.test")
        token = re.search(r"token=([A-Za-z0-9_-]+)", self.mailer.messages[-1][2]).group(1)
        status, _ = self.client_a.request("POST", "/api/auth/verify-email", {"token": unquote(token)})
        self.assertEqual(status, 200)
        status, response = self.client_a.request("GET", "/api/profile")
        self.assertEqual(response["data"]["user"]["email"], "alice.new@example.test")
        other_session = WSGIClient(self.app)
        other_session.bootstrap()
        status, _ = other_session.request("POST", "/api/auth/login", {
            "email": "alice.new@example.test",
            "password": "StrongPass123!"
        })
        self.assertEqual(status, 200)
        status, _ = self.client_a.request("POST", "/api/auth/change-password", {
            "current_password": "StrongPass123!",
            "password": "ChangedPass456!"
        })
        self.assertEqual(status, 200)
        status, _ = other_session.request("GET", "/api/auth/me")
        self.assertEqual(status, 401)
        status, _ = self.client_a.request("POST", "/api/auth/login", {
            "email": "alice.new@example.test",
            "password": "ChangedPass456!"
        })
        self.assertEqual(status, 200)

    def test_forgot_password_does_not_disclose_email_existence(self):
        status_a, response_a = self.client_a.request(
            "POST", "/api/auth/forgot-password", {"email": "alice@example.test"}
        )
        status_b, response_b = self.client_a.request(
            "POST", "/api/auth/forgot-password", {"email": "unknown@example.test"}
        )
        self.assertEqual(status_a, status_b)
        self.assertEqual(response_a, response_b)

    def test_migration_claim_prevents_other_account_import(self):
        payload = {
            "migration_id": "migration-identifier-0001",
            "modules": {"student": [{"id": "subject-1", "type": "subject", "name": "Math", "credits": 3}]}
        }
        status, response = self.client_a.request("POST", "/api/data/migrate-legacy", payload)
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["imported"], 1)
        status, response = self.client_b.request("POST", "/api/data/migrate-legacy", payload)
        self.assertEqual(status, 409)
        status, response = self.client_a.request("GET", "/api/data/student")
        self.assertEqual(response["data"][0]["name"], "Math")

    def test_expired_password_reset_token_is_rejected(self):
        self.client_a.request("POST", "/api/auth/forgot-password", {"email": "alice@example.test"})
        token = re.search(r"token=([A-Za-z0-9_-]+)", self.mailer.messages[-1][2]).group(1)
        connection = sqlite3.connect(self.app.database.path)
        try:
            connection.execute(
                "UPDATE password_reset_tokens SET expires_at = ? WHERE token_hash = ?",
                ((datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat(), token_hash(unquote(token))),
            )
            connection.commit()
        finally:
            connection.close()
        status, _ = self.client_a.request("POST", "/api/auth/reset-password", {
            "token": unquote(token),
            "password": "NewStrongPass456!"
        })
        self.assertEqual(status, 400)

    def test_backup_download_is_a_user_scoped_sqlite_file(self):
        record_a = {
            "id": "backup-a",
            "type": "transaction",
            "title": "Account A",
            "amount": 10,
            "txType": "expense",
            "category": "Food",
            "date": "2026-01-02",
            "note": "",
        }
        record_b = {**record_a, "id": "backup-b", "title": "Account B"}
        self.assertEqual(self.client_a.request("PUT", "/api/data/finance/backup-a", record_a)[0], 200)
        self.assertEqual(self.client_b.request("PUT", "/api/data/finance/backup-b", record_b)[0], 200)

        status, response = self.client_a.request("GET", "/api/backup")
        self.assertEqual(status, 200)
        self.assertTrue(response["body"].startswith(b"SQLite format 3\x00"))
        headers = dict(self.client_a.last_headers)
        self.assertEqual(headers["Content-Type"], "application/vnd.sqlite3")
        self.assertRegex(headers["Content-Disposition"], r'mylife-backup-\d{8}T\d{6}Z\.sqlite3')

        backup_path = Path(self.temp_dir.name) / "downloaded.sqlite3"
        backup_path.write_bytes(response["body"])
        connection = sqlite3.connect(backup_path)
        connection.row_factory = sqlite3.Row
        try:
            owners = connection.execute("SELECT id FROM users").fetchall()
            records = connection.execute("SELECT item_id, payload FROM user_data").fetchall()
            metadata = connection.execute("SELECT * FROM mylife_backup_metadata").fetchone()
        finally:
            connection.close()
        self.assertEqual([row["id"] for row in owners], [self.user_a["id"]])
        self.assertEqual([row["item_id"] for row in records], ["backup-a"])
        self.assertEqual(metadata["owner_user_id"], self.user_a["id"])
        self.assertEqual(metadata["schema_version"], 1)

    def test_backup_succeeds_while_a_write_transaction_is_open(self):
        connection = sqlite3.connect(self.app.database.path, timeout=1)
        try:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute(
                """INSERT INTO user_data(user_id, module, item_id, payload, updated_at)
                   VALUES (?, 'productivity', 'uncommitted', '{}', '2026-01-01T00:00:00Z')""",
                (self.user_a["id"],),
            )
            status, response = self.client_a.request("GET", "/api/backup")
            self.assertEqual(status, 200)
            backup_path = Path(self.temp_dir.name) / "during-write.sqlite3"
            backup_path.write_bytes(response["body"])
            snapshot = sqlite3.connect(backup_path)
            try:
                self.assertEqual(
                    snapshot.execute("SELECT count(*) FROM user_data WHERE item_id = 'uncommitted'").fetchone()[0],
                    0,
                )
            finally:
                snapshot.close()
        finally:
            connection.rollback()
            connection.close()

    def test_restore_replaces_only_current_user_module_data(self):
        records = {
            "finance": {
                "id": "restore-finance",
                "type": "transaction",
                "title": "Original finance",
                "amount": 100,
                "txType": "expense",
                "category": "Food",
                "date": "2026-02-01",
                "note": "",
            },
            "student": {
                "id": "restore-student",
                "type": "subject",
                "name": "Original subject",
                "credits": 3,
                "teacher": "",
                "description": "",
            },
            "productivity": {
                "id": "restore-productivity",
                "type": "task",
                "title": "Original task",
                "description": "",
                "priority": "medium",
                "status": "pending",
            },
        }
        for module, record in records.items():
            self.assertEqual(
                self.client_a.request("PUT", f"/api/data/{module}/{record['id']}", record)[0],
                200,
            )
        self.client_b.request("PUT", "/api/data/student/bob-subject", {
            "id": "bob-subject",
            "type": "subject",
            "name": "Bob's subject",
            "credits": 2,
            "teacher": "",
            "description": "",
        })
        backup = self.client_a.request("GET", "/api/backup")[1]["body"]

        changed = {
            "finance": {**records["finance"], "title": "Changed finance"},
            "student": {**records["student"], "name": "Changed subject"},
            "productivity": {**records["productivity"], "title": "Changed task"},
        }
        for module, record in changed.items():
            self.assertEqual(
                self.client_a.request("PUT", f"/api/data/{module}/{record['id']}", record)[0],
                200,
            )
        self.client_a.request("PUT", "/api/data/finance/extra", {
            "id": "extra",
            "type": "transaction",
            "title": "Remove on restore",
            "amount": 1,
            "txType": "expense",
            "category": "Food",
            "date": "2026-02-02",
            "note": "",
        })
        status, response = self.client_a.request(
            "POST",
            "/api/backup/restore",
            raw_body=backup,
            content_type="application/octet-stream",
        )
        self.assertEqual(status, 200)
        self.assertEqual(response["data"]["restored"], 3)
        for module, record in records.items():
            status, response = self.client_a.request("GET", f"/api/data/{module}")
            self.assertEqual(status, 200)
            self.assertEqual(response["data"], [record])

        status, response = self.client_b.request("GET", "/api/data/student")
        self.assertEqual(status, 200)
        self.assertEqual(response["data"][0]["id"], "bob-subject")
        new_record = {
            "id": "after-restore",
            "type": "task",
            "title": "Database still writable",
            "description": "",
            "priority": "low",
            "status": "pending",
        }
        self.assertEqual(
            self.client_a.request("PUT", "/api/data/productivity/after-restore", new_record)[0],
            200,
        )
        restored_data = self.client_a.request("GET", "/api/data/productivity")[1]["data"]
        self.assertIn(new_record, restored_data)

    def test_invalid_or_other_users_backup_does_not_change_data(self):
        original = {
            "id": "protected-record",
            "type": "transaction",
            "title": "Must remain",
            "amount": 20,
            "txType": "expense",
            "category": "Food",
            "date": "2026-03-01",
            "note": "",
        }
        self.client_a.request("PUT", "/api/data/finance/protected-record", original)
        status, _ = self.client_a.request(
            "POST",
            "/api/backup/restore",
            raw_body=b"not a sqlite database",
            content_type="application/octet-stream",
        )
        self.assertEqual(status, 400)

        other_user_backup = self.client_b.request("GET", "/api/backup")[1]["body"]
        status, _ = self.client_a.request(
            "POST",
            "/api/backup/restore",
            raw_body=other_user_backup,
            content_type="application/octet-stream",
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.client_a.request("GET", "/api/data/finance")[1]["data"], [original])

    def test_restore_database_error_rolls_back_existing_data(self):
        backup_records = [
            {
                "id": "restore-fail-first",
                "type": "transaction",
                "title": "First backup record",
                "amount": 1,
                "txType": "expense",
                "category": "Food",
                "date": "2026-03-02",
                "note": "",
            },
            {
                "id": "restore-fail-second",
                "type": "transaction",
                "title": "Second backup record",
                "amount": 2,
                "txType": "expense",
                "category": "Food",
                "date": "2026-03-03",
                "note": "",
            },
        ]
        for record in backup_records:
            self.client_a.request("PUT", f"/api/data/finance/{record['id']}", record)
        backup = self.client_a.request("GET", "/api/backup")[1]["body"]
        original = {
            "id": "keep-after-failure",
            "type": "transaction",
            "title": "Keep after failure",
            "amount": 50,
            "txType": "expense",
            "category": "Food",
            "date": "2026-03-04",
            "note": "",
        }
        self.client_a.request("PUT", "/api/data/finance/keep-after-failure", original)
        existing_data = self.client_a.request("GET", "/api/data/finance")[1]["data"]

        connection = sqlite3.connect(self.app.database.path)
        try:
            connection.execute(
                """CREATE TRIGGER fail_restore_insert BEFORE INSERT ON user_data
                   WHEN NEW.item_id = 'restore-fail-second'
                   BEGIN SELECT RAISE(ABORT, 'simulated restore failure'); END"""
            )
            connection.commit()
        finally:
            connection.close()

        try:
            status, _ = self.client_a.request(
                "POST",
                "/api/backup/restore",
                raw_body=backup,
                content_type="application/octet-stream",
            )
            self.assertEqual(status, 500)
        finally:
            connection = sqlite3.connect(self.app.database.path)
            try:
                connection.execute("DROP TRIGGER fail_restore_insert")
                connection.commit()
            finally:
                connection.close()
        self.assertEqual(self.client_a.request("GET", "/api/data/finance")[1]["data"], existing_data)

    def test_backup_and_restore_apis_require_authentication(self):
        anonymous = WSGIClient(self.app)
        anonymous.bootstrap()
        self.assertEqual(anonymous.request("GET", "/api/backup")[0], 401)
        self.assertEqual(
            anonymous.request(
                "POST",
                "/api/backup/restore",
                raw_body=b"not a database",
                content_type="application/octet-stream",
            )[0],
            401,
        )


if __name__ == "__main__":
    unittest.main()
