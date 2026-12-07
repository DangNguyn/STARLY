"""Kiểm thử nguồn tài khoản + dùng thử từ link với Supabase giả. Chạy: python test_attribution.py"""

import os

os.environ.setdefault("SUPABASE_URL", "x")
os.environ.setdefault("SUPABASE_SECRET_KEY", "x")

import test_community as tc  # dùng lại Supabase giả trong bộ nhớ

import attribution
import billing
from auth import acting_as

_orig_upsert = tc.Query.upsert
tc.Query.upsert = lambda self, payload, on_conflict=None, ignore_duplicates=False: _orig_upsert(self, payload, on_conflict)

db = tc.DB()
attribution.supabase = db
billing.supabase = db


def call(user, email, **body):
    with acting_as(user, email):
        return attribution.record_attribution(attribution.Attribution(**body))


# Người mới từ nhóm lớp: lưu nguồn, mở dùng thử
r = call("a1", "a1@gmail.com", src="Nhom1", visitor="v1")
assert r["saved"] and r["trial"], r
row = db.tables["user_sources"][0]
assert row["src"] == "nhom1" and row["trial_from_link"] is True
assert db.tables["billing_accounts"][0]["trial"] is True

# Link lần sau không ghi đè, không mở thêm
r = call("a1", "a1@gmail.com", ref="lan")
assert not r["saved"] and r["trial"] is None
assert db.tables["user_sources"][0]["src"] == "nhom1"

# Link từ thư mời (có mã riêng): chỉ lưu nguồn, không mở thay mã
r = call("a2", "a2@gmail.com", src="email")
assert r["saved"] and r["trial"] is None

# Gmail còn mã thử chưa nhập: không mở thay
db.tables["trial_codes"] = [{"code_hash": "h", "email": "a3@gmail.com", "used_by": None}]
r = call("a3", "a3@gmail.com", ref="lan")
assert r["saved"] and r["trial"] is None

# Đã mua gói: không mở dùng thử
db.tables["billing_accounts"].append({"user_id": "a4", "credits": 1, "purchases": 1, "trial": False, "trial_used_at": None, "expires_at": None})
r = call("a4", "a4@gmail.com", src="gap")
assert r["saved"] and r["trial"] is None

# Tắt bằng biến môi trường
os.environ["TRIAL_FROM_LINK"] = "false"
r = call("a5", "a5@gmail.com", src="gap")
assert r["saved"] and r["trial"] is None
os.environ.pop("TRIAL_FROM_LINK")

# Không có src / ref: bỏ qua
assert call("a6", "a6@gmail.com", src="!!")["saved"] is False

print("OK test_attribution")
