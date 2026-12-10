"""Kiểm thử mã dùng thử CHUNG (STARLY · giới hạn lượt) với Supabase giả. Chạy: python test_ma_chung.py"""

import pathlib

# Dùng lại Supabase giả của test_billing (phần trước bước 1)
_src = pathlib.Path(__file__).with_name("test_billing.py").read_text(encoding="utf-8")
exec(_src[: _src.index("# 1. Tài khoản mới")])

import attribution  # noqa: E402
from auth import _current_user  # noqa: E402


class Rpc:
    def __init__(self, db, name, args):
        self.db, self.name, self.args = db, name, args

    def execute(self):
        promos = self.db.tables.setdefault("trial_promos", [])
        uses = self.db.tables.setdefault("trial_promo_uses", [])
        promo = next((p for p in promos if p["code_hash"] == self.args["p_hash"]), None)
        result = type("R", (), {})
        if self.name == "release_trial_promo":
            before = len(uses)
            uses[:] = [u for u in uses if not (u["code_hash"] == self.args["p_hash"] and u["user_id"] == self.args["p_user"])]
            if len(uses) < before:
                promo["used_count"] -= 1
            result.data = None
            return result
        if not promo:
            result.data = {"ok": False, "reason": "missing"}
        elif any(u["user_id"] == self.args["p_user"] and u["code_hash"] == promo["code_hash"] for u in uses):
            result.data = {"ok": False, "reason": "already"}
        elif promo["used_count"] >= promo["max_uses"]:
            result.data = {"ok": False, "reason": "full", "left": 0, "max": promo["max_uses"]}
        else:
            promo["used_count"] += 1
            uses.append({"code_hash": promo["code_hash"], "user_id": self.args["p_user"], "rank": promo["used_count"]})
            result.data = {"ok": True, "rank": promo["used_count"], "left": promo["max_uses"] - promo["used_count"],
                           "max": promo["max_uses"], "trial_days": promo["trial_days"]}
        return result


db.rpc = lambda name, args: Rpc(db, name, args)
db.tables["trial_promos"] = [{"code_hash": billing.hash_code("STARLY"), "label": "STARLY", "max_uses": 2,
                              "used_count": 0, "trial_days": 7, "active": True, "expires_at": None}]


def as_user(uid):
    _current_user.set({"id": uid, "email": f"{uid}@gmail.com"})


# 1. Xem còn bao nhiêu lượt (gõ thường, có dấu cách vẫn nhận)
status = billing.promo_status(code=" starly ")["data"]
assert status == {"code": "STARLY", "left": 2, "max": 2, "trial_days": 7, "open": True, "trial_until": None}, status
fails(lambda: billing.promo_status(code="KHONGCO"), 404)

# 2. Người 1 nhập: mở 7 ngày dùng thử, là người thứ 1/2
as_user("u-a")
got = billing.redeem_code(billing.RedeemRequest(code="starly"))["data"]
assert got["kind"] == "trial" and got["promo"] == {"code": "STARLY", "rank": 1, "left": 1, "max": 2}, got
acc = next(r for r in db.tables["billing_accounts"] if r["user_id"] == "u-a")
assert acc["trial"] and acc["credits"] == 1

# 3. Người 1 nhập lại: đã dùng thử → báo lỗi, KHÔNG tốn thêm lượt
fails(lambda: billing.redeem_code(billing.RedeemRequest(code="STARLY")), 400, "đã kích hoạt gói dùng thử")
assert db.tables["trial_promos"][0]["used_count"] == 1

# 3b. Gói dùng thử đã hết hạn: báo hết hạn, không tốn lượt
billing._account_or_setup_error, _real_acc = (lambda uid: {"trial_used": True, "purchases": 0, "expired": True}), billing._account_or_setup_error
fails(lambda: billing.redeem_code(billing.RedeemRequest(code="STARLY")), 400, "đã hết hạn")
billing._account_or_setup_error = _real_acc
assert db.tables["trial_promos"][0]["used_count"] == 1

# 4. Tài khoản đã mua gói: không nhập được, không tốn lượt
as_user("u-paid")
db.tables["billing_accounts"].append({"user_id": "u-paid", "credits": 3, "purchases": 1, "trial": False})
fails(lambda: billing.redeem_code(billing.RedeemRequest(code="STARLY")), 400, "đã kích hoạt gói rồi")
assert db.tables["trial_promos"][0]["used_count"] == 1

# 5. Người 2 lấy lượt cuối, người 3 báo hết lượt (409)
as_user("u-b")
assert billing.redeem_code(billing.RedeemRequest(code="STARLY"))["data"]["promo"]["left"] == 0
as_user("u-c")
fails(lambda: billing.redeem_code(billing.RedeemRequest(code="STARLY")), 409, "đã đủ 2 người")
assert billing.promo_status(code="STARLY")["data"]["open"] is False
assert not any(r["user_id"] == "u-c" for r in db.tables["billing_accounts"])

# 6. Mở dùng thử lỗi sau khi đã nhận lượt: trả lượt lại
db.tables["trial_promos"][0]["max_uses"] = 3
as_user("u-d")
real_table = db.table
db.table = lambda name: (_ for _ in ()).throw(RuntimeError("mất mạng")) if name == "billing_accounts" and getattr(db, "_boom", False) else real_table(name)
billing_info = billing._account_or_setup_error
billing._account_or_setup_error = lambda uid: {"trial_used": False, "purchases": 0}
db._boom = True
fails(lambda: billing.redeem_code(billing.RedeemRequest(code="STARLY")))
db._boom = False
billing._account_or_setup_error = billing_info
db.table = real_table
assert db.tables["trial_promos"][0]["used_count"] == 2 and not any(u["user_id"] == "u-d" for u in db.tables["trial_promo_uses"])

# 6b. Mã có hạn dùng thử (trial_until): gói hết hạn sớm hơn 7 ngày
from datetime import datetime as _dt, timedelta as _td, timezone as _tz  # noqa: E402
cap = _dt.now(_tz.utc) + _td(days=2)
db.tables["trial_promos"][0]["trial_until"] = cap.isoformat()
assert billing.promo_status(code="STARLY")["data"]["trial_until"] == cap.isoformat()
as_user("u-e")
got = billing.redeem_code(billing.RedeemRequest(code="STARLY"))["data"]
assert got["expires_at"] == cap.isoformat(), got
db.tables["trial_promos"][0]["trial_until"] = (_dt.now(_tz.utc) - _td(hours=1)).isoformat()
assert billing.promo_status(code="STARLY")["data"]["open"] is False

# 7. Link QR (?src=qr) không tự mở dùng thử thay mã chung
attribution.trial_from_link_enabled = lambda: True
attribution.trial_offer_active = lambda: True
attribution._has_pending_code = lambda email: False
as_user("u-qr")
assert attribution._grant_trial("u-qr", "qr") is None

print("OK: mã dùng thử chung")
