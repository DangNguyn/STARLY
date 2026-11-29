"""Kiểm thử gói môn / gói nạp với Supabase giả trong bộ nhớ. Chạy: python test_billing.py"""

import os
from datetime import datetime, timedelta, timezone

os.environ["SEPAY_BANK_ACCOUNT"] = "0000000000"
os.environ["APP_URL"] = "https://studypilot.test"  # tên miền thật: giả lập tự tắt

import billing
import billing_mail
from auth import _current_user

U1 = "user-1"
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.op, self.payload, self.conflict = [], "select", None, None

    @property
    def rows(self):
        return self.db.tables.setdefault(self.name, [])

    def select(self, *_):
        return self

    def eq(self, key, value):
        self.filters.append(lambda row: str(row.get(key)) == str(value))
        return self

    def in_(self, key, values):
        values = {str(value) for value in values}
        self.filters.append(lambda row: str(row.get(key)) in values)
        return self

    def is_(self, key, value):
        self.filters.append(lambda row: row.get(key) is None if value == "null" else row.get(key) == value)
        return self

    def order(self, *_, **__):
        return self

    def limit(self, *_):
        return self

    def delete(self):
        self.op = "delete"
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def upsert(self, payload, on_conflict=None):
        self.op, self.payload, self.conflict = "upsert", payload, on_conflict
        return self

    def execute(self):
        result = type("R", (), {})
        if self.op == "insert":
            key = {"plan_credits": "exam_plan_id", "billing_orders": "code"}.get(self.name)
            if key and any(row.get(key) == self.payload.get(key) for row in self.rows):
                raise RuntimeError("duplicate key")
            row = {"created_at": datetime.now(timezone.utc).isoformat(), **self.payload}
            self.rows.append(row)
            result.data = [dict(row)]
            return result
        if self.op == "upsert":
            key = self.conflict
            existing = next((row for row in self.rows if row.get(key) == self.payload.get(key)), None)
            if existing:
                existing.update(self.payload)
            else:
                self.rows.append(dict(self.payload))
            result.data = [dict(self.payload)]
            return result
        matched = [row for row in self.rows if all(check(row) for check in self.filters)]
        if self.op == "insert_conflict":
            pass
        if self.op == "delete":
            for row in matched:
                self.rows.remove(row)
            result.data = [dict(row) for row in matched]
            return result
        if self.op == "update":
            for row in matched:
                row.update(self.payload)
        result.data = [dict(row) for row in matched]
        return result


class FakeSupabase:
    def __init__(self):
        self.tables = {}

    def table(self, name):
        return FakeQuery(self, name)


db = FakeSupabase()
billing.supabase = db
db.tables["exam_plans"] = [{"id": "plan-1", "user_id": U1, "title": "Kinh tế vi mô", "created_at": "2026-11-01"}]

sent = []
billing_mail.send_email = lambda to, subject, html_body, text_body: sent.append((to, subject, html_body))


def pay(order, amount=None, txn=1):
    return billing.apply_billing_payment(billing.find_order(order["code"]), {"id": txn, "transferAmount": amount or order["amount"]})


# 1. Ví mới: 0 lượt, môn có hạn mức gốc
wallet = billing.my_wallet()["data"]
assert wallet["credits"] == 0 and wallet["subjects"][0]["limit"] == {"pages": 300, "files": 5, "sessions": 50}

# 2. Mua gói 3 môn: giá do máy chủ tính, cộng 3 lượt, gia hạn 6 tháng, gửi thư
order = billing.create_order(billing.OrderRequest(product="course_3"))["data"]
assert order["amount"] == 159000 and order["status"] == "pending" and order["qr_url"]
assert pay(order).endswith("đã thanh toán")
wallet = billing.my_wallet()["data"]
assert wallet["credits"] == 3 and wallet["purchases"] == 1
expires = datetime.fromisoformat(wallet["expires_at"])
assert timedelta(days=170) < expires - datetime.now(timezone.utc) < timedelta(days=190)
assert sent and sent[-1][0] == "nguyen.test@gmail.com" and "Gói 3 môn" in sent[-1][1]
assert "3 lượt tạo môn" in sent[-1][2] and "studypilot.test/brand/pilot-wave.png" in sent[-1][2]

# 3. SePay gửi trùng: không cộng thêm, không gửi thư lần 2
count = len(sent)
assert "trước đó" in pay(order, txn=1)
assert billing.my_wallet()["data"]["credits"] == 3 and len(sent) == count

