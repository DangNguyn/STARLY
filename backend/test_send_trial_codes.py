"""Kiểm thử gửi mã dùng thử theo form (send_trial_codes.py) + mã gắn Gmail. Chạy: python test_send_trial_codes.py"""

import csv
import os
import tempfile
from datetime import datetime, timedelta, timezone

os.environ["TRIAL_OFFER_END"] = ""

import billing
import billing_mail
import send_trial_codes as stc
from auth import _current_user
import supabase_client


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
supabase_client.supabase = db

mails = []
def fake_send(name, email, code, expires_at, samples=None, guide=None, track=None):
    if email == "loi@gmail.com":
        raise RuntimeError("SMTP 535")
    mails.append((name, email, code))
billing_mail.send_trial_code = fake_send

# 1. Chuẩn hoá Gmail
assert stc.clean_email("  An.Nguyen@GMIAL.com ") == ("an.nguyen@gmail.com", "sửa gmial.com -> gmail.com")
assert stc.clean_email("khongphaimail")[0] == "" and stc.clean_email("a b@gmail.com")[0] == "ab@gmail.com"

# 2. Đọc CSV kiểu Google Form: có cả "Địa chỉ email" lẫn cột Gmail đăng ký -> ưu tiên cột có chữ gmail
path = os.path.join(tempfile.mkdtemp(), "form.csv")
with open(path, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f)
    w.writerow(["Dấu thời gian", "Địa chỉ email", "Họ và tên", "Gmail đăng ký StudyPilot"])
    w.writerow(["1/12", "x@ueh.edu.vn", "Nguyễn A", "a@gmail.com"])
    w.writerow(["1/12", "y@ueh.edu.vn", "Trần B", "B@Gmail.com"])
    w.writerow(["1/12", "z@ueh.edu.vn", "Lê C", "sai-mail"])
    w.writerow(["1/12", "t@ueh.edu.vn", "Nguyễn A", "a@gmail.com"])
    w.writerow(["1/12", "u@ueh.edu.vn", "Lỗi D", "loi@gmail.com"])
people, problems = stc.read_people(path, None, None)
assert [p["email"] for p in people] == ["a@gmail.com", "b@gmail.com", "loi@gmail.com"], people
assert people[0]["name"] == "Nguyễn A" and len(problems) == 2

# 3. Xem trước: không tạo mã, không gửi
assert stc.main([path, "--thu"]) == 0 and not mails and not db.tables.get("trial_codes")

# 4. Gửi thật: 2 thư đi, người lỗi không còn mã (chạy lại sẽ thử lại)
assert stc.main([path]) == 1
assert sorted(m[1] for m in mails) == ["a@gmail.com", "b@gmail.com"]
rows = db.tables["trial_codes"]
assert len(rows) == 2 and all(r["email"] in ("a@gmail.com", "b@gmail.com") and r["sent_at"] for r in rows)

# 5. Chạy lại: không gửi trùng
before = len(mails)
stc.main([path])
assert len(mails) == before and len(db.tables["trial_codes"]) == 2

# 6. Mã gắn Gmail: tài khoản khác nhập bị từ chối, đúng Gmail thì nhập được
code_a = next(m[2] for m in mails if m[1] == "a@gmail.com")
db.tables["billing_accounts"] = []
_current_user.set({"id": "user-b", "email": "b@gmail.com"})
try:
    billing.redeem_code(billing.RedeemRequest(code=code_a))
    raise AssertionError("phải chặn")
except Exception as error:
    assert getattr(error, "status_code", None) == 403, error
_current_user.set({"id": "user-a", "email": "A@gmail.com"})
result = billing.redeem_code(billing.RedeemRequest(code=code_a))["data"]
assert result["kind"] == "trial" and result["credits"] == 1

# 7. Đã dùng thử: chạy lại kể cả --gui-lai cũng bỏ qua
before = len(mails)
stc.main([path, "--gui-lai"])
assert not [m for m in mails[before:] if m[1] == "a@gmail.com"]

# 8. --gui-lai: người chưa dùng nhận mã mới, mã cũ hết hiệu lực
code_b_old = next(m[2] for m in mails if m[1] == "b@gmail.com")
assert any(m[1] == "b@gmail.com" for m in mails[before:])
_current_user.set({"id": "user-b", "email": "b@gmail.com"})
try:
    billing.redeem_code(billing.RedeemRequest(code=code_b_old))
    raise AssertionError("mã cũ phải hết hạn")
except Exception as error:
    assert getattr(error, "status_code", None) == 400, error

# 9. Gửi cho một người không cần file
assert stc.main(["--email", "moi@gmail.com", "--ten", "Mới"]) == 0 and mails[-1][1] == "moi@gmail.com"

# 10. Thư dùng thử dựng được, có mã và Gmail đã che
subject, html_body, text = billing_mail.build_trial_email("Nguyên", "nguyen@gmail.com", "K7QM2X", "2026-12-19T16:59:59+00:00")
assert "Chào mừng bạn đến với STARLY" in subject and "K7QM2X" in html_body and "nguyen@gmail.com" not in html_body

# 11. Tài liệu mẫu: thiếu file thì dừng, có file thì thư kèm link tải
import shutil
stc.SAMPLE_DIR = tempfile.mkdtemp()
assert stc.sample_links(["Kinh te vi mo.pdf"], "https://web.vn") is None
open(os.path.join(stc.SAMPLE_DIR, "Kinh te vi mo.pdf"), "wb").write(b"x")
assert stc.sample_links(["Kinh te vi mo.pdf"], "https://web.vn") == [("Kinh te vi mo", "https://web.vn/tailieumau/Kinh%20te%20vi%20mo.pdf")]
subject, html_body, text = billing_mail.build_trial_email("Nguyên", "nguyen@gmail.com", "K7QM2X", None, [("Kinh te vi mo", "https://web.vn/tailieumau/a.pdf")])
assert "https://web.vn/tailieumau/a.pdf" in html_body and "Chưa có tài liệu" in html_body and "a.pdf" in text
# 12. Link hướng dẫn nhập mã: có nút trong thư và dòng trong bản chữ; link sai thì dừng
subject, html_body, text = billing_mail.build_trial_email("Nguyên", "nguyen@gmail.com", "K7QM2X", None, None, "https://web.vn/huong-dan")
assert "https://web.vn/huong-dan" in html_body and "Xem bài viết hướng dẫn trên Facebook" in html_body and "huong-dan" in text
assert stc.main(["--email", "a@gmail.com", "--huong-dan", "web.vn/huong-dan"]) == 1
preview = os.path.join(stc.SAMPLE_DIR, "mau.html")
assert stc.main(["--xem-thu", preview, "--huong-dan", "https://web.vn/huong-dan", "--tai-lieu", "Kinh te vi mo.pdf"]) == 0
assert "K7QM2X" in open(preview, encoding="utf-8").read()
shutil.rmtree(stc.SAMPLE_DIR)

print("OK: send trial codes")
