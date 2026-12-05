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

    def delete(self):
        self.deleting = True
        return self

    def execute(self):
        data = [row for row in self.rows if all(matches(row) for matches in self.filters)]
        if getattr(self, "deleting", False):
            self.rows[:] = [row for row in self.rows if row not in data]
            return type("R", (), {"data": data})()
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

# 4. Mốc chuỗi 3 ngày: đạt thì có nút Nhận; chuỗi còn tính khi chưa quá 24 giờ từ lần học cuối
T = use({"star_ledger": [], "study_sessions": [{"user_id": U, "status": "completed", "completed_at": f"2026-11-{d}T03:00:00Z"} for d in (28, 29, 30)]})
MORNING = datetime(2026, 12, 1, 1, 0, tzinfo=timezone.utc)  # 8:00 sáng 1/12 giờ VN, 22 giờ sau lần học cuối
r = stars.compute(U, D1, MORNING)
assert r["streak"] == 3 and task(r, "streak")["state"] == "ready" and task(r, "streak")["reward"] == 10, task(r, "streak")
key = task(r, "streak")["claim_key"]
assert key == "streak:2026-11-28:3", key
stars.claim(U, key, D1, MORNING)
r = stars.compute(U, D1, MORNING)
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

# 11. Mở đồ bộ bằng sao: thiếu sao thì báo, đủ thì trừ đúng 100, mỗi món một lần
tables = use({"star_ledger": [{"user_id": U, "claim_key": "first_plan", "stars": 60, "created_at": "2026-12-01T01:00:00+00:00"}],
              "study_sessions": [], "quiz_attempts": [], "flashcard_reviews": [], "study_days": [], "nps_feedback": [], "exam_plans": [],
              "review_plans": [], "topics": [], "community_posts": []})
r = stars.compute(U, D1)
assert r["owned"] == [] and r["shop"]["outfit.pajama"] == 100
try:
    stars.unlock(U, "outfit.pajama", D1); assert False
except HTTPException as error:
    assert error.status_code == 400 and "100 sao" in error.detail
tables["star_ledger"].append({"user_id": U, "claim_key": "feedback", "stars": 50, "created_at": "2026-12-01T02:00:00+00:00"})
out = stars.unlock(U, "outfit.pajama", D1)
assert out["summary"]["balance"] == 10 and out["summary"]["owned"] == ["outfit.pajama"]
assert out["summary"]["today"] == 110  # tiêu sao (dòng âm) không trừ vào "sao nhận hôm nay"
for item, code in (("outfit.pajama", 409), ("outfit.grad", 400), ("hat.crown", 404)):
    try:
        stars.unlock(U, item, D1); assert False
    except HTTPException as error:
        assert error.status_code == code, (item, error.status_code)
# 12. Chuỗi 24 giờ: tính theo mốc thời gian học thật
from datetime import timedelta
def at(day, hour, minute=0):  # giờ Việt Nam
    return datetime(2026, 12, day, hour, minute, tzinfo=stars.VN)
def buy(key, when):
    return {"claim_key": key, "stars": -1, "created_at": when.astimezone(timezone.utc).isoformat()}

