# Chạy: .venv-macos/bin/python test_schedule_capacity.py
# Chia lịch khi thiếu thời gian (P5): không dồn vào ngày cuối, chia đều, có cảnh báo. Supabase giả.
import copy
import uuid
from datetime import datetime, timedelta, timezone

import main
from auth import acting_as

_src = open("test_flow_l4.py", encoding="utf-8").read()
exec(_src[_src.index("class FakeQuery:"):_src.index("S1, S2 =")])  # FakeQuery, FakeSupabase dùng chung với test_flow_l4

TODAY = datetime.now(main.VIETNAM_TZ).date()


def schedule(days_to_exam, daily_minutes, n_topics=8, minutes_per_topic=60, parts=3):
    chunks, topics = [], []
    for t in range(n_topics):
        ids = [f"c{t}-{c}" for c in range(parts)]
        chunks += [{"id": cid, "user_id": "u1", "material_id": "m1", "chunk_index": t * 10 + c, "content": "x", "page_number": t + 1}
                   for c, cid in enumerate(ids)]
        topics.append({"id": f"t{t}", "exam_plan_id": "p1", "user_id": "u1", "is_active": True, "source_type": "ai",
                       "created_at": f"2026-11-01T00:00:{t:02d}", "name": f"Bài {t + 1}", "hierarchy": "Chương 1 > Mục",
                       "estimated_minutes": minutes_per_topic, "source_chunk_ids": ids})
    db = {"exam_plans": [{"id": "p1", "user_id": "u1", "exam_date": str(TODAY + timedelta(days=days_to_exam)),
                          "daily_available_minutes": daily_minutes, "study_days_per_week": 7}],
          "topics": topics, "material_chunks": chunks, "study_sessions": []}
    main.supabase = FakeSupabase(db)
    with acting_as("u1"):
        result = main.generate_exam_schedule("p1")
    per_day = {}
    for session in db["study_sessions"]:
        per_day[session["scheduled_start"][:10]] = per_day.get(session["scheduled_start"][:10], 0) + session["duration_minutes"]
    return result, sorted(per_day.items())


# Đủ thời gian: không cảnh báo, không ngày nào vượt giờ đã chọn, chênh lệch giữa các ngày nhỏ
result, days = schedule(10, 120)
assert result["capacity_warning"] is None
assert max(m for _, m in days) <= 120
assert max(m for _, m in days) - min(m for _, m in days) <= 20, days

# Thiếu (3 ngày × 60' cho 480'): chia đều, không dồn ngày cuối, có cảnh báo
result, days = schedule(3, 60)
loads = [m for _, m in days]
assert len(loads) == 3 and max(loads) - min(loads) <= 20, loads
warning = result["capacity_warning"]
assert warning and warning["need_minutes"] == 480 and warning["capacity_minutes"] == 180
assert warning["extra_minutes_per_day"] == 100 and warning["busiest_day_minutes"] == max(loads)

# Rất thiếu (1 ngày): vẫn lưu đủ nội dung, cảnh báo đúng số phút
result, days = schedule(1, 60)
assert result["total_chunks"] == 24 and result["capacity_warning"]["extra_minutes_per_day"] == 420

print("OK: schedule capacity")
