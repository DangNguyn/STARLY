"""Kiểm thử khảo sát NPS (feedback.py) với Supabase giả trong bộ nhớ. Chạy: python test_feedback.py"""

from datetime import datetime, timedelta, timezone

import billing
import feedback
from auth import _current_user

U1 = "user-1"
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.op, self.payload, self.conflict = [], "select", None, None

    @property
    def rows(self):
        return self.db.tables.setdefault(self.name, [])

    def select(self, *_):
        return self

    def eq(self, key, value):
        self.filters.append(lambda row: str(row.get(key)) == str(value))
        return self

    def in_(self, key, values):
        values = {str(value) for value in values}
        self.filters.append(lambda row: str(row.get(key)) in values)
        return self

    def is_(self, key, value):
        self.filters.append(lambda row: row.get(key) is None if value == "null" else row.get(key) == value)
        return self

    def order(self, *_, **__):
        return self

    def limit(self, *_):
        return self

    def delete(self):
        self.op = "delete"
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def upsert(self, payload, on_conflict=None):
        self.op, self.payload, self.conflict = "upsert", payload, on_conflict
        return self

    def execute(self):
        result = type("R", (), {})
        if self.op == "insert":
            key = {"plan_credits": "exam_plan_id", "billing_orders": "code"}.get(self.name)
            if key and any(row.get(key) == self.payload.get(key) for row in self.rows):
                raise RuntimeError("duplicate key")
            row = {"created_at": datetime.now(timezone.utc).isoformat(), **self.payload}
            self.rows.append(row)
            result.data = [dict(row)]
            return result
        if self.op == "upsert":
            key = self.conflict
            existing = next((row for row in self.rows if row.get(key) == self.payload.get(key)), None)
            if existing:
                existing.update(self.payload)
            else:
                self.rows.append(dict(self.payload))
            result.data = [dict(self.payload)]
            return result
        matched = [row for row in self.rows if all(check(row) for check in self.filters)]
        if self.op == "insert_conflict":
            pass
        if self.op == "delete":
            for row in matched:
                self.rows.remove(row)
            result.data = [dict(row) for row in matched]
            return result
        if self.op == "update":
            for row in matched:
                row.update(self.payload)
        result.data = [dict(row) for row in matched]
        return result


class FakeSupabase:
    def __init__(self):
        self.tables = {}

    def table(self, name):
        return FakeQuery(self, name)


db = FakeSupabase()
billing.supabase = db
feedback.supabase = db


def status():
    return feedback.nps_status()["data"]


def answer(**kw):
    data = {"csat": 5, "score": 9, "tags": ["Lịch ôn tự động"], "comment": "  hay  "}
    data.update(kw)
    return feedback.NpsAnswer(**data)


# Đã kích hoạt gói để trang chủ không khoá
db.tables["billing_accounts"] = [{"user_id": U1, "credits": 1, "purchases": 1}]

# 1. Chưa học xong buổi nào -> không hiện, gửi bị chặn
assert status() == {"eligible": False, "submitted": False, "due": False}
try:
    feedback.nps_submit(answer())
    raise AssertionError("phải chặn")
except Exception as error:
    assert getattr(error, "status_code", None) == 400

# 2. Buổi đang học (chưa nộp quiz) vẫn chưa tính
db.tables["study_sessions"] = [{"id": "s1", "user_id": U1, "status": "in_progress"}]
assert not status()["due"]

# 3. Nộp quiz gốc -> buổi completed -> tới lượt hỏi
db.tables["study_sessions"][0]["status"] = "completed"
assert status() == {"eligible": True, "submitted": False, "due": True}

# 4. Trang chủ đang khoá chờ nhập mã -> không hiện
db.tables["billing_accounts"][0]["purchases"] = 0
assert status()["eligible"] is False and status()["due"] is False
db.tables["billing_accounts"][0]["purchases"] = 1

# 5. Để sau -> hẹn 3 ngày, vẫn mở được từ menu (eligible)
s = feedback.nps_dismiss()["data"]
assert s["eligible"] and not s["due"]
row = db.tables["nps_feedback"][0]
assert row["dismiss_count"] == 1

# 6. Qua hẹn -> hỏi lại; tắt đủ 3 lần thì thôi tự hiện
row["next_ask_at"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
assert status()["due"]
feedback.nps_dismiss(); feedback.nps_dismiss()
row["next_ask_at"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
assert row["dismiss_count"] == 3 and not status()["due"] and status()["eligible"]

# 7. Gửi từ menu: lưu điểm, phân loại, chuẩn hoá góp ý
s = feedback.nps_submit(answer())["data"]
assert s == {"eligible": False, "submitted": True, "due": False}
assert row["score"] == 9 and row["csat"] == 5 and row["category"] == "promoter"
assert row["comment"] == "hay" and row["tags"] == ["Lịch ôn tự động"] and row["submitted_at"]

# 8. Gửi lần 2 / bấm để sau sau khi gửi: giữ câu trả lời đầu
feedback.nps_submit(answer(score=2))
feedback.nps_dismiss()
assert row["score"] == 9 and row["dismiss_count"] == 3

# 9. Phân loại NPS và kiểm tra dữ liệu vào
assert [feedback.category(n) for n in (0, 6, 7, 8, 9, 10)] == ["detractor"] * 2 + ["passive"] * 2 + ["promoter"] * 2
for bad in ({"csat": 0}, {"csat": 6}, {"score": -1}, {"score": 11}):
    try:
        answer(**bad)
        raise AssertionError(bad)
    except ValueError:
        pass

# 10. Bảng chưa tạo (chưa chạy SQL) -> không làm hỏng trang chủ
class Broken:
    def table(self, _):
        raise RuntimeError("relation nps_feedback does not exist")
feedback.supabase = Broken()
assert status() == {"eligible": False, "submitted": False, "due": False}

print("OK: feedback")
