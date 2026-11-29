# Chạy: .venv-macos/bin/python test_session_grouping.py
# Buổi học vừa sức (29/11/2026): gom bài nhỏ cùng chương thành buổi (tối đa 4 phần), thời lượng theo độ dài,
# lịch không cắt bài sang nhiều buổi và chia đều các ngày. Số liệu mô phỏng môn Lịch sử Đảng (3 file slide).
import copy
import uuid
from datetime import datetime, timedelta, timezone

import document_analyzer as da
import main
from auth import acting_as

_src = open("test_flow_l4.py", encoding="utf-8").read()
exec(_src[_src.index("class FakeQuery:"):_src.index("S1, S2 =")])  # FakeQuery, FakeSupabase dùng chung


def lesson(chapter, index, start, count):
    return {"chapter": chapter, "section": "", "name": f"Bài {index}", "description": "",
            "difficulty_level": 2, "source_chunk_indices": list(range(start, start + count))}


# 1. Gom bài: 12 bài slide (mỗi bài 1 đoạn ~300 ký tự) cùng chương → 3 buổi × 4 phần; không gộp 2 chương
chunks = {i: {"chunk_index": i, "content": "x" * 300} for i in range(20)}
planned = [lesson("Chương 1", i, i, 1) for i in range(12)] + [lesson("Chương 2", 12 + i, 12 + i, 1) for i in range(3)]
groups = da.group_small_lessons(planned, chunks)
assert [g["chapter"] for g in groups] == ["Chương 1"] * 3 + ["Chương 2"], [g["chapter"] for g in groups]
assert [len(g["lesson_parts"]) for g in groups[:3]] == [4, 4, 4] and len(groups[3]["lesson_parts"]) == 3
assert groups[0]["source_chunk_indices"] == [0, 1, 2, 3] and groups[0]["name"] == "Bài 0 · Bài 1 · Bài 2 · Bài 3"

# Bài đủ dài (≥ 2.500 ký tự) đứng riêng; đuôi chương quá ngắn nhập vào buổi trước
chunks = {i: {"chunk_index": i, "content": "x" * 1300} for i in range(10)}
chunks[4] = {"chunk_index": 4, "content": "x" * 200}
planned = [lesson("C1", 0, 0, 2), lesson("C1", 1, 2, 2), lesson("C1", 2, 4, 1)]
groups = da.group_small_lessons(planned, chunks)
assert len(groups) == 2 and groups[1]["source_chunk_indices"] == [2, 3, 4], groups

# 2. Thời lượng theo độ dài: 1 slide ít chữ vẫn 15', 2.500 ký tự ~25', trần 60'
assert da._estimate_minutes([{"content": "x" * 100}]) == 15
assert da._estimate_minutes([{"content": "x" * 2500}]) == 25
assert da._estimate_minutes([{"content": "x" * 50000}]) == 60

# 3. Lịch: 11 buổi (số phút như môn Lịch sử Đảng sau khi gom), 6 ngày × 240' → mỗi bài đúng 1 buổi,
#    mỗi ngày 1-2 buổi, không dồn ngày cuối, không cảnh báo thiếu giờ
TODAY = datetime.now(main.VIETNAM_TZ).date()
minutes = [23, 18, 18, 29, 28, 25, 21, 31, 25, 25, 21]
chapter_of = [1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3]
material_chunks, topics = [], []
for t, value in enumerate(minutes):
    ids = [f"c{t}-{c}" for c in range(4)]
    material_chunks += [{"id": cid, "user_id": "u1", "material_id": "m1", "chunk_index": t * 10 + c, "content": "x", "page_number": t}
                        for c, cid in enumerate(ids)]
    topics.append({"id": f"t{t}", "exam_plan_id": "p1", "user_id": "u1", "is_active": True, "source_type": "ai",
                   "created_at": f"2026-11-01T00:00:{t:02d}", "name": f"Buổi {t + 1}", "hierarchy": f"Chương {chapter_of[t]} > Mục",
                   "estimated_minutes": value, "source_chunk_ids": ids})
db = {"exam_plans": [{"id": "p1", "user_id": "u1", "exam_date": str(TODAY + timedelta(days=7)),
                      "daily_available_minutes": 240, "study_days_per_week": 7}],
      "topics": topics, "material_chunks": material_chunks, "study_sessions": []}
main.supabase = FakeSupabase(db)
with acting_as("u1"):
    result = main.generate_exam_schedule("p1")
sessions = db["study_sessions"]
assert result["capacity_warning"] is None
assert len(sessions) == 11 and sorted(s["topic_id"] for s in sessions) == sorted(t["id"] for t in topics)  # không cắt bài
assert all(len(s["source_chunk_ids"]) == 4 for s in sessions)
per_day = {}
for session in sessions:
    per_day.setdefault(session["scheduled_start"][:10], []).append(session["duration_minutes"])
counts = [len(v) for _, v in sorted(per_day.items())]
assert max(counts) <= 2 and max(counts) - min(counts) <= 1, per_day
# Chương lệch nhau (3, 3, 1, 4 buổi như môn Lịch sử Đảng thật): chương cuối không bị dồn vào ngày cuối
chapter_of = [1, 1, 1, 2, 2, 2, 3, 4, 4, 4, 4]
for topic, chapter in zip(topics, chapter_of):
    topic["hierarchy"] = f"Chương {chapter} > Mục"
db["study_sessions"] = []
db["exam_plans"][0]["exam_date"] = str(TODAY + timedelta(days=6))  # 6 ngày học như kế hoạch thật
with acting_as("u1"):
    main.generate_exam_schedule("p1")
per_day = {}
for session in db["study_sessions"]:
    per_day.setdefault(session["scheduled_start"][:10], []).append(session["topic_id"])
counts = [len(v) for _, v in sorted(per_day.items())]
assert len(counts) == 6 and max(counts) <= 2, per_day
# Trong một ngày, buổi theo đúng thứ tự bài (giờ bắt đầu tăng dần), cùng ngày theo giờ Việt Nam
ordered = sorted(db["study_sessions"], key=lambda s: s["scheduled_start"])
assert [s["topic_id"] for s in ordered] == [f"t{i}" for i in range(11)], [s["topic_id"] for s in ordered]
assert len({s["scheduled_start"] for s in db["study_sessions"]}) == 11  # trước khi sửa: 2-1-2-1-1-4
print("OK: session grouping")
