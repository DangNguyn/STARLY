# Chạy: .venv-macos/bin/python test_schedule_multifile.py
# Môn nhiều file: lịch học theo thứ tự file (thứ tự tải lên) rồi thứ tự đoạn — không trộn 2 file dù
# đoạn của mỗi file đều đánh số từ 0; chọn trọng tâm theo [đầu, cuối, thứ tự file] chỉ đánh dấu đúng file.
import copy, uuid
from datetime import datetime, timedelta, timezone

import main
from auth import acting_as

_src = open("test_flow_l4.py", encoding="utf-8").read()
exec(_src[_src.index("class FakeQuery:"):_src.index("S1, S2 =")])

TODAY = datetime.now(main.VIETNAM_TZ).date()


def build(focus_ranges=None):
    chunks, topics = [], []
    # File B tải sau nhưng bài của nó được tạo trước (thứ tự trong bảng topics không được quyết định lịch)
    for file_id, rank_time, prefix in [("mB", "2026-11-01T00:00:02", "B"), ("mA", "2026-11-01T00:00:01", "A")]:
        for t in range(2):
            ids = [f"{prefix}{t}-{c}" for c in range(2)]
            chunks += [{"id": cid, "user_id": "u1", "material_id": file_id, "chunk_index": t * 2 + c, "content": "x", "page_number": t + 1}
                       for c, cid in enumerate(ids)]
            topics.append({"id": f"t{prefix}{t}", "exam_plan_id": "p1", "user_id": "u1", "is_active": True, "source_type": "ai",
                           "created_at": f"2026-11-01T00:01:0{len(topics)}", "name": f"{prefix} bài {t + 1}",
                           "hierarchy": f"Chương {prefix} > Mục", "estimated_minutes": 30, "source_chunk_ids": ids})
    db = {
        "exam_plans": [{"id": "p1", "user_id": "u1", "exam_date": str(TODAY + timedelta(days=10)),
                        "daily_available_minutes": 30, "study_days_per_week": 7}],
        "study_materials": [{"id": "mA", "user_id": "u1", "exam_plan_id": "p1", "created_at": "2026-11-01T00:00:01"},
                            {"id": "mB", "user_id": "u1", "exam_plan_id": "p1", "created_at": "2026-11-01T00:00:02"}],
        "topics": topics, "material_chunks": chunks, "study_sessions": [],
    }
    main.supabase = FakeSupabase(db)
    request = main.ScheduleCreateRequest(plan_mode="focus", focus_ranges=focus_ranges or [], focus_chapters=[]) if focus_ranges else None
    with acting_as("u1"):
        main.generate_exam_schedule("p1", request) if request else main.generate_exam_schedule("p1")
    order = [s["topic_id"] for s in sorted(db["study_sessions"], key=lambda s: (s["scheduled_start"], s.get("created_at") or ""))]
    return list(dict.fromkeys(order))


order = build()
assert order[:2] == ["tA0", "tA1"] and order[2:] == ["tB0", "tB1"], order

# Trọng tâm: bài 1 của file thứ 2 (B, thứ tự 1) — chỉ B học trước, không đánh nhầm A (cùng số đoạn 0-1)
order = build(focus_ranges=[[0, 1, 1]])
assert order[0] == "tB0" and order[1:] == ["tA0", "tA1", "tB1"], order  # phần còn lại vẫn theo thứ tự file

# Trần trang cả môn: file A đã có 250 trang có chữ → thêm file 60 trang bị chặn, 50 trang thì được
from fastapi import HTTPException
db = {"study_materials": [{"id": "mA", "user_id": "u1", "exam_plan_id": "p1"}, {"id": "mNew", "user_id": "u1", "exam_plan_id": "p1"}],
      "material_chunks": [{"id": f"c{i}", "user_id": "u1", "material_id": "mA", "page_number": i // 2} for i in range(500)]}
main.supabase = FakeSupabase(db)
with acting_as("u1"):
    main._check_plan_page_cap({"id": "mNew", "exam_plan_id": "p1", "file_name": "x.pdf"}, 50)
    try:
        main._check_plan_page_cap({"id": "mNew", "exam_plan_id": "p1", "file_name": "x.pdf"}, 60)
        raise AssertionError("phải chặn khi vượt 300 trang")
    except HTTPException as error:
        assert error.status_code == 400 and "250 trang" in error.detail

# File Word trong môn (đoạn không có số trang) đếm theo ký tự: 250 trang Word + PDF 60 trang bị chặn
db = {"study_materials": [{"id": "mW", "user_id": "u1", "exam_plan_id": "p1"}, {"id": "mNew", "user_id": "u1", "exam_plan_id": "p1"}],
      "material_chunks": [{"id": f"w{i}", "user_id": "u1", "material_id": "mW", "page_number": None, "content": "x" * 1250} for i in range(500)]}
main.supabase = FakeSupabase(db)
with acting_as("u1"):
    main._check_plan_page_cap({"id": "mNew", "exam_plan_id": "p1", "file_name": "x.pdf"}, 50)
    try:
        main._check_plan_page_cap({"id": "mNew", "exam_plan_id": "p1", "file_name": "x.pdf"}, 60)
        raise AssertionError("phải chặn khi file Word + PDF vượt 300 trang")
    except HTTPException as error:
        assert "250 trang" in error.detail, error.detail

# Chương trùng tên giữa 2 file: file mới thêm tên file vào sau, file cũ giữ nguyên
db = {"topics": [{"id": "x", "user_id": "u1", "exam_plan_id": "p1", "is_active": True, "source_material_id": "mA", "hierarchy": "Chapter 1 > Intro"}]}
main.supabase = FakeSupabase(db)
new = [{"hierarchy": "Chapter 1 > Basics"}, {"hierarchy": "Chapter 2 > More"}]
with acting_as("u1"):
    main._separate_same_name_chapters(new, {"id": "mB", "exam_plan_id": "p1", "file_name": "Slide tuan 2.pptx"})
assert new[0]["hierarchy"] == "Chapter 1 (Slide tuan 2) > Basics" and new[1]["hierarchy"] == "Chapter 2 > More", new

# File trùng nội dung (khác tên) trong cùng môn bị chặn; khác nội dung thì được
db = {"study_materials": [{"id": "mA", "user_id": "u1", "exam_plan_id": "p1", "file_name": "Chuong 1.pdf"}],
      "material_chunks": [{"id": "a", "user_id": "u1", "material_id": "mA", "chunk_index": 1, "content": "hai"},
                          {"id": "b", "user_id": "u1", "material_id": "mA", "chunk_index": 0, "content": "một"}]}
main.supabase = FakeSupabase(db)
with acting_as("u1"):
    main._check_duplicate_material({"id": "mB", "exam_plan_id": "p1", "file_name": "khac.pdf"}, ["một", "ba"])
    try:
        main._check_duplicate_material({"id": "mB", "exam_plan_id": "p1", "file_name": "ban sao.pdf"}, ["một", "hai"])
        raise AssertionError("phải chặn file trùng nội dung")
    except HTTPException as error:
        assert error.status_code == 400 and "Chuong 1.pdf" in error.detail
print("OK: schedule multi-file")
