"""
Gói môn và gói nạp thêm (thay cho gói Pro theo tháng trong payments.py).

- Gói 1 / 3 / 5 môn: cộng lượt tạo môn cho tài khoản; mỗi lần mua gia hạn toàn bộ lượt còn lại thêm 6 tháng.
- Gói nạp 29.000đ: +100 trang, +2 file, +25 buổi cho một môn, tối đa 2 gói mỗi môn.

API (cần đăng nhập):
- GET  /api/billing/products         danh sách gói, giá
- GET  /api/billing/me               số lượt, hạn dùng, hạn mức từng môn
- POST /api/billing/orders           tạo đơn, trả mã chuyển khoản + QR (giá do máy chủ tính)
- GET  /api/billing/orders/{code}    trạng thái đơn (giao diện hỏi lại vài giây một lần)

Tiền vào: SePay gọi POST /api/payments/sepay-webhook (payments.py) -> apply_billing_payment().
Mã đơn cùng dạng "SP" + 8 ký tự với payments.py nên dùng chung cấu hình SePay.
Cần chạy backend/supabase_billing.sql.
"""

from __future__ import annotations

import calendar
import hashlib
import random
import logging
import os
import secrets
import string
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from auth import current_user_email, current_user_id
from supabase_client import supabase

router = APIRouter()
log = logging.getLogger("billing")

ORDERS = "billing_orders"
ACCOUNTS = "billing_accounts"
ADDONS = "plan_addons"
SETUP_HINT = "Supabase chưa có bảng gói. Chạy backend/supabase_billing.sql rồi thử lại."

PRODUCTS: dict[str, dict] = {
    "course_1": {"name": "Gói 1 môn", "price": 59000, "credits": 1},
    "course_3": {"name": "Gói 3 môn", "price": 159000, "credits": 3},
    "course_5": {"name": "Gói 5 môn", "price": 259000, "credits": 5},
}

# Siêu sale 12.12 (11/12/2026): gói môn giảm 50% trong ngày 12/12 giờ VN (59.000 -> 29.500, 159.000 -> 79.500,
# 259.000 -> 129.500). Đổi khung giờ / mức giảm bằng .env: SALE_START, SALE_END (ISO, có múi giờ), SALE_PERCENT.
# Chỉ áp cho gói môn (không áp nạp thêm, gói ôn soạn sẵn). Phiếu giảm bằng sao vẫn trừ tiếp sau giá sale.
SALE_DEFAULT = ("2026-12-12T00:00:00+07:00", "2026-12-13T00:00:00+07:00", 50)


def sale_window() -> tuple[datetime, datetime, int] | None:
    try:
        start = datetime.fromisoformat(os.getenv("SALE_START") or SALE_DEFAULT[0])
        end = datetime.fromisoformat(os.getenv("SALE_END") or SALE_DEFAULT[1])
        percent = int(os.getenv("SALE_PERCENT") or SALE_DEFAULT[2])
    except ValueError:
        return None
    if not (0 < percent < 100) or end <= start:
        return None
    return start, end, percent


def sale_percent(now: datetime | None = None) -> int:
    window = sale_window()
    if not window:
        return 0
    now = now or _now()
    return window[2] if window[0] <= now < window[1] else 0


def course_price(code: str, now: datetime | None = None) -> int:
    """Giá gói môn lúc này (đã tính sale). Làm tròn xuống bội 500đ."""
    base = PRODUCTS[code]["price"]
    percent = sale_percent(now)
    return base if not percent else base * (100 - percent) // 100 // 500 * 500
ADDON_CODE = "addon_100"
ADDON_PRICE = 29000
ADDON_STEP = {"pages": 100, "files": 2, "sessions": 25}
ADDON_MAX_PER_SUBJECT = 2
BASE_LIMITS = {"pages": 300, "files": 5, "sessions": 50}
VALID_MONTHS = 6
ORDER_MINUTES = 30
TRIAL_DAYS = 7
TRIAL_LIMITS = {"pages": 30, "files": 1, "sessions": 5, "file_mb": 20}
TRIALS = "trial_codes"
CODES = "activation_codes"
CODE_LENGTH = 6
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # bỏ 0/O, 1/I cho dễ đọc
CODE_VALID_MONTHS: int | None = None  # mã gói đã mua: không giới hạn thời gian nhập (số tháng nếu muốn đặt hạn)
VIETNAM_TZ = timezone(timedelta(hours=7))


def trial_offer_end() -> datetime | None:
    """TRIAL_OFFER_END=YYYY-MM-DD: hết ngày đó (giờ Việt Nam) thì ẩn bản dùng thử, không nhận mã thử nữa."""
    raw = (os.getenv("TRIAL_OFFER_END") or "").strip()
    if not raw:
        return None
    try:
        day = datetime.strptime(raw, "%Y-%m-%d")
    except ValueError:
        log.warning("TRIAL_OFFER_END sai định dạng (cần YYYY-MM-DD): %s", raw)
        return None
    return day.replace(hour=23, minute=59, second=59, tzinfo=VIETNAM_TZ)


def trial_offer_active() -> bool:
    end = trial_offer_end()
    return end is None or datetime.now(timezone.utc) <= end


def simulate_allowed() -> bool:
    """Chạy thử nhận tiền không cần chuyển khoản (hiện thêm nút "Chạy thử: ngân hàng báo đã nhận tiền" dưới QR).

    Mặc định TẮT: bấm gói luôn hiện QR thật, chỉ khi SePay báo nhận đủ tiền mới gửi mã / cộng lượt / mở gói ôn.
    Chỉ bật khi đặt BILLING_ALLOW_SIMULATE=true (thử trên máy) và không bao giờ bật trên Render.
    """
    flag = os.getenv("BILLING_ALLOW_SIMULATE", "").strip().lower()
    if os.getenv("RENDER") or os.getenv("RENDER_EXTERNAL_URL"):
        return False
    return flag in {"1", "true", "yes"}


