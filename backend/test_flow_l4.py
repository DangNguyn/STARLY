# Chạy: python test_flow_l4.py
# Kiểm luồng L4 (26/11/2026) bằng Supabase giả trong bộ nhớ:
#   quiz gốc trượt → bài kiểm tra lại trượt → khoá kế hoạch + bài tổng hợp 20 câu
#   → ôn lại → làm bài tổng hợp → hoàn thành (+ "cần chú ý" nếu dưới 80%) → mở khoá.
import os

os.environ["SUPABASE_URL"] = "http://localhost.test"
os.environ["SUPABASE_SECRET_KEY"] = "test-key"
os.environ.setdefault("GROQ_API_KEY", "test-key")

import copy
import uuid
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException

import main
from auth import _current_user

_current_user.set({"id": "u1", "email": "u1@test"})
# Các mục A–H kiểm luồng cũ (bắt buộc ôn + kiểm tra lại + bài tổng hợp); mục I kiểm luồng hiện tại
main.RETAKE_REQUIRED = True

# AI không chạy trong test: nhận xét dùng câu mẫu
main.generate_text = lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("no AI in test"))
main.generate_light_text = main.generate_text


class FakeQuery:
    def __init__(self, db, table):
        self.db, self.table, self.filters, self.op, self.payload = db, table, [], "select", None
        self._limit = None

    def select(self, *_a, **_k):
        return self

    def eq(self, key, value):
        self.filters.append(lambda row: str(row.get(key)) == str(value))
        return self

    def neq(self, key, value):
        self.filters.append(lambda row: str(row.get(key)) != str(value))
        return self

    def in_(self, key, values):
        values = {str(v) for v in values}
        self.filters.append(lambda row: str(row.get(key)) in values)
        return self

    def is_(self, key, value):
        self.filters.append(lambda row: row.get(key) is None)
        return self

    @property
    def not_(self):
        query = self

        class _Not:
            def is_(self, key, _value):
                query.filters.append(lambda row: row.get(key) is not None)
                return query

        return _Not()

    def order(self, key=None, desc=False, **_k):
        self._order = (key, desc)
        return self

    def limit(self, n):
        self._limit = n
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def execute(self):
        rows = self.db.setdefault(self.table, [])
        if self.op == "insert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            out = []
            for item in items:
                row = {"id": str(uuid.uuid4()), "started_at": "2026-11-21T01:30:00+00:00",
                       "created_at": datetime.now().isoformat(), **item}
                rows.append(row)
                out.append(dict(row))
            return type("R", (), {"data": out})
        matched = [row for row in rows if all(f(row) for f in self.filters)]
        if self.op == "update":
            for row in matched:
                row.update(self.payload)
        if self.op == "delete":
            self.db[self.table] = [row for row in rows if row not in matched]
        order = getattr(self, "_order", None)
        if order and order[0]:
            matched = sorted(matched, key=lambda row: str(row.get(order[0]) or ""), reverse=order[1])
        if self._limit:
            matched = matched[: self._limit]
        return type("R", (), {"data": [copy.deepcopy(row) for row in matched]})


class FakeSupabase:
    def __init__(self, db):
        self.db = db

    def table(self, name):
        return FakeQuery(self.db, name)


S1, S2 = "00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000002"
Q1, RETAKE, PLAN = (
    "00000000-0000-0000-0000-0000000000a1",
    "00000000-0000-0000-0000-0000000000b1",
    "00000000-0000-0000-0000-0000000000c1",
)
TODAY = datetime.now(main.VIETNAM_TZ).date()
DAY1 = f"{TODAY}T03:00:00+00:00"
DAY2 = f"{TODAY + timedelta(days=1)}T03:00:00+00:00"


def questions(quiz_id, prefix):
    return [
        {"id": f"{prefix}{i}", "quiz_id": quiz_id, "user_id": "u1", "status": "ready",
         "question_text": f"{prefix} câu {i}", "question_type": "single_choice",
         "options": [{"key": "A", "text": "đúng"}, {"key": "B", "text": "sai"}],
         "correct_answer": "A", "explanation": "", "points": 1, "question_order": i,
         "source_chunk_id": None, "source_material_id": None}
        for i in range(1, 11)
    ]