# 3 ngày học lúc 21:00 → còn sống tới 21:00 hôm sau, quá 1 phút là đứt
m = [at(1, 21), at(2, 21), at(3, 21)]
st = stars.streak_state(m, [], at(4, 20, 59))
assert st["alive"] and st["current"] == 3 and st["deadline"] == at(4, 21), st
st = stars.streak_state(m, [], at(4, 21, 1))
assert not st["alive"] and st["current"] == 0 and st["broken"]["length"] == 3 and st["broken"]["price"] == 100, st
# Học 7:00 rồi 6:00 hôm sau (23 giờ) vẫn giữ; học 7:00 rồi 9:00 hôm sau (26 giờ) là đứt dù khác ngày liền kề
assert stars.streak_state([at(1, 7), at(2, 6)], [], at(2, 12))["current"] == 2
st = stars.streak_state([at(1, 7), at(2, 9)], [], at(2, 12))
assert st["current"] == 1 and st["chains"][0] == [date(2026, 12, 1)], st
# Thẻ đóng băng: tự dùng khi quá hạn, mỗi thẻ +24 giờ, ngày bị che không cộng vào chuỗi
st = stars.streak_state([at(1, 21), at(3, 20)], [buy("buy:streak.freeze:a", at(1, 22))], at(3, 21))
assert st["alive"] and st["current"] == 2 and st["freezes_left"] == 0 and date(2026, 12, 2) in st["frozen"], st
st = stars.streak_state([at(1, 21)], [buy("buy:streak.freeze:a", at(1, 22)), buy("buy:streak.freeze:b", at(1, 23))], at(3, 20))
assert st["alive"] and st["freezes_left"] == 1 and st["deadline"] == at(3, 21), st  # đang dùng thẻ thứ nhất
# Thẻ mua SAU khi chuỗi đã đứt thì không cứu được
st = stars.streak_state([at(1, 21)], [buy("buy:streak.freeze:a", at(3, 8))], at(3, 9))
assert not st["alive"] and st["freezes_left"] == 1, st
# Ngày nghỉ phép chọn trên lịch: ngày đó không học vẫn giữ chuỗi (hạn +24 giờ), lịch hiện mộc riêng
st = stars.streak_state([at(1, 21)], [buy("use:streak.leave:2026-12-02", at(1, 22))], at(3, 10))
assert st["alive"] and st["deadline"] == at(3, 21) and st["leave_used"] and date(2026, 12, 2) in st["leave_days"], st
assert date(2026, 12, 2) not in st["frozen"]
st = stars.streak_state([at(1, 21)], [buy("use:streak.leave:2026-12-05", at(1, 22))], at(3, 10))
assert not st["alive"], st  # ngày nghỉ quá xa sau hạn: không cứu được
# Khôi phục: dùng thẻ cho khoảng trống vừa đứt, hạn mới = 24 giờ sau lúc dùng
gap = stars._gap_key(at(1, 21))
st = stars.streak_state([at(1, 21)], [buy(f"use:streak.restore:{gap}", at(3, 10))], at(3, 12))
assert st["alive"] and st["current"] == 1 and st["deadline"] == at(4, 10), st
# Quá 48 giờ sau khi đứt thì không khôi phục được; đã khôi phục trong 30 ngày thì chặn
st = stars.streak_state([at(1, 21)], [], at(4, 22))
assert not st["broken"]["can_restore"]
st = stars.streak_state([at(1, 21)], [buy("use:streak.restore:xx", at(1, 1))], at(3, 0))
assert not st["broken"]["can_restore"] and "30 ngày" in st["broken"]["reason"]

# 13. Đổi thẻ qua API: luật từng loại
base_tables = lambda ledger, sessions: use({"star_ledger": ledger, "study_sessions": sessions, "quiz_attempts": [], "flashcard_reviews": [],
                                            "study_days": [], "nps_feedback": [], "exam_plans": [], "review_plans": [], "topics": []})
rich = [{"user_id": U, "claim_key": "gift", "stars": 2000, "created_at": "2026-11-01T00:00:00Z"}]
sess = [{"user_id": U, "status": "completed", "completed_at": at(1, 21).astimezone(timezone.utc).isoformat()}]
T = base_tables(list(rich), [dict(x) for x in sess])
NOW = at(2, 10)
def buy_now(item, today, when):  # sổ giả ghi created_at = lúc mua
    stars.supabase.now = when.astimezone(timezone.utc).isoformat()
    return stars.unlock(U, item, today, when)
def fails(item, code, when=NOW):
    try:
        buy_now(item, date(2026, 12, when.day), when); raise AssertionError(item)
    except HTTPException as error:
        assert error.status_code == code, (item, error.status_code, error.detail)