CODE_PREFIX = "SP"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_time(value) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def add_months(moment: datetime, months: int) -> datetime:
    month_index = moment.month - 1 + months
    year = moment.year + month_index // 12
    month = month_index % 12 + 1
    day = min(moment.day, calendar.monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)


def limits_with(addons: int) -> dict:
    return {key: BASE_LIMITS[key] + ADDON_STEP[key] * addons for key in BASE_LIMITS}


# ============================================================
# Đọc quyền
# ============================================================

def plan_addons(exam_plan_id: str) -> int:
    try:
        rows = supabase.table(ADDONS).select("addons").eq("exam_plan_id", str(exam_plan_id)).limit(1).execute().data
    except Exception as error:  # chưa tạo bảng: coi như chưa nạp
        log.warning("Không đọc được plan_addons: %s", error)
        return 0
    return int(rows[0]["addons"]) if rows else 0


def plan_limits(exam_plan_id: str | None) -> dict:
    """Hạn mức trang / file / buổi của một môn (đã cộng gói nạp)."""
    return limits_with(plan_addons(exam_plan_id) if exam_plan_id else 0)


def account(user_id: str) -> dict:
    rows = supabase.table(ACCOUNTS).select("*").eq("user_id", user_id).limit(1).execute().data
    row = rows[0] if rows else {"user_id": user_id, "credits": 0, "expires_at": None, "purchases": 0}
    expires = _parse_time(row.get("expires_at"))
    expired = expires is not None and expires < _now()
    return {
        "credits": 0 if expired else int(row.get("credits") or 0),
        "expires_at": row.get("expires_at"),
        "purchases": int(row.get("purchases") or 0),
        "expired": expired,
        "trial": bool(row.get("trial")) and not expired,
        "trial_used": bool(row.get("trial_used_at")),
    }


def _owns_pack(user_id: str) -> bool:
    """Người mua gói ôn có sẵn (còn hạn) không bị khoá trang chủ dù chưa mua gói tạo môn."""
    try:
        from study_packs import owns_any_pack
        return owns_any_pack(user_id)
    except Exception:
        return False


def locked_from(info: dict) -> bool:
    """Chưa kích hoạt gói nào (và không trong bản dùng thử): trang chủ bị khoá, phải nhập mã."""
    return enforce_enabled() and info["purchases"] == 0 and not info["trial"]


def _subjects_usage(user_id: str) -> list[dict]:
    plans = (
        supabase.table("exam_plans").select("id, title, created_at").eq("user_id", user_id)
        .order("created_at", desc=True).execute().data or []
    )
    if not plans:
        return []
    plan_ids = [str(plan["id"]) for plan in plans]

    materials = (
        supabase.table("study_materials").select("id, exam_plan_id").in_("exam_plan_id", plan_ids)
        .eq("user_id", user_id).execute().data or []
    )
    plan_of_material = {str(row["id"]): str(row.get("exam_plan_id")) for row in materials}
    files: dict[str, int] = {}
    for row in materials:
        files[str(row.get("exam_plan_id"))] = files.get(str(row.get("exam_plan_id")), 0) + 1

    pages: dict[str, int] = {}
    if plan_of_material:
        from document_processor import count_text_pages

        chunks = (
            supabase.table("material_chunks").select("material_id, page_number, content")
            .in_("material_id", list(plan_of_material)).eq("user_id", user_id).execute().data or []
        )
        numbered: dict[str, set] = {}
        word_text: dict[str, dict[str, str]] = {}
        for row in chunks:
            material_id = str(row.get("material_id"))
            plan_id = plan_of_material.get(material_id)
            if not plan_id:
                continue
            if row.get("page_number") is not None:
                numbered.setdefault(plan_id, set()).add((material_id, row.get("page_number")))
            else:
                bucket = word_text.setdefault(plan_id, {})
                bucket[material_id] = bucket.get(material_id, "") + str(row.get("content") or "")
        for plan_id in plan_ids:
            texts = word_text.get(plan_id, {})
            pages[plan_id] = len(numbered.get(plan_id, set())) + (
                count_text_pages([{"page_number": None, "content": text} for text in texts.values()]) if texts else 0
            )

    topics = (
        supabase.table("topics").select("id, exam_plan_id").in_("exam_plan_id", plan_ids)
        .eq("user_id", user_id).execute().data or []
    )
    plan_of_topic = {str(row["id"]): str(row.get("exam_plan_id")) for row in topics}
    sessions: dict[str, int] = {}
    if plan_of_topic:
        rows = (
            supabase.table("study_sessions").select("topic_id").in_("topic_id", list(plan_of_topic))
            .eq("user_id", user_id).execute().data or []
        )
        for row in rows:
            plan_id = plan_of_topic.get(str(row.get("topic_id")))
            if plan_id:
                sessions[plan_id] = sessions.get(plan_id, 0) + 1

    addon_rows = supabase.table(ADDONS).select("exam_plan_id, addons").in_("exam_plan_id", plan_ids).execute().data or []
    addons = {str(row["exam_plan_id"]): int(row.get("addons") or 0) for row in addon_rows}

    return [
        {
            "exam_plan_id": str(plan["id"]),
            "name": plan.get("title") or "Môn học",
            "used": {
                "pages": pages.get(str(plan["id"]), 0),
                "files": files.get(str(plan["id"]), 0),
                "sessions": sessions.get(str(plan["id"]), 0),
            },
            "limit": limits_with(addons.get(str(plan["id"]), 0)),
            "addons": addons.get(str(plan["id"]), 0),
        }
        for plan in plans
    ]


# ============================================================
# API
# ============================================================

def _qr_url(code: str, amount: int) -> str:
    from payments import _qr_url as qr  # dùng chung cách tạo QR VietQR với payments.py

    return qr(code, amount)