def fresh_db():
    db = {
        "topics": [
            {"id": "t1", "exam_plan_id": "p1", "user_id": "u1", "is_active": True, "name": "Bài 1"},
            {"id": "t2", "exam_plan_id": "p1", "user_id": "u1", "is_active": True, "name": "Bài 2"},
        ],
        "study_sessions": [
            {"id": S1, "topic_id": "t1", "user_id": "u1", "status": "completed", "scheduled_start": DAY1},
            {"id": S2, "topic_id": "t2", "user_id": "u1", "status": "scheduled", "scheduled_start": DAY2},
        ],
        "quizzes": [
            {"id": Q1, "user_id": "u1", "status": "active", "study_session_id": S1, "exam_plan_id": "p1",
             "title": "Bài kiểm tra · Buổi 1", "time_limit_minutes": 15},
            {"id": RETAKE, "user_id": "u1", "status": "active", "study_session_id": None, "exam_plan_id": "p1",
             "title": "Kiểm tra lại · Buổi 1", "time_limit_minutes": 15},
        ],
        "quiz_questions": questions(Q1, "o") + questions(RETAKE, "r"),
        "quiz_attempts": [{"id": "att-orig", "quiz_id": Q1, "user_id": "u1", "status": "submitted",
                           "score": 60, "submitted_at": "2026-11-20T01:00:00+00:00"}],
        "quiz_answers": [],
        "quiz_assessments": [{"id": "as1", "quiz_id": Q1, "quiz_attempt_id": "att-orig", "user_id": "u1"}],
        "exam_plans": [{"id": "p1", "user_id": "u1", "exam_date": f"{TODAY + timedelta(days=30)}"}],
        "review_plans": [{"id": PLAN, "user_id": "u1", "retake_quiz_id": RETAKE, "assessment_id": "as1",
                          "status": "pending", "review_items": [
                              {"origin_session_id": S1, "origin_quiz_id": Q1, "topic_name": "Bài 1",
                               "review_date": str(TODAY + timedelta(days=1))}]}],
    }
    main.supabase = FakeSupabase(db)
    return db


def raises(status_code, fn, *args):
    try:
        fn(*args)
    except HTTPException as error:
        assert error.status_code == status_code, (error.status_code, error.detail)
        return error
    raise AssertionError(f"Không trả lỗi {status_code}")


def take_quiz(db, quiz_id, correct):
    attempt_id = main.start_quiz(UUID(quiz_id))["attempt_id"]
    qs = sorted([q for q in db["quiz_questions"] if q["quiz_id"] == quiz_id], key=lambda q: q["question_order"])
    for index, question in enumerate(qs):
        db["quiz_answers"].append({
            "id": str(uuid.uuid4()), "attempt_id": attempt_id, "question_id": question["id"], "user_id": "u1",
            "selected_answer": "A" if index < correct else "B",
        })
    return main.submit_quiz_attempt(UUID(attempt_id))


def plan(db):
    return next(row for row in db["review_plans"] if row["id"] == PLAN)


def practice(session_id):
    return main.complete_session_practice(UUID(session_id), main.PracticeCompleteRequest(answered=3, correct=2))


# ---- A. Bài ôn trượt 50% → khoá + bài tổng hợp; tổng hợp 70% → hoàn thành + cần chú ý ----
db = fresh_db()
# Ôn lại xong (câu hỏi lồng) → mở bài kiểm tra lại, làm ngay được (không cần đợi ngày ôn)
assert RETAKE in practice(S1)["unlocked_retake_quiz_ids"]
assert plan(db)["status"] == "in_progress"

