"""Kiểm thử gói môn / gói nạp với Supabase giả trong bộ nhớ. Chạy: python test_billing.py"""

import os
os.environ["SALE_PERCENT"] = "0"  # test giá thường: tắt Siêu sale 12.12 dù chạy đúng ngày sale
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

    def range(self, start, end):
        self.window = (start, end + 1)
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
        if getattr(self, "window", None):
            matched = matched[self.window[0]:self.window[1]]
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


def fails(func, status=None, text=None):
    try:
        func()
    except Exception as error:
        if status is not None:
            assert getattr(error, "status_code", None) == status, (getattr(error, "status_code", None), error)
        if text is not None:
            assert text in str(getattr(error, "detail", error)), getattr(error, "detail", error)
        return
    raise AssertionError("phải báo lỗi")


def redeem(code):
    return billing.redeem_code(billing.RedeemRequest(code=code))["data"]


def me():
    return billing.my_wallet()["data"]


# 1. Tài khoản mới: 0 lượt, chưa kích hoạt -> trang chủ bị khoá
wallet = me()
assert wallet["credits"] == 0 and wallet["locked"] and not wallet["has_access"] and wallet["trial_offer"]["active"]
assert wallet["subjects"][0]["limit"] == {"pages": 300, "files": 5, "sessions": 50}

# 2. Mua gói 3 môn: chưa cộng lượt, sinh mã 6 ký tự gắn tài khoản, gửi thư chứa mã
order = billing.create_order(billing.OrderRequest(product="course_3"))["data"]
assert order["amount"] == 159000 and order["status"] == "pending" and order["qr_url"]
assert "đã gửi mã" in pay(order)
code_row = db.tables["activation_codes"][0]
code = code_row["code"]
assert len(code) == 6 and code_row["user_id"] == U1 and code_row["credits"] == 3
wallet = me()
assert wallet["credits"] == 0 and wallet["locked"] and wallet["codes"][0]["masked"].endswith(code[-2:])
assert sent and sent[-1][0] == "nguyen.test@gmail.com" and code in sent[-1][1] and code in sent[-1][2]

# 3. SePay gửi trùng: không sinh mã thứ hai
assert "đã có mã" in pay(order, txn=1) and len(db.tables["activation_codes"]) == 1

# 4. Nhập mã: cộng đúng 3 lượt, gia hạn 6 tháng, mở khoá; nhập lại thì báo đã dùng
result = redeem(code.lower())
assert result["kind"] == "course" and result["added"] == 3
wallet = me()
assert wallet["credits"] == 3 and not wallet["locked"] and wallet["has_access"] and wallet["purchases"] == 1
expires = datetime.fromisoformat(wallet["expires_at"])
assert timedelta(days=170) < expires - datetime.now(timezone.utc) < timedelta(days=190)
fails(lambda: redeem(code), 400, "đã được kích hoạt")
fails(lambda: redeem("ZZZZZZ"), 400, "không đúng")

# 5. Tài khoản khác không nhập được mã của người mua
order2 = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
pay(order2, txn=9)
code2 = next(row["code"] for row in db.tables["activation_codes"] if row["order_code"] == order2["code"])
_current_user.set({"id": "user-x", "email": "x@gmail.com"})
fails(lambda: redeem(code2), 403, "tài khoản khác")
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})
assert redeem(code2)["added"] == 1 and me()["credits"] == 4
# 5b. Mã quà tặng gắn với Gmail (người nhận chưa có tài khoản lúc tặng): chỉ đúng Gmail mới nhập được
db.tables["activation_codes"].append({"code": "QUA234", "user_id": "email:nguyen.test@gmail.com", "product": "course_1",
                                      "credits": 1, "order_code": "QUA-QUA234", "expires_at": None, "used_at": None})
_current_user.set({"id": "user-x", "email": "x@gmail.com"})
fails(lambda: redeem("QUA234"), 403, "Gmail khác")
_current_user.set({"id": U1, "email": "Nguyen.Test@gmail.com"})
assert redeem("QUA234")["added"] == 1 and me()["credits"] == 5
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})

# 6. Chuyển sai số tiền: không sinh mã, đơn vào review
wrong = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
assert "cần kiểm tra" in pay(wrong, amount=50000, txn=2)
assert billing.find_order(wrong["code"])["status"] == "review"
assert not any(row["order_code"] == wrong["code"] for row in db.tables["activation_codes"])