r = buy_now("streak.freeze", date(2026, 12, 2), NOW)["summary"]
assert r["streak_clock"]["freezes"] == 1 and r["balance"] == 1950 and r["shop"]["streak.leave"] == 80 and r["shop"]["streak.restore"] == 100
buy_now("streak.freeze", date(2026, 12, 2), NOW + timedelta(minutes=1))
fails("streak.freeze", 409, NOW + timedelta(minutes=2))  # tối đa 2 thẻ
# Thẻ khôi phục / nghỉ phép: đổi lúc nào cũng được, cất vào túi
r = buy_now("streak.leave", date(2026, 12, 2), NOW)["summary"]
assert r["streak_clock"]["leaves"] == 1 and r["streak_clock"]["deadline"] == at(2, 21).astimezone(timezone.utc).isoformat()
r = buy_now("streak.restore", date(2026, 12, 2), NOW)["summary"]
assert r["streak_clock"]["restores"] == 1 and r["balance"] == 1950 - 50 - 80 - 100
def use_card(item, when, day=None, code=None):
    stars.supabase.now = when.astimezone(timezone.utc).isoformat()
    try:
        out = stars.use_card(U, item, day, date(2026, 12, when.day), when)
        assert code is None, (item, "phải lỗi")
        return out["summary"]
    except HTTPException as error:
        assert code == error.status_code, (item, error.status_code, error.detail)
use_card("streak.restore", NOW, code=400)  # chuỗi còn sống: thẻ giữ nguyên
use_card("streak.leave", NOW, date(2026, 12, 1), code=400)  # ngày đã qua
r = use_card("streak.leave", NOW, date(2026, 12, 3))
assert r["streak_clock"]["leaves"] == 0 and r["streak_clock"]["leave_days"] == ["2026-12-03"]
use_card("streak.leave", NOW, date(2026, 12, 4), code=400)  # hết thẻ
r = buy_now("boost.double", date(2026, 12, 2), NOW)["summary"]
assert r["double_today"] and task(r, "session")["reward"] == 20 and task(r, "all_done")["reward"] == 20
fails("boost.double", 409)
# Nhân đôi 24 giờ kể từ lúc đổi (05/12/2026): qua ngày hôm sau vẫn còn, quá 24 giờ thì hết và đổi lại được
assert stars.double_until(stars._ledger(U), NOW + timedelta(hours=23)) is not None
assert stars.double_until(stars._ledger(U), NOW + timedelta(hours=25)) is None
fails("boost.double", 409, NOW + timedelta(hours=23))
assert r["double_until"]
r = buy_now("voucher.10k", date(2026, 12, 2), NOW)["summary"]
assert r["vouchers"] == 1 and r["voucher_month"]
fails("voucher.10k", 409)
# Nhân đôi: nhận nhiệm vụ trong ngày được ×2
T["study_sessions"].append({"user_id": U, "status": "completed", "completed_at": at(2, 9).astimezone(timezone.utc).isoformat()})
out = stars.claim(U, "session:2026-12-02", date(2026, 12, 2), NOW)
assert out["stars"] == 20
# Chuỗi vừa đứt: bấm dùng thẻ khôi phục (trong 48 giờ); quá 48 giờ thì thẻ vẫn trong túi
T = base_tables(list(rich), [dict(x) for x in sess])
buy_now("streak.restore", date(2026, 12, 3), at(3, 9))
use_card("streak.restore", at(5, 10), code=400)
r = use_card("streak.restore", at(3, 10))
assert r["streak"] == 1 and r["streak_clock"]["deadline"] and r["streak_clock"]["restores"] == 0, r["streak_clock"]
assert stars.compute(U, date(2026, 12, 3), at(3, 11))["shop"]["house.fish"] == 70

print("OK: tất cả kiểm thử Sao Pilot đều qua")
