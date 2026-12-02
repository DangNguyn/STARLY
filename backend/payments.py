"""
Webhook SePay: ngân hàng báo có tiền vào → ghi nhận đơn mua gói (billing.py).

- POST /api/payments/sepay-webhook   SePay báo có tiền vào (không cần đăng nhập, xác thực HMAC)

Gói Pro cũ (payment_orders, /api/payments/checkout) đã bỏ ngày 03/12/2026: mua theo gói môn / gói nạp /
gói ôn soạn sẵn đều đi qua billing.py. Mỗi đơn có mã "SP" + 8 ký tự; trên my.sepay.vn cấu hình mã thanh toán
tiền tố SP, hậu tố 8-8, loại "Số và chữ" để SePay bóc mã vào trường `code`.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import re
import time
from urllib.parse import urlencode

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

router = APIRouter()
# logging thay cho print: console Windows không in được tiếng Việt thì print ném lỗi làm webhook trả 500
log = logging.getLogger("payments")

CODE_PATTERN = re.compile(r"SP[A-Z0-9]{8}")
SIGNATURE_MAX_AGE = 300  # giây, theo hướng dẫn chống gửi lại của SePay


def _qr_url(code: str, amount: int) -> str:
    """Ảnh QR VietQR chuyển khoản (billing.py dùng cho mọi đơn)."""
    params = {
        "acc": os.getenv("SEPAY_BANK_ACCOUNT", ""),
        "bank": os.getenv("SEPAY_BANK_NAME", "MBBank"),
        "amount": amount,
        "des": code,
    }
    return "https://vietqr.app/img?" + urlencode(params)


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

    from billing import apply_billing_payment, find_order

    order = find_order(code)
    if not order:
        return f"không có đơn {code}"
    return apply_billing_payment(order, payload)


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