result = take_quiz(db, RETAKE, correct=5)
assert result["score"] == 50 and result["final_required"] is True, result
final_id = plan(db)["final_quiz_id"]
assert plan(db)["status"] == "final_required" and final_id
final_questions = [q for q in db["quiz_questions"] if q["quiz_id"] == final_id]
assert len(final_questions) == 20
texts = {q["question_text"] for q in final_questions}
assert texts == {f"o câu {i}" for i in range(1, 11)} | {f"r câu {i}" for i in range(1, 11)}
assert sorted(q["question_order"] for q in final_questions) == list(range(1, 21))
final_quiz = next(q for q in db["quizzes"] if q["id"] == final_id)
assert final_quiz["title"] == "Bài tổng hợp · Buổi 1" and final_quiz["study_session_id"] is None

# Khoá toàn bộ kế hoạch: buổi khác không vào được
raises(403, main.start_study_session, UUID(S2))
raises(403, main.complete_session_practice, UUID(S2), None)
lock = main._final_lock_for_plan("p1")
assert lock and lock["review_plan_id"] == PLAN and lock["origin_session_id"] == S1 and lock["session_order"] == 1
# Bài tổng hợp chưa mở khi chưa ôn lại
raises(403, main.start_quiz, UUID(final_id))
listed = {q["id"]: q for q in main.get_quizzes(None)["data"]}
assert listed[final_id]["is_unlocked"] is False and listed[final_id]["lock_reason"]
# Ôn lại buổi 1 (được phép dù đang khoá) → mở bài tổng hợp
assert final_id in practice(S1)["unlocked_retake_quiz_ids"]
listed = {q["id"]: q for q in main.get_quizzes(None)["data"]}
assert listed[final_id]["is_unlocked"] is True, listed[final_id]
result = take_quiz(db, final_id, correct=14)
assert result["score"] == 70
assert plan(db)["status"] == "completed" and plan(db)["needs_attention"] is True
# Mở khoá: học tiếp buổi 2 được
assert main._final_lock_for_plan("p1") is None
main.start_study_session(UUID(S2))
# Bài tổng hợp chỉ làm 1 lần
raises(403, main.start_quiz, UUID(final_id))
# Danh sách quiz nhận diện bài tổng hợp + cờ cần chú ý
listed = {q["id"]: q for q in main.get_quizzes(None)["data"]}
assert listed[final_id]["is_final"] is True and listed[final_id]["needs_attention"] is True
assert listed[final_id]["study_session_id"] == S1
# Trang kết quả của bài tổng hợp: không tự tạo bài kiểm tra lại cho nó
final_attempt = next(a for a in db["quiz_attempts"] if a["quiz_id"] == final_id)
plans_before = len(db["review_plans"])
assert main.ensure_retake_for_attempt(UUID(final_attempt["id"]))["retake"] is None
assert len(db["review_plans"]) == plans_before
context = main.get_quiz_attempt_result(UUID(final_attempt["id"]))["review_context"]
assert context and context["attempt_kind"] == "final" and context["study_session_id"] == S1, context
assert context["retake"]["needs_attention"] is True
retake_attempt = next(a for a in db["quiz_attempts"] if a["quiz_id"] == RETAKE)
assert main.get_quiz_attempt_result(UUID(retake_attempt["id"]))["review_context"]["attempt_kind"] == "retake"
print("A. ôn trượt → tổng hợp 70% → hoàn thành + cần chú ý: OK")

# ---- B. Bài tổng hợp 85% → hoàn thành, không gắn cờ ----
db = fresh_db()
practice(S1)
take_quiz(db, RETAKE, correct=3)
final_id = plan(db)["final_quiz_id"]
practice(S1)
result = take_quiz(db, final_id, correct=17)
assert result["score"] == 85 and plan(db)["status"] == "completed" and plan(db)["needs_attention"] is False
print("B. tổng hợp 85% → hoàn thành, không cờ: OK")

# ---- C. Bài kiểm tra lại đúng 80% → đạt, không có bài tổng hợp ----
db = fresh_db()
practice(S1)
result = take_quiz(db, RETAKE, correct=8)
assert result["score"] == 80 and result["requires_retake"] is False and result["final_required"] is False
assert plan(db)["status"] == "completed" and not plan(db).get("final_quiz_id")
# Buổi ôn đã xong thì vào lại không mở lại bài kiểm tra lại
assert RETAKE not in practice(S1)["unlocked_retake_quiz_ids"] and plan(db)["status"] == "completed"
print("C. kiểm tra lại 80% → đạt: OK")

