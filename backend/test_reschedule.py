"""Kiểm thử đổi lịch học / ngày thi với Supabase giả. Chạy: python test_reschedule.py"""
import os, io, contextlib
from datetime import date, datetime, timedelta, timezone

os.environ.setdefault("SUPABASE_URL", "x"); os.environ.setdefault("SUPABASE_SECRET_KEY", "x")
with contextlib.redirect_stdout(io.StringIO()):
    import test_community as tc
from fastapi import HTTPException
import reschedule as rs
from auth import acting_as

db = tc.DB(); rs.supabase = db
VN = timezone(timedelta(hours=7))
T0 = date(2026, 12, 7)
rs._today = lambda: T0
iso = lambda d, h=19: datetime(d.year, d.month, d.day, h, 0, tzinfo=VN).isoformat()
d = lambda n: T0 + timedelta(days=n)
db.tables["exam_plans"] = [{"id": "p", "user_id": "u", "exam_date": "2026-12-20"}]
db.tables["topics"] = [{"id": f"t{i}", "user_id": "u", "exam_plan_id": "p"} for i in range(5)]
db.tables["study_sessions"] = [
    {"id": "s0", "user_id": "u", "topic_id": "t0", "scheduled_start": iso(d(0)), "status": "completed"},
    {"id": "s1", "user_id": "u", "topic_id": "t1", "scheduled_start": iso(d(1)), "status": "scheduled"},
    {"id": "s2", "user_id": "u", "topic_id": "t2", "scheduled_start": iso(d(3)), "status": "scheduled"},
    {"id": "s3", "user_id": "u", "topic_id": "t3", "scheduled_start": iso(d(5)), "status": "scheduled"},
    {"id": "s4", "user_id": "u", "topic_id": "t4", "scheduled_start": iso(d(8)), "status": "scheduled"},
]
db.tables["study_reminders"] = [{"id": "r1", "user_id": "u", "study_session_id": "s1", "remind_at": iso(d(1), 18), "status": "pending"}]
R = rs.RescheduleRequest; M = rs.SessionMove

def bad(body, text):
    try:
        with acting_as("u", "u@gmail.com"): rs.reschedule_plan("p", body)
    except HTTPException as e:
        assert text in e.detail, e.detail; return
    raise AssertionError("phải báo lỗi: " + text)

def run(body):
    with acting_as("u", "u@gmail.com"): return rs.reschedule_plan("p", body)["data"]

start = lambda sid: next(r for r in db.tables["study_sessions"] if r["id"] == sid)["scheduled_start"]

# 1. Dời 1 buổi, đổi giờ; nhắc học dời theo
out = run(R(sessions=[M(id="s1", date=d(2), time="21:00")]))
assert start("s1") == iso(d(2), 21) and len(out["sessions"]) == 1
assert db.tables["study_reminders"][0]["remind_at"] == (datetime.fromisoformat(iso(d(1), 18)) + timedelta(days=1, hours=2)).isoformat()
# 2. Giữ giờ cũ khi không gửi time
run(R(sessions=[M(id="s2", date=d(4))])); assert start("s2") == iso(d(4), 19)
# 3. Không dời buổi đã học, ngày đã qua, ngày thi
bad(R(sessions=[M(id="s0", date=d(2))]), "đã học xong")
bad(R(sessions=[M(id="s1", date=d(-1))]), "đã qua")
bad(R(sessions=[M(id="s1", date=date(2026, 12, 20))]), "trước ngày thi")
# 4. Ngày thi sớm hơn mà không dời buổi -> lỗi; kèm dời buổi -> được
bad(R(exam_date=date(2026, 12, 13)), "nằm vào hoặc sau ngày thi")
run(R(exam_date=date(2026, 12, 13), sessions=[M(id="s4", date=d(5))]))
assert db.tables["exam_plans"][0]["exam_date"] == "2026-12-13" and start("s4") == iso(d(5), 19)
# 5. Quá 4 buổi một ngày
db.tables["topics"].append({"id": "t5", "user_id": "u", "exam_plan_id": "p"})
db.tables["study_sessions"].append({"id": "s5", "user_id": "u", "topic_id": "t5", "scheduled_start": iso(d(6)), "status": "scheduled"})
bad(R(sessions=[M(id=s, date=d(5)) for s in ("s1", "s2", "s5")]), "tối đa 4")
# 6. Ngày thi không được là hôm nay
bad(R(exam_date=T0), "sau hôm nay")
print("OK test_reschedule")