# 7. Gói nạp: áp dụng ngay cho đúng môn (không cần mã), tối đa 2 gói
addon = billing.create_order(billing.OrderRequest(product="addon_100", exam_plan_id="plan-1", quantity=1))["data"]
assert addon["amount"] == 29000
assert pay(addon, txn=3).endswith("đã thanh toán")
subject = me()["subjects"][0]
assert subject["addons"] == 1 and subject["limit"] == {"pages": 400, "files": 7, "sessions": 75}
assert "Kinh tế vi mô" in sent[-1][1] and "400" in sent[-1][2]
fails(lambda: billing.create_order(billing.OrderRequest(product="addon_100", exam_plan_id="plan-1", quantity=2)), 400, "tối đa")
fails(lambda: billing.create_order(billing.OrderRequest(product="addon_100", exam_plan_id="plan-khac", quantity=1)), 404)
fails(lambda: billing.create_order(billing.OrderRequest(product="vip_999")), 400)

# 8. Đơn hết hạn: expired, tiền đến sau thì vào review
late = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
db.tables["billing_orders"][-1]["expires_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
assert billing.order_status(late["code"])["data"]["status"] == "expired"
assert "đã thanh toán" in pay(late, txn=4)  # webhook trễ, đủ tiền đúng mã: vẫn cấp, gửi mã
late_row = billing.find_order(late["code"])
assert late_row["status"] == "paid" and "hết hạn" in late_row["note"]
assert [r for r in db.tables["activation_codes"] if r["order_code"] == late["code"]]
pay(late, txn=5)  # chuyển trùng lần 2: không cấp thêm mã, ghi chú để hoàn tiền
assert "chuyển trùng" in billing.find_order(late["code"])["note"]
assert len([r for r in db.tables["activation_codes"] if r["order_code"] == late["code"]]) == 1
late2 = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
db.tables["billing_orders"][-1]["expires_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
assert "cần kiểm tra" in pay(late2, txn=6, amount=1000)  # trễ mà sai số tiền: vẫn để xem tay

# 9. Mặc định luôn QR thật (kể cả localhost); chỉ BILLING_ALLOW_SIMULATE=true mới có nút chạy thử, Render luôn tắt
os.environ["APP_URL"] = "http://localhost:3000"
assert not billing.simulate_allowed()
plain = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
assert plain["simulate"] is False and plain["qr_url"]
fails(lambda: billing.simulate_paid(plain["code"]), 404)
os.environ["BILLING_ALLOW_SIMULATE"] = "true"
assert billing.simulate_allowed()
os.environ["RENDER"] = "true"
assert not billing.simulate_allowed()
del os.environ["RENDER"]
sim = billing.create_order(billing.OrderRequest(product="course_5"))["data"]
assert sim["simulate"] is True
done = billing.simulate_paid(sim["code"])["data"]
assert done["status"] == "paid" and len(done["activation_code"]) == 6
assert redeem(done["activation_code"])["added"] == 5
del os.environ["BILLING_ALLOW_SIMULATE"]
fails(lambda: billing.simulate_paid(sim["code"]), 404)

# 10. Mã dùng thử (6 ký tự, nhập cùng ô): 1 lượt 7 ngày; mỗi tài khoản 1 lần; người đã mua không dùng
U2 = "user-2"
_current_user.set({"id": U2, "email": "ban.moi@gmail.com"})
db.tables["trial_codes"] = [{"code_hash": billing.hash_code("THU7NG"), "used_by": None, "expires_at": None}]
assert me()["locked"]
trial = redeem("thu7ng")
assert trial["kind"] == "trial" and trial["credits"] == 1 and trial["trial_limits"]["pages"] == 30
wallet = me()
assert wallet["trial"] and not wallet["locked"] and wallet["has_access"] and not wallet["trial_offer"]["active"]
fails(lambda: redeem("THU7NG"), 400, "đã kích hoạt gói dùng thử")
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})
db.tables["trial_codes"].append({"code_hash": billing.hash_code("THU8NG"), "used_by": None, "expires_at": None})
fails(lambda: redeem("THU8NG"), 400, "đã kích hoạt gói")

# 11. Hết đợt dùng thử (TRIAL_OFFER_END đã qua): ẩn dùng thử, không nhận mã thử
os.environ["TRIAL_OFFER_END"] = "2020-01-01"
_current_user.set({"id": "user-moi", "email": "moi@gmail.com"})
assert not me()["trial_offer"]["active"] and me()["trial_offer"]["ends_at"] == "2020-01-01"
fails(lambda: redeem("THU8NG"), 400, "kết thúc")
os.environ["TRIAL_OFFER_END"] = "2099-12-31"
assert me()["trial_offer"]["active"]
del os.environ["TRIAL_OFFER_END"]

