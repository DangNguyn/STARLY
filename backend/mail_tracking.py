"""
Đo thư (07/12/2026): bao nhiêu người mở thư, bao nhiêu người bấm link trong thư.

- Mở thư: thư có một ảnh 1x1 trong suốt trỏ về /api/m/o/<mã>.gif. Gmail tải ảnh này khi thư được mở
  (qua máy chủ ảnh của Google) nên ghi được "đã mở". Người tắt tải ảnh sẽ không được đếm, nên số mở
  thư là số tối thiểu.
- Bấm link: link trong thư đi qua /api/m/c/<mã>?u=<link thật>, ghi lại rồi chuyển ngay tới link thật.
  Chỉ chuyển tới web Starly, Facebook và Google Form khảo sát (không cho dùng làm trang chuyển hướng tuỳ ý).
Không cần đăng nhập (người đọc thư chưa chắc đã đăng nhập). Báo cáo: supabase_mail_tracking.sql.
"""

from __future__ import annotations

import base64
import logging
import os
import re
import secrets
from urllib.parse import parse_qsl, quote, urlencode, urlparse, urlunparse

from fastapi import APIRouter
from fastapi.responses import RedirectResponse, Response
from pydantic import BaseModel, Field

from supabase_client import supabase

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/m")
SENDS, EVENTS = "mail_sends", "mail_events"
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{8,32}$")
PIXEL = base64.b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")
NO_CACHE = {"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", "Pragma": "no-cache"}
_warned = False


def _app_url() -> str:
    return (os.getenv("APP_URL") or "https://starlyweb.onrender.com").rstrip("/")


def api_url() -> str:
    return (os.getenv("PUBLIC_API_URL") or "https://starly-8eso.onrender.com").rstrip("/")


def allowed(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return False
    if urlparse(url).scheme not in ("http", "https"):
        return False
    app_host = (urlparse(_app_url()).hostname or "").lower()
    if host in ("docs.google.com", "forms.gle"):  # link khảo sát Google Form (11/12/2026)
        return url.startswith(("https://docs.google.com/forms/", "https://forms.gle/"))
    return host == app_host or host in {"facebook.com", "fb.com", "fb.me", "m.facebook.com", "www.facebook.com", "web.facebook.com"} \
        or host.endswith(".facebook.com")


def _log(token: str, kind: str, target: str = "") -> None:
    global _warned
    if not TOKEN_RE.match(token):
        return
    try:
        supabase.table(EVENTS).insert({"token": token, "kind": kind, "target": target[:300]}).execute()
    except Exception as error:
        if not _warned:
            _warned = True
            log.warning("Chưa ghi được lượt mở / bấm thư (chạy supabase_mail_tracking.sql?): %s", error)


@router.get("/o/{token}.gif")
def opened(token: str):
    _log(token, "open")
    return Response(content=PIXEL, media_type="image/gif", headers=NO_CACHE)


def _campaign(token: str) -> str:
    try:
        rows = supabase.table(SENDS).select("campaign").eq("token", token).limit(1).execute().data
        return (rows[0].get("campaign") or "") if rows else ""
    except Exception:
        return ""


def tag_email_source(target: str, token: str) -> str:
    """Link vào web Starly từ thư: thêm ?src=email&c=<đợt> để web ghi nguồn tài khoản (07/12/2026).
    Link đã có src / ref thì giữ nguyên. Link Facebook không đổi."""
    parts = urlparse(target)
    app_host = (urlparse(_app_url()).hostname or "").lower()
    if (parts.hostname or "").lower() != app_host:
        return target
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    if "src" in query or "ref" in query:
        return target
    query["src"] = "email"
    campaign = SAFE_TAG.sub("", _campaign(token).lower())[:40] if TOKEN_RE.match(token) else ""
    if campaign:
        query["c"] = campaign
    return urlunparse(parts._replace(query=urlencode(query)))


@router.get("/c/{token}")
def clicked(token: str, u: str = ""):
    target = u if allowed(u) else _app_url()
    _log(token, "click", target)
    return RedirectResponse(tag_email_source(target, token), status_code=302, headers=NO_CACHE)


# ---------- Mở web bằng link có đuôi ?src=... / ?ref=... (07/12/2026) ----------
# Ghi lượt mở trước khi đăng nhập, để đếm "số người bấm link riêng" theo từng nguồn
# (nhóm lớp, gặp trực tiếp, mã giới thiệu...). Báo cáo: view report_nguon (supabase_do_nguon.sql).

SAFE_TAG = re.compile(r"[^a-z0-9_.-]")
VISITS = "link_visits"


def clean_tag(value: str | None) -> str | None:
    tag = SAFE_TAG.sub("", (value or "").strip().lower())[:40]
    return tag or None


class Visit(BaseModel):
    visitor: str = Field(default="", max_length=40)
    src: str | None = Field(default=None, max_length=60)
    ref: str | None = Field(default=None, max_length=60)
    path: str = Field(default="/", max_length=200)


@router.post("/v")
def visited(visit: Visit):
    src, ref = clean_tag(visit.src), clean_tag(visit.ref)
    if not src and not ref:
        return {"saved": 0}
    try:
        supabase.table(VISITS).insert({
            "visitor": re.sub(r"[^A-Za-z0-9_-]", "", visit.visitor)[:40] or None,
            "src": src, "ref": ref, "path": (visit.path or "/").split("?")[0][:200],
        }).execute()
    except Exception as error:
        global _warned
        if not _warned:
            _warned = True
            log.warning("Chưa ghi được lượt mở link (chạy supabase_do_nguon.sql?): %s", error)
        return {"saved": 0}
    return {"saved": 1}


# ---------- Dùng khi gửi thư (chạy trên máy, send_trial_codes.py) ----------

def new_send(email: str, campaign: str) -> str | None:
    """Tạo mã đo cho một thư sắp gửi. None nếu chưa bật (chưa có bảng): thư vẫn gửi, chỉ không đo."""
    token = secrets.token_urlsafe(9)
    try:
        supabase.table(SENDS).insert({"token": token, "email": email.lower(), "campaign": campaign[:60]}).execute()
        return token
    except Exception as error:
        global _warned
        if not _warned:
            _warned = True
            print(f"(Chưa đo được lượt mở thư, chạy supabase_mail_tracking.sql để bật: {error})")
        return None


def drop_send(token: str | None) -> None:
    if token:
        try:
            supabase.table(SENDS).delete().eq("token", token).execute()
        except Exception:
            pass


def link(token: str | None, url: str) -> str:
    return f"{api_url()}/api/m/c/{token}?u={quote(url, safe='')}" if token else url


def pixel(token: str | None) -> str:
    if not token:
        return ""
    return f'<img src="{api_url()}/api/m/o/{token}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">'
