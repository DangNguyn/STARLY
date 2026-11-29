"""
Bộ nhớ đệm cho các API chỉ đọc (kết quả bài làm, danh sách bài, khoá kế hoạch…).

Lần đầu mở vẫn tính đủ (nhiều truy vấn Supabase), các lần sau trả ngay từ bộ nhớ.
Bất kỳ lệnh ghi nào vào Supabase (insert/update/upsert/delete, kể cả trong luồng nền) đều xoá sạch
bộ nhớ đệm, nên không bao giờ trả dữ liệu cũ sau khi có thay đổi. Khoá theo người dùng + ngày (giờ VN)
vì vài trường phụ thuộc "hôm nay" (quá hạn, đếm ngược).

shortcut: bộ nhớ trong một tiến trình, đủ cho 1 máy chủ uvicorn; nhiều máy chủ/worker thì chuyển sang Redis.
"""

import copy
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from functools import wraps

TTL_SECONDS = 600
MAX_ENTRIES = 500
_VN = timezone(timedelta(hours=7))

_lock = threading.Lock()
_cache: "OrderedDict[tuple, tuple[float, object]]" = OrderedDict()
_generation = 0


def invalidate() -> None:
    global _generation
    with _lock:
        _generation += 1
        _cache.clear()


def cached_read(fn):
    """Bọc một handler GET chỉ đọc. Lỗi (HTTPException…) không được nhớ."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        from auth import current_user_id

        # Supabase giả trong test (ghi không qua postgrest nên không xoá được bộ nhớ): bỏ qua bộ nhớ đệm
        import sys

        client = getattr(sys.modules.get("main"), "supabase", None)
        if client is not None and not type(client).__module__.startswith(("supabase", "postgrest")):
            return fn(*args, **kwargs)

        try:
            user = current_user_id()
        except Exception:
            return fn(*args, **kwargs)
        key = (fn.__name__, user, datetime.now(_VN).date().isoformat(), repr(args), repr(sorted(kwargs.items())))
        now = time.time()
        with _lock:
            hit = _cache.get(key)
            if hit and now - hit[0] < TTL_SECONDS:
                _cache.move_to_end(key)
                return copy.deepcopy(hit[1])
            generation = _generation
        value = fn(*args, **kwargs)
        with _lock:
            # Có lệnh ghi trong lúc đang tính: kết quả có thể cũ, không nhớ
            if generation == _generation:
                _cache[key] = (now, copy.deepcopy(value))
                while len(_cache) > MAX_ENTRIES:
                    _cache.popitem(last=False)
        return value

    return wrapper


def install_write_hooks() -> None:
    """Mọi lệnh ghi qua thư viện Supabase (postgrest) đều xoá bộ nhớ đệm."""
    import postgrest._sync.request_builder as rb

    for name in ("insert", "update", "upsert", "delete"):
        original = getattr(rb.SyncRequestBuilder, name)
        if getattr(original, "_sp_invalidates", False):
            continue

        def hooked(self, *args, _original=original, **kwargs):
            invalidate()
            builder = _original(self, *args, **kwargs)
            execute = builder.execute

            # Xoá thêm lần nữa sau khi ghi xong: lượt đọc chen giữa không bị nhớ lại
            def execute_then_invalidate(*a, **k):
                try:
                    return execute(*a, **k)
                finally:
                    invalidate()

            builder.execute = execute_then_invalidate
            return builder

        hooked._sp_invalidates = True
        setattr(rb.SyncRequestBuilder, name, hooked)