# 4. Chuyển sai số tiền: không cấp, đơn vào review
wrong = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
assert "cần kiểm tra" in pay(wrong, amount=50000, txn=2)
assert billing.find_order(wrong["code"])["status"] == "review"
assert billing.my_wallet()["data"]["credits"] == 3

# 5. Gói nạp: +100 trang, +2 file, +25 buổi cho đúng môn; tối đa 2 gói
addon = billing.create_order(billing.OrderRequest(product="addon_100", exam_plan_id="plan-1", quantity=1))["data"]
assert addon["amount"] == 29000
assert pay(addon, txn=3).endswith("đã thanh toán")
subject = billing.my_wallet()["data"]["subjects"][0]
assert subject["addons"] == 1 and subject["limit"] == {"pages": 400, "files": 7, "sessions": 75}
assert billing.plan_limits("plan-1")["pages"] == 400
assert "Kinh tế vi mô" in sent[-1][1] and "400" in sent[-1][2]
try:
    billing.create_order(billing.OrderRequest(product="addon_100", exam_plan_id="plan-1", quantity=2))
    raise AssertionError("phải chặn quá 2 gói nạp")
except Exception as error:
    assert "tối đa" in str(getattr(error, "detail", error))

# 6. Không nạp được cho môn của người khác, không nhận gói lạ
for request in (
    billing.OrderRequest(product="addon_100", exam_plan_id="plan-khac", quantity=1),
    billing.OrderRequest(product="vip_999"),
):
    try:
        billing.create_order(request)
        raise AssertionError("phải từ chối")
    except AssertionError:
        raise
    except Exception:
        pass

# 7. Đơn hết hạn: trạng thái expired, tiền đến sau thì vào review
late = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
db.tables["billing_orders"][-1]["expires_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
assert billing.order_status(late["code"])["data"]["status"] == "expired"
assert "cần kiểm tra" in pay(late, txn=4)

# 8. Giả lập nhận tiền: tắt trên tên miền thật / Render, tự bật ở localhost, cấp đúng gói đã chọn
os.environ["APP_URL"] = "http://localhost:3000"
assert billing.simulate_allowed()
os.environ["RENDER"] = "true"
assert not billing.simulate_allowed()
del os.environ["RENDER"]
os.environ["BILLING_ALLOW_SIMULATE"] = "false"
assert not billing.simulate_allowed()
del os.environ["BILLING_ALLOW_SIMULATE"]
os.environ["APP_URL"] = "https://studypilot.test"
sim = billing.create_order(billing.OrderRequest(product="course_5"))["data"]
assert sim["simulate"] is False
try:
    billing.simulate_paid(sim["code"])
    raise AssertionError("phải tắt khi chưa bật cờ")
except AssertionError:
    raise
except Exception:
    pass
os.environ["BILLING_ALLOW_SIMULATE"] = "true"
before = billing.my_wallet()["data"]["credits"]
assert billing.simulate_paid(sim["code"])["data"]["status"] == "paid"
assert billing.my_wallet()["data"]["credits"] == before + 5

# 9. Dùng thử: mã dùng một lần, mỗi tài khoản một lần, người đã mua không dùng
U2 = "user-2"
_current_user.set({"id": U2, "email": "ban.moi@gmail.com"})
db.tables["trial_codes"] = [{"code_hash": billing.hash_code("SP-ABCDE"), "used_by": None, "expires_at": None}]
for wrong_code in ("SP-ZZZZZ",):
    try:
        billing.redeem_trial(billing.TrialRequest(code=wrong_code))
        raise AssertionError("mã sai phải bị từ chối")
    except AssertionError:
        raise
    except Exception:
        pass
trial = billing.redeem_trial(billing.TrialRequest(code="sp-abcde"))["data"]
assert trial["credits"] == 1 and trial["trial"] and trial["trial_limits"]["pages"] == 30
wallet = billing.my_wallet()["data"]
assert wallet["trial"] and wallet["credits"] == 1
assert db.tables["trial_codes"][0]["used_by"] == U2
try:
    billing.redeem_trial(billing.TrialRequest(code="SP-ABCDE"))
    raise AssertionError("không được dùng thử 2 lần")
except AssertionError:
    raise
except Exception:
    pass
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})
try:
    billing.redeem_trial(billing.TrialRequest(code="SP-ABCDE"))
    raise AssertionError("người đã mua không dùng thử")
