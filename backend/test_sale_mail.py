# Chạy: python test_sale_mail.py — thư Siêu sale 12.12: người nhận (tài khoản + form csv/xlsx), nội dung, link đo
import csv
import os
import tempfile

os.environ["APP_URL"] = "https://starlyweb.onrender.com"
os.environ["PUBLIC_API_URL"] = "https://starly-8eso.onrender.com"
import gui_nhac
from sale_mail import build_sale

TABLES = {
    "report_exclude": [{"email": "team@gmail.com"}],
    "report_people": [
        {"email": "mua@gmail.com", "purchases": 1, "trial_used_at": "x"},
        {"email": "thu@gmail.com", "purchases": 0, "trial_used_at": "x"},
        {"email": "chua@gmail.com", "purchases": 0, "trial_used_at": None},
        {"email": "team@gmail.com", "purchases": 0, "trial_used_at": None},
    ],
}


class Q:
    def __init__(self, name):
        self.name = name

    def select(self, *_):
        return self

    def execute(self):
        return type("R", (), {"data": TABLES[self.name]})()


import supabase_client

supabase_client.supabase = type("S", (), {"table": lambda self, n: Q(n)})()
d = tempfile.mkdtemp()
f1 = os.path.join(d, "form.csv")
with open(f1, "w", encoding="utf-8-sig", newline="") as h:
    w = csv.writer(h)
    w.writerow(["Dấu thời gian", "Họ và tên", "Gmail"])
    w.writerows([["1", "Lan", "lan@gmial.com"], ["2", "Thu", "THU@gmail.com"], ["3", "Team", "team@gmail.com"], ["4", "Lan", "lan@gmail.com"]])
f2 = os.path.join(d, "form2.xlsx")
from openpyxl import Workbook

wb = Workbook()
wb.active.append(["Timestamp", "Địa chỉ email", "Họ tên"])
wb.active.append(["1", "Hoa@Gmail.com ", "Hoa"])
wb.active.append(["2", "lan@gmail.com", "Lan"])
wb.save(f2)

people = {p["email"]: p for p in gui_nhac.sale_people([f1, f2])}
assert set(people) == {"mua@gmail.com", "thu@gmail.com", "chua@gmail.com", "lan@gmail.com", "hoa@gmail.com"}, people
assert people["mua@gmail.com"]["nhom"] == "da_mua" and people["thu@gmail.com"]["nhom"] == "dung_thu"
assert people["chua@gmail.com"]["nhom"] == "chua_kich_hoat" and people["hoa@gmail.com"]["nhom"] == "form"
assert people["lan@gmail.com"]["ten_form"] == "Lan"

for group in ("da_mua", "dung_thu", "chua_kich_hoat", "form"):
    s, b, t = build_sale("", {"nhom": group}, "TOKabc12345")
    assert "29.500đ" in b and "79.500đ" in b and "129.500đ" in b and "59.000đ" in b and "Chào bạn," in b
    assert "/api/m/c/TOKabc12345?u=https%3A%2F%2Fstarlyweb.onrender.com%2F%3Fgoi%3D1" in b and "starly-img:sale1212" in b
    assert ("STARLY</b> để dùng thử" in b) == (group in ("chua_kich_hoat", "form"))
    assert "hôm nay" not in s and "12/12" in s
print("OK: thư sale 12.12")
