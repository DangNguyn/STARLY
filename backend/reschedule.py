"""
Đổi lịch học và ngày thi của một môn (07/12/2026).

POST /api/exam-plans/{plan_id}/reschedule
  { "exam_date": "2026-12-20",                       (tuỳ chọn) ngày thi mới
    "sessions": [{"id": "...", "date": "2026-12-09", "time": "19:00"}] }   (tuỳ chọn) buổi cần dời; bỏ "time" thì giữ giờ cũ

Quy tắc (giống lúc tạo môn):
  - Ngày thi mới phải sau hôm nay (giờ VN).
  - Chỉ dời buổi chưa học xong; ngày mới từ hôm nay đến TRƯỚC ngày thi.
  - Sau khi đổi, mọi buổi chưa học phải nằm trước ngày thi (đổi ngày thi sớm hơn thì phải gửi kèm buổi cần dời).
  - Mỗi ngày tối đa 4 buổi của môn này.
Cùng lúc cập nhật: giờ hẹn của nhắc học riêng (study_reminders) chưa gửi dời theo buổi. Những thứ khác (trang chủ,
lịch tháng, "Còn … ngày", thư nhắc học hằng ngày, lịch ôn phần yếu) đọc thẳng ngày trong cơ sở dữ liệu nên tự đúng.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from auth import current_user_id
from supabase_client import supabase

router = APIRouter()
VN = timezone(timedelta(hours=7))
MAX_PER_DAY = 4
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class SessionMove(BaseModel):
    id: str = Field(max_length=64)
    date: date
    time: str | None = Field(default=None, max_length=5)


class RescheduleRequest(BaseModel):
    exam_date: date | None = None
    sessions: list[SessionMove] = Field(default_factory=list, max_length=200)


def _parse(value) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _today() -> date:
    return datetime.now(VN).date()


@router.post("/api/exam-plans/{plan_id}/reschedule")
def reschedule_plan(plan_id: str, body: RescheduleRequest):
    user_id = current_user_id()
    plans = (
        supabase.table("exam_plans").select("id, exam_date").eq("id", plan_id).eq("user_id", user_id)
        .limit(1).execute().data or []
    )
    if not plans:
        raise HTTPException(status_code=404, detail="Không tìm thấy môn học.")
    if body.exam_date is None and not body.sessions:
        raise HTTPException(status_code=400, detail="Bạn chưa đổi gì.")

    today = _today()
    exam = body.exam_date or date.fromisoformat(str(plans[0]["exam_date"])[:10])
    if body.exam_date is not None and body.exam_date <= today:
        raise HTTPException(status_code=400, detail="Ngày thi mới phải sau hôm nay.")

    topic_ids = [
        str(row["id"]) for row in (
            supabase.table("topics").select("id").eq("exam_plan_id", plan_id).eq("user_id", user_id).execute().data or []
        )
    ]
    sessions = (
        supabase.table("study_sessions").select("id, scheduled_start, status").in_("topic_id", topic_ids)
        .eq("user_id", user_id).execute().data or []
    ) if topic_ids else []
    by_id = {str(row["id"]): row for row in sessions}

    # Ngày giờ mới của từng buổi (giờ VN)
    new_start: dict[str, datetime] = {}
    for move in body.sessions:
        row = by_id.get(move.id)
        if not row:
            raise HTTPException(status_code=400, detail="Có buổi học không thuộc môn này.")
        if row.get("status") == "completed":
            raise HTTPException(status_code=400, detail="Buổi đã học xong thì không đổi ngày được.")
        if move.date < today:
            raise HTTPException(status_code=400, detail="Không chọn được ngày đã qua.")
        if move.date >= exam:
            raise HTTPException(status_code=400, detail="Ngày học phải trước ngày thi.")
        if move.time is not None and not TIME_RE.match(move.time):
            raise HTTPException(status_code=400, detail="Giờ học không hợp lệ.")
        old = _parse(row.get("scheduled_start"))
        hour, minute = (int(part) for part in move.time.split(":")) if move.time else (
            (old.astimezone(VN).hour, old.astimezone(VN).minute) if old else (19, 0)
        )
        new_start[move.id] = datetime(move.date.year, move.date.month, move.date.day, hour, minute, tzinfo=VN)

    # Kiểm tra toàn bộ lịch sau khi đổi
    per_day: dict[date, int] = {}
    late = 0
    for row in sessions:
        start = new_start.get(str(row["id"])) or _parse(row.get("scheduled_start"))
        if not start:
            continue
        day = start.astimezone(VN).date()
        per_day[day] = per_day.get(day, 0) + 1
        if row.get("status") != "completed" and day >= exam:
            late += 1
    if late:
        raise HTTPException(
            status_code=400,
            detail=f"Còn {late} buổi chưa học nằm vào hoặc sau ngày thi. Hãy chọn lại ngày học trước ngày thi.",
        )
    full = sorted(day for day, count in per_day.items() if count > MAX_PER_DAY)
    if full:
        raise HTTPException(
            status_code=400,
            detail=f"Ngày {full[0].strftime('%d/%m')} có hơn {MAX_PER_DAY} buổi. Mỗi ngày tối đa {MAX_PER_DAY} buổi.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    updated = []
    for session_id, start in new_start.items():
        old = _parse(by_id[session_id].get("scheduled_start"))
        if old and old == start:
            continue
        supabase.table("study_sessions").update({"scheduled_start": start.isoformat(), "updated_at": now_iso}).eq(
            "id", session_id
        ).eq("user_id", user_id).execute()
        updated.append({"id": session_id, "scheduled_start": start.isoformat()})
        if old:
            _shift_reminders(user_id, session_id, start - old)

    if body.exam_date is not None:
        supabase.table("exam_plans").update({"exam_date": body.exam_date.isoformat(), "updated_at": now_iso}).eq(
            "id", plan_id
        ).eq("user_id", user_id).execute()

    return {
        "message": "Đã cập nhật lịch học.",
        "data": {"exam_date": exam.isoformat(), "sessions": updated},
    }


def _shift_reminders(user_id: str, session_id: str, delta: timedelta) -> None:
    """Nhắc học riêng của buổi (chưa gửi) dời theo buổi. Không có bảng / lỗi thì bỏ qua."""
    try:
        rows = (
            supabase.table("study_reminders").select("id, remind_at, status").eq("study_session_id", session_id)
            .eq("user_id", user_id).execute().data or []
        )
    except Exception:
        return
    for row in rows:
        if row.get("status") not in (None, "pending", "scheduled"):
            continue
        at = _parse(row.get("remind_at"))
        if not at:
            continue
        try:
            supabase.table("study_reminders").update({"remind_at": (at + delta).isoformat()}).eq("id", row["id"]).execute()
        except Exception:
            pass
