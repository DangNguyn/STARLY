"""Kiểm thử Sao Pilot (stars.py) với Supabase giả trong bộ nhớ. Chạy: python test_stars.py"""

from datetime import date, datetime, timezone

from fastapi import HTTPException

import stars

U = "user-1"


class Q:
    def __init__(self, db, name):
        self.db, self.name, self.filters = db, name, []
        self.start, self.end, self.order_key = 0, None, None
        if name not in db.tables:
            raise RuntimeError("relation does not exist")
        self.rows = db.tables[name]

    def select(self, *_):
        return self

    def eq(self, key, value):
        self.filters.append(lambda row: str(row.get(key)) == str(value))
        return self

    def gte(self, key, value):
        self.filters.append(lambda row: datetime.fromisoformat(row[key]) >= datetime.fromisoformat(value))
        return self

    def lt(self, key, value):
        self.filters.append(lambda row: datetime.fromisoformat(row[key]) < datetime.fromisoformat(value))
        return self

    def order(self, key):
        self.order_key = key
        return self

    def range(self, start, end):
        self.start, self.end = start, end + 1
        return self

    def limit(self, count):
        self.end = count
        return self

    def insert(self, row):
        keys = ("user_id", "day") if self.name == "study_days" else ("user_id", "claim_key")
        if any(all(str(r.get(k)) == str(row.get(k)) for k in keys) for r in self.rows):
            raise RuntimeError("duplicate key value violates unique constraint (23505)")
        self.rows.append({**row, "created_at": self.db.now})
        return self

    def update(self, values):
        self.values = values
        return self

    def execute(self):
        data = [row for row in self.rows if all(matches(row) for matches in self.filters)]
        if self.order_key:
            data.sort(key=lambda row: row.get(self.order_key, ""))
        data = data[self.start:self.end]
        for row in data:
            row.update(getattr(self, "values", {}))
        return type("R", (), {"data": data})()


class DB:
    def __init__(self, tables, now="2026-12-01T05:00:00+00:00"):
        self.tables, self.now = tables, now

    def table(self, name):
        return Q(self, name)


def use(tables):
    stars.supabase = DB(tables)
    return tables


def task(r, key):
    return next(t for t in r["tasks"] if t["key"] == key)


D1 = date(2026, 12, 1)

# 1. Tài khoản mới: 0 sao, nhiệm vụ đều "todo"
T = use({"star_ledger": [], "study_sessions": [], "quiz_attempts": [], "flashcard_reviews": [], "study_days": [], "exam_plans": [], "nps_feedback": []})
r = stars.compute(U, D1)
assert r["balance"] == 0 and r["ready"] == 0 and r["ready_ledger"], r
assert all(t["state"] == "todo" for t in r["tasks"]), [t["state"] for t in r["tasks"]]

# 2. Học xong trong ngày: nhiệm vụ chuyển "ready", bấm Nhận mới có sao
T["study_sessions"].append({"user_id": U, "status": "completed", "completed_at": "2026-12-01T03:00:00Z"})
T["quiz_attempts"].append({"user_id": U, "status": "submitted", "score": 90, "correct_count": 9, "total_questions": 10, "submitted_at": "2026-12-01T03:00:00Z"})
T["flashcard_reviews"] += [{"user_id": U, "reviewed_at": "2026-12-01T04:00:00Z"} for _ in range(12)]
T["exam_plans"].append({"user_id": U, "id": "p1"})
r = stars.compute(U, D1)
states = {t["key"]: t["state"] for t in r["tasks"]}
assert states == {"streak_day": "ready", "session": "ready", "quiz": "ready", "quiz_good": "ready", "flash": "ready",
                  "all_done": "ready", "streak": "todo", "first_plan": "ready", "feedback": "todo"}, states
assert r["balance"] == 0 and r["ready"] == 7, r["ready"]

out = stars.claim(U, f"session:{D1.isoformat()}", D1)
assert out["stars"] == 10 and out["summary"]["balance"] == 10
assert task(out["summary"], "session")["state"] == "claimed"
try:
    stars.claim(U, f"session:{D1.isoformat()}", D1)
    raise AssertionError("nhận 2 lần phải lỗi")
except HTTPException as e:
    assert e.status_code == 409
