"""Kiểm thử thanh toán SePay với Supabase giả trong bộ nhớ. Chạy: python test_payments.py"""

import hashlib
import hmac
import json
import os
import time
from datetime import datetime, timedelta, timezone

os.environ["SEPAY_WEBHOOK_SECRET"] = "test-secret"
os.environ["SEPAY_BANK_ACCOUNT"] = "0000000000"
os.environ["PRO_PRICE"] = "49000"
os.environ["PRO_DAYS"] = "30"

from fastapi.testclient import TestClient

import main
import payments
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
payments.supabase = db
mindmaps._read_account = lambda: {}


def signed(payload, secret="test-secret", ts=None):
    body = json.dumps(payload).encode()
    ts = str(ts or int(time.time()))
    sig = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return body, {"X-SePay-Signature": sig, "X-SePay-Timestamp": ts, "Content-Type": "application/json"}


# Webhook đi qua middleware thật (không cần token); các API khác gọi thẳng hàm vì cần người dùng
client = TestClient(main.app)

def hook(payload, **kw):
    body, headers = signed(payload, **kw)
    return client.post("/api/payments/sepay-webhook", content=body, headers=headers)


assert mindmaps.get_user_plan() == "free"

order = payments.checkout()
code = order["code"]
assert code.startswith("SP") and len(code) == 10 and order["amount"] == 49000
assert "acc=0000000000" in order["qr_url"] and f"des={code}" in order["qr_url"]
assert payments.checkout()["code"] == code, "bấm lại phải dùng lại đơn đang chờ"

tx = {"id": 1001, "transferType": "in", "code": code, "content": f"{code} chuyen tien", "transferAmount": 49000}

# Sai chữ ký / chữ ký cũ / thiếu chữ ký → 401, không ghi nhận
assert hook(tx, secret="sai").status_code == 401
assert hook(tx, ts=int(time.time()) - 1000).status_code == 401
assert client.post("/api/payments/sepay-webhook", json=tx).status_code == 401
assert payments.payment_status(code)["status"] == "pending"

# Tiền ra và chuyển thiếu → nhận (200) nhưng không bật Pro
assert hook({**tx, "transferType": "out"}).json() == {"success": True}
assert payments.apply_payment({**tx, "transferAmount": 10000}).endswith("chuyển thiếu: 10000/49000")
assert payments.payment_status(code)["status"] == "pending"
assert mindmaps.get_user_plan() == "free"

# Không có trường code (chưa cấu hình mã thanh toán) → vẫn đọc được từ nội dung chuyển khoản
response = hook({**tx, "code": None, "content": f"MBVCB.123 {code.lower()} FT26"})
assert response.status_code == 200 and response.json() == {"success": True}
status = payments.payment_status(code)
assert status["status"] == "paid"
until = datetime.fromisoformat(status["pro_until"])
assert timedelta(days=29) < until - datetime.now(timezone.utc) <= timedelta(days=30)
assert mindmaps.get_user_plan() == "pro"

# SePay gửi lại cùng giao dịch → vẫn trả success, không đổi gì
before = dict(db.rows[0])
assert hook(tx).json() == {"success": True}
assert db.rows[0] == before

# Mua thêm khi còn hạn → cộng dồn từ hạn cũ
code2 = payments.checkout()["code"]
assert code2 != code
assert payments.apply_payment({**tx, "id": 1002, "code": code2}) == f"đơn {code2} đã thanh toán"
until2 = datetime.fromisoformat(payments.payment_status(code2)["pro_until"])
assert abs((until2 - until) - timedelta(days=30)) < timedelta(seconds=5)

# Hết hạn → về free
for row in db.rows:
    row["pro_until"] = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
assert mindmaps.get_user_plan() == "free"

summary = payments.my_payments()
assert summary["plan"] == "free" and summary["price"] == 49000
assert [o["status"] for o in summary["orders"]] == ["paid", "paid"]
assert summary["ready"] == {"bank_account": True, "webhook_secret": True}
assert "user_id" not in summary["orders"][0]

print("test_payments: OK")
