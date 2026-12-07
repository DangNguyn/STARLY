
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


def _with_retry(func):
    if getattr(func, "_sp_retry", False):
        return func

    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        for attempt in range(4):
            try:
                return func(*args, **kwargs)
            except Exception as error:
                if attempt == 3 or not is_transient(error):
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