# 12. Trừ lượt khi tạo môn: mỗi môn trừ 1 lần, hết lượt thì 402, môn lỗi xoá thì hoàn
U5 = "user-5"
db.tables["billing_accounts"].append({"user_id": U5, "credits": 1, "expires_at": None, "purchases": 1, "trial": False})
billing.require_credit(U5)
billing.consume_credit(U5, "plan-a")
billing.consume_credit(U5, "plan-a")
assert billing.account(U5)["credits"] == 0
billing.require_credit(U5, "plan-a")
fails(lambda: billing.consume_credit(U5, "plan-b"), 402)
billing.refund_credit(U5, "plan-a")
assert billing.account(U5)["credits"] == 1 and billing.plan_charge("plan-a") is None
os.environ["BILLING_ENFORCE"] = "false"
billing.consume_credit("ai-cung-duoc", "plan-z")
_current_user.set({"id": "user-moi", "email": "moi@gmail.com"})
assert not me()["locked"]
del os.environ["BILLING_ENFORCE"]

# 13. Môn tạo bằng lượt dùng thử: 30 trang / 1 file / 5 buổi, file 20 MB; chưa mua thì không có mindmap/bộ flashcard
assert billing.effective_limits(U2, None) == {"pages": 30, "files": 1, "sessions": 5}
billing.consume_credit(U2, "plan-trial")
assert billing.plan_charge("plan-trial")["trial"] is True
assert billing.max_file_bytes(U2, "plan-trial") == 20 * 1024 * 1024
assert not billing.full_access(U2)
assert billing.effective_limits(U5, "plan-x") == {"pages": 300, "files": 5, "sessions": 50}
assert billing.full_access(U5) and billing.max_file_bytes(U5) == 50 * 1024 * 1024

# 14. Lần đầu tạo mã lỗi sau khi đơn đã ghi paid -> SePay gửi lại webhook thì bù mã, chỉ gửi thư 1 lần
_current_user.set({"id": U1, "email": "nguyen.test@gmail.com"})
retry = billing.create_order(billing.OrderRequest(product="course_1"))["data"]
real_issue = billing.issue_code
billing.issue_code = lambda order: (_ for _ in ()).throw(RuntimeError("db down"))
fails(lambda: pay(retry, txn=901))
billing.issue_code = real_issue
assert billing.find_order(retry["code"])["status"] == "paid"
assert not [r for r in db.tables["activation_codes"] if r["order_code"] == retry["code"]]
mails = len(sent)
assert "gửi mã" in pay(retry, txn=901)
assert len([r for r in db.tables["activation_codes"] if r["order_code"] == retry["code"]]) == 1 and len(sent) == mails + 1
assert "đã có mã" in pay(retry, txn=901) and len(sent) == mails + 1

# 15. Mã gói đã mua không hết hạn nhập
assert all(r.get("expires_at") is None for r in db.tables["activation_codes"])

# 16. Phiếu giảm 10.000đ đổi bằng sao: trừ vào đơn gói môn, mỗi phiếu dùng cho một đơn
import stars
stars.supabase = db
db.tables["star_ledger"] = [{"user_id": U1, "claim_key": "buy:voucher.10k:2026-12", "stars": -500, "created_at": "2026-12-02T01:00:00Z"}]
addon = billing.create_order(billing.OrderRequest(product="addon_100", exam_plan_id="plan-1", use_voucher=True))["data"]
assert addon["discount"] == 0 and addon["amount"] == 29000  # gói nạp: không áp phiếu
v_order = billing.create_order(billing.OrderRequest(product="course_3", use_voucher=True))["data"]
assert v_order["amount"] == 159000 - 10000 and v_order["discount"] == 10000, v_order
assert billing.create_order(billing.OrderRequest(product="course_3", use_voucher=True))["data"]["code"] == v_order["code"]  # bấm lại: dùng lại đơn
assert stars.vouchers(U1) == []  # phiếu đang gắn với đơn chờ trả
fails(lambda: billing.create_order(billing.OrderRequest(product="course_1", use_voucher=True)), 400, "phiếu")
plain = billing.create_order(billing.OrderRequest(product="course_3"))["data"]
assert plain["amount"] == 159000 and plain["code"] != v_order["code"] and plain["discount"] == 0
next(o for o in db.tables["billing_orders"] if o["code"] == v_order["code"])["status"] = "expired"
assert stars.vouchers(U1) == ["buy:voucher.10k:2026-12"]  # đơn hết hạn chưa trả: phiếu quay lại

print("OK: billing")
