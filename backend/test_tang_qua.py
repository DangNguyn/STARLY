# Chạy: python test_tang_qua.py — tặng gói: tạo mã gắn tài khoản, gửi thư quà tặng, không tặng trùng
import billing
import billing_mail
import tang_qua

codes = []
mails = []


class Q:
    def __init__(self):
        self.f = {}
        self.ins = None

    def select(self, *_):
        return self

    def eq(self, k, v):
        self.f[k] = v
        return self

    def in_(self, k, v):
        return self

    def like(self, k, v):
        self.f[k + "~"] = v.rstrip("%")
        return self

    def limit(self, _):
        return self

    def insert(self, row):
        self.ins = row
        return self

    def execute(self):
        if self.ins:
            codes.append(self.ins)
            return type("R", (), {"data": [self.ins]})
        rows = [r for r in codes if all(
            (r.get(k[:-1], "").startswith(v) if k.endswith("~") else r.get(k) == v) for k, v in self.f.items())]
        return type("R", (), {"data": rows})


class User:
    def __init__(self, email, uid):
        self.email, self.id = email, uid


class Admin:
    def list_users(self, page=1, per_page=100):
        return [User("a@gmail.com", "u1"), User("B@gmail.com", "u2")] if page == 1 else []


fake = type("S", (), {"table": lambda self, n: Q(), "auth": type("A", (), {"admin": Admin()})()})()
import supabase_client
supabase_client.supabase = fake
billing.supabase = fake
billing_mail.send_email = lambda to, subject, body, text: mails.append((to, subject, body))

assert tang_qua.main(["--email", "a@gmail.com", "b@gmail.com", "c@gmail.com"]) == 0
assert len(codes) == 3 and codes[2]["user_id"] == "email:c@gmail.com" and len(mails) == 3  # chưa có tài khoản: gắn Gmail
del codes[2], mails[2]
assert len(codes) == 2 and codes[0]["user_id"] == "u1" and codes[0]["product"] == "course_1" and codes[0]["order_code"].startswith("QUA-")
assert len(mails) == 2 and "Chúc mừng" in mails[0][1] and "Gói 1 môn" in mails[0][1] and codes[0]["code"] in mails[0][1]
assert "0đ" in mails[0][2] and "Quà tặng" in mails[0][2] and "Đã thanh toán" not in mails[0][2]
assert tang_qua.main(["--email", "a@gmail.com"]) == 0 and len(codes) == 2  # không tặng trùng
codes.append({"code": "ZZZ999", "user_id": "email:c@gmail.com", "product": "course_1", "order_code": "QUA-ZZZ999"})
assert tang_qua.main(["--email", "c@gmail.com"]) == 0 and len(codes) == 3  # mã gắn Gmail cũng không tặng trùng
codes.pop()
assert tang_qua.main(["--email", "a@gmail.com", "--cho-lai"]) == 0 and len(codes) == 3
assert tang_qua.main(["--email", "b@gmail.com", "--goi", "course_3", "--thu"]) == 0 and len(codes) == 3  # xem trước
# thư mua gói bình thường không đổi
s, b, t = billing_mail.build_code_email({"code": "SPY1", "amount": 59000, "email": "x@gmail.com"}, {"code": "ABC123", "product": "course_1", "expires_at": None})
assert "Đã thanh toán" in b and "Chúc mừng" not in s
print("OK: tang qua")
