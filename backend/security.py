import base64
import hashlib
import hmac
import math
import re
import secrets
from datetime import date, datetime


SCRYPT_N = 1 << 14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_LENGTH = 64
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s.]+(?:\.[^@\s.]+)+$")


def random_token():
    return secrets.token_urlsafe(32)


def token_hash(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_password(password):
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_LENGTH,
    )
    encode = lambda value: base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${encode(salt)}${encode(derived)}"


def verify_password(password, encoded):
    try:
        algorithm, n, r, p, salt_value, expected_value = encoded.split("$")
        if algorithm != "scrypt":
            return False
        decode = lambda value: base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
        salt = decode(salt_value)
        expected = decode(expected_value)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError, OverflowError):
        return False


def valid_email(email):
    return isinstance(email, str) and len(email) <= 254 and EMAIL_RE.fullmatch(email.strip()) is not None


def password_error(password):
    if not isinstance(password, str) or len(password) < 12:
        return "Mật khẩu phải có ít nhất 12 ký tự."
    if len(password) > 1024:
        return "Mật khẩu quá dài."
    if not re.search(r"[a-z]", password):
        return "Mật khẩu cần có chữ thường."
    if not re.search(r"[A-Z]", password):
        return "Mật khẩu cần có chữ hoa."
    if not re.search(r"\d", password):
        return "Mật khẩu cần có chữ số."
    if not re.search(r"[^A-Za-z0-9]", password):
        return "Mật khẩu cần có ký tự đặc biệt."
    return ""


def validate_avatar(data_url):
    if not isinstance(data_url, str) or len(data_url) > 1_400_000:
        raise ValueError("Ảnh đại diện tối đa 1 MiB.")
    match = re.fullmatch(r"data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})", data_url)
    if not match:
        raise ValueError("Ảnh đại diện phải là PNG, JPEG hoặc WebP.")
    try:
        content = base64.b64decode(match.group(2), validate=True)
    except ValueError as error:
        raise ValueError("Tệp ảnh không hợp lệ.") from error
    if not content or len(content) > 1_048_576:
        raise ValueError("Ảnh đại diện tối đa 1 MiB.")
    signatures = {
        "image/png": len(content) >= 20 and content.startswith(b"\x89PNG\r\n\x1a\n") and content[-8:-4] == b"IEND",
        "image/jpeg": len(content) >= 4 and content.startswith(b"\xff\xd8\xff") and content.endswith(b"\xff\xd9"),
        "image/webp": len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP" and int.from_bytes(content[4:8], "little") + 8 == len(content),
    }
    if not signatures[match.group(1)]:
        raise ValueError("Nội dung tệp không khớp định dạng ảnh.")
    return data_url


def validate_module_record(module, record, item_id):
    if not isinstance(record, dict) or record.get("id") != item_id:
        raise ValueError("Bản ghi không hợp lệ.")
    if not isinstance(item_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", item_id):
        raise ValueError("Mã bản ghi không hợp lệ.")

    record_type = record.get("type")
    schemas = {
        "finance": {"category", "transaction", "budget"},
        "student": {"subject", "schedule", "assignment", "exam"},
        "productivity": {"task", "habit", "note"},
    }
    if record_type not in schemas.get(module, set()):
        raise ValueError("Loại bản ghi không hợp lệ.")

    def text(key, maximum, optional=False):
        value = record.get(key)
        if optional and value in (None, ""):
            return
        if not isinstance(value, str) or not value.strip() or len(value) > maximum:
            raise ValueError(f"Trường {key} không hợp lệ.")

    def number(key, minimum=0):
        value = record.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < minimum:
            raise ValueError(f"Trường {key} không hợp lệ.")

    def calendar_date(key):
        value = record.get(key)
        if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError(f"Trường {key} không hợp lệ.")
        try:
            date.fromisoformat(value)
        except ValueError as error:
            raise ValueError(f"Trường {key} không hợp lệ.") from error

    def date_time(key, optional=False):
        value = record.get(key)
        if optional and value in (None, ""):
            return
        if not isinstance(value, str):
            raise ValueError(f"Trường {key} không hợp lệ.")
        try:
            datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as error:
            raise ValueError(f"Trường {key} không hợp lệ.") from error

    if record_type == "category":
        text("name", 80)
        if record.get("txType") not in {"income", "expense"}:
            raise ValueError("Loại danh mục không hợp lệ.")
        if not re.fullmatch(r"#[0-9A-Fa-f]{6}", str(record.get("color", ""))):
            raise ValueError("Màu danh mục không hợp lệ.")
        if not re.fullmatch(r"[a-z0-9-]{1,40}", str(record.get("icon", ""))):
            raise ValueError("Biểu tượng danh mục không hợp lệ.")
    elif record_type == "transaction":
        text("title", 160)
        number("amount")
        if record.get("txType") not in {"income", "expense"}:
            raise ValueError("Loại giao dịch không hợp lệ.")
        text("category", 80)
        calendar_date("date")
        text("note", 2000, optional=True)
    elif record_type == "budget":
        text("category", 80)
        month = record.get("month")
        if not isinstance(month, str) or not re.fullmatch(r"\d{4}-\d{2}", month) or not 1 <= int(month[-2:]) <= 12:
            raise ValueError("Tháng ngân sách không hợp lệ.")
        number("limit", 0.01)
    elif record_type == "subject":
        text("name", 160)
        number("credits")
        text("teacher", 120, optional=True)
        text("description", 2000, optional=True)
    elif record_type == "schedule":
        text("subjectId", 200)
        day = record.get("day")
        if isinstance(day, bool) or not isinstance(day, int) or not 1 <= day <= 7:
            raise ValueError("Ngày học không hợp lệ.")
        text("location", 160, optional=True)
        for key in ("start", "end"):
            if not isinstance(record.get(key), str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", record[key]):
                raise ValueError(f"Trường {key} không hợp lệ.")
        if record["end"] <= record["start"]:
            raise ValueError("Giờ kết thúc phải sau giờ bắt đầu.")
    elif record_type == "assignment":
        text("title", 160)
        text("subjectId", 200)
        text("description", 4000, optional=True)
        date_time("deadline")
        if record.get("priority") not in {"low", "medium", "high"}:
            raise ValueError("Mức ưu tiên không hợp lệ.")
        if record.get("status") not in {"pending", "progress", "completed"}:
            raise ValueError("Trạng thái bài tập không hợp lệ.")
    elif record_type == "exam":
        text("subjectId", 200)
        date_time("date")
        text("location", 160, optional=True)
    elif record_type == "task":
        text("title", 160)
        text("description", 4000, optional=True)
        if record.get("priority") not in {"low", "medium", "high"}:
            raise ValueError("Mức ưu tiên không hợp lệ.")
        if record.get("status") not in {"pending", "progress", "completed"}:
            raise ValueError("Trạng thái công việc không hợp lệ.")
        date_time("deadline", optional=True)
    elif record_type == "habit":
        text("name", 160)
        text("description", 2000, optional=True)
        history = record.get("history", [])
        if not isinstance(history, list) or len(history) > 5000:
            raise ValueError("Lịch sử thói quen không hợp lệ.")
        for item in history:
            try:
                date.fromisoformat(item)
            except (TypeError, ValueError) as error:
                raise ValueError("Ngày hoàn thành thói quen không hợp lệ.") from error
    elif record_type == "note":
        text("title", 160)
        calendar_date("date")
        text("body", 20000, optional=True)
