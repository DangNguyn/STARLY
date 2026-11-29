# Chạy: .venv-macos/bin/python test_plan_limits.py
# Trần mỗi môn: 50 buổi, 4 buổi/ngày, buổi tối đa 60' (~11.250 ký tự), chừa 20% giờ ôn; máy chủ chặn tài liệu không vừa.
import copy
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

import document_analyzer as da
import main
import plan_limits
from auth import acting_as

_src = open("test_flow_l4.py", encoding="utf-8").read()
exec(_src[_src.index("class FakeQuery:"):_src.index("S1, S2 =")])  # FakeQuery, FakeSupabase dùng chung

assert plan_limits.session_cap(3) == 12 and plan_limits.session_cap(30) == 50
assert plan_limits.fits(25_000, 6, 4) and not plan_limits.fits(150_000, 4, 2)  # 4 ngày × 2 giờ: 6,4 giờ bài mới
assert plan_limits.fits(150_000, 4, 6) is False and plan_limits.fits(144_000, 4, 6)  # tối đa tính 4 giờ/ngày


def lesson(chapter, index, start, count=1):
    return {"chapter": chapter, "section": "", "name": f"Bài {index}", "description": "",
            "difficulty_level": 2, "source_chunk_indices": list(range(start, start + count))}


# Giáo trình chữ dày: 150 bài × 3.000 ký tự, 3 chương → tối đa 50 buổi, buổi ≤ 60', đủ mọi đoạn đúng thứ tự
chunks = {i: {"chunk_index": i, "content": "x" * 3000} for i in range(150)}
planned = [lesson(f"Chương {i // 50 + 1}", i, i) for i in range(150)]
sessions = da.group_small_lessons(planned, chunks, max_sessions=50)
assert len(sessions) <= 50, len(sessions)
assert [i for s in sessions for i in s["source_chunk_indices"]] == list(range(150))
assert max(sum(3000 for _ in s["source_chunk_indices"]) for s in sessions) <= da.SESSION_MAX_CHARS
assert len(da.group_small_lessons(planned, chunks)) > 50  # không có trần thì vượt 50

# Rất nhiều chương nhỏ hơn trần (60 chương, trần 12): gộp qua chương, vẫn đúng 12 nhóm liên tiếp
chunks = {i: {"chunk_index": i, "content": "x" * 500} for i in range(60)}
sessions = da.group_small_lessons([lesson(f"C{i}", i, i) for i in range(60)], chunks, max_sessions=12)
assert len(sessions) <= 12 and [i for s in sessions for i in s["source_chunk_indices"]] == list(range(60))

# Môn nhỏ (dưới trần) giữ nguyên cách chia
chunks = {i: {"chunk_index": i, "content": "x" * 300} for i in range(12)}
planned = [lesson("C1", i, i) for i in range(12)]
assert da.group_small_lessons(planned, chunks, max_sessions=50) == da.group_small_lessons(planned, chunks)


# Máy chủ: chia trần theo lượng chữ từng file, chặn môn không vừa trước khi gọi AI
def db(chars_a, chars_b, minutes=240):
    return {
        "exam_plans": [{"id": "p1", "user_id": "u1", "daily_available_minutes": minutes}],
        "study_materials": [{"id": m, "user_id": "u1", "exam_plan_id": "p1"} for m in ("mA", "mB")],
        "material_chunks": [{"id": "a", "user_id": "u1", "material_id": "mA", "content": "x" * chars_a},
                            {"id": "b", "user_id": "u1", "material_id": "mB", "content": "x" * chars_b}],
    }


main.supabase = FakeSupabase(db(60_000, 20_000))
with acting_as("u1"):
    assert main._material_session_cap("p1", [{"content": "x" * 60_000}], 4) == 12  # 16 buổi × 3/4
    assert main._material_session_cap("p1", [{"content": "x" * 20_000}], 4) == 4
main.supabase = FakeSupabase(db(100_000, 50_000, minutes=120))
with acting_as("u1"):
    try:
        main._material_session_cap("p1", [{"content": "x" * 100_000}], 4)
        raise AssertionError("phải chặn môn không vừa lịch")
    except HTTPException as error:
        assert error.status_code == 400 and "chưa vừa lịch" in error.detail
print("OK: plan limits")