except AssertionError:
    raise
except Exception:
    pass

# 10. Mua ở màn đăng nhập: chọn gói -> QR -> trả tiền -> đăng nhập -> nhận đơn mới cộng lượt
_current_user.set(None)
guest = billing.create_guest_order(billing.GuestOrderRequest(product="course_1"))["data"]
assert guest["amount"] == 59000 and guest["qr_url"] and guest["claim_token"]
try:
    billing.guest_order_status(guest["code"], token="sai-ma")
    raise AssertionError("sai mã nhận đơn phải 404")
except AssertionError:
    raise
except Exception:
    pass
paid = billing.guest_simulate_paid(guest["code"], token=guest["claim_token"])["data"]
assert paid["status"] == "paid" and "chờ đăng nhập" in paid["note"]
U3 = "user-3"
_current_user.set({"id": U3, "email": "khach.moi@gmail.com"})
mails = len(sent)
assert billing.my_wallet()["data"]["credits"] == 0
claimed = billing.claim_order(guest["code"], billing.ClaimRequest(token=guest["claim_token"]))["data"]
assert claimed["status"] == "claimed" and claimed["added"] == 1
assert billing.my_wallet()["data"]["credits"] == 1
assert len(sent) == mails + 1 and sent[-1][0] == "khach.moi@gmail.com"
# Nhận lại lần nữa: không cộng thêm; tài khoản khác không lấy được
billing.claim_order(guest["code"], billing.ClaimRequest(token=guest["claim_token"]))
assert billing.my_wallet()["data"]["credits"] == 1
_current_user.set({"id": "user-4", "email": "x@gmail.com"})
try:
    billing.claim_order(guest["code"], billing.ClaimRequest(token=guest["claim_token"]))
    raise AssertionError("tài khoản khác không được nhận")
except AssertionError:
    raise
except Exception:
    pass
# Đơn chưa trả thì chưa nhận được
unpaid = billing.create_guest_order(billing.GuestOrderRequest(product="course_3"))["data"]
try:
    billing.claim_order(unpaid["code"], billing.ClaimRequest(token=unpaid["claim_token"]))
    raise AssertionError("đơn chưa trả không nhận được")
except AssertionError:
    raise
except Exception:
    pass

# 11. Trừ lượt khi tạo môn: mỗi môn trừ 1 lần, hết lượt thì 402, môn lỗi xoá thì hoàn
U5 = "user-5"
db.tables["billing_accounts"].append({"user_id": U5, "credits": 1, "expires_at": None, "purchases": 1, "trial": False})
billing.require_credit(U5)
billing.consume_credit(U5, "plan-a")
billing.consume_credit(U5, "plan-a")  # file thứ 2 của cùng môn: không trừ thêm
assert billing.account(U5)["credits"] == 0
billing.require_credit(U5, "plan-a")  # môn đã trừ: vẫn phân tích tiếp được
try:
    billing.consume_credit(U5, "plan-b")
    raise AssertionError("hết lượt phải 402")
except AssertionError:
    raise
except Exception as error:
    assert getattr(error, "status_code", None) == 402
billing.refund_credit(U5, "plan-a")
assert billing.account(U5)["credits"] == 1 and billing.plan_charge("plan-a") is None
os.environ["BILLING_ENFORCE"] = "false"
billing.consume_credit("ai-cung-duoc", "plan-z")
del os.environ["BILLING_ENFORCE"]

# 12. Môn tạo bằng lượt dùng thử: 30 trang / 1 file / 5 buổi, file 20 MB; chưa mua thì không có mindmap/bộ flashcard
assert billing.effective_limits(U2, None) == {"pages": 30, "files": 1, "sessions": 5}
billing.consume_credit(U2, "plan-trial")
assert billing.plan_charge("plan-trial")["trial"] is True
assert billing.effective_limits(U2, "plan-trial")["sessions"] == 5
assert billing.max_file_bytes(U2, "plan-trial") == 20 * 1024 * 1024
assert not billing.full_access(U2)
assert billing.effective_limits(U5, "plan-x") == {"pages": 300, "files": 5, "sessions": 50}
assert billing.full_access(U5) and billing.max_file_bytes(U5) == 50 * 1024 * 1024

print("OK: billing")
