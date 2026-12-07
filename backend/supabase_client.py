
import os
from dotenv import load_dotenv
from supabase import create_client, Client

# Đọc thông tin từ file .env
load_dotenv()

# Lấy thông tin kết nối
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY")

# Kiểm tra cấu hình
if not SUPABASE_URL or not SUPABASE_SECRET_KEY:
    raise ValueError("Thiếu thông tin kết nối Supabase trong file .env")

# Khởi tạo Supabase Client
supabase: Client = create_client(
    SUPABASE_URL,
    SUPABASE_SECRET_KEY
)


# ------------------------------------------------------------
# Tự thử lại khi kết nối cũ bị ngắt (07/12/2026)
# Máy chủ để lâu không gọi Supabase thì kết nối cũ bị Supabase đóng. Lần gọi kế tiếp dùng lại kết nối
# đó sẽ báo "Server disconnected" (yêu cầu chưa tới Supabase) -> trước đây người dùng thấy lỗi
# "Không thể xử lý tài liệu: Server disconnected". Giờ mọi lệnh Supabase (bảng và kho file) tự thử lại.
# ------------------------------------------------------------
import functools
import logging
import time

_log = logging.getLogger(__name__)
_TRANSIENT = ("server disconnected", "remoteprotocolerror", "connectionterminated", "connection reset",
              "broken pipe", "readerror", "connecterror", "eof occurred")


def is_transient(error: Exception) -> bool:
    text = f"{type(error).__name__} {error}".lower()
    return any(word in text for word in _TRANSIENT)


def strip_nul(value):
    """Bỏ ký tự rỗng \x00 trong dữ liệu gửi lên Supabase: Postgres không lưu được ký tự này trong text/jsonb
    (lỗi 22P05 "unsupported Unicode escape sequence"), hay gặp khi đọc PDF. Áp dụng cho mọi bảng."""
    if isinstance(value, str):
        return value.replace("\x00", "") if "\x00" in value else value
    if isinstance(value, list):
        return [strip_nul(item) for item in value]
    if isinstance(value, dict):
        return {key: strip_nul(item) for key, item in value.items()}
    return value


def _is_duplicate(error: Exception) -> bool:
    text = f"{error}".lower()
    return "23505" in text or "duplicate key" in text


def _safe_to_retry(builder) -> bool:
    """Lệnh nào thử lại được mà không tạo dữ liệu trùng.
    Đọc / sửa / xoá: luôn được. Thêm mới (POST): chỉ khi là upsert hoặc dòng có sẵn "id" (lần trước lỡ
    ghi rồi thì lần sau báo trùng khoá -> coi là đã ghi xong). Thêm mới không có id: không thử lại,
    vì Supabase có thể đã ghi mà chỉ mất câu trả lời (07/12/2026: lỗi trùng quiz_attempts_pkey)."""
    method = str(getattr(builder, "http_method", "GET") or "GET").upper()
    if method != "POST":
        return True
    headers = getattr(builder, "headers", None) or {}
    try:
        prefer = str(headers.get("Prefer", "") or headers.get("prefer", ""))
    except Exception:
        prefer = ""
    if "resolution=" in prefer:
        return True
    payload = getattr(builder, "json", None)
    rows = payload if isinstance(payload, list) else [payload]
    return bool(rows) and all(isinstance(row, dict) and row.get("id") for row in rows)


class _Done:
    """Câu trả lời thay thế khi lần thử trước đã ghi được (trùng khoá ở lần thử lại)."""

    def __init__(self, data):
        self.data = data
        self.count = None


def _with_retry(func):
    if getattr(func, "_sp_retry", False):
        return func

    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        builder = args[0] if args else None
        if builder is not None and getattr(builder, "json", None) is not None:
            try:
                builder.json = strip_nul(builder.json)
            except Exception:
                pass
        retried = False
        for attempt in range(4):
            try:
                return func(*args, **kwargs)
            except Exception as error:
                if retried and _is_duplicate(error) and builder is not None:
                    payload = getattr(builder, "json", None)
                    _log.info("Lần thử trước đã ghi vào Supabase, bỏ qua lỗi trùng khoá")
                    return _Done(payload if isinstance(payload, list) else [payload])
                if attempt == 3 or not is_transient(error):
                    raise
                if builder is not None and hasattr(builder, "http_method") and not _safe_to_retry(builder):
                    raise
                _log.info("Supabase ngắt kết nối (%s), thử lại lần %s", type(error).__name__, attempt + 1)
                retried = True
                time.sleep(0.3 * (attempt + 1))

    wrapper._sp_retry = True
    return wrapper


def install_retry() -> int:
    """Gắn thử lại vào execute() của mọi lệnh bảng và _request() của kho file. Trả về số chỗ đã gắn."""
    patched = 0
    targets = []
    try:
        from postgrest._sync import request_builder as _rb
        targets.append((_rb, "execute"))
    except Exception:
        pass
    try:
        from storage3._sync import file_api as _fa
        targets.append((_fa, "_request"))
    except Exception:
        pass
    for module, method in targets:
        for value in vars(module).values():
            if isinstance(value, type) and method in vars(value):
                setattr(value, method, _with_retry(vars(value)[method]))
                patched += 1
    return patched


install_retry()
