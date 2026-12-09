"""
Nguồn tài khoản và dùng thử từ link (07/12/2026, cho 10 ngày kiểm chứng 6 đến 15/12).

Trước khi đăng nhập, web nhớ link đầu tiên người đó bấm (?src=nhom1, ?src=gap, ?ref=lan, ?src=email...).
Đăng nhập xong, web gửi về đây một lần: lưu vào user_sources (chỉ lần đầu, không ghi đè), để báo cáo
tách được người đến từ nhóm lớp, gặp trực tiếp, mã giới thiệu hay email.

Dùng thử từ link: người đến bằng link có ?src / ?ref chưa có mã dùng thử trong Gmail (mã chỉ gửi cho
người đăng ký form), nên được mở luôn 7 ngày dùng thử nếu tài khoản chưa dùng thử và chưa mua gói.
Không mở thay cho người đã có mã trong Gmail (link ?src=email từ thư, hoặc Gmail còn mã thử chưa nhập).
Tắt bằng biến môi trường TRIAL_FROM_LINK=false. Hết đợt (TRIAL_OFFER_END) thì cũng không mở.
"""

from __future__ import annotations

import logging
import os
import re
from datetime import timedelta

from fastapi import APIRouter
from pydantic import BaseModel, Field

from auth import current_user_email, current_user_id
from billing import ACCOUNTS, TRIALS, TRIAL_DAYS, TRIAL_LIMITS, _now, account, trial_offer_active
from mail_tracking import clean_tag
from supabase_client import supabase

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/attribution")
TABLE = "user_sources"
_warned = False


class Attribution(BaseModel):
    src: str | None = Field(default=None, max_length=60)
    ref: str | None = Field(default=None, max_length=60)
    visitor: str = Field(default="", max_length=40)
    landed_at: str | None = Field(default=None, max_length=40)
    path: str = Field(default="/", max_length=200)


def trial_from_link_enabled() -> bool:
    return os.getenv("TRIAL_FROM_LINK", "true").strip().lower() not in {"0", "false", "no"}


def _has_pending_code(email: str) -> bool:
    """Người đã được gửi mã dùng thử qua Gmail (đăng ký form) thì để họ nhập mã như bình thường."""
    if not email:
        return False
    rows = supabase.table(TRIALS).select("code_hash").eq("email", email.strip().lower()).is_("used_by", "null").limit(1).execute().data
    return bool(rows)


def _grant_trial(user_id: str, src: str | None) -> dict | None:
    """Mở 7 ngày dùng thử (giống nhập mã thử) nếu đủ điều kiện. None nếu không mở."""
    if not (trial_from_link_enabled() and trial_offer_active()):
        return None
    # Link trong thư mời dùng thử (?src=email) đi kèm mã riêng: không mở thay, để họ nhập mã
    # Link QR in trên poster (?src=qr...) đi kèm mã dùng thử CHUNG có giới hạn lượt: không mở thay, để họ nhập mã
    if src == "email" or (src or "").startswith("qr") or _has_pending_code(current_user_email()):
        return None
    info = account(user_id)
    if info["trial_used"] or info["purchases"] > 0:
        return None
    expires_at = (_now() + timedelta(days=TRIAL_DAYS)).isoformat()
    supabase.table(ACCOUNTS).upsert(
        {"user_id": user_id, "credits": 1, "expires_at": expires_at, "purchases": 0, "trial": True,
         "trial_used_at": _now().isoformat()},
        on_conflict="user_id",
    ).execute()
    return {"credits": 1, "expires_at": expires_at, "trial_limits": TRIAL_LIMITS}


@router.post("")
def record_attribution(body: Attribution):
    user_id = current_user_id()
    src, ref = clean_tag(body.src), clean_tag(body.ref)
    if not src and not ref:
        return {"saved": False, "trial": None}
    try:
        existing = supabase.table(TABLE).select("user_id").eq("user_id", user_id).limit(1).execute().data
    except Exception as error:
        global _warned
        if not _warned:
            _warned = True
            log.warning("Chưa ghi được nguồn tài khoản (chạy supabase_do_nguon.sql?): %s", error)
        return {"saved": False, "trial": None}
    if existing:
        # Nguồn đầu tiên giữ nguyên; link sau không mở thêm dùng thử
        return {"saved": False, "trial": None}

    trial = None
    try:
        trial = _grant_trial(user_id, src)
    except Exception as error:
        log.warning("Không mở được dùng thử từ link: %s", error)
    landed = body.landed_at if body.landed_at and re.match(r"^\d{4}-\d{2}-\d{2}T", body.landed_at) else None
    supabase.table(TABLE).upsert({
        "user_id": user_id, "src": src, "ref": ref,
        "visitor": re.sub(r"[^A-Za-z0-9_-]", "", body.visitor)[:40] or None,
        "landed_at": landed or _now().isoformat(),
        "first_path": (body.path or "/").split("?")[0][:200],
        "trial_from_link": trial is not None,
    }, on_conflict="user_id", ignore_duplicates=True).execute()
    return {"saved": True, "trial": trial}