# ---- D. Kế hoạch khác không bị khoá ----
db = fresh_db()
db["topics"].append({"id": "t9", "exam_plan_id": "p2", "user_id": "u1", "is_active": True})
db["study_sessions"].append({"id": "s9", "topic_id": "t9", "user_id": "u1", "status": "scheduled", "scheduled_start": DAY1})
practice(S1)
take_quiz(db, RETAKE, correct=2)
assert main._final_lock_for_plan("p2") is None
main.start_study_session("s9")
print("D. môn khác không bị khoá: OK")

# ---- E. L1: buổi thiếu quiz → ensure-quiz tạo bù đúng tên "Bài kiểm tra · Buổi N", chỉ 1 lần ----
db = fresh_db()
db["study_sessions"][1]["source_chunk_ids"] = ["c1"]
db["material_chunks"] = [{"id": "c1", "material_id": "00000000-0000-0000-0000-0000000000d1"}]
calls = []


def fake_generate(request):
    calls.append(request)
    quiz_id = str(uuid.uuid4())
    db["quizzes"].append({"id": quiz_id, "user_id": "u1", "status": "active",
                          "study_session_id": str(request.study_session_id), "title": request.title})
    db["quiz_questions"].append({"id": "x", "quiz_id": quiz_id, "user_id": "u1", "status": "ready"})
    return {"quiz_id": quiz_id}


real_generate = main.generate_quiz
main.generate_quiz = fake_generate
first = main.ensure_session_quiz(UUID(S2))
second = main.ensure_session_quiz(UUID(S2))
main.generate_quiz = real_generate
assert first["created"] is True and second["created"] is False and first["quiz_id"] == second["quiz_id"]
assert len(calls) == 1 and calls[0].title == "Bài kiểm tra · Buổi 2"
assert main.ensure_session_quiz(UUID(S1))["quiz_id"] == Q1  # buổi đã có quiz gốc
print("E. ensure-quiz tạo bù 1 lần: OK")

# ---- F. L6: Claude lỗi → nhận xét bằng Groq, điểm cao vẫn có gợi ý buổi kế tiếp ----
import attempt_assessment as aa
import groq_client
aa.is_claude_configured = lambda: False
groq_client.generate_text = lambda prompt: (
    '{"verdict":"Tốt","summary":"Làm tốt.","strengths":["a"],"weak_areas":[],'
    '"study_plan":{"minutes_per_day":10,"days":1,"advice":"x"},"recommendations":[],"mistakes":[]}'
)
assessment = aa.build_attempt_assessment({
    "total_questions": 10, "correct_count": 9, "results": [],
    "assessment_extras": {"kind": "original", "next_session": {"topic_name": "Bài 2", "date": "27/11"}},
})
# Bài đạt (≥ 80%): nhận xét soạn sẵn, không gọi AI, vẫn gợi ý buổi kế tiếp
assert assessment["ai_model"] == "Template" and assessment["mastery_level"] == "mastered"
texts = [item for item in assessment["recommendations"] if isinstance(item, str)]
assert texts and "Bài 2" in texts[0], texts
# Bài chưa đạt: Claude lỗi thì Groq nhận xét
weak = aa.build_attempt_assessment({
    "total_questions": 10, "correct_count": 5, "results": [],
    "assessment_extras": {"kind": "original"},
})
assert weak["ai_model"] == "Groq" and weak["mastery_level"] == "needs_review"
print("F. Bài đạt dùng nhận xét soạn sẵn, chưa đạt thì Groq dự phòng: OK")

