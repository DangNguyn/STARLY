# Chạy: .venv-macos/bin/python test_read_cache.py (bộ nhớ đệm API chỉ đọc, không gọi Supabase)
from auth import acting_as
import read_cache

calls = []


@read_cache.cached_read
def slow_read(item_id):
    calls.append(item_id)
    return {"id": item_id, "list": [1, 2]}


with acting_as("u1"):
    first = slow_read("a")
    first["list"].append(99)  # sửa kết quả trả về không làm hỏng bộ nhớ
    assert slow_read("a") == {"id": "a", "list": [1, 2]}
    assert calls == ["a"], "lần 2 lấy từ bộ nhớ"
    read_cache.invalidate()
    slow_read("a")
    assert calls == ["a", "a"], "có lệnh ghi thì tính lại"
with acting_as("u2"):
    slow_read("a")
    assert calls == ["a", "a", "a"], "người dùng khác không dùng chung"
print("OK: read_cache")
