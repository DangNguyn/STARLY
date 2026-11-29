# Chạy: .venv-macos/bin/python test_mindmap_chapters.py
# Mindmap Cả môn: chương theo thứ tự học (buổi sớm nhất), không theo thứ tự bài trong cơ sở dữ liệu. Supabase giả.
import copy, uuid, datetime
import main, mindmaps
from auth import acting_as
src = open("test_flow_l4.py", encoding="utf-8").read()
exec(src[src.index("class FakeQuery:"):src.index("S1, S2 =")])
topics = [  # API/DB trả bài tạo sau trước
    {"id": "t3", "exam_plan_id": "p", "user_id": "u", "hierarchy": "Chapter 3: C > x", "name": "c"},
    {"id": "t1", "exam_plan_id": "p", "user_id": "u", "hierarchy": "Chapter 1: A > x", "name": "a"},
    {"id": "t9", "exam_plan_id": "p", "user_id": "u", "hierarchy": "Phụ lục", "name": "z"},
    {"id": "t2", "exam_plan_id": "p", "user_id": "u", "hierarchy": "Chapter 2: B > x", "name": "b"},
    {"id": "t1b", "exam_plan_id": "p", "user_id": "u", "hierarchy": "Chapter 1: A > y", "name": "a2"},
]
sessions = [{"id": f"s{t}", "user_id": "u", "topic_id": t, "scheduled_start": d} for t, d in
            [("t3", "2026-12-05"), ("t1", "2026-12-01"), ("t2", "2026-12-03"), ("t1b", "2026-12-02")]]
mindmaps.supabase = FakeSupabase({"topics": topics, "study_sessions": sessions})
with acting_as("u"):
    got = mindmaps._chapter_list("p")

assert got == ["Chapter 1: A", "Chapter 2: B", "Chapter 3: C", "Phụ lục"], got
print("OK: mindmap chapters")