try:
    stars.claim(U, f"feedback", D1)
    raise AssertionError("chưa xong phải lỗi")
except HTTPException as e:
    assert e.status_code == 400
for key in ("streak_day", "quiz", "quiz_good", "flash", "all_done"):
    stars.claim(U, f"{key}:{D1.isoformat()}", D1)
stars.claim(U, "first_plan", D1)
r = stars.compute(U, D1)
assert r["balance"] == 3 + 10 + 5 + 5 + 5 + 10 + 20 and r["ready"] == 0, r["balance"]

# 3. Qua ngày mới: nhiệm vụ ngày làm mới (todo), nhiệm vụ một lần vẫn "claimed"
r = stars.compute(U, date(2026, 12, 2))
assert task(r, "session")["state"] == "todo" and task(r, "first_plan")["state"] == "claimed"
try:
    stars.claim(U, f"session:{D1.isoformat()}", date(2026, 12, 2))
    raise AssertionError("nhiệm vụ hôm qua phải hết hạn")
except HTTPException as e:
    assert e.status_code in (404, 409)

# 4. Mốc chuỗi 3 ngày: đạt thì có nút Nhận; chuỗi còn tính khi hôm nay chưa học
T = use({"star_ledger": [], "study_sessions": [{"user_id": U, "status": "completed", "completed_at": f"2026-11-{d}T03:00:00Z"} for d in (28, 29, 30)]})
r = stars.compute(U, D1)
assert r["streak"] == 3 and task(r, "streak")["state"] == "ready" and task(r, "streak")["reward"] == 10, task(r, "streak")
key = task(r, "streak")["claim_key"]
assert key == "streak:2026-11-28:3", key
stars.claim(U, key, D1)
r = stars.compute(U, D1)
nxt = task(r, "streak")
assert nxt["state"] == "todo" and nxt["next"] == 7 and nxt["progress"] == {"value": 0, "goal": 4}, nxt
assert r["calendar"]["next"] == {"date": "2026-12-04", "length": 7, "stars": 25}, r["calendar"]["next"]

# 5. Giữ chuỗi bằng 30 giây học (study_days); 20 giây thì chưa
T = use({"star_ledger": [], "study_days": []})
now = datetime(2026, 11, 30, 18, 0, tzinfo=timezone.utc)  # 1:00 sáng 1/12 giờ VN
assert stars.record_study_seconds(U, 20, now) == 20
r = stars.compute(U, D1)
assert T["study_days"][0]["day"] == "2026-12-01" and task(r, "streak_day")["progress"] == {"value": 20, "goal": 30}
assert task(r, "streak_day")["state"] == "todo" and not r["studied_today"]
assert stars.record_study_seconds(U, 0, now) == 20
assert stars.record_study_seconds(U, 15, now) == 35
r = stars.compute(U, D1)
assert task(r, "streak_day")["state"] == "ready" and r["studied_today"] and r["streak"] == 1
assert stars.claim(U, task(r, "streak_day")["claim_key"], D1)["summary"]["balance"] == 3

# 6. Chưa chạy SQL sổ sao: vẫn xem được tiến độ, bấm Nhận báo cần chạy SQL
use({"study_sessions": [{"user_id": U, "status": "completed", "completed_at": "2026-12-01T03:00:00Z"}]})
r = stars.compute(U, D1)
assert not r["ready_ledger"] and task(r, "session")["state"] == "ready"
try:
    stars.claim(U, f"session:{D1.isoformat()}", D1)
    raise AssertionError("thiếu bảng phải báo")
except HTTPException as e:
    assert e.status_code == 503

# 7. Mốc chuỗi
assert [stars.milestone_reward(n) for n in (1, 3, 7, 14, 30, 45, 60, 90)] == [0, 10, 25, 50, 100, 0, 100, 100]
assert stars.next_milestone(0) == (3, 10) and stars.next_milestone(30) == (60, 100)

# 8. Thiếu bảng study_days thì ghi giây bỏ qua, không lỗi
use({})
stars.record_study_seconds(U, 40)

