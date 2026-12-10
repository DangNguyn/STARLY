# Chạy: python test_khao_sat.py — thư khảo sát: link đi qua bộ đếm tới đúng Google Form, kiểm tra trước khi gửi
import http.server
import os
import threading
import urllib.request

os.environ["APP_URL"] = "https://starlyweb.onrender.com"
FORM = "https://docs.google.com/forms/d/e/1FAIpQLSeTpZvC2VRWpdz8GC12uUgY5FpNjcaP7znZMo60k0BSyxwnPQ/viewform"
mode = {"to": FORM}


class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(302)
        self.send_header("Location", mode["to"])
        self.end_headers()

    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ["PUBLIC_API_URL"] = f"http://127.0.0.1:{srv.server_port}"

import gui_nhac
import mail_tracking as mt
from nhac_mail import build_reminder


class Resp:
    def __init__(self, url, body=""):
        self.url, self.body = url, body

    def geturl(self):
        return self.url

    def read(self, *_):
        return self.body.encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


form_state = {"url": FORM, "body": "<form>"}
real_urlopen = urllib.request.urlopen
urllib.request.urlopen = lambda req, timeout=0: Resp(form_state["url"], form_state["body"])

# 1) link form được phép, không gắn ?src
assert mt.allowed(FORM) and mt.allowed("https://forms.gle/abc")
assert not mt.allowed("https://docs.google.com/document/d/x") and not mt.allowed("https://evil.com/forms")
assert mt.tag_email_source(FORM, "abcdefgh") == FORM
# 2) thư: nút đi qua bộ đếm, có link dự phòng thẳng tới form, chào "Chào bạn," khi không có tên
s, b, t = build_reminder("khao-sat", "", {"so_buoi_xong": 0}, "TOKabc12345")
assert "/api/m/c/TOKabc12345?u=https%3A%2F%2Fdocs.google.com%2Fforms" in b
assert f'href="{FORM}"' in b and "Chào bạn," in b and FORM in t
# 3) kiểm tra trước khi gửi
assert gui_nhac.check_form_link(FORM) == []
mode["to"] = "https://starlyweb.onrender.com/?src=email"  # backend cũ
assert any("Backend chưa có bản mới" in p for p in gui_nhac.check_form_link(FORM))
mode["to"] = FORM
form_state["url"] = "https://accounts.google.com/v3/signin/identifier?continue=..."  # form bắt đăng nhập
assert any("bắt đăng nhập" in p for p in gui_nhac.check_form_link(FORM))
form_state["url"] = FORM.replace("viewform", "closedform")
assert any("TẮT nhận" in p for p in gui_nhac.check_form_link(FORM))
srv.shutdown()
print("OK: thư khảo sát")