def _public_order(order: dict) -> dict:
    return {
        "code": order["code"],
        "amount": order["amount"],
        "status": order["status"],
        "product": order["product"],
        "exam_plan_id": order.get("exam_plan_id"),
        "quantity": order.get("quantity") or 1,
        "expires_at": order.get("expires_at"),
        "qr_url": _qr_url(order["code"], order["amount"]) if order["status"] == "pending" else None,
        "bank_name": os.getenv("SEPAY_BANK_NAME", "MBBank"),
        "account_number": os.getenv("SEPAY_BANK_ACCOUNT", ""),
        "account_holder": os.getenv("SEPAY_ACCOUNT_HOLDER", ""),
        "simulate": simulate_allowed() and order["status"] == "pending",
        "discount": _voucher_value() if order.get("voucher") else 0,
    }


def _voucher_value() -> int:
    from stars import VOUCHER_VALUE

    return VOUCHER_VALUE


def _sale_public() -> dict | None:
    window = sale_window()
    if not window or not sale_percent():
        return None
    return {"percent": window[2], "until": window[1].isoformat()}


@router.get("/api/billing/products")
def list_products():
    return {
        "data": {
            "courses": [{"code": code, **item, "sale_price": course_price(code)} for code, item in PRODUCTS.items()],
            "sale": _sale_public(),
            "addon": {"code": ADDON_CODE, "price": ADDON_PRICE, "step": ADDON_STEP, "max_per_subject": ADDON_MAX_PER_SUBJECT},
            "base_limits": BASE_LIMITS,
            "valid_months": VALID_MONTHS,
        }
    }


@router.get("/api/billing/me")
def my_wallet():
    user_id = current_user_id()
    try:
        info = account(user_id)
        subjects = _subjects_usage(user_id)
    except Exception as error:
        log.warning("Không đọc được dữ liệu gói: %s", error)
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    end = trial_offer_end()
    try:
        unused = _unused_codes(user_id)
    except Exception as error:
        log.warning("Không đọc được activation_codes: %s", error)
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    locked = locked_from(info) and not _owns_pack(user_id)
    return {
        "data": {
            "credits": info["credits"],
            "expires_at": info["expires_at"],
            "purchases": info["purchases"],
            # Giao diện dựa vào has_access để mở trang chủ (đã kích hoạt gói / đang dùng thử / có gói ôn)
            "has_access": not locked,
            "trial": info["trial"],
            "trial_limits": TRIAL_LIMITS if info["trial"] else None,
            "subjects": subjects,
            "locked": locked,
            "trial_offer": {
                "active": trial_offer_active() and not info["trial_used"] and info["purchases"] == 0,
                "ends_at": end.date().isoformat() if end else None,
            },
            "codes": unused,
        }
    }


class OrderRequest(BaseModel):
    product: str = Field(max_length=64)  # course_1/3/5, addon_100, hoặc pack:<mã gói ôn>
    exam_plan_id: str | None = Field(default=None, max_length=64)
    quantity: int = Field(default=1, ge=1, le=ADDON_MAX_PER_SUBJECT)
    # Phiếu giảm 10.000đ đổi bằng sao (stars.py): chỉ dùng cho gói môn
    use_voucher: bool = False


def _new_code() -> str:
    return CODE_PREFIX + "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(8))


@router.post("/api/billing/orders")
def create_order(request: OrderRequest):
    if not os.getenv("SEPAY_BANK_ACCOUNT") and not simulate_allowed():
        raise HTTPException(status_code=503, detail="Chưa cấu hình tài khoản nhận tiền (SEPAY_BANK_ACCOUNT trong .env).")
    user_id = current_user_id()
    plan_id = None
    quantity = 1
    if request.product in PRODUCTS:
        amount = course_price(request.product)
    elif request.product == ADDON_CODE:
        if not request.exam_plan_id:
            raise HTTPException(status_code=400, detail="Hãy chọn môn để nạp thêm.")
        plan = (
            supabase.table("exam_plans").select("id").eq("id", request.exam_plan_id).eq("user_id", user_id)
            .limit(1).execute().data
        )
        if not plan:
            raise HTTPException(status_code=404, detail="Không tìm thấy môn học.")
        if plan_addons(request.exam_plan_id) + request.quantity > ADDON_MAX_PER_SUBJECT:
            raise HTTPException(status_code=400, detail=f"Mỗi môn nạp thêm tối đa {ADDON_MAX_PER_SUBJECT} gói.")
        plan_id = request.exam_plan_id
        quantity = request.quantity
        amount = ADDON_PRICE * quantity
    elif request.product.startswith("pack:"):
        import study_packs

        pack_id = request.product[len("pack:"):]
        pack = study_packs.load_pack(pack_id)
        if not pack:
            raise HTTPException(status_code=404, detail="Không tìm thấy gói ôn.")
        if study_packs.owns_pack(user_id, pack_id):
            raise HTTPException(status_code=400, detail="Bạn đã có gói ôn này rồi.")
        amount = study_packs.pack_price(pack)
    else:
        raise HTTPException(status_code=400, detail="Gói không hợp lệ.")
    use_voucher = bool(request.use_voucher) and request.product in PRODUCTS
    expected = max(1000, amount - _voucher_value()) if use_voucher else amount

    try:
        # Dùng lại đơn đang chờ giống hệt để bấm nhiều lần không sinh nhiều mã
        pending = (
            supabase.table(ORDERS).select("*").eq("user_id", user_id).eq("status", "pending")
            .eq("product", request.product).order("created_at", desc=True).limit(5).execute().data or []
        )
        for order in pending:
            fresh = (_parse_time(order.get("expires_at")) or _now()) > _now() + timedelta(minutes=5)
            if (fresh and order.get("exam_plan_id") == plan_id and int(order.get("quantity") or 1) == quantity
                    and bool(order.get("voucher")) == use_voucher
                    and int(order.get("amount") or 0) == expected):  # giá đổi (hết / bắt đầu sale) thì tạo đơn mới
                return {"data": _public_order(order)}
    except Exception as error:
        log.warning("Lỗi tạo đơn gói: %s", error)
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    voucher = None
    if use_voucher:
        from stars import VOUCHER_VALUE, vouchers

        available = vouchers(user_id)
        if not available:
            raise HTTPException(status_code=400, detail="Bạn chưa có phiếu giảm giá nào còn dùng được.")
        voucher = available[0]
        amount = max(1000, amount - VOUCHER_VALUE)
    try:
        row = {
            "user_id": user_id,
            "email": current_user_email() or None,
            "code": _new_code(),
            "product": request.product,
            "exam_plan_id": plan_id,
            "quantity": quantity,
            "amount": amount,
            "status": "pending",
            "expires_at": (_now() + timedelta(minutes=ORDER_MINUTES)).isoformat(),
        }
        if voucher:
            row["voucher"] = voucher
        created = supabase.table(ORDERS).insert(row).execute().data
    except Exception as error:
        log.warning("Lỗi tạo đơn gói: %s", error)
        if voucher and "voucher" in str(error):
            raise HTTPException(status_code=500, detail="Chưa dùng được phiếu giảm giá: chạy backend/supabase_star_shop.sql rồi thử lại.")
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    return {"data": _public_order(created[0] if created else row)}


