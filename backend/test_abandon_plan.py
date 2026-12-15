# Chạy: .venv-macos/bin/python test_abandon_plan.py
# Dọn kế hoạch tạo dở khi đọc tài liệu lỗi: chỉ xoá kế hoạch chưa có buổi học. Supabase giả.
import copy, uuid, datetime
from fastapi import HTTPException

import main
from auth import acting_as

_src = open("test_flow_l4.py", encoding="utf-8").read()
exec(_src[_src.index("class FakeQuery:"):_src.index("S1, S2 =")])

P_EMPTY, P_USED = str(uuid.uuid4()), str(uuid.uuid4())


class FakeStorage:
    removed = []

    def from_(self, _bucket):
        return self

    def remove(self, paths):
        FakeStorage.removed += paths


db = {
    "subjects": [{"id": "sub1", "user_id": "u"}, {"id": "sub2", "user_id": "u"}],
    "exam_plans": [
        {"id": P_EMPTY, "user_id": "u", "subject_id": "sub1"},
        {"id": P_USED, "user_id": "u", "subject_id": "sub2"},
    ],
    "study_materials": [{"id": "m1", "user_id": "u", "exam_plan_id": P_EMPTY, "storage_path": "u/p/f.pdf"}],
    "material_chunks": [{"id": "c1", "material_id": "m1"}],
    "topics": [{"id": "t2", "user_id": "u", "exam_plan_id": P_USED}],
    "study_sessions": [{"id": "s2", "user_id": "u", "topic_id": "t2"}],
}
main.supabase = FakeSupabase(db)
main.supabase.storage = FakeStorage()
import billing
billing.supabase = main.supabase

with acting_as("u"):
    main.abandon_empty_exam_plan(uuid.UUID(P_EMPTY))
    # Kế hoạch đã có lịch: từ chối, không xoá gì
    try:
        main.abandon_empty_exam_plan(uuid.UUID(P_USED))
        raise AssertionError("phải từ chối kế hoạch đã có buổi học")
    except HTTPException as error:
        assert error.status_code == 409

assert [p["id"] for p in db["exam_plans"]] == [P_USED]
assert [s["id"] for s in db["subjects"]] == ["sub2"]
assert db["study_materials"] == [] and db["material_chunks"] == []
assert FakeStorage.removed == ["u/p/f.pdf"]
assert len(db["topics"]) == 1 and len(db["study_sessions"]) == 1
print("OK: abandon plan")
