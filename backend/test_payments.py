"""Kiểm thử webhook SePay (gói Pro cũ đã bỏ: mọi đơn đi qua billing.py). Chạy: python test_payments.py"""

import hashlib
import hmac
import json
import os
import time
from datetime import datetime, timedelta, timezone

os.environ["SEPAY_WEBHOOK_SECRET"] = "test-secret"
os.environ["SEPAY_BANK_ACCOUNT"] = "0000000000"

from fastapi.testclient import TestClient

import main
import payments
import billing
import mindmaps
from auth import _current_user

U1 = "00000000-0000-0000-0000-0000000000u1"
_current_user.set({"id": U1, "email": "u1@test"})


class FakeQuery:
    def __init__(self, rows):
        self.rows, self.filters, self.op, self.payload = rows, [], "select", None

    def select(self, *_):
        return self

    def eq(self, key, value):
        self.filters.append(lambda row: str(row.get(key)) == str(value))
        return self

    def order(self, *_, **__):
        return self

    def limit(self, *_):
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def execute(self):
        if self.op == "insert":
            row = {"created_at": datetime.now(timezone.utc).isoformat(), "pro_until": None, **self.payload}
            self.rows.append(row)
            return type("R", (), {"data": [dict(row)]})
        matched = [row for row in self.rows if all(f(row) for f in self.filters)]
        if self.op == "update":
            for row in matched:
                row.update(self.payload)
        return type("R", (), {"data": [dict(row) for row in matched]})


class FakeSupabase:
    def __init__(self):
        self.rows = []

    def table(self, _name):
        return FakeQuery(self.rows)


db = FakeSupabase()
billing.supabase = db
billing.current_user_email = lambda: "u1@test"
sent = []
import billing_mail
billing_mail.send_email = lambda *a: sent.append(a)


def signed(payload, secret="test-secret", ts=None):
    body = json.dumps(payload).encode()
    ts = str(ts or int(time.time()))
    sig = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return body, {"X-SePay-Signature": sig, "X-SePay-Timestamp": ts, "Content-Type": "application/json"}


# Webhook đi qua middleware thật (không cần token)
client = TestClient(main.app)


def hook(payload, **kw):
    body, headers = signed(payload, **kw)
    return client.post("/api/payments/sepay-webhook", content=body, headers=headers)


# Gói Pro cũ đã bỏ: không còn API tạo đơn Pro
assert not hasattr(payments, "checkout") and not hasattr(payments, "has_paid_pro")
assert "acc=0000000000" in payments._qr_url("SPABCDEFGH", 59000) and "des=SPABCDEFGH" in payments._qr_url("SPABCDEFGH", 59000)

order = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
code = order["code"]
tx = {"id": 1001, "transferType": "in", "code": code, "content": f"{code} chuyen tien", "transferAmount": order["amount"]}

# Sai chữ ký / chữ ký cũ / thiếu chữ ký → 401, không ghi nhận
assert hook(tx, secret="sai").status_code == 401
assert hook(tx, ts=int(time.time()) - 1000).status_code == 401
assert client.post("/api/payments/sepay-webhook", json=tx).status_code == 401
assert billing.find_order(code)["status"] == "pending"

# Tiền ra / không có mã / mã lạ → bỏ qua (200)
assert payments.apply_payment({**tx, "transferType": "out"}) == "bỏ qua tiền ra"
assert payments.apply_payment({**tx, "code": "", "content": "chuyen tien"}) == "không có mã thanh toán"
assert payments.apply_payment({**tx, "code": "SPZZZZZZZZ", "content": ""}) == "không có đơn SPZZZZZZZZ"

# Đúng chữ ký, đúng số tiền → đơn gói môn paid
response = hook(tx)
assert response.status_code == 200 and response.json() == {"success": True}
assert billing.find_order(code)["status"] == "paid"
# SePay gửi lại cùng giao dịch → vẫn 200, không đổi gì
assert hook(tx).status_code == 200

print("test_payments: OK")
