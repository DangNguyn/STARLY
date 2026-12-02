"""
Gửi 1 thư thử (mẫu "sắp mất chuỗi") để kiểm tra Gmail gửi, tên STARLY, logo và Starly.
Chạy trong thư mục backend:  python gui_thu_thu.py email-cua-ban@gmail.com
"""
import sys
from datetime import datetime, timedelta, timezone

import email_notifications as en

if len(sys.argv) < 2:
    sys.exit("Cách dùng: python gui_thu_thu.py email-nhan@gmail.com")

to = sys.argv[1].strip()
now = datetime.now(timezone.utc)
status = {"deadline": now + timedelta(hours=2), "last_at": now - timedelta(hours=22), "current": 7, "freezes": 1}
subject, html_body, text_body = en.build_streak_warning(status, now)
en.send_email(to, "[Thư thử] " + subject, html_body, text_body)
print(f"Đã gửi thư thử tới {to}. Mở Gmail (xem cả mục Spam/Quảng cáo).")