# ---- G. Tạo bài tổng hợp lỗi → buổi ôn KHÔNG quay về "pending" (vòng lặp cũ); nộp lại thì tạo được ----
db = fresh_db()
practice(S1)
real_create = main._create_final_quiz
main._create_final_quiz = lambda *args: (_ for _ in ()).throw(Exception("thiếu cột final_quiz_id"))
take_quiz(db, RETAKE, correct=2)
main._create_final_quiz = real_create
assert plan(db)["status"] == "in_progress" and not plan(db).get("final_quiz_id"), plan(db)
take_quiz(db, RETAKE, correct=3)
assert plan(db)["status"] == "final_required" and plan(db)["final_quiz_id"]
print("G. tạo bài tổng hợp lỗi → giữ buổi ôn, thử lại được: OK")

# ---- H. Hai buổi cùng chờ bài tổng hợp: vào được cả hai, ôn câu sai (final-prep) mở bài,
#         xong cả hai mới mở khoá ----
db = fresh_db()
S3, Q3, RETAKE3, PLAN3 = (
    "00000000-0000-0000-0000-000000000003", "00000000-0000-0000-0000-0000000000a3",
    "00000000-0000-0000-0000-0000000000b3", "00000000-0000-0000-0000-0000000000c3",
)
db["topics"].append({"id": "t3", "exam_plan_id": "p1", "user_id": "u1", "is_active": True, "name": "Bài 3"})
db["study_sessions"].append({"id": S3, "topic_id": "t3", "user_id": "u1", "status": "completed",
                             "scheduled_start": f"{TODAY}T05:00:00+00:00"})
db["quizzes"] += [
    {"id": Q3, "user_id": "u1", "status": "active", "study_session_id": S3, "exam_plan_id": "p1",
     "title": "Bài kiểm tra · Buổi 2", "time_limit_minutes": 15},
    {"id": RETAKE3, "user_id": "u1", "status": "active", "study_session_id": None, "exam_plan_id": "p1",
     "title": "Kiểm tra lại · Buổi 2", "time_limit_minutes": 15},
]
db["quiz_questions"] += questions(Q3, "o3") + questions(RETAKE3, "r3")
db["quiz_attempts"].append({"id": "att-orig3", "quiz_id": Q3, "user_id": "u1", "status": "submitted",
                            "score": 40, "submitted_at": "2026-11-20T02:00:00+00:00"})
db["review_plans"].append({"id": PLAN3, "user_id": "u1", "retake_quiz_id": RETAKE3, "assessment_id": None,
                           "status": "pending", "review_items": [
                               {"origin_session_id": S3, "origin_quiz_id": Q3, "topic_name": "Bài 3",
                                "review_date": str(TODAY + timedelta(days=1))}]})
plan3 = lambda: next(row for row in db["review_plans"] if row["id"] == PLAN3)
practice(S1)
practice(S3)
# Mở cả hai bài kiểm tra lại trước rồi mới nộp (như dữ liệu thật đã chuyển sang L4)
attempt1 = main.start_quiz(UUID(RETAKE))["attempt_id"]
attempt3 = main.start_quiz(UUID(RETAKE3))["attempt_id"]
main.submit_quiz_attempt(UUID(attempt1))
main.submit_quiz_attempt(UUID(attempt3))
assert plan(db)["status"] == plan3()["status"] == "final_required"
lock = main._final_lock_for_plan("p1")
assert {item["review_plan_id"] for item in lock["pending"]} == {PLAN, PLAN3}
assert "buổi 1, 2" in main.final_lock_reason(lock), main.final_lock_reason(lock)
# Cả hai buổi đều vào được; buổi học khác vẫn khoá
main._raise_if_plan_locked("p1", allow_session_id=S1)
assert main._raise_if_plan_locked("p1", allow_session_id=S3)["review_plan_id"] == PLAN3
raises(403, main.start_study_session, UUID(S2))
# Trang ôn câu sai: trả về đúng lượt đầu quiz gốc + lượt mới nhất kiểm tra lại
prep = main.get_final_prep(UUID(PLAN3))
assert prep["original_attempt_id"] == "att-orig3" and prep["retake_attempt_id"] and prep["session_order"] == 2
final3 = prep["final_quiz_id"]
raises(403, main.start_quiz, UUID(final3))          # chưa ôn câu sai
assert main.complete_final_prep(UUID(PLAN3))["final_quiz_id"] == final3
assert take_quiz(db, final3, correct=16)["score"] == 80
assert plan3()["status"] == "completed" and plan3()["needs_attention"] is False
# Còn buổi 1 chờ → vẫn khoá; làm nốt thì mở
assert main._final_lock_for_plan("p1")["review_plan_id"] == PLAN
raises(403, main.complete_final_prep, UUID(PLAN3))   # bài tổng hợp chỉ làm 1 lần
main.complete_final_prep(UUID(PLAN))
take_quiz(db, plan(db)["final_quiz_id"], correct=10)
assert plan(db)["needs_attention"] is True and main._final_lock_for_plan("p1") is None
main.start_study_session(UUID(S2))
print("H. hai bài tổng hợp cùng lúc + ôn câu sai: OK")

