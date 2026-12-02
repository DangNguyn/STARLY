"""Kiểm thử gắn môn (exam_plan_id) cho dòng chi phí AI. Chạy: python test_usage_subject.py"""

import ai_usage

P1, P2, P3 = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333"
S1, Q1, M1, R1 = ("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
                  "cccccccc-cccc-cccc-cccc-cccccccccccc", "dddddddd-dddd-dddd-dddd-dddddddddddd")
T1 = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"
DATA = {
    # Bảng buổi học không có exam_plan_id: ai_usage đi qua chủ đề (topics) của buổi
    "study_sessions": {S1: {"topic_id": T1}},
    "topics": {T1: {"exam_plan_id": P1}},
    "quizzes": {Q1: {"exam_plan_id": P2}},
    "study_materials": {M1: {"exam_plan_id": P3}},
    "review_plans": {R1: {"retake_quiz_id": Q1, "final_quiz_id": None}},
}
calls = []


class Q:
    def __init__(self, table):
        self.t, self.id = table, None

    def select(self, *_):
        return self

    def eq(self, _col, value):
        self.id = value
        return self

    def limit(self, _):
        return self

    def execute(self):
        calls.append((self.t, self.id))
        row = DATA.get(self.t, {}).get(self.id)
        return type("R", (), {"data": [row] if row else []})()


class DB:
    def table(self, name):
        return Q(name)


import supabase_client
supabase_client.supabase = DB()


def plan(path, material=None, preset=None):
    record = {"request_path": path, "material_id": material, "exam_plan_id": preset}
    ai_usage._resolve_exam_plan(record)
    return record.get("exam_plan_id")


assert plan(f"/api/exam-plans/{P1}/generate-schedule") == P1
assert plan(f"/api/study-sessions/{S1}/ensure-quiz") == P1
assert plan(f"/api/quizzes/{Q1}/submit") == P2
assert plan(f"/api/study-materials/{M1}/analyze") == P3
assert plan(f"/api/review-plans/{R1}/generate-retake-quiz") == P2
assert plan("/api/study-materials/preview-outline", material=M1) == P3
assert plan("/api/quizzes/generate", preset=P2) == P2  # endpoint tự gắn bằng set_usage_exam_plan
assert plan("/api/flashcard-decks") is None  # flashcard tải riêng, không thuộc môn
before = len(calls)
assert plan(f"/api/study-sessions/{S1}/start") == P1 and len(calls) == before  # nhớ tạm, không hỏi lại
print("OK: usage by subject")
