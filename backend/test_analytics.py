# Chạy: python test_analytics.py — đo lượt dùng: gom trang theo :id, che email, bỏ sự kiện lạ, tối đa 50/lần
import analytics
from auth import acting_as

saved = []


class Q:
    def insert(self, rows):
        saved.extend(rows)
        return self

    def execute(self):
        return self


analytics.supabase = type("S", (), {"table": lambda self, name: Q()})()
with acting_as("u1"):
    out = analytics.record_events(analytics.EventBatch(events=[
        analytics.Event(name="page_view", path="/profile/123e4567-e89b-12d3-a456-426614174000?tab=x"),
        analytics.Event(name="click", path="/community", label="  Gửi   mã cho ban@gmail.com "),
        analytics.Event(name="hack", path="/"),
    ]))
assert out == {"saved": 2}, out
assert saved[0]["path"] == "/profile/:id" and saved[0]["user_id"] == "u1"
assert saved[1]["label"] == "Gửi mã cho [email]"
try:
    analytics.EventBatch(events=[analytics.Event(name="click")] * 51)
    raise AssertionError("phải chặn quá 50")
except Exception as error:
    assert "50" in str(error) or "max" in str(error).lower()
print("OK: analytics")
