"""
Khảo sát trải nghiệm + NPS (bảng nps_feedback, SQL trong supabase_feedback.sql).

- Đủ điều kiện: tài khoản đã có ít nhất 1 buổi học `completed` (buổi chỉ completed khi nộp quiz gốc)
  và trang chủ không bị khoá chờ nhập mã kích hoạt.
- Tự hiện ở trang chủ khi đủ điều kiện, chưa gửi, chưa tới hẹn hỏi lại, và chưa tắt quá MAX_DISMISS lần.
- "Để sau" / ✕: hẹn lại sau RETRY_DAYS ngày. Người dùng vẫn mở lại được từ menu tài khoản bất cứ lúc nào.
- Mỗi tài khoản gửi một lần.

Điểm NPS: xem view admin_nps trong Supabase (chỉ chủ dự án, không mở cho trình duyệt).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import billing
from auth import current_user_id
from supabase_client import supabase

router = APIRouter(prefix="/api/feedback")
log = logging.getLogger("studypilot.feedback")

TABLE = "nps_feedback"
RETRY_DAYS = 3
MAX_DISMISS = 3  # lần đầu + hỏi lại tối đa 2 lần


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_time(value) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def _row(user_id: str) -> dict | None:
    rows = supabase.table(TABLE).select("*").eq("user_id", user_id).limit(1).execute().data
    return rows[0] if rows else None


def _finished_first_session(user_id: str) -> bool:
    rows = (
        supabase.table("study_sessions").select("id").eq("user_id", user_id).eq("status", "completed").limit(1).execute().data
    )
    return bool(rows)


def _locked(user_id: str) -> bool:
    try:
        return billing.locked_from(billing.account(user_id))
    except Exception as error:  # chưa chạy SQL gói: coi như không khoá
        log.warning("Không đọc được gói khi kiểm tra khảo sát: %s", error)
        return False


def status_for(user_id: str) -> dict:
    row = _row(user_id) or {}
    submitted = bool(row.get("submitted_at"))
    eligible = not submitted and _finished_first_session(user_id) and not _locked(user_id)
    dismissed = int(row.get("dismiss_count") or 0)
    next_ask = _parse_time(row.get("next_ask_at"))
    due = eligible and dismissed < MAX_DISMISS and (next_ask is None or next_ask <= _now())
    return {"eligible": eligible, "submitted": submitted, "due": due}


@router.get("/nps")
def nps_status():
    try:
        return {"data": status_for(current_user_id())}
    except Exception as error:
        # Chưa chạy supabase_feedback.sql: không hiện khảo sát, không làm hỏng trang chủ
        log.warning("Không đọc được nps_feedback: %s", error)
        return {"data": {"eligible": False, "submitted": False, "due": False}}


@router.post("/nps/dismiss")
def nps_dismiss():
    user_id = current_user_id()
    row = _row(user_id)
    if row and row.get("submitted_at"):
        return {"data": status_for(user_id)}
    payload = {
        "user_id": user_id,
        "dismiss_count": int((row or {}).get("dismiss_count") or 0) + 1,
        "next_ask_at": (_now() + timedelta(days=RETRY_DAYS)).isoformat(),
        "updated_at": _now().isoformat(),
    }
    supabase.table(TABLE).upsert(payload, on_conflict="user_id").execute()
    return {"data": status_for(user_id)}


class NpsAnswer(BaseModel):
    csat: int = Field(ge=1, le=5)
    score: int = Field(ge=0, le=10)
    tags: list[str] = Field(default_factory=list, max_length=8)
    comment: str = Field(default="", max_length=1000)


def category(score: int) -> str:
    return "promoter" if score >= 9 else "passive" if score >= 7 else "detractor"


@router.post("/nps")
def nps_submit(answer: NpsAnswer):
    user_id = current_user_id()
    row = _row(user_id)
    if row and row.get("submitted_at"):
        return {"data": status_for(user_id)}  # gửi trùng (bấm 2 lần): giữ câu trả lời đầu
    if not _finished_first_session(user_id):
        raise HTTPException(status_code=400, detail="Học xong buổi đầu tiên rồi hãy đánh giá nhé.")
    tags = [tag.strip()[:60] for tag in answer.tags if tag and tag.strip()]
    payload = {
        "user_id": user_id,
        "csat": answer.csat,
        "score": answer.score,
        "category": category(answer.score),
        "tags": tags,
        "comment": answer.comment.strip() or None,
        "dismiss_count": int((row or {}).get("dismiss_count") or 0),
        "submitted_at": _now().isoformat(),
        "updated_at": _now().isoformat(),
    }
    supabase.table(TABLE).upsert(payload, on_conflict="user_id").execute()
    return {"data": status_for(user_id)}