# 9. Học xong môn: mọi buổi completed, không còn bài kiểm tra lại → nhiệm vụ chia sẻ +30 (7 ngày)
def subject_db(last_status="completed", review_status=None, finished="2026-11-30T03:00:00Z"):
    return use({
        "star_ledger": [],
        "exam_plans": [{"user_id": U, "id": "p1", "title": "KH", "subject_id": "s1"}, {"user_id": U, "id": "p2", "subject_id": "s2"}],
        "subjects": [{"user_id": U, "id": "s1", "name": "Lịch sử Đảng"}, {"user_id": U, "id": "s2", "name": "Triết"}],
        "topics": [{"user_id": U, "id": "t1", "exam_plan_id": "p1"}, {"user_id": U, "id": "t2", "exam_plan_id": "p2"}],
        "study_sessions": [
            {"user_id": U, "topic_id": "t1", "status": "completed", "completed_at": "2026-11-20T03:00:00Z"},
            {"user_id": U, "topic_id": "t1", "status": last_status, "completed_at": finished},
            {"user_id": U, "topic_id": "t2", "status": "scheduled"},
        ],
        "quizzes": [{"user_id": U, "id": "q1", "exam_plan_id": "p1"}, {"user_id": U, "id": "q2", "exam_plan_id": "p1"}],
        "quiz_attempts": [
            {"user_id": U, "quiz_id": "q1", "status": "submitted", "score": 80, "correct_count": 8, "total_questions": 10, "submitted_at": "2026-11-20T03:00:00Z"},
            {"user_id": U, "quiz_id": "q2", "status": "submitted", "score": 100, "correct_count": 10, "total_questions": 10, "submitted_at": finished},
        ],
        "review_plans": [{"user_id": U, "status": review_status, "retake_quiz_id": "q1"}] if review_status else [],
    })

subject_db()
r = stars.compute(U, D1)
share = [t for t in r["tasks"] if t["key"] == "subject_done"]
assert len(share) == 1 and share[0]["state"] == "ready" and share[0]["reward"] == 30, share
sub = share[0]["subject"]
assert sub["name"] == "Lịch sử Đảng" and sub["sessions"] == 2 and sub["days"] == 11 and sub["avg_score"] == 90 and sub["last_score"] == 100 and sub["days_left"] == 6, sub
out = stars.claim(U, "subject_done:p1", D1)
assert out["stars"] == 30
assert [t for t in out["summary"]["tasks"] if t["key"] == "subject_done"][0]["state"] == "claimed"

subject_db(last_status="in_progress")
assert not [t for t in stars.compute(U, D1)["tasks"] if t["key"] == "subject_done"]
subject_db(review_status="pending")
# Không còn bắt buộc kiểm tra lại (01/12/2026): buổi ôn cũ còn dở không chặn "học xong môn"
assert [t for t in stars.compute(U, D1)["tasks"] if t["key"] == "subject_done"]
stars.RETAKE_REQUIRED = True
assert not [t for t in stars.compute(U, D1)["tasks"] if t["key"] == "subject_done"]
stars.RETAKE_REQUIRED = False
subject_db(finished="2026-11-20T03:00:00Z")  # xong 11 ngày trước: hết hạn 7 ngày
assert not [t for t in stars.compute(U, D1)["tasks"] if t["key"] == "subject_done"]

# 10. Sổ dài vẫn cộng đủ sao, lịch sử flashcard cũ không lấn lượt ôn hôm nay.
T = use({
    "star_ledger": [
        {"id": n, "user_id": U, "claim_key": f"old:{n}", "stars": 3, "created_at": "2026-11-01T00:00:00Z"}
        for n in range(1001)
    ],
    "flashcard_reviews": (
        [{"user_id": U, "reviewed_at": "2026-11-30T16:59:59Z"}] * 1001
        + [{"user_id": U, "reviewed_at": "2026-11-30T17:00:00Z"}] * 9
        + [{"user_id": U, "reviewed_at": "2026-12-01T17:00:00Z"}]
    ),
})
r = stars.compute(U, D1)
assert r["balance"] == 3003 and task(r, "flash")["progress"]["value"] == 9
T["flashcard_reviews"].append({"user_id": U, "reviewed_at": "2026-12-01T16:59:59Z"})
assert task(stars.compute(U, D1), "flash")["state"] == "ready"

print("OK: tất cả kiểm thử Sao Pilot đều qua")
