# Chạy: python test_sale_1212.py — siêu sale 12.12: gói môn giảm 50% đúng ngày 12/12 giờ VN
from datetime import datetime

import billing as b

t = datetime.fromisoformat
assert [b.course_price(c, t("2026-12-12T00:00:00+07:00")) for c in b.PRODUCTS] == [29500, 79500, 129500]
assert [b.course_price(c, t("2026-12-12T23:59:59+07:00")) for c in b.PRODUCTS] == [29500, 79500, 129500]
assert [b.course_price(c, t("2026-12-11T23:59:59+07:00")) for c in b.PRODUCTS] == [59000, 159000, 259000]
assert b.course_price("course_5", t("2026-12-13T00:00:00+07:00")) == 259000
assert b.sale_percent(t("2026-12-12T12:00:00+07:00")) == 50 and b.sale_percent(t("2026-12-14T12:00:00+07:00")) == 0
print("OK: sale 12.12")
