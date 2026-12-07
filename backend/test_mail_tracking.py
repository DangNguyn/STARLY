# Chạy: python test_mail_tracking.py — đo mở thư / bấm link: ghi sự kiện, chỉ chuyển tới web Starly / Facebook
import os

os.environ["APP_URL"] = "https://starlyweb.onrender.com"
os.environ["PUBLIC_API_URL"] = "https://api.starly.test"
import billing_mail
import mail_tracking as mt

events, sends = [], []


class Q:
    def __init__(self, name):
        self.name = name

    def insert(self, row):
        (events if self.name == mt.EVENTS else sends).append(row)
        return self

    def delete(self):
        return self

    def eq(self, *_):
        return self

    def execute(self):
        return self


mt.supabase = type("S", (), {"table": lambda self, n: Q(n)})()
token = mt.new_send("Ban@Gmail.com", "ra-mat")
assert token and sends[0]["email"] == "ban@gmail.com" and sends[0]["campaign"] == "ra-mat"

r = mt.opened(token)
assert r.media_type == "image/gif" and events[-1] == {"token": token, "kind": "open", "target": ""}
r = mt.clicked(token, "https://www.facebook.com/share/v/153RrAwh4GJ/")
assert r.status_code == 302 and r.headers["location"].startswith("https://www.facebook.com/") and events[-1]["kind"] == "click"
r = mt.clicked(token, "https://evil.example/phish")  # không cho chuyển tới trang lạ
assert r.headers["location"].startswith("https://starlyweb.onrender.com?src=email")
r = mt.clicked(token, "javascript:alert(1)")
assert r.headers["location"].startswith("https://starlyweb.onrender.com?src=email")
r = mt.clicked(token, "https://starlyweb.onrender.com/study-plans?ref=lan")  # đã có nguồn: giữ nguyên
assert r.headers["location"] == "https://starlyweb.onrender.com/study-plans?ref=lan"
n = len(events)
mt.opened("bad token!")  # mã sai: không ghi
assert len(events) == n

subject, body, text = billing_mail.build_trial_email("Ngọc", "ngoc@gmail.com", "K7QM2X", None,
                                                     [("Chương 1", "https://starlyweb.onrender.com/tailieumau/c1.pdf")],
                                                     "https://www.facebook.com/share/v/153RrAwh4GJ/", token)
assert f"https://api.starly.test/api/m/o/{token}.gif" in body
assert f"https://api.starly.test/api/m/c/{token}?u=https%3A%2F%2Fstarlyweb.onrender.com" in body
assert "u=https%3A%2F%2Fwww.facebook.com" in body and "tailieumau%2Fc1.pdf" in body
_, plain, _ = billing_mail.build_trial_email("Ngọc", "ngoc@gmail.com", "K7QM2X", None)
assert "/api/m/" not in plain  # không bật đo: link giữ nguyên
print("OK: mail tracking")
