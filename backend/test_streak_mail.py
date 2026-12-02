"""Thư "sắp mất chuỗi": gửi khi còn ≤ 3 giờ tới hạn 24 giờ, mỗi hạn chót một lần. Chạy: python test_streak_mail.py"""
import os
import tempfile
from datetime import datetime, timedelta

import email_notifications as en
import stars

VN = en.VIETNAM_TZ
U = "user-1"
store = {"email": "nguyen@gmail.com", "verified": True, "enabled": True, "daily_enabled": False, "weak_enabled": False, "last_sent": {}}
sent = []
en.load_settings = lambda user_id=None: store
en.save_settings = lambda settings, user_id=None: store.update(settings)
en.gmail_configured = lambda: True
en.check_bounces = lambda user_id: None
en.send_email = lambda to, subject, html_body, text_body: sent.append((to, subject, html_body, text_body))

last = datetime(2026, 12, 2, 21, 40, tzinfo=VN)
status = {"current": 12, "alive": True, "deadline": last + timedelta(hours=24), "last_at": last, "freezes": 0}
stars.streak_status = lambda user_id, now=None: dict(status)


def run(now):
    en._streak_checked.clear()
    en._run_for_user(U, now, False)


run(datetime(2026, 12, 3, 18, 30, tzinfo=VN))  # còn 3 giờ 10 phút: chưa gửi
assert not sent
run(datetime(2026, 12, 3, 18, 41, tzinfo=VN))  # còn 2 giờ 59 phút: gửi
assert len(sent) == 1 and "Chuỗi 12 ngày" in sent[0][1] and "21:40 tối nay" in sent[0][3], sent[0][1]
assert "Đổi thẻ Đóng băng" in sent[0][2]
run(datetime(2026, 12, 3, 20, 0, tzinfo=VN))  # cùng hạn chót: không gửi lại
assert len(sent) == 1
status.update(deadline=datetime(2026, 12, 4, 21, 0, tzinfo=VN), last_at=datetime(2026, 12, 3, 21, 0, tzinfo=VN), freezes=1)
run(datetime(2026, 12, 4, 19, 0, tzinfo=VN))  # hạn mới (đã học tiếp): gửi lần mới, nhắc thẻ đang có
assert len(sent) == 2 and "1 thẻ Đóng băng" in sent[1][2]
store["streak_enabled"] = False
status.update(deadline=datetime(2026, 12, 5, 21, 0, tzinfo=VN))
run(datetime(2026, 12, 5, 20, 0, tzinfo=VN))  # tắt nhắc chuỗi trong Cài đặt
assert len(sent) == 2
store["streak_enabled"] = True
status.update(alive=False)
run(datetime(2026, 12, 5, 20, 0, tzinfo=VN))  # chuỗi đã đứt: không nhắc
assert len(sent) == 2
open(os.path.join(tempfile.gettempdir(), "streak_mail.html"), "w", encoding="utf-8").write(sent[0][2])
print("OK: thư nhắc giữ chuỗi")