# ---- I. Luồng hiện tại (01/12/2026): bài kiểm tra chỉ làm 1 lần, không bắt buộc kiểm tra lại / bài tổng hợp ----
main.RETAKE_REQUIRED = False
db = fresh_db()
# Bài kiểm tra lại cũ còn dở mà trượt: buổi ôn kết thúc (cần chú ý), không tạo bài tổng hợp, không khoá
practice(S1)
quizzes_before = len(db["quizzes"])
result = take_quiz(db, RETAKE, correct=4)
assert plan(db)["status"] == "completed" and plan(db)["needs_attention"] is True, plan(db)
assert not plan(db).get("final_quiz_id") and len(db["quizzes"]) == quizzes_before
listed = {q["id"]: q for q in main.get_quizzes(None)["data"]}
assert RETAKE in listed  # bài kiểm tra lại cũ đã nộp vẫn xem lại được
assert main._final_lock_for_plan("p1") is None and main.get_plan_lock(UUID("00000000-0000-0000-0000-000000000000"))["locked"] is False
# Quiz gốc buổi 2 trượt: không tạo review plan / bài kiểm tra lại, buổi vẫn hoàn thành, không làm lại được
Q2 = "00000000-0000-0000-0000-0000000000b2"
db["quizzes"].append({"id": Q2, "user_id": "u1", "status": "active", "study_session_id": S2, "exam_plan_id": "p1",
                      "title": "Bài kiểm tra · Buổi 2", "time_limit_minutes": 15})
db["quiz_questions"] += questions(Q2, "b")
main.start_study_session(UUID(S2))
plans_before = len(db["review_plans"])
result = take_quiz(db, Q2, correct=3)
assert result["score"] == 30 and result["requires_retake"] is False and result["review_plan"] is None, result
assert len(db["review_plans"]) == plans_before
assert next(s for s in db["study_sessions"] if s["id"] == S2)["status"] == "completed"
raises(403, main.start_quiz, UUID(Q2))
# Bài kiểm tra lại cũ chưa làm thì ẩn khỏi danh sách
db2 = fresh_db()
assert RETAKE not in {q["id"] for q in main.get_quizzes(None)["data"]}
print("I. kiểm tra 1 lần, không bắt buộc kiểm tra lại / bài tổng hợp: OK")

# ---- J. Môn tự tạo: kiểm tra lại 1 lần (không bắt buộc); gói ôn có sẵn: không có kiểm tra lại ----
main.RETAKE_REQUIRED = False
main.RETAKE_ONCE = True
db = fresh_db()
db["review_plans"] = []          # chưa có bài kiểm tra lại nào
db["quizzes"] = [q for q in db["quizzes"] if q["id"] != RETAKE]
Q2 = "00000000-0000-0000-0000-0000000000b2"
db["quizzes"].append({"id": Q2, "user_id": "u1", "status": "active", "study_session_id": S2, "exam_plan_id": "p1",
                      "title": "Bài kiểm tra · Buổi 2", "time_limit_minutes": 15})
