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
            keys = (self.conflict or "id").split(",")
            existing = next((row for row in self.rows if all(row.get(k) == self.payload.get(k) for k in keys)), None)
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


def fb(plan):
    return next((r for r in db.tables["subject_feedback"] if r["exam_plan_id"] == plan), None)


# Đã kích hoạt gói để trang chủ không khoá
db.tables["billing_accounts"] = [{"user_id": U1, "credits": 1, "purchases": 1}]
db.tables["exam_plans"] = [
    {"id": "p1", "user_id": U1, "title": "Kinh tế vi mô", "created_at": "2026-11-01"},
    {"id": "p2", "user_id": U1, "title": "Lịch sử Đảng", "source": "study_pack", "created_at": "2026-11-05"},
]
db.tables["topics"] = [
    {"id": "t1", "user_id": U1, "exam_plan_id": "p1", "name": "Cung cầu", "hierarchy": "Chương 1 > Cung cầu",
     "content_sections": [{"heading": "Luật cầu", "content": "..."}]},
    {"id": "t2", "user_id": U1, "exam_plan_id": "p1", "name": "Co giãn", "hierarchy": "Chương 2 > Co giãn", "content_sections": []},
    {"id": "t3", "user_id": U1, "exam_plan_id": "p2", "name": "Bài 1", "hierarchy": "Chương 1"},
]
db.tables["study_sessions"] = [
    {"id": "s1", "user_id": U1, "topic_id": "t1", "status": "completed", "completed_at": "2026-11-10", "scheduled_start": "2026-11-10"},
    {"id": "s2", "user_id": U1, "topic_id": "t2", "status": "in_progress", "scheduled_start": "2026-11-12"},
    {"id": "s3", "user_id": U1, "topic_id": "t3", "status": "scheduled", "scheduled_start": "2026-11-20"},
]
db.tables["flashcards"] = [{"id": "f1", "user_id": U1, "topic_id": "t1", "front": "Luật cầu?", "back": "Giá tăng, lượng cầu giảm"}]
db.tables["chapter_mindmaps"] = [{"user_id": U1, "exam_plan_id": "p1", "chapter_name": "Chương 1", "data": {"central": "Cung cầu"}}]

# 1. Chưa xong môn nào -> không tự hiện; menu vẫn mở góp ý chung
s = status()
assert s["due"] is False and s["subject"] is None and s["eligible"] is True
try:
    feedback.nps_submit(answer(exam_plan_id="p1"))
    raise AssertionError("chưa xong môn thì chặn")
except Exception as error:
    assert getattr(error, "status_code", None) == 400

# 2. Học xong mọi buổi của môn p1 -> hỏi, là môn đầu tiên
db.tables["study_sessions"][1].update(status="completed", completed_at="2026-11-12")
s = status()
assert s["due"] and s["subject"] == {"exam_plan_id": "p1", "name": "Kinh tế vi mô", "first": True, "can_share": True}

# 3. Trang chủ đang khoá chờ nhập mã -> không hiện
db.tables["billing_accounts"][0]["purchases"] = 0
assert status()["due"] is False
db.tables["billing_accounts"][0]["purchases"] = 1

# 4. Để sau -> hẹn 3 ngày; qua hẹn hỏi lại; tắt đủ 3 lần thì thôi tự hiện
s = feedback.nps_dismiss(feedback.DismissRequest(exam_plan_id="p1"))["data"]
assert s["eligible"] and not s["due"] and fb("p1")["dismiss_count"] == 1
fb("p1")["next_ask_at"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
assert status()["due"]

# 5. Gửi + đồng ý đóng góp: lưu đánh giá và tài liệu (không có dữ liệu cá nhân)
out = feedback.nps_submit(answer(exam_plan_id="p1", share=True))["data"]
assert out["contributed"] is True and out["submitted"] is True and out["due"] is False
row = fb("p1")
assert row["score"] == 9 and row["category"] == "promoter" and row["first_subject"] is True and row["share"] is True
assert row["comment"] == "hay" and row["subject"] == "Kinh tế vi mô"
m = db.tables["community_materials"][0]
assert m["subject"] == "Kinh tế vi mô" and [c["chapter"] for c in m["outline"]] == ["Chương 1", "Chương 2"]
assert m["lessons"][0]["sections"][0]["heading"] == "Luật cầu"
assert m["flashcards"] == [{"lesson": "Cung cầu", "front": "Luật cầu?", "back": "Giá tăng, lượng cầu giảm"}]
assert m["mindmap"][0]["data"]["central"] == "Cung cầu" and m["stats"]["sessions"] == 2
assert "email" not in m and "score" not in str(m["stats"])
assert feedback.my_contributions()["data"][0]["subject"] == "Kinh tế vi mô"

# 6. Gửi trùng giữ câu đầu
feedback.nps_submit(answer(exam_plan_id="p1", score=2))
assert fb("p1")["score"] == 9

# 7. Mỗi tài khoản chỉ trả lời một lần (07/12/2026): xong môn thứ 2 không hỏi lại, góp ý chung cũng không
db.tables["study_sessions"][2].update(status="completed", completed_at="2026-11-25")
s = status()
# Môn thứ 2 là gói ôn soạn sẵn: không hỏi đóng góp, không hỏi lại đánh giá
assert not s["due"] and not s["eligible"] and s["submitted"] and s["subject"] is None
feedback.nps_submit(answer(exam_plan_id="p2", share=True))
feedback.nps_submit(answer())  # góp ý chung
assert fb("p2") is None and fb("general") is None and len(db.tables["community_materials"]) == 1

# 8. Rút lại tài liệu: xoá nội dung
feedback.withdraw_contribution("p1")
assert db.tables["community_materials"][0]["lessons"] == [] and db.tables["community_materials"][0]["withdrawn_at"]
assert feedback.my_contributions()["data"] == [] and fb("p1")["share"] is False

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
        raise RuntimeError("relation subject_feedback does not exist")
feedback.supabase = Broken()
assert status() == {"eligible": False, "submitted": False, "due": False, "subject": None}

print("OK: feedback")
