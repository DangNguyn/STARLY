# Chạy: .venv-macos/bin/python test_study_packs.py
# Gói ôn có sẵn: dữ liệu gói hợp lệ, kích hoạt sao chép đủ bài/buổi/bài kiểm tra, không làm lại được,
# chỉ kích hoạt khi cho phép giả lập thanh toán, lỗi giữa chừng thì dọn sạch, hết hạn thì không mở buổi mới. Supabase giả.
import copy, uuid
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException

import main
import billing
import study_packs
from auth import acting_as

_src = open("test_flow_l4.py", encoding="utf-8").read()
exec(_src[_src.index("class FakeQuery:"):_src.index("S1, S2 =")])


class UpsertQuery(FakeQuery):
    def upsert(self, payload, on_conflict=""):
        self.op, self.payload, self._conflict = "upsert", payload, [k for k in on_conflict.split(",") if k]
        return self

    def execute(self):
        if self.op != "upsert":
            return super().execute()
        rows = self.db.setdefault(self.table, [])
        for row in rows:
            if all(str(row.get(k)) == str(self.payload.get(k)) for k in self._conflict):
                row.update(self.payload)
                return type("R", (), {"data": [dict(row)]})
        row = {"id": str(uuid.uuid4()), **self.payload}
        rows.append(row)
        return type("R", (), {"data": [dict(row)]})


class FakeDB(FakeSupabase):
    fail_table = None
    flaky = 0  # số lần đầu báo "Server disconnected" (kết nối cũ bị ngắt)

    def table(self, name):
        if name == FakeDB.fail_table:
            raise RuntimeError("mất kết nối")
        if FakeDB.flaky > 0:
            FakeDB.flaky -= 1
            raise RuntimeError("Server disconnected")
        return UpsertQuery(self.db, name)


# ---------- 1. Dữ liệu gói ----------
pack = study_packs.load_pack("lich-su-dang")
assert pack and pack["variant"] == "2w" and pack["weeks"] == 2
assert len(pack["sessions"]) == 4
for item in pack["sessions"]:
    assert len(item["questions"]) == 15, item["title"]
    for q in item["questions"]:
        assert q["answer"] in "ABCD" and len(q["options"]) == 4 and len(set(q["options"])) == 4
    for section in item["sections"]:
        pool = section["practice_pool"]
        assert len(pool) == 3, section["heading"]
        for p in pool:
            assert p["evidence"] in section["content"], p["evidence"]
            assert 0 <= p["correct_index"] < 4
assert study_packs.load_pack("../main") is None and study_packs.load_pack("khong-co") is None

# Câu ôn nhanh đã có sẵn: trang Tài liệu không gọi AI
import practice_questions
sections, changed = practice_questions.ensure_practice_questions({"content_sections": pack["sessions"][0]["sections"]})
assert changed is False and len(practice_questions.collect_practice_questions(sections)) == 15

# ---------- 2. Kích hoạt ----------
db = {}
fake = FakeDB(db)
main.supabase = billing.supabase = study_packs.supabase = fake

billing.simulate_allowed = lambda: False
with acting_as("u"):
    try:
        study_packs.activate_pack("lich-su-dang")
        raise AssertionError("chưa có thanh toán thật thì phải chặn")
    except HTTPException as error:
        assert error.status_code == 402
assert not db.get("exam_plans")

billing.simulate_allowed = lambda: True
study_packs.time.sleep = lambda _s: None
FakeDB.flaky = 2  # Supabase ngắt kết nối 2 lần: tự thử lại, không tạo trùng
with acting_as("u"):
    out = study_packs.activate_pack("lich-su-dang")
assert FakeDB.flaky == 0
assert out["created"] is True
plan_id = out["data"]["exam_plan_id"]
assert [p["source"] for p in db["exam_plans"]] == ["study_pack"]
assert len(db["topics"]) == 4 and len(db["study_sessions"]) == 4 and len(db["quizzes"]) == 4
assert len(db["quiz_questions"]) == 60 and len(db["material_chunks"]) == 4
assert db["study_materials"][0]["processing_status"] == "processed"
assert db["study_materials"][0]["storage_path"].startswith("study-packs/lich-su-dang/")
assert db["plan_credits"][0]["exam_plan_id"] == plan_id  # không trừ lượt tạo môn
assert out["data"]["first_session_id"] == db["study_sessions"][0]["id"]

# Lịch: 2 tuần × 2 buổi (ngày 0, 3, 7, 10), 19:00 giờ VN
starts = [datetime.fromisoformat(s["scheduled_start"]) for s in db["study_sessions"]]
gaps = [(b - a).days for a, b in zip(starts, starts[1:])]
assert gaps == [3, 4, 3], gaps
assert all(s.astimezone(study_packs.VN).hour == 19 for s in starts)

# Bài kiểm tra: đáp án đúng khớp phương án, nguồn trỏ về đoạn tài liệu có thật
chunk_ids = {c["id"] for c in db["material_chunks"]}
for q in db["quiz_questions"]:
    assert q["source_chunk_id"] in chunk_ids
    assert q["correct_answer"] in {o["key"] for o in q["options"]}
for s in db["study_sessions"]:
    assert set(s["source_chunk_ids"]) <= chunk_ids
with acting_as("u"):
    assert main._is_pack_plan(plan_id) is True
    assert main._original_quiz_for_session(db["study_sessions"][0]["id"])["id"] == db["quizzes"][0]["id"]

# Kích hoạt lần nữa: không tạo trùng
with acting_as("u"):
    again = study_packs.activate_pack("lich-su-dang")
assert again["created"] is False and len(db["exam_plans"]) == 1

# Danh sách gói của tôi + không khoá trang chủ
with acting_as("u"):
    mine = study_packs.my_packs()["data"]
assert [m["pack_id"] for m in mine] == ["lich-su-dang"] and mine[0]["expired"] is False
assert mine[0]["sessions"] == 4 and mine[0]["done"] == 0
assert study_packs.owns_any_pack("u") is True and study_packs.owns_any_pack("khac") is False

# ---------- 3. Hết hạn: không bắt đầu buổi mới ----------
db[study_packs.PURCHASES][0]["expires_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
with acting_as("u"):
    assert study_packs.pack_expired_for_plan(plan_id) is True
    try:
        main.start_study_session(uuid.UUID(db["study_sessions"][0]["id"]))
        raise AssertionError("gói hết hạn thì không mở buổi mới")
    except HTTPException as error:
        assert error.status_code == 403 and "hết hạn" in error.detail
assert study_packs.owns_any_pack("u") is False

# Tài khoản khác kích hoạt cùng gói: đường dẫn tài liệu không trùng
with acting_as("w"):
    study_packs.activate_pack("lich-su-dang")
paths = [m["storage_path"] for m in db["study_materials"]]
assert len(paths) == 2 and len(set(paths)) == 2

# ---------- 4. Lỗi giữa chừng: dọn sạch ----------
db2 = {}
study_packs.supabase = FakeDB(db2)
FakeDB.fail_table = "quizzes"
with acting_as("v"):
    try:
        study_packs.activate_pack("lich-su-dang")
        raise AssertionError("phải báo lỗi")
    except HTTPException as error:
        assert error.status_code == 500
FakeDB.fail_table = None
for table in ("subjects", "exam_plans", "topics", "study_sessions", "material_chunks", "study_materials", "plan_credits"):
    assert not db2.get(table), (table, db2.get(table))
assert not db2.get(study_packs.PURCHASES)
print("OK: study packs")
