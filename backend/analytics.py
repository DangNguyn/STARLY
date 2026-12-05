"""
Đo lượt dùng web (06/12/2026): mỗi lần mở trang hoặc bấm nút / liên kết, trình duyệt gửi một sự kiện
nhỏ (tên, trang, nhãn nút). Không lưu nội dung người dùng gõ. Xem báo cáo bằng các view trong
supabase_analytics.sql (Supabase > SQL Editor hoặc Table Editor).
"""

from __future__ import annotations

import logging
import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from auth import current_user_id
from supabase_client import supabase

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/events")
TABLE = "analytics_events"
NAMES = {"page_view", "click"}
MAX_BATCH = 50
UUID_RE = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
EMAIL_RE = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_warned = False


class Event(BaseModel):
    name: str = Field(max_length=20)
    path: str = Field(default="", max_length=300)
    label: str = Field(default="", max_length=200)
    session: str = Field(default="", max_length=40)


class EventBatch(BaseModel):
    events: list[Event] = Field(default_factory=list, max_length=MAX_BATCH)


def clean_path(path: str) -> str:
    """Bỏ phần truy vấn, thay mã riêng (uuid) bằng :id để gom thống kê theo trang."""
    path = (path or "/").split("?")[0].split("#")[0][:200]
    return UUID_RE.sub(":id", path) or "/"


def clean_label(label: str) -> str:
    label = re.sub(r"\s+", " ", label or "").strip()
    label = EMAIL_RE.sub("[email]", UUID_RE.sub(":id", label))
    return label[:80]


@router.post("")
def record_events(batch: EventBatch):
    user_id = current_user_id()
    rows = [
        {"user_id": user_id, "name": e.name, "path": clean_path(e.path), "label": clean_label(e.label), "session": e.session[:40]}
        for e in batch.events
        if e.name in NAMES
    ]
    if not rows:
        return {"saved": 0}
    try:
        supabase.table(TABLE).insert(rows).execute()
    except Exception as error:
        global _warned
        if not _warned:
            _warned = True
            log.warning("Chưa lưu được sự kiện đo lượt dùng (chạy supabase_analytics.sql?): %s", error)
        raise HTTPException(status_code=503, detail="Chưa bật đo lượt dùng.")
    return {"saved": len(rows)}
