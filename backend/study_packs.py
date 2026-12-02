"""
Gói ôn có sẵn (study packs).

Nhóm Starly soạn sẵn nội dung trong backend/pack_data/<pack_id>.json: mỗi buổi gồm bài học
(content_sections, có sẵn câu hỏi ôn nhanh practice_pool) và 15 câu kiểm tra. Khi người dùng
kích hoạt gói, backend SAO CHÉP nội dung vào đúng các bảng của môn tự tạo (subjects, exam_plans,
study_materials, material_chunks, topics, study_sessions, quizzes, quiz_questions), nên trang đọc bài,
bài kiểm tra, kết quả, lộ trình... chạy y như môn thường mà KHÔNG gọi AI lần nào.

Quy ước:
  - exam_plans.source = "study_pack" → chỉ kiểm tra 1 lần, không có kiểm tra lại (main._is_pack_plan).
  - Không trừ lượt tạo môn (ghi sẵn dòng plan_credits để các tính năng AI phụ của môn không trừ lượt).
  - Lịch: 2 tuần, mỗi tuần 2 buổi (ngày 0, 3, 7, 10 kể từ hôm kích hoạt, 19:00 giờ VN). Mở buổi theo thứ tự
    nộp bài như môn thường, không khoá theo ngày.
  - Hết hạn (expires_at): xem lại phần đã học được, không bắt đầu buổi mới (main.start_study_session).
  - Thanh toán: đơn SePay như gói môn (billing.create_order với product "pack:<id>", hiện QR). Ngân hàng báo
    nhận đủ tiền → billing.apply_billing_payment gọi grant_pack() mở gói. /activate chỉ mở khi đã có đơn paid.

Cần chạy supabase_study_packs.sql (cột exam_plans.source + bảng study_pack_purchases).
"""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import billing
from auth import current_user_id
from supabase_client import supabase

log = logging.getLogger(__name__)
router = APIRouter()

PURCHASES = "study_pack_purchases"
PACK_SOURCE = "study_pack"
DATA_DIR = Path(__file__).resolve().parent / "pack_data"
VN = timezone(timedelta(hours=7))
SESSION_DAY_OFFSETS = [0, 3, 7, 10]  # 2 tuần × 2 buổi
SESSION_HOUR_VN = 19
SETUP_HINT = (
    "Chưa tạo bảng gói ôn. Chạy file backend/supabase_study_packs.sql trong Supabase SQL Editor rồi thử lại."
)
NOT_PAID = "Bạn chưa thanh toán gói ôn này. Quét mã QR để mua, gói tự mở khi Starly nhận được tiền."
PACK_PREFIX = "pack:"
# Giá theo thời hạn gói (đồng bộ với frontend/src/lib/study-packs.ts)
PACK_PRICES = {"2w": 39000}


def pack_price(pack: dict) -> int:
    import os

    custom = (os.getenv("PACK_PRICE") or "").strip()
    return int(custom) if custom.isdigit() else PACK_PRICES.get(str(pack.get("variant") or "2w"), 39000)


def owns_pack(user_id: str, pack_id: str) -> bool:
    try:
        existing = _purchase(user_id, pack_id)
    except Exception:
        return False
    return bool(existing and _plan_exists(user_id, existing.get("exam_plan_id")))


def _paid_order(user_id: str, pack_id: str) -> bool:
    rows = _retry(
        lambda: supabase.table(billing.ORDERS).select("code").eq("user_id", user_id).eq("product", PACK_PREFIX + pack_id)
        .eq("status", "paid").limit(1).execute()
    ).data or []
    return bool(rows)