@router.get("/api/billing/orders/{code}")
def order_status(code: str):
    rows = (
        supabase.table(ORDERS).select("*").eq("user_id", current_user_id()).eq("code", code.upper())
        .limit(1).execute().data
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn.")
    order = rows[0]
    expires = _parse_time(order.get("expires_at"))
    if order["status"] == "pending" and expires and expires < _now():
        supabase.table(ORDERS).update({"status": "expired"}).eq("code", order["code"]).eq("status", "pending").execute()
        order = {**order, "status": "expired"}
    return {"data": _public_order(order)}


# ============================================================
# Tiền vào (gọi từ webhook SePay trong payments.py)
# ============================================================

def find_order(code: str) -> dict | None:
    rows = supabase.table(ORDERS).select("*").eq("code", code).limit(1).execute().data
    return rows[0] if rows else None


def _grant(order: dict) -> dict:
    """Cấp quyền cho một đơn vừa chuyển sang paid. Trả về {before, after} để gửi thư."""
    user_id = order["user_id"]
    if order["product"] in PRODUCTS:
        before = account(user_id)
        added = PRODUCTS[order["product"]]["credits"]
        current_expiry = _parse_time(before["expires_at"])
        new_expiry = add_months(_now(), VALID_MONTHS)
        if current_expiry and current_expiry > new_expiry:
            new_expiry = current_expiry
        after = {
            "user_id": user_id,
            "credits": before["credits"] + added,
            "expires_at": new_expiry.isoformat(),
            "purchases": before["purchases"] + 1,
            "trial": False,  # đã mua thì hết là bản dùng thử
        }
        supabase.table(ACCOUNTS).upsert(after, on_conflict="user_id").execute()
        return {"kind": "course", "before": before, "after": after, "added": added}

    plan_id = str(order["exam_plan_id"])
    old = plan_addons(plan_id)
    new = min(ADDON_MAX_PER_SUBJECT, old + int(order.get("quantity") or 1))
    supabase.table(ADDONS).upsert({"exam_plan_id": plan_id, "user_id": user_id, "addons": new}, on_conflict="exam_plan_id").execute()
    info = account(user_id)
    supabase.table(ACCOUNTS).upsert(
        {"user_id": user_id, "credits": info["credits"], "expires_at": info["expires_at"], "purchases": info["purchases"] + 1},
        on_conflict="user_id",
    ).execute()
    plan = supabase.table("exam_plans").select("title").eq("id", plan_id).limit(1).execute().data
    return {
        "kind": "addon",
        "subject": (plan[0].get("title") if plan else "") or "Môn học",
        "exam_plan_id": plan_id,
        "addons": new,
        "before": limits_with(old),
        "after": limits_with(new),
    }


def _is_pack(order: dict) -> bool:
    return str(order.get("product") or "").startswith("pack:")


def _grant_pack(order: dict) -> dict:
    """Mở gói ôn soạn sẵn sau khi nhận đủ tiền (gọi lại nhiều lần không tạo trùng)."""
    import study_packs

    pack_id = str(order["product"])[len("pack:"):]
    result = study_packs.grant_pack(str(order["user_id"]), pack_id)
    pack = study_packs.load_pack(pack_id) or {}
    return {
        "kind": "pack",
        "pack_id": pack_id,
        "subject": pack.get("subject") or "Gói ôn",
        "description": pack.get("description") or "",
        "sessions": len(pack.get("sessions") or []),
        "exam_plan_id": (result.get("data") or {}).get("exam_plan_id"),
        "expires_at": (result.get("data") or {}).get("expires_at"),
        "created": bool(result.get("created")),
    }


def _again(order: dict) -> str:
    """SePay gửi lại webhook cho đơn đã paid: bù phần lần trước làm hỏng (mã kích hoạt / mở gói ôn)."""
    if order["product"] in PRODUCTS:
        return _deliver_code(order)
    if _is_pack(order):
        try:
            _grant_pack(order)
        except Exception as error:
            log.warning("Chưa mở được gói ôn cho đơn %s: %s", order["code"], error)
            return f"đơn {order['code']} đã nhận tiền nhưng chưa mở được gói ôn: {error}"
    return f"đơn {order['code']} đã ghi nhận trước đó"


def _note_duplicate(order: dict, transaction_id, amount: int) -> None:
    """Đơn đã trả rồi mà lại nhận thêm một giao dịch khác (người mua chuyển 2 lần): ghi chú để hoàn tiền."""
    note = str(order.get("note") or "")
    mark = f"chuyển trùng {amount}đ (giao dịch {transaction_id})"
    if mark in note:
        return
    log.warning("Đơn %s nhận thêm giao dịch trùng %s, %sđ: cần hoàn tiền", order["code"], transaction_id, amount)
    try:
        supabase.table(ORDERS).update({"note": (note + "; " if note else "") + mark + ", cần hoàn tiền"}).eq("code", order["code"]).execute()
    except Exception as error:
        log.warning("Không ghi được chú thích chuyển trùng cho đơn %s: %s", order["code"], error)


def apply_billing_payment(order: dict, payload: dict) -> str:
    code = order["code"]
    amount = int(payload.get("transferAmount") or 0)
    transaction_id = payload.get("id")
    if order["status"] == "paid":
        if transaction_id and str(transaction_id) != str(order.get("sepay_transaction_id") or ""):
            _note_duplicate(order, transaction_id, amount)
        return _again(order)
    expires = _parse_time(order.get("expires_at"))
    late = order["status"] == "expired" or bool(expires and expires < _now() - timedelta(minutes=5))
    problem = ""
    if amount != int(order["amount"]):
        problem = f"sai số tiền {amount}/{order['amount']}"
    elif order["status"] not in ("pending", "expired"):
        problem = f"đơn đang ở trạng thái {order['status']}"
    elif late and order.get("voucher"):
        # Đơn hết hạn đã trả phiếu giảm giá về cho người mua (có thể đã dùng ở đơn khác): để nhóm xem tay
        problem = "tiền đến sau khi đơn hết hạn, đơn có dùng phiếu giảm giá"
    if problem:
        # Không cấp tự động: để nhóm kiểm tra tay rồi cấp hoặc hoàn tiền
        supabase.table(ORDERS).update({
            "status": "review",
            "sepay_transaction_id": transaction_id,
            "paid_amount": amount,
            "note": problem,
        }).eq("code", code).in_("status", ["pending", "expired"]).execute()
        return f"đơn {code} cần kiểm tra: {problem}"

    # Chỉ đơn còn pending (hoặc hết hạn nhưng tiền đến đủ, đúng mã: webhook trễ, người mua chuyển chậm)
    # mới được chuyển sang paid. Điều kiện trạng thái nằm trong câu update nên SePay gửi trùng chỉ cấp một lần.
    change_row = {"status": "paid", "sepay_transaction_id": transaction_id, "paid_amount": amount, "paid_at": _now().isoformat()}
    if late:
        change_row["note"] = "tiền đến sau khi đơn hết hạn, đủ tiền đúng mã nên cấp tự động"
    updated = (
        supabase.table(ORDERS)
        .update(change_row)
        .eq("code", code)
        .eq("status", order["status"])
        .execute()
        .data
    )
    if not updated:
        return _again(order)

    if order["product"] in PRODUCTS:
        # Gói môn: không cộng lượt ngay, gửi mã kích hoạt 6 ký tự; người mua nhập mã lúc muốn bắt đầu học
        return _deliver_code(order)

    if _is_pack(order):
        try:
            change = _grant_pack(order)
        except Exception as error:
            # Tiền đã nhận: ghi chú để nhóm xử lý; giao diện gọi /activate (đã có đơn paid) sẽ thử mở lại
            log.warning("Chưa mở được gói ôn cho đơn %s: %s", code, error)
            supabase.table(ORDERS).update({"note": f"chưa mở được gói ôn: {str(error)[:200]}"}).eq("code", code).execute()
            return f"đơn {code} đã thanh toán, chưa mở được gói ôn: {error}"
    else:
        change = _grant(order)
    try:
        from billing_mail import send_receipt

        send_receipt(order, change)
        supabase.table(ORDERS).update({"email_sent_at": _now().isoformat()}).eq("code", code).execute()
    except Exception as error:  # gửi thư lỗi không được làm mất quyền đã cấp
        log.warning("Không gửi được thư hoá đơn %s: %s", code, error)
    return f"đơn {code} đã thanh toán"


@router.post("/api/billing/orders/{code}/simulate-paid")
def simulate_paid(code: str):
    """Chạy thử trên máy (BILLING_ALLOW_SIMULATE=true): coi như ngân hàng báo đã nhận đủ tiền."""
    if not simulate_allowed():
        raise HTTPException(status_code=404, detail="Not Found")
    rows = (
        supabase.table(ORDERS).select("*").eq("user_id", current_user_id()).eq("code", code.upper())
        .limit(1).execute().data
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn.")
    note = apply_billing_payment(rows[0], {"id": -random.randint(1, 2**40), "transferAmount": rows[0]["amount"]})
    issued = supabase.table(CODES).select("code").eq("order_code", rows[0]["code"]).limit(1).execute().data
    # Chỉ khi chạy thử trên máy: trả luôn mã để khỏi phải mở Gmail (trên hosting không bao giờ trả mã)
    return {"data": {"note": note, "activation_code": issued[0]["code"] if issued else None,
                     **_public_order(find_order(rows[0]["code"]) or rows[0])}}


# ============================================================
# Bản dùng thử: nhập mã, 1 môn, 7 ngày
# ============================================================

def hash_code(code: str) -> str:
    return hashlib.sha256(_normalize(code).encode("utf-8")).hexdigest()


def _new_activation_code() -> str:
    for _ in range(20):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
        if not supabase.table(CODES).select("code").eq("code", code).limit(1).execute().data:
            return code
    raise HTTPException(status_code=500, detail="Không tạo được mã kích hoạt, thử lại sau.")


def _code_of(order_code: str) -> dict | None:
    rows = supabase.table(CODES).select("*").eq("order_code", order_code).limit(1).execute().data
    return rows[0] if rows else None


def issue_code(order: dict) -> dict:
    """Tạo mã kích hoạt cho đơn gói môn đã trả (gắn với tài khoản mua). Gọi lại cho cùng đơn thì trả mã cũ."""
    existing = _code_of(order["code"])
    if existing:
        return existing
    product = PRODUCTS[order["product"]]
    last_error: Exception | None = None
    for _ in range(5):  # trùng mã (rất hiếm) thì tạo mã khác
        row = {
            "code": _new_activation_code(),
            "user_id": order["user_id"],
            "product": order["product"],
            "credits": product["credits"],
            "order_code": order["code"],
            "expires_at": add_months(_now(), CODE_VALID_MONTHS).isoformat() if CODE_VALID_MONTHS else None,
        }
        try:
            supabase.table(CODES).insert(row).execute()
            return row
        except Exception as error:
            last_error = error
            existing = _code_of(order["code"])  # webhook gửi trùng cùng lúc: đơn đã có mã
            if existing:
                return existing
    raise RuntimeError(f"Không tạo được mã kích hoạt cho đơn {order['code']}: {last_error}")


def _deliver_code(order: dict) -> str:
    """Đơn gói môn đã trả: bảo đảm có mã; mã mới tạo thì gửi thư. Gọi nhiều lần cũng chỉ gửi thư một lần."""
    code = order["code"]
    fresh = _code_of(code) is None
    activation = issue_code(order)
    if not fresh:
        return f"đơn {code} đã có mã kích hoạt"
    try:
        from billing_mail import send_code

        send_code(order, activation)
        supabase.table(ORDERS).update({"email_sent_at": _now().isoformat()}).eq("code", code).execute()
    except Exception as error:  # gửi thư lỗi: mã vẫn còn, xem lại ở mục "Mã của bạn"
        log.warning("Không gửi được thư mã kích hoạt %s: %s", code, error)
    return f"đơn {code} đã thanh toán, đã gửi mã kích hoạt"


def _mask(code: str) -> str:
    return "••••" + code[-2:]


def _unused_codes(user_id: str) -> list[dict]:
    rows = (
        supabase.table(CODES).select("code, product, created_at, expires_at, used_at").eq("user_id", user_id)
        .order("created_at", desc=True).limit(20).execute().data or []
    )
    return [
        {
            "masked": _mask(row["code"]),
            "product": row["product"],
            "name": PRODUCTS.get(row["product"], {}).get("name", "Gói môn"),
            "created_at": row.get("created_at"),
            "expires_at": row.get("expires_at"),
            "used": bool(row.get("used_at")),
        }
        for row in rows
    ]


class RedeemRequest(BaseModel):
    code: str = Field(min_length=4, max_length=16)


def _normalize(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


PROMOS = "trial_promos"
PROMO_REASONS = {
    "missing": "Mã không đúng. Xem lại mã trên poster.",
    "inactive": "Mã dùng thử chung này đã tạm dừng.",
    "expired": "Mã dùng thử chung này đã hết hạn.",
    "full": "Mã {label} đã đủ {max} người dùng. Bạn vẫn có thể mua gói môn để học.",
    "already": "Bạn đã kích hoạt gói dùng thử rồi. Cứ vào học bình thường nhé.",
}


def _promo_of(code: str) -> dict | None:
    """Mã dùng thử chung theo mã người dùng gõ (băm giống trial_codes). Bảng chưa tạo thì coi như không có."""
    try:
        rows = supabase.table(PROMOS).select("*").eq("code_hash", hash_code(code)).limit(1).execute().data
    except Exception:
        return None
    return rows[0] if rows else None


def _promo_public(promo: dict) -> dict:
    left = max(0, int(promo.get("max_uses") or 0) - int(promo.get("used_count") or 0))
    expires = _parse_time(promo.get("expires_at"))
    open_now = bool(promo.get("active")) and not (expires and expires < _now()) and left > 0
    until = _parse_time(promo.get("trial_until"))
    if until and until < _now():
        open_now = False
    return {"code": promo.get("label"), "left": left, "max": int(promo.get("max_uses") or 0),
            "trial_days": int(promo.get("trial_days") or TRIAL_DAYS), "open": open_now and trial_offer_active(),
            # Gói dùng thử từ mã này dùng tới hết ngày này (vd 15/12), kể cả khi chưa đủ số ngày
            "trial_until": until.isoformat() if until else None}


def _redeem_promo(user_id: str, info: dict, promo: dict) -> dict:
    label, max_uses = promo.get("label") or "", int(promo.get("max_uses") or 0)
    if not trial_offer_active():
        raise HTTPException(status_code=400, detail="Đợt dùng thử đã kết thúc. Mua gói môn để học tiếp.")
    if info["trial_used"]:
        raise HTTPException(status_code=400, detail=(
            "Gói dùng thử của bạn đã hết hạn nên không nhập mã dùng thử được nữa. Mua gói môn để học tiếp nhé."
            if info.get("expired") else "Bạn đã kích hoạt gói dùng thử rồi. Cứ vào học bình thường nhé."))
    if info["purchases"] > 0:
        raise HTTPException(status_code=400, detail="Bạn đã kích hoạt gói rồi nên không cần nhập mã dùng thử nữa. Cứ vào học bình thường nhé.")
    result = supabase.rpc("claim_trial_promo", {
        "p_hash": promo["code_hash"], "p_user": user_id, "p_email": current_user_email().strip().lower() or None,
    }).execute().data or {}
    if isinstance(result, list):
        result = result[0] if result else {}
    if not result.get("ok"):
        reason = result.get("reason") or "missing"
        message = PROMO_REASONS.get(reason, PROMO_REASONS["missing"]).format(label=label, max=max_uses)
        raise HTTPException(status_code=409 if reason == "full" else 400, detail=message)
    days = int(result.get("trial_days") or promo.get("trial_days") or TRIAL_DAYS)
    end = _now() + timedelta(days=days)
    until = _parse_time(result.get("trial_until") or promo.get("trial_until"))
    if until and until < end:
        end = until  # vd mã STARLY: dùng thử tới hết 15/12/2026
    expires_at = end.isoformat()
    try:
        supabase.table(ACCOUNTS).upsert(
            {"user_id": user_id, "credits": 1, "expires_at": expires_at, "purchases": 0, "trial": True,
             "trial_used_at": _now().isoformat()},
            on_conflict="user_id",
        ).execute()
    except Exception:
        # Mở dùng thử lỗi: trả lại lượt để không mất suất
        try:
            supabase.rpc("release_trial_promo", {"p_hash": promo["code_hash"], "p_user": user_id}).execute()
        except Exception:
            log.warning("Không trả lại được lượt mã chung %s cho %s", label, user_id)
        raise
    return {"kind": "trial", "added": 1, "credits": 1, "expires_at": expires_at, "trial_limits": TRIAL_LIMITS,
            "promo": {"code": label, "rank": result.get("rank"), "left": result.get("left"), "max": result.get("max")}}


@router.get("/api/billing/promo")
def promo_status(code: str):
    """Mã dùng thử chung còn bao nhiêu lượt (khung nhập mã hiện "Còn 63/100 lượt")."""
    promo = _promo_of(_normalize(code)) if 4 <= len(_normalize(code)) <= 16 else None
    if not promo:
        raise HTTPException(status_code=404, detail="Không có mã dùng thử chung này.")
    return {"data": _promo_public(promo)}


@router.post("/api/billing/redeem")
def redeem_code(request: RedeemRequest):
    """Nhập mã: mã gói đã mua (cộng lượt, gia hạn 6 tháng) hoặc mã dùng thử (1 lượt, 7 ngày)."""
    user_id = current_user_id()
    code = _normalize(request.code)
    info = _account_or_setup_error(user_id)

    rows = supabase.table(CODES).select("*").eq("code", code).limit(1).execute().data
    if rows:
        activation = rows[0]
        owner = str(activation["user_id"])
        # Mã quà tặng gửi cho người chưa có tài khoản (06/12/2026): gắn với Gmail ("email:..."),
        # ai đăng nhập đúng Gmail đó thì nhập được
        # "any": mã tặng không gắn tài khoản, ai nhập trước thì được (chỉ một lần)
        if owner == "any":
            pass
        elif owner.startswith("email:"):
            if owner[6:].strip().lower() != current_user_email().strip().lower():
                raise HTTPException(status_code=403, detail="Mã này được tặng cho một Gmail khác. Hãy đăng nhập đúng Gmail đã nhận thư.")
        elif owner != user_id:
            raise HTTPException(status_code=403, detail="Mã này thuộc tài khoản khác. Mỗi mã chỉ dùng cho tài khoản đã mua.")
        if activation.get("used_at"):
            raise HTTPException(status_code=400, detail="Mã này đã được kích hoạt rồi.")
        expires = _parse_time(activation.get("expires_at"))
        if expires and expires < _now():
            raise HTTPException(status_code=400, detail="Mã đã quá hạn nhập (6 tháng kể từ ngày mua). Liên hệ hỗ trợ kèm mã đơn.")
        # Chỉ một lần kích hoạt: cập nhật khi used_at còn trống
        taken = (
            supabase.table(CODES).update({"used_at": _now().isoformat(), "user_id": user_id})
            .eq("code", code).is_("used_at", "null").execute().data
        )
        if not taken:
            raise HTTPException(status_code=400, detail="Mã này đã được kích hoạt rồi.")
        change = _grant({"user_id": user_id, "product": activation["product"]})
        return {
            "data": {
                "kind": "course",
                "product": activation["product"],
                "name": PRODUCTS[activation["product"]]["name"],
                "added": change["added"],
                "credits": change["after"]["credits"],
                "expires_at": change["after"]["expires_at"],
            }
        }

    # Mã dùng thử CHUNG (09/12/2026, vd STARLY · 100 người đầu tiên): kiểm tra tài khoản trước để không tốn lượt
    promo = _promo_of(code)
    if promo:
        return {"data": _redeem_promo(user_id, info, promo)}

    # Không phải mã gói: thử như mã dùng thử
    demo_code = _normalize(os.getenv("TRIAL_DEMO_CODE") or "")
    is_demo = bool(demo_code) and code == demo_code
    trial = None if is_demo else (supabase.table(TRIALS).select("*").eq("code_hash", hash_code(code)).limit(1).execute().data or [None])[0]
    if not is_demo and not trial:
        raise HTTPException(status_code=400, detail="Mã không đúng. Xem lại mã trong Gmail.")
    if not trial_offer_active():
        raise HTTPException(status_code=400, detail="Đợt dùng thử đã kết thúc. Mua gói môn để học tiếp.")
    if info["trial_used"]:
        raise HTTPException(status_code=400, detail=(
            "Gói dùng thử của bạn đã hết hạn nên không nhập mã dùng thử được nữa. Mua gói môn để học tiếp nhé."
            if info.get("expired") else "Bạn đã kích hoạt gói dùng thử rồi. Cứ vào học bình thường nhé."))
    if info["purchases"] > 0:
        raise HTTPException(status_code=400, detail="Bạn đã kích hoạt gói rồi nên không cần nhập mã dùng thử nữa. Cứ vào học bình thường nhé.")
    if trial:
        owner = (trial.get("email") or "").strip().lower()
        if owner and owner != current_user_email().strip().lower():
            raise HTTPException(
                status_code=403,
                detail="Mã dùng thử này dành cho Gmail khác. Hãy đăng nhập đúng Gmail bạn đã điền khi đăng ký nhận mã.",
            )
        expires = _parse_time(trial.get("expires_at"))
        if trial.get("used_by") or (expires and expires < _now()):
            raise HTTPException(status_code=400, detail="Mã dùng thử này đã được dùng hoặc đã hết hạn.")
        taken = (
            supabase.table(TRIALS).update({"used_by": user_id, "used_at": _now().isoformat()})
            .eq("code_hash", trial["code_hash"]).is_("used_by", "null").execute().data
        )
        if not taken:
            raise HTTPException(status_code=400, detail="Mã dùng thử này đã được dùng hoặc đã hết hạn.")

    expires_at = (_now() + timedelta(days=TRIAL_DAYS)).isoformat()
    supabase.table(ACCOUNTS).upsert(
        {"user_id": user_id, "credits": 1, "expires_at": expires_at, "purchases": 0, "trial": True,
         "trial_used_at": _now().isoformat()},
        on_conflict="user_id",
    ).execute()
    return {"data": {"kind": "trial", "added": 1, "credits": 1, "expires_at": expires_at, "trial_limits": TRIAL_LIMITS}}


# ============================================================
# Trừ lượt khi tạo môn, hạn mức theo môn / bản dùng thử
# ============================================================

CHARGES = "plan_credits"
NO_CREDIT = "Bạn đã dùng hết lượt tạo môn. Mua gói môn (nút gói cạnh chuông thông báo) để tạo thêm môn."


def enforce_enabled() -> bool:
    """BILLING_ENFORCE=false để tạm tắt việc trừ lượt / chặn (mặc định bật)."""
    return os.getenv("BILLING_ENFORCE", "true").strip().lower() not in {"0", "false", "no"}


def plan_charge(exam_plan_id: str) -> dict | None:
    rows = supabase.table(CHARGES).select("*").eq("exam_plan_id", str(exam_plan_id)).limit(1).execute().data
    return rows[0] if rows else None


def _account_or_setup_error(user_id: str) -> dict:
    try:
        return account(user_id)
    except Exception as error:
        log.warning("Không đọc được billing_accounts: %s", error)
        raise HTTPException(status_code=500, detail=SETUP_HINT)


def require_credit(user_id: str, exam_plan_id: str | None = None) -> None:
    """Chặn trước khi gọi AI nếu môn chưa trừ lượt và tài khoản hết lượt (402)."""
    if not enforce_enabled():
        return
    if exam_plan_id and plan_charge(exam_plan_id):
        return
    if _account_or_setup_error(user_id)["credits"] <= 0:
        raise HTTPException(status_code=402, detail=NO_CREDIT)


def consume_credit(user_id: str, exam_plan_id: str) -> None:
    """Trừ 1 lượt khi AI bắt đầu soạn bài cho môn (mỗi môn trừ một lần, kể cả môn nhiều file)."""
    if not enforce_enabled() or plan_charge(exam_plan_id):
        return
    info = _account_or_setup_error(user_id)
    if info["credits"] <= 0:
        raise HTTPException(status_code=402, detail=NO_CREDIT)
    try:
        # Khoá chính exam_plan_id: hai file của cùng môn phân tích song song thì chỉ một lần trừ
        supabase.table(CHARGES).insert(
            {"exam_plan_id": str(exam_plan_id), "user_id": user_id, "trial": info["trial"], "created_at": _now().isoformat()}
        ).execute()
    except Exception as error:
        if plan_charge(exam_plan_id):
            return
        raise HTTPException(status_code=500, detail=f"{SETUP_HINT} ({str(error)[:120]})")
    supabase.table(ACCOUNTS).upsert(
        {"user_id": user_id, "credits": info["credits"] - 1, "expires_at": info["expires_at"], "purchases": info["purchases"],
         "trial": info["trial"]},
        on_conflict="user_id",
    ).execute()


def refund_credit(user_id: str, exam_plan_id: str) -> None:
    """Tạo môn lỗi (chưa có buổi học, xoá qua /abandon): hoàn lượt đã trừ."""
    charge = plan_charge(exam_plan_id)
    if not charge:
        return
    deleted = supabase.table(CHARGES).delete().eq("exam_plan_id", str(exam_plan_id)).execute().data
    if not deleted:
        return
    info = account(user_id)
    supabase.table(ACCOUNTS).upsert(
        {"user_id": user_id, "credits": info["credits"] + 1, "expires_at": info["expires_at"], "purchases": info["purchases"],
         "trial": info["trial"]},
        on_conflict="user_id",
    ).execute()


def is_trial_plan(user_id: str, exam_plan_id: str | None) -> bool:
    """Môn đã trừ lượt dùng thử, hoặc môn đang tạo khi tài khoản là bản dùng thử."""
    if not enforce_enabled():
        return False
    try:
        charge = plan_charge(exam_plan_id) if exam_plan_id else None
        if charge:
            return bool(charge.get("trial"))
        return account(user_id)["trial"]
    except Exception as error:
        log.warning("Không đọc được dữ liệu gói: %s", error)
        return False


def effective_limits(user_id: str, exam_plan_id: str | None) -> dict:
    """Hạn mức thật của môn: bản dùng thử 30 trang / 1 file / 5 buổi; gói môn 300 / 5 / 50 (+ gói nạp)."""
    if is_trial_plan(user_id, exam_plan_id):
        return {key: TRIAL_LIMITS[key] for key in ("pages", "files", "sessions")}
    return plan_limits(exam_plan_id)


def max_file_bytes(user_id: str, exam_plan_id: str | None = None) -> int:
    megabytes = TRIAL_LIMITS["file_mb"] if is_trial_plan(user_id, exam_plan_id) else 50
    return megabytes * 1024 * 1024


def full_access(user_id: str) -> bool:
    """Đã mua gói (không phải dùng thử): mở mindmap, bộ flashcard tự tải."""
    if not enforce_enabled():
        return True
    try:
        info = account(user_id)
    except Exception:
        return False
    return info["purchases"] > 0 and not info["trial"] and not info["expired"]