db["quiz_questions"] += questions(Q2, "b")
main.start_study_session(UUID(S2))
first = take_quiz(db, Q2, correct=4)
assert first["requires_retake"] is False and first["review_plan"] is None
RT = "00000000-0000-0000-0000-0000000000c2"
def fake_retake(review_plan_id, request):
    db["quizzes"].append({"id": RT, "user_id": "u1", "status": "active", "study_session_id": None, "exam_plan_id": "p1",
                          "title": "Kiểm tra lại", "time_limit_minutes": 15})
    db["quiz_questions"].extend(questions(RT, "k"))
    next(p for p in db["review_plans"] if p["id"] == str(review_plan_id))["retake_quiz_id"] = RT
    return {"quiz_id": RT}
main.generate_retake_quiz = fake_retake
first_attempt = next(a for a in db["quiz_attempts"] if a["quiz_id"] == Q2)["id"]
out = main.ensure_retake_for_attempt(UUID(first_attempt))
assert out["retake_quiz_id"] == RT, out
rplan = next(p for p in db["review_plans"] if p.get("retake_quiz_id") == RT)
assert rplan["status"] == "in_progress"          # mở ngay, không bắt ôn trước
assert RT in {q["id"] for q in main.get_quizzes(None)["data"]}
again = take_quiz(db, RT, correct=5)                # kiểm tra lại vẫn thấp
assert rplan["status"] == "completed" and rplan["needs_attention"] is True and not rplan.get("final_quiz_id")
raises(403, main.start_quiz, UUID(RT))              # chỉ 1 lần
assert main.ensure_retake_for_attempt(UUID(first_attempt))["retake"] is None
retake_attempt = next(a for a in db["quiz_attempts"] if a["quiz_id"] == RT)["id"]
assert main.ensure_retake_for_attempt(UUID(retake_attempt))["retake"] is None
listed = {q["id"]: q for q in main.get_quizzes(None)["data"]}
assert listed[RT]["is_unlocked"] is False
ctx = main.get_quiz_attempt_result(UUID(first_attempt))["review_context"]["retake_once"]
assert ctx == {"available": False, "taken": True, "quiz_id": None, "pack": False}, ctx
# Gói ôn có sẵn: không có kiểm tra lại
db = fresh_db(); db["review_plans"] = []
db["exam_plans"][0]["source"] = "study_pack"
db["quizzes"].append({"id": Q2, "user_id": "u1", "status": "active", "study_session_id": S2, "exam_plan_id": "p1",
                      "title": "Bài kiểm tra · Buổi 2", "time_limit_minutes": 15})
db["quiz_questions"] += questions(Q2, "b")
main.start_study_session(UUID(S2))
take_quiz(db, Q2, correct=3)
pack_attempt = next(a for a in db["quiz_attempts"] if a["quiz_id"] == Q2)["id"]
assert main.ensure_retake_for_attempt(UUID(pack_attempt))["retake"] is None
print("J. môn tự tạo kiểm tra lại 1 lần, gói ôn có sẵn chỉ 1 lần: OK")

# ---- K. Đọc bài đang mở đủ thời gian để giữ chuỗi, bài kiểm tra vẫn khoá ----
db = fresh_db()
main.record_study_seconds = lambda _user, seconds, _now: seconds
first_session = next(s for s in db["study_sessions"] if s["id"] == S1)
first_session.update(status="scheduled", last_activity_at=None, actual_study_seconds=0)
raises(403, main.record_study_activity, UUID(S2), "resume", True)
raises(409, main.record_study_activity, UUID(S1), "heartbeat", True)
resumed = main.record_study_activity(UUID(S1), "resume", True)
assert resumed["credited_seconds"] == 0 and not resumed["streak_reached"]
first_session["last_activity_at"] = (datetime.now(timezone.utc) - timedelta(seconds=31)).isoformat()
heartbeat = main.record_study_activity(UUID(S1), "heartbeat", True)
assert heartbeat["streak_reached"] and heartbeat["actual_study_seconds"] == 0
assert first_session["status"] == "scheduled"
paused = main.record_study_activity(UUID(S1), "pause", True)
assert paused["is_paused"] and first_session["last_activity_at"] is None
print("K. đọc bài giữ chuỗi, không mở bài kiểm tra: OK")

print("OK: flow L4")
