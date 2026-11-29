"""
Thanh toán gói Pro bằng chuyển khoản qua SePay.

- POST /api/payments/checkout        tạo (hoặc dùng lại) đơn chờ thanh toán, trả QR chuyển khoản
- GET  /api/payments/{code}          trạng thái đơn (giao diện hỏi lại vài giây một lần)
- POST /api/payments/sepay-webhook   SePay báo có tiền vào (không cần đăng nhập, xác thực HMAC)

Mỗi đơn có mã riêng "SP" + 8 ký tự (chữ in hoa và số). Trên my.sepay.vn cấu hình mã
thanh toán tiền tố SP, hậu tố 8-8, loại "Số và chữ" để SePay bóc mã vào trường `code`.
Cần chạy backend/supabase_payments.sql.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import string
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from supabase_client import supabase
from auth import current_user_id

router = APIRouter()
# logging thay cho print: console Windows không in được tiếng Việt thì print ném lỗi làm webhook trả 500
log = logging.getLogger("payments")

TABLE = "payment_orders"
CODE_PREFIX = "SP"
CODE_PATTERN = re.compile(r"SP[A-Z0-9]{8}")
SIGNATURE_MAX_AGE = 300  # giây, theo hướng dẫn chống gửi lại của SePay
SETUP_HINT = "Supabase chưa có bảng payment_orders. Chạy backend/supabase_payments.sql rồi thử lại."


def _price() -> int:
    return int(os.getenv("PRO_PRICE", "49000"))


def _pro_days() -> int:
    # 0 = dùng vĩnh viễn
    return int(os.getenv("PRO_DAYS", "30"))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_time(value) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def _paid_orders(user_id: str) -> list[dict]:
    return (
        supabase.table(TABLE).select("*").eq("user_id", user_id).eq("status", "paid").execute().data
        or []
    )


def pro_until(user_id: str) -> tuple[bool, datetime | None]:
    """(đang có Pro, hạn dùng). Hạn None nghĩa là vĩnh viễn."""
    latest: datetime | None = None
    for order in _paid_orders(user_id):
        until = _parse_time(order.get("pro_until"))
        if until is None:
            return True, None
        latest = until if latest is None or until > latest else latest
    return (latest is not None and latest > _now()), latest


def has_paid_pro(user_id: str) -> bool:
    try:
        return pro_until(user_id)[0]
    except Exception as error:  # chưa tạo bảng thì coi như chưa trả tiền, không làm hỏng trang
        log.warning("Không đọc được payment_orders: %s", error)
        return False


def _qr_url(code: str, amount: int) -> str:
    params = {
        "acc": os.getenv("SEPAY_BANK_ACCOUNT", ""),
        "bank": os.getenv("SEPAY_BANK_NAME", "MBBank"),
        "amount": amount,
        "des": code,
    }
    return "https://vietqr.app/img?" + urlencode(params)


def _public(order: dict) -> dict:
    return {
        "code": order["code"],
        "amount": order["amount"],
        "status": order["status"],
        "pro_until": order.get("pro_until"),
        "bank_name": os.getenv("SEPAY_BANK_NAME", "MBBank"),
        "account_number": os.getenv("SEPAY_BANK_ACCOUNT", ""),
        "account_holder": os.getenv("SEPAY_ACCOUNT_HOLDER", ""),
        "qr_url": _qr_url(order["code"], order["amount"]),
    }


@router.post("/api/payments/checkout")
def checkout():
    if not os.getenv("SEPAY_BANK_ACCOUNT"):
        raise HTTPException(status_code=503, detail="Chưa cấu hình tài khoản nhận tiền (SEPAY_BANK_ACCOUNT trong .env).")
    user_id = current_user_id()
    amount = _price()
    try:
        pending = (
            supabase.table(TABLE).select("*").eq("user_id", user_id).eq("status", "pending")
            .order("created_at", desc=True).limit(1).execute().data
        )
        # Dùng lại đơn đang chờ (cùng giá) để người dùng bấm nhiều lần không sinh nhiều mã
        if pending and pending[0]["amount"] == amount:
            return _public(pending[0])
        code = CODE_PREFIX + "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(8))
        row = {"user_id": user_id, "code": code, "amount": amount, "status": "pending"}
        created = supabase.table(TABLE).insert(row).execute().data
    except Exception as error:
        log.warning("Lỗi tạo đơn thanh toán: %s", error)
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    return _public(created[0] if created else row)


@router.get("/api/payments")
def my_payments():
    from mindmaps import get_user_plan  # nhập trong hàm: mindmaps nhập module này

    user_id = current_user_id()
    try:
        orders = (
            supabase.table(TABLE).select("*").eq("user_id", user_id)
            .order("created_at", desc=True).limit(20).execute().data or []
        )
        _, until = pro_until(user_id)
    except Exception as error:
        log.warning("Không đọc được payment_orders: %s", error)
        raise HTTPException(status_code=500, detail=SETUP_HINT)
    return {
        "plan": get_user_plan(),
        "pro_until": until.isoformat() if until else None,
        "price": _price(),
        "days": _pro_days(),
        "orders": [
            {key: order.get(key) for key in ("code", "amount", "status", "paid_amount", "paid_at", "created_at")}
            for order in orders
        ],
        # Cho trang Cài đặt báo thiếu cấu hình nào (không lộ giá trị bí mật)
        "ready": {
            "bank_account": bool(os.getenv("SEPAY_BANK_ACCOUNT")),
            "webhook_secret": bool(os.getenv("SEPAY_WEBHOOK_SECRET")),
        },
    }


@router.get("/api/payments/{code}")
def payment_status(code: str):
    rows = (
        supabase.table(TABLE).select("*").eq("user_id", current_user_id()).eq("code", code.upper())
        .limit(1).execute().data
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn thanh toán.")
    return _public(rows[0])


def _valid_signature(body: bytes, signature: str, timestamp: str) -> bool:
    secret = os.getenv("SEPAY_WEBHOOK_SECRET", "")
    if not secret or not timestamp.isdigit():
        return False
    if abs(time.time() - int(timestamp)) > SIGNATURE_MAX_AGE:
        return False
    expected = "sha256=" + hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def _ok(note: str = "") -> JSONResponse:
    # SePay chỉ coi là nhận được khi trả 200 + {"success": true}; mọi trường hợp đã xử lý xong đều trả thế
    if note:
        log.warning("SePay webhook: %s", note)
    return JSONResponse({"success": True})


def apply_payment(payload: dict) -> str:
    """Ghi nhận một giao dịch SePay. Trả về ghi chú ngắn (để log và kiểm thử)."""
    if payload.get("transferType") != "in":
        return "bỏ qua tiền ra"
    transaction_id = payload.get("id")
    content = str(payload.get("code") or payload.get("content") or "").upper()
    match = CODE_PATTERN.search(content)
    if not transaction_id or not match:
        return "không có mã thanh toán"
    code = match.group(0)

    rows = supabase.table(TABLE).select("*").eq("code", code).limit(1).execute().data
    if not rows:
        # Đơn gói môn / gói nạp (billing.py) dùng chung mã SP và webhook này
        from billing import apply_billing_payment, find_order

        billing_order = find_order(code)
        if billing_order:
            return apply_billing_payment(billing_order, payload)
        return f"không có đơn {code}"
    order = rows[0]
    if order["status"] == "paid":
        return f"đơn {code} đã ghi nhận trước đó"
    amount = int(payload.get("transferAmount") or 0)
    if amount < int(order["amount"]):
        return f"đơn {code} chuyển thiếu: {amount}/{order['amount']}"

    days = _pro_days()
    until = None
    if days > 0:
        active, current = pro_until(order["user_id"])
        start = current if active and current else _now()
        until = (start + timedelta(days=days)).isoformat()

    # Chỉ cập nhật khi đơn còn pending: hai lần SePay gửi lại cùng lúc thì chỉ một lần ăn
    updated = (
        supabase.table(TABLE)
        .update({
            "status": "paid",
            "sepay_transaction_id": transaction_id,
            "paid_amount": amount,
            "paid_at": _now().isoformat(),
            "pro_until": until,
        })
        .eq("code", code)
        .eq("status", "pending")
        .execute()
        .data
    )
    return f"đơn {code} đã thanh toán" if updated else f"đơn {code} đã ghi nhận trước đó"


@router.post("/api/payments/sepay-webhook")
async def sepay_webhook(request: Request):
    body = await request.body()
    if not _valid_signature(
        body,
        request.headers.get("x-sepay-signature", ""),
        request.headers.get("x-sepay-timestamp", ""),
    ):
        return JSONResponse(status_code=401, content={"success": False, "message": "Invalid signature"})
    try:
        payload = json.loads(body)
    except ValueError:
        return JSONResponse(status_code=400, content={"success": False, "message": "Webhook phải gửi dạng JSON"})
    try:
        return _ok(apply_payment(payload))
    except Exception as error:
        # Trả lỗi để SePay gửi lại sau, tránh mất tiền đã chuyển
        log.exception("Lỗi xử lý webhook SePay: %s", error)
        return JSONResponse(status_code=500, content={"success": False})
