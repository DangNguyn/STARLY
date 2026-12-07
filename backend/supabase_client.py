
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


_METHODS = {"GET", "HEAD", "POST", "PATCH", "PUT", "DELETE"}
_SAFE = {"GET", "HEAD", "PATCH", "PUT", "DELETE"}  # đọc / sửa / xoá: gửi lại không tạo dòng trùng


def _inspect(builder, args) -> tuple[str | None, object, str | None]:
    """Tìm phương thức HTTP và dữ liệu gửi đi của một lệnh Supabase, không phụ thuộc phiên bản thư viện.
    Trả về (method, nơi chứa dữ liệu, tên thuộc tính dữ liệu)."""
    # Kho file: _request(self, method, url, ...)
    if len(args) > 1 and isinstance(args[1], str) and args[1].upper() in _METHODS:
        return args[1].upper(), None, None
    method, holder, key = None, None, None
    objects = [builder]
    try:
        objects += [v for v in vars(builder).values() if hasattr(v, "__dict__") and not callable(v)][:8]
    except TypeError:
        pass
    for obj in objects:
        try:
            items = vars(obj).items()
        except TypeError:
            continue
        for name, value in items:
            lname = name.lower()
            if method is None and "method" in lname and isinstance(value, str) and value.upper() in _METHODS:
                method = value.upper()
            if holder is None and lname in ("json", "body", "payload") and isinstance(value, (dict, list)):
                holder, key = obj, name
    return method, holder, key


def _with_retry(func):
    if getattr(func, "_sp_retry", False):
        return func

    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        builder = args[0] if args else None
        method, holder, key = _inspect(builder, args) if builder is not None else (None, None, None)
        if holder is not None and key:
            try:
                setattr(holder, key, strip_nul(getattr(holder, key)))
            except Exception:
                pass
        for attempt in range(4):
            try:
                return func(*args, **kwargs)
            except Exception as error:
                # Chỉ gửi lại lệnh đọc / sửa / xoá. Lệnh thêm mới (POST) không gửi lại: Supabase có thể đã ghi
                # mà chỉ mất câu trả lời (07/12/2026: lỗi trùng quiz_attempts_pkey, rồi 'NoneType' ... 'get').
                if attempt == 3 or not is_transient(error) or method not in _SAFE:
                    raise
                _log.info("Supabase ngắt kết nối (%s), thử lại lần %s", type(error).__name__, attempt + 1)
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
