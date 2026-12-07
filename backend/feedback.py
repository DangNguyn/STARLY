"""
Khảo sát khi HOÀN THÀNH MÔN + NPS + đóng góp tài liệu cho cộng đồng STARLY (02/12/2026).

Bảng (chạy supabase_subject_feedback.sql):
- subject_feedback: mỗi (tài khoản, môn) một dòng: số lần "Để sau", hẹn hỏi lại, câu trả lời.
- community_materials: phần Starly đã soạn của môn người dùng đồng ý đóng góp (chia chương, bài soạn
  từng buổi, flashcard, mindmap) để nhóm làm gói ôn sẵn mà không tốn token tạo lại. KHÔNG lưu tên, Gmail,
  điểm số, bài làm hay file gốc.

Luồng:
- Môn "hoàn thành" = mọi buổi học của môn đều completed. Trang chủ tự mở popup cho môn hoàn thành gần nhất
  chưa đánh giá: môn hoàn thành đầu tiên của tài khoản → "Hoàn thành môn học đầu tiên", các môn sau →
  "Hoàn thành môn học".
- "Để sau" / ✕: hẹn lại RETRY_DAYS ngày, tự hiện tối đa MAX_DISMISS lần mỗi môn.
- Menu tài khoản → "Góp ý cho Starly" mở được bất cứ lúc nào; chưa có môn nào xong thì là góp ý chung
  (exam_plan_id = "general", không có câu đóng góp tài liệu).
- Gói ôn soạn sẵn (exam_plans.source = "study_pack") không hỏi câu đóng góp (nội dung vốn của Starly).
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

TABLE = "subject_feedback"
CONTRIB = "community_materials"
GENERAL = "general"
RETRY_DAYS = 3
MAX_DISMISS = 3  # lần đầu + hỏi lại tối đa 2 lần
EMPTY = {"eligible": False, "submitted": False, "due": False, "subject": None}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_time(value) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _rows(user_id: str) -> dict[str, dict]:
    rows = supabase.table(TABLE).select("*").eq("user_id", user_id).execute().data or []
    return {str(row.get("exam_plan_id")): row for row in rows}


def _locked(user_id: str) -> bool:
    try:
        return billing.locked_from(billing.account(user_id))
    except Exception as error:  # chưa chạy SQL gói: coi như không khoá
        log.warning("Không đọc được gói khi kiểm tra khảo sát: %s", error)
        return False


def completed_subjects(user_id: str) -> list[dict]:
    """Các môn đã học xong mọi buổi, theo thứ tự hoàn thành (sớm trước): {exam_plan_id, name, source, done_at}."""
    plans = supabase.table("exam_plans").select("*").eq("user_id", user_id).execute().data or []
    if not plans:
        return []
    topics = supabase.table("topics").select("id, exam_plan_id").eq("user_id", user_id).execute().data or []
    plan_of = {str(topic["id"]): str(topic.get("exam_plan_id")) for topic in topics}
    sessions = supabase.table("study_sessions").select("*").eq("user_id", user_id).execute().data or []
    stats: dict[str, dict] = {}
    for session in sessions:
        plan_id = plan_of.get(str(session.get("topic_id")))
        if not plan_id:
            continue
        item = stats.setdefault(plan_id, {"total": 0, "done": 0, "last": ""})
        item["total"] += 1
        if session.get("status") == "completed":
            item["done"] += 1
            moment = str(session.get("completed_at") or session.get("updated_at") or session.get("scheduled_start") or "")
            item["last"] = max(item["last"], moment)
    names: dict[str, str] = {}
    subject_ids = [str(plan["subject_id"]) for plan in plans if plan.get("subject_id")]
    if subject_ids:
        try:
            names = {str(row["id"]): str(row.get("name") or "") for row in
                     supabase.table("subjects").select("id, name").in_("id", subject_ids).execute().data or []}
        except Exception:
            names = {}
    out = []
    for plan in plans:
        item = stats.get(str(plan["id"]))
        if not item or item["total"] == 0 or item["done"] < item["total"]:
            continue
        out.append({
            "exam_plan_id": str(plan["id"]),
            "name": names.get(str(plan.get("subject_id"))) or str(plan.get("title") or "Môn học"),
            "source": plan.get("source") or "",
            "done_at": item["last"] or str(plan.get("created_at") or ""),
        })
    return sorted(out, key=lambda item: item["done_at"])


def _subject_view(subject: dict, first: bool) -> dict:
    return {
        "exam_plan_id": subject["exam_plan_id"],
        "name": subject["name"],
        "first": first,
        "can_share": subject.get("source") != "study_pack",
    }


def status_for(user_id: str) -> dict:
    rows = _rows(user_id)
    done = completed_subjects(user_id)
    locked = _locked(user_id)
    submitted_any = any(row.get("submitted_at") for row in rows.values())
    # Môn hoàn thành gần nhất chưa đánh giá
    pending = [(index, subject) for index, subject in enumerate(done) if not (rows.get(subject["exam_plan_id"]) or {}).get("submitted_at")]
    # Mỗi tài khoản chỉ trả lời khảo sát một lần (07/12/2026): đã gửi rồi thì không hỏi lại,
    # kể cả góp ý chung hay môn khác. NPS trong báo cáo vì vậy đếm theo người, không trùng.
    if submitted_any:
        # Đã đánh giá rồi: môn học xong sau đó chỉ hỏi câu đóng góp tài liệu (không hỏi lại điểm số)
        ask = [(i, item) for i, item in pending if item.get("source") != "study_pack"]
        if ask and not locked:
            index, subject = ask[-1]
            row = rows.get(subject["exam_plan_id"]) or {}
            dismissed = int(row.get("dismiss_count") or 0)
            next_ask = _parse_time(row.get("next_ask_at"))
            due = dismissed < MAX_DISMISS and (next_ask is None or next_ask <= _now())
            view = {**_subject_view(subject, index == 0), "share_only": True}
            return {"eligible": True, "submitted": True, "due": due, "subject": view}
        return {"eligible": False, "submitted": True, "due": False, "subject": None}
    if pending and not locked:
        index, subject = pending[-1]
        row = rows.get(subject["exam_plan_id"]) or {}
        dismissed = int(row.get("dismiss_count") or 0)
        next_ask = _parse_time(row.get("next_ask_at"))
        due = dismissed < MAX_DISMISS and (next_ask is None or next_ask <= _now())
        return {"eligible": True, "submitted": submitted_any, "due": due, "subject": _subject_view(subject, index == 0)}
    # Chưa có môn nào cần đánh giá: menu vẫn mở được góp ý chung (một lần)
    general = rows.get(GENERAL) or {}
    eligible = not locked and not general.get("submitted_at") and not done
    return {"eligible": eligible, "submitted": submitted_any, "due": False, "subject": None}


@router.get("/nps")
def nps_status():
    try:
        return {"data": status_for(current_user_id())}
    except Exception as error:
        # Chưa chạy supabase_subject_feedback.sql: không hiện khảo sát, không làm hỏng trang chủ
        log.warning("Không đọc được %s: %s", TABLE, error)
        return {"data": dict(EMPTY)}


class DismissRequest(BaseModel):
    exam_plan_id: str | None = Field(default=None, max_length=64)


@router.post("/nps/dismiss")
def nps_dismiss(request: DismissRequest | None = None):
    user_id = current_user_id()
    plan_id = (request.exam_plan_id if request else None) or GENERAL
    row = _rows(user_id).get(plan_id)
    if row and row.get("submitted_at"):
        return {"data": status_for(user_id)}
    payload = {
        "user_id": user_id,
        "exam_plan_id": plan_id,
        "dismiss_count": int((row or {}).get("dismiss_count") or 0) + 1,
        "next_ask_at": (_now() + timedelta(days=RETRY_DAYS)).isoformat(),
        "updated_at": _now().isoformat(),
    }
    supabase.table(TABLE).upsert(payload, on_conflict="user_id,exam_plan_id").execute()
    return {"data": status_for(user_id)}


class NpsAnswer(BaseModel):
    csat: int = Field(ge=1, le=5)
    score: int = Field(ge=0, le=10)
    tags: list[str] = Field(default_factory=list, max_length=8)
    comment: str = Field(default="", max_length=1000)
    exam_plan_id: str | None = Field(default=None, max_length=64)
    # Câu 3: đóng góp tài liệu môn này cho cộng đồng STARLY (None = không hỏi)
    share: bool | None = None


def category(score: int) -> str:
    return "promoter" if score >= 9 else "passive" if score >= 7 else "detractor"


@router.post("/nps")
def nps_submit(answer: NpsAnswer):
    user_id = current_user_id()
    plan_id = answer.exam_plan_id or GENERAL
    subject = None
    first = False
    if plan_id != GENERAL:
        done = completed_subjects(user_id)
        index = next((i for i, item in enumerate(done) if item["exam_plan_id"] == plan_id), -1)
        if index < 0:
            raise HTTPException(status_code=400, detail="Học xong môn này rồi hãy đánh giá nhé.")
        subject, first = done[index], index == 0
    all_rows = _rows(user_id)
    row = all_rows.get(plan_id)
    if any(item.get("submitted_at") for item in all_rows.values()):
        return {"data": status_for(user_id)}  # đã trả lời (môn này, môn khác hoặc góp ý chung): giữ câu trả lời đầu
    share = bool(answer.share) if subject and subject.get("source") != "study_pack" and answer.share is not None else None
    if share is None and row and row.get("share") is not None:
        share = row.get("share")  # đã đồng ý / từ chối lúc tạo môn: khảo sát không hỏi lại thì giữ nguyên
    tags = [tag.strip()[:60] for tag in answer.tags if tag and tag.strip()]
    payload = {
        "user_id": user_id,
        "exam_plan_id": plan_id,
        "subject": subject["name"] if subject else None,
        "first_subject": first,
        "csat": answer.csat,
        "score": answer.score,
        "category": category(answer.score),
        "tags": tags,
        "comment": answer.comment.strip() or None,
        "share": share,
        "dismiss_count": int((row or {}).get("dismiss_count") or 0),
        "submitted_at": _now().isoformat(),
        "updated_at": _now().isoformat(),
    }
    supabase.table(TABLE).upsert(payload, on_conflict="user_id,exam_plan_id").execute()
    contributed = False
    if share:
        try:
            save_contribution(user_id, plan_id)
            contributed = True
        except Exception as error:  # lưu tài liệu lỗi không làm mất câu trả lời
            log.warning("Không lưu được tài liệu đóng góp môn %s: %s", plan_id, error)
    return {"data": {**status_for(user_id), "contributed": contributed}}


# ============================================================
# Đóng góp tài liệu
# ============================================================

def _chapter_of(topic: dict) -> str:
    return str(topic.get("hierarchy") or "").split(">")[0].strip()


def collect_materials(user_id: str, exam_plan_id: str) -> dict:
    """Phần Starly đã soạn cho môn: chia chương → bài, bài soạn từng bài, flashcard, mindmap. Không có dữ liệu cá nhân."""
    plans = supabase.table("exam_plans").select("*").eq("id", exam_plan_id).eq("user_id", user_id).limit(1).execute().data or []
    if not plans:
        raise RuntimeError("Không tìm thấy môn học.")
    plan = plans[0]
    topics = (
        supabase.table("topics").select("*").eq("exam_plan_id", exam_plan_id).eq("user_id", user_id).execute().data or []
    )
    topic_ids = [str(topic["id"]) for topic in topics]
    sessions = (
        supabase.table("study_sessions").select("*").in_("topic_id", topic_ids).eq("user_id", user_id).execute().data or []
    ) if topic_ids else []
    first: dict[str, str] = {}
    for session in sessions:
        key, start = str(session.get("topic_id")), str(session.get("scheduled_start") or "")
        if start and (key not in first or start < first[key]):
            first[key] = start
    topics.sort(key=lambda topic: first.get(str(topic["id"]), "￿"))

    outline: list[dict] = []
    for topic in topics:
        chapter = _chapter_of(topic) or "Nội dung"
        if not outline or outline[-1]["chapter"] != chapter:
            outline.append({"chapter": chapter, "lessons": []})
        outline[-1]["lessons"].append(str(topic.get("name") or ""))
    lessons = [
        {
            "chapter": _chapter_of(topic),
            "name": topic.get("name"),
            "hierarchy": topic.get("hierarchy"),
            "description": topic.get("description"),
            "sections": topic.get("content_sections") or [],
        }
        for topic in topics
    ]
    cards = (
        supabase.table("flashcards").select("*").in_("topic_id", topic_ids).eq("user_id", user_id).execute().data or []
    ) if topic_ids else []
    name_of = {str(topic["id"]): topic.get("name") for topic in topics}
    flashcards = [
        {"lesson": name_of.get(str(card.get("topic_id"))), "front": card.get("front"), "back": card.get("back")}
        for card in cards
        if card.get("front") and card.get("back")
    ]
    try:
        maps = (
            supabase.table("chapter_mindmaps").select("*").eq("exam_plan_id", exam_plan_id).eq("user_id", user_id).execute().data or []
        )
    except Exception:
        maps = []
    mindmap = [{"chapter": item.get("chapter_name"), "data": item.get("data")} for item in maps]
    subject_name = str(plan.get("title") or "Môn học")
    if plan.get("subject_id"):
        try:
            found = supabase.table("subjects").select("name").eq("id", plan["subject_id"]).limit(1).execute().data or []
            subject_name = str(found[0].get("name") or subject_name) if found else subject_name
        except Exception:
            pass
    return {
        "subject": subject_name,
        "language": plan.get("content_language") or plan.get("language"),
        "outline": outline,
        "lessons": lessons,
        "flashcards": flashcards,
        "mindmap": mindmap,
        "stats": {
            "chapters": len(outline),
            "lessons": len(lessons),
            "sessions": len(sessions),
            "flashcards": len(flashcards),
            "mindmap_chapters": len(mindmap),
            # File gốc vẫn nằm trên Supabase Storage (kho study-materials); ghi lại đường dẫn để soạn gói ôn
            "files": _plan_files(user_id, exam_plan_id),
        },
    }


def _plan_files(user_id: str, exam_plan_id: str) -> list[dict]:
    try:
        rows = (
            supabase.table("study_materials").select("file_name, storage_path, file_size_bytes")
            .eq("exam_plan_id", exam_plan_id).eq("user_id", user_id).execute().data or []
        )
    except Exception:
        return []
    return [
        {"name": row.get("file_name"), "storage_path": row.get("storage_path"), "bytes": row.get("file_size_bytes")}
        for row in rows
        if row.get("storage_path") and not str(row.get("storage_path")).startswith("study-packs/")
    ]


def save_contribution(user_id: str, exam_plan_id: str) -> dict:
    data = collect_materials(user_id, exam_plan_id)
    row = {
        "user_id": user_id,
        "exam_plan_id": exam_plan_id,
        **data,
        "status": "new",
        "withdrawn_at": None,
        "updated_at": _now().isoformat(),
    }
    supabase.table(CONTRIB).upsert(row, on_conflict="user_id,exam_plan_id").execute()
    return row


# ============================================================
# Hỏi đóng góp tài liệu cho môn học xong sau này (07/12/2026)
# ============================================================
# Khảo sát đánh giá chỉ hỏi 1 lần mỗi tài khoản. Môn học xong sau đó vẫn hiện popup ngắn chỉ hỏi câu
# "Bạn có muốn đóng góp tài liệu cho cộng đồng STARLY không?" (share_only).

class ShareAnswer(BaseModel):
    exam_plan_id: str = Field(max_length=64)
    share: bool = False


@router.post("/share")
def share_submit(answer: ShareAnswer):
    user_id = current_user_id()
    done = completed_subjects(user_id)
    subject = next((item for item in done if item["exam_plan_id"] == answer.exam_plan_id), None)
    if not subject:
        raise HTTPException(status_code=400, detail="Học xong môn này rồi hãy trả lời nhé.")
    if subject.get("source") == "study_pack":
        return {"data": {**status_for(user_id), "contributed": False}}
    row = _rows(user_id).get(answer.exam_plan_id)
    if row and row.get("submitted_at"):
        return {"data": {**status_for(user_id), "contributed": False}}  # đã trả lời rồi: giữ câu đầu
    payload = {
        "user_id": user_id,
        "exam_plan_id": answer.exam_plan_id,
        "subject": subject["name"],
        "first_subject": False,
        "share": bool(answer.share),
        "dismiss_count": int((row or {}).get("dismiss_count") or 0),
        "submitted_at": _now().isoformat(),
        "updated_at": _now().isoformat(),
    }
    supabase.table(TABLE).upsert(payload, on_conflict="user_id,exam_plan_id").execute()
    contributed = False
    if answer.share:
        try:
            save_contribution(user_id, answer.exam_plan_id)
            contributed = True
        except Exception as error:
            log.warning("Không lưu được tài liệu đóng góp môn %s: %s", answer.exam_plan_id, error)
    return {"data": {**status_for(user_id), "contributed": contributed}}


@router.get("/contributions")
def my_contributions():
    user_id = current_user_id()
    try:
        rows = (
            supabase.table(CONTRIB).select("exam_plan_id, subject, stats, created_at, withdrawn_at")
            .eq("user_id", user_id).execute().data or []
        )
    except Exception as error:
        log.warning("Không đọc được %s: %s", CONTRIB, error)
        return {"data": []}
    return {"data": [row for row in rows if not row.get("withdrawn_at")]}


@router.delete("/contributions/{exam_plan_id}")
def withdraw_contribution(exam_plan_id: str):
    """Rút lại tài liệu đã đóng góp: xoá nội dung, giữ dấu đã rút."""
    user_id = current_user_id()
    supabase.table(CONTRIB).update({
        "withdrawn_at": _now().isoformat(),
        "outline": [], "lessons": [], "flashcards": [], "mindmap": [],
        "updated_at": _now().isoformat(),
    }).eq("user_id", user_id).eq("exam_plan_id", exam_plan_id).execute()
    supabase.table(TABLE).update({"share": False}).eq("user_id", user_id).eq("exam_plan_id", exam_plan_id).execute()
    return {"message": "Đã rút lại tài liệu đóng góp."}