EXPIRED_REASON = "Gói ôn đã hết hạn: bạn vẫn xem lại được các buổi đã học, gia hạn để học tiếp buổi mới."

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _user_lock(user_id: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(user_id, threading.Lock())


TRANSIENT = ("server disconnected", "remoteprotocolerror", "connectionterminated", "connection reset", "broken pipe")


def _is_transient(error: Exception) -> bool:
    text = f"{type(error).__name__} {error}".lower()
    return any(word in text for word in TRANSIENT)


def _retry(run):
    """Chạy một lệnh Supabase, tự thử lại khi kết nối cũ bị ngắt ("Server disconnected").
    Lỗi này xảy ra khi thư viện dùng lại kết nối đã bị đóng, yêu cầu chưa tới máy chủ nên thử lại không tạo trùng."""
    for attempt in range(4):
        try:
            return run()
        except Exception as error:
            if attempt == 3 or not _is_transient(error):
                raise
            log.info("Supabase ngắt kết nối, thử lại lần %s", attempt + 1)
            time.sleep(0.3 * (attempt + 1))


def _insert(table: str, payload):
    return _retry(lambda: supabase.table(table).insert(payload).execute())


@lru_cache(maxsize=8)
def load_pack(pack_id: str) -> dict | None:
    safe = "".join(ch for ch in pack_id if ch.isalnum() or ch == "-")
    if not safe or safe != pack_id:
        return None
    path = DATA_DIR / f"{safe}.json"
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def section_text(section: dict) -> str:
    """Văn bản của một mục (làm đoạn tài liệu nguồn cho bài kiểm tra)."""
    parts = [str(section.get("heading") or "").strip(), str(section.get("content") or "").strip()]
    parts += [f"- {point}" for point in section.get("key_points") or []]
    return "\n".join(part for part in parts if part)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(value) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _purchase(user_id: str, pack_id: str) -> dict | None:
    rows = (
        _retry(lambda: supabase.table(PURCHASES).select("*").eq("user_id", user_id).eq("pack_id", pack_id).limit(1).execute())
    ).data or []
    return rows[0] if rows else None


def _plan_exists(user_id: str, plan_id) -> bool:
    if not plan_id:
        return False
    return bool((
        _retry(lambda: supabase.table("exam_plans").select("id").eq("id", str(plan_id)).eq("user_id", user_id).limit(1).execute())
    ).data)


def owns_any_pack(user_id: str) -> bool:
    """Có gói ôn còn hạn → trang chủ không khoá dù chưa mua gói tạo môn."""
    try:
        rows = supabase.table(PURCHASES).select("expires_at").eq("user_id", user_id).execute().data or []
    except Exception:
        return False
    now = _now()
    return any((_parse(row.get("expires_at")) or now) > now for row in rows)


def pack_expired_for_plan(exam_plan_id) -> bool:
    """Môn thuộc gói ôn đã hết hạn (không bắt đầu buổi mới). Lỗi / chưa có bảng → coi như chưa hết hạn."""
    if not exam_plan_id:
        return False
    try:
        rows = (
            supabase.table(PURCHASES).select("expires_at").eq("exam_plan_id", str(exam_plan_id))
            .eq("user_id", current_user_id()).limit(1).execute()
        ).data or []
    except Exception:
        return False
    if not rows:
        return False
    expires = _parse(rows[0].get("expires_at"))
    return bool(expires and expires <= _now())


def _public(row: dict) -> dict:
    expires = _parse(row.get("expires_at"))
    return {
        "pack_id": row.get("pack_id"),
        "variant": row.get("variant"),
        "exam_plan_id": row.get("exam_plan_id"),
        "activated_at": row.get("activated_at"),
        "expires_at": row.get("expires_at"),
        "expired": bool(expires and expires <= _now()),
    }


def _one(response, what: str) -> dict:
    rows = response.data or []
    if not rows:
        raise RuntimeError(f"Không tạo được {what}.")
    return rows[0]


class _Created:
    """Ghi lại những gì đã tạo để dọn sạch nếu kích hoạt lỗi giữa chừng."""

    def __init__(self, user_id: str):
        self.user_id = user_id
        self.ids: dict[str, list[str]] = {}

    def add(self, table: str, row_id) -> None:
        self.ids.setdefault(table, []).append(str(row_id))

    def rollback(self) -> None:
        order = [
            ("quiz_questions", "quiz_id", "quizzes"),
            ("quizzes", "id", "quizzes"),
            ("study_sessions", "id", "study_sessions"),
            ("topics", "id", "topics"),
            ("material_chunks", "id", "material_chunks"),
            ("study_materials", "id", "study_materials"),
            ("plan_credits", "exam_plan_id", "exam_plans"),
            ("exam_plans", "id", "exam_plans"),
            ("subjects", "id", "subjects"),
        ]
        for table, column, source in order:
            ids = self.ids.get(source) or []
            if not ids:
                continue
            try:
                query = supabase.table(table).delete().in_(column, ids)
                if table != "plan_credits":
                    query = query.eq("user_id", self.user_id)
                _retry(query.execute)
            except Exception as error:  # dọn được bao nhiêu hay bấy nhiêu
                log.warning("Không dọn được %s: %s", table, error)


def create_pack_plan(user_id: str, pack: dict, now: datetime | None = None) -> dict:
    """Sao chép gói vào tài khoản. Trả {exam_plan_id, session_ids, quiz_ids, expires_at}."""
    now = now or _now()
    today_vn = now.astimezone(VN).date()
    weeks = int(pack.get("weeks") or 2)
    expires_at = now + timedelta(days=7 * weeks)
    sessions = pack["sessions"]
    created = _Created(user_id)

    try:
        subject = _one(_insert("subjects", {
            "user_id": user_id,
            "name": pack["subject"],
            "description": pack.get("description"),
            "color": pack.get("color") or "#e5484d",
        }), "môn học")
        created.add("subjects", subject["id"])

        plan = _one(_insert("exam_plans", {
            "user_id": user_id,
            "subject_id": str(subject["id"]),
            "title": pack["subject"],
            "exam_date": (today_vn + timedelta(days=7 * weeks)).isoformat(),
            "daily_available_minutes": int(pack.get("session_minutes") or 60),
            "content_language": "vi",
            "study_days_per_week": int(pack.get("sessions_per_week") or 2),
            "source": PACK_SOURCE,
        }), "kế hoạch")
        plan_id = str(plan["id"])
        created.add("exam_plans", plan_id)

        # Không trừ lượt: đánh dấu môn đã "tính phí" để các tính năng AI phụ không trừ lượt nữa
        _insert(billing.CHARGES, 
            {"exam_plan_id": plan_id, "user_id": user_id, "trial": False, "created_at": now.isoformat()}
        )

        material = _one(_insert("study_materials", {
            "user_id": user_id,
            "exam_plan_id": plan_id,
            # Bảng chỉ nhận loại file như khi tải lên (PDF/DOC/PPT) và dung lượng > 0: ghi như một file PPTX ảo
            "file_name": f"Gói ôn Starly – {pack['subject']}.pptx",
            # storage_path là duy nhất trên toàn bảng: mỗi lần kích hoạt một đường dẫn riêng
            "storage_path": f"study-packs/{pack['id']}/v{pack.get('version', 1)}/{uuid.uuid4().hex}.pptx",
            "mime_type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "file_size_bytes": max(1, sum(len(section_text(sec).encode("utf-8")) for item in sessions for sec in item["sections"])),
            "material_type": "textbook",
            "processing_status": "processed",
        }), "tài liệu")
        material_id = str(material["id"])
        created.add("study_materials", material_id)

        session_ids: list[str] = []
        quiz_ids: list[str] = []
        for order, item in enumerate(sessions, start=1):
            text = "\n\n".join(section_text(section) for section in item["sections"])
            chunk = _one(_insert("material_chunks", {
                "user_id": user_id,
                "material_id": material_id,
                "chunk_index": order - 1,
                "content": text,
                "page_number": order,
                "token_count": max(1, len(text) // 4),
            }), "đoạn tài liệu")
            chunk_id = str(chunk["id"])
            created.add("material_chunks", chunk_id)

            topic = _one(_insert("topics", {
                "user_id": user_id,
                "exam_plan_id": plan_id,
                "name": item["title"][:150],
                "description": f"Buổi {order} · gói ôn soạn sẵn",
                "hierarchy": item.get("hierarchy") or item["title"],
                "difficulty_level": 3,
                "estimated_minutes": int(pack.get("session_minutes") or 60),
                "source_chunk_ids": [chunk_id],
                "content_sections": item["sections"],
                "source_type": "ai",  # bảng topics chỉ nhận giá trị như lúc AI phân tích tài liệu
                "source_material_id": material_id,
                "source_key": f"{pack['id']}:{item['key']}",
                "is_active": True,
                "understanding_level": 1,
                "priority": 3,
                "status": "not_started",
            }), "bài học")
            created.add("topics", topic["id"])

            offset = SESSION_DAY_OFFSETS[(order - 1) % len(SESSION_DAY_OFFSETS)] + 14 * ((order - 1) // len(SESSION_DAY_OFFSETS))
            day = today_vn + timedelta(days=offset)
            start = datetime(day.year, day.month, day.day, SESSION_HOUR_VN, tzinfo=VN)
            session = _one(_insert("study_sessions", {
                "user_id": user_id,
                "topic_id": str(topic["id"]),
                "scheduled_start": start.astimezone(timezone.utc).isoformat(),
                "duration_minutes": int(pack.get("session_minutes") or 60),
                "status": "scheduled",
                "source": "ai",
                "notes": f"Gói ôn {pack['subject']} · buổi {order}/{len(sessions)}",
                "source_chunk_ids": [chunk_id],
            }), "buổi học")
            session_id = str(session["id"])
            created.add("study_sessions", session_id)
            session_ids.append(session_id)

            quiz = _one(_insert("quizzes", {
                "user_id": user_id,
                "exam_plan_id": plan_id,
                "study_session_id": session_id,
                "title": f"Bài kiểm tra · Buổi {order}",
                "description": item["title"],
                "source_mode": "textbook",
                "time_limit_minutes": int(pack.get("quiz_minutes") or 20),
                "status": "active",
            }), "bài kiểm tra")
            quiz_id = str(quiz["id"])
            created.add("quizzes", quiz_id)
            quiz_ids.append(quiz_id)

            rows = [
                {
                    "source_chunk_id": chunk_id,
                    "quiz_id": quiz_id,
                    "user_id": user_id,
                    "source_material_id": material_id,
                    "source_type": "textbook",
                    "question_text": question["question"],
                    "question_type": "single_choice",
                    "options": [{"key": key, "text": text} for key, text in zip("ABCD", question["options"])],
                    "correct_answer": question["answer"],
                    "explanation": question.get("explanation") or "",
                    "difficulty_level": max(1, min(5, int(question.get("difficulty") or 3))),
                    "points": 1,
                    "question_order": index,
                    "status": "ready",
                }
                for index, question in enumerate(item["questions"], start=1)
            ]
            inserted = _insert("quiz_questions", rows).data or []
            if len(inserted) != len(rows):
                raise RuntimeError("Không lưu đủ câu hỏi kiểm tra.")
    except Exception:
        created.rollback()
        raise

    return {
        "exam_plan_id": plan_id,
        "session_ids": session_ids,
        "quiz_ids": quiz_ids,
        "expires_at": expires_at.isoformat(),
        "_created": created,
    }


def _setup_error(error: Exception) -> bool:
    text = str(error).lower()
    return PURCHASES in text or "source" in text and "exam_plans" in text or "column" in text and "source" in text


class ActivateRequest(BaseModel):
    variant: str = Field(default="2w", max_length=10)


@router.get("/api/study-packs/mine")
def my_packs():
    user_id = current_user_id()
    try:
        rows = _retry(lambda: supabase.table(PURCHASES).select("*").eq("user_id", user_id).execute()).data or []
    except Exception as error:
        log.warning("Không đọc được %s: %s", PURCHASES, error)
        return {"data": [], "setup_required": True}
    out = []
    for row in rows:
        plan_id = row.get("exam_plan_id")
        if not _plan_exists(user_id, plan_id):
            continue
        item = _public(row)
        item["sessions"], item["done"] = _progress(user_id, plan_id)
        out.append(item)
    return {"data": out}


def _progress(user_id: str, plan_id) -> tuple[int, int]:
    """(số buổi, số buổi đã hoàn thành) của môn gói ôn."""
    topic_ids = [
        str(row["id"])
        for row in supabase.table("topics").select("id").eq("exam_plan_id", str(plan_id)).eq("user_id", user_id).execute().data or []
    ]
    if not topic_ids:
        return 0, 0
    sessions = (
        supabase.table("study_sessions").select("id, status").in_("topic_id", topic_ids).eq("user_id", user_id).execute()
    ).data or []
    return len(sessions), sum(1 for row in sessions if row.get("status") == "completed")


@router.post("/api/study-packs/{pack_id}/activate")
def activate_pack(pack_id: str, request: ActivateRequest | None = None):
    user_id = current_user_id()
    pack = load_pack(pack_id)
    variant = (request.variant if request else None) or "2w"
    if not pack or variant != pack.get("variant"):
        raise HTTPException(status_code=404, detail="Không tìm thấy gói ôn.")
    try:
        paid = _paid_order(user_id, pack_id)
    except Exception as error:
        log.warning("Không đọc được đơn gói ôn: %s", error)
        paid = False
    if not paid:
        raise HTTPException(status_code=402, detail=NOT_PAID)
    try:
        result = grant_pack(user_id, pack_id)
    except PackSetupError:
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error))
    return result


class PackSetupError(RuntimeError):
    pass


def grant_pack(user_id: str, pack_id: str) -> dict:
    """Mở gói ôn cho người đã trả tiền (gọi từ webhook SePay và từ /activate). Gọi lại nhiều lần không tạo trùng."""
    pack = load_pack(pack_id)
    if not pack:
        raise RuntimeError("Không tìm thấy gói ôn.")
    variant = pack.get("variant") or "2w"
    with _user_lock(user_id):
        try:
            existing = _purchase(user_id, pack_id)
        except Exception as error:
            log.warning("Không đọc được %s: %s", PURCHASES, error)
            raise PackSetupError(SETUP_HINT)

        if existing and _plan_exists(user_id, existing.get("exam_plan_id")):
            return {"message": "Bạn đã có gói này.", "created": False, "data": _public(existing)}

        try:
            result = create_pack_plan(user_id, pack)
        except Exception as error:
            log.warning("Kích hoạt gói %s lỗi: %s", pack_id, error)
            if _setup_error(error):
                raise PackSetupError(SETUP_HINT)
            raise RuntimeError(f"Chưa kích hoạt được gói: {str(error)[:300]}")

        record = {
            "user_id": user_id,
            "pack_id": pack_id,
            "variant": variant,
            "exam_plan_id": result["exam_plan_id"],
            "activated_at": _now().isoformat(),
            "expires_at": result["expires_at"],
        }
        if existing:
            # Lỡ xoá môn rồi kích hoạt lại: tạo lại bài nhưng giữ nguyên hạn dùng cũ
            record["activated_at"] = existing.get("activated_at") or record["activated_at"]
            record["expires_at"] = existing.get("expires_at") or record["expires_at"]
        try:
            saved = _retry(lambda: supabase.table(PURCHASES).upsert(record, on_conflict="user_id,pack_id").execute()).data or [record]
        except Exception as error:
            log.warning("Không lưu được %s: %s", PURCHASES, error)
            result["_created"].rollback()
            raise PackSetupError(SETUP_HINT)

        data = _public(saved[0])
        data["first_session_id"] = result["session_ids"][0] if result["session_ids"] else None
        return {"message": "Đã kích hoạt gói ôn.", "created": True, "data": data}
