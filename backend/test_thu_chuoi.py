import os, sys, types
from datetime import datetime, timedelta, timezone
sys.path.insert(0,'.')
import email_notifications as en
import mail_tracking as mt
log=[]
mt.new_send=lambda e,c: (log.append(('new',e,c)) or 'TOK12345abc')
mt.drop_send=lambda t: log.append(('drop',t))
sent=[]
en.send_email=lambda to,s,h,t: sent.append((to,s,h))
now=datetime.now(timezone.utc)
st={"deadline":now+timedelta(hours=2),"current":3,"alive":True,"last_at":now-timedelta(hours=22),"freezes":0}
ok=en._send_scheduled('u1',{"email":"A@x.com"},"streak",lambda uid,tr: en.build_streak_warning(st,now,tr),campaign=en.STREAK_CAMPAIGN)
assert ok and log==[('new','A@x.com','nhac-chuoi')], log
h=sent[0][2]; assert '/api/m/o/TOK12345abc.gif' in h and '/api/m/c/TOK12345abc?u=' in h
# lỗi gửi -> xóa mã
en.send_email=lambda *a: (_ for _ in ()).throw(RuntimeError('x'))
ok=en._send_scheduled('u2',{"email":"b@x.com"},"streak",lambda uid,tr: en.build_streak_warning(st,now,tr),campaign=en.STREAK_CAMPAIGN)
assert not ok and ('drop','TOK12345abc') in log
# không mã vẫn dựng được (gui_thu_thu)
s,h,t=en.build_streak_warning(st,now); assert '/api/m/' not in h
print("OK: thư giữ chuỗi ghi vào mail_sends (nhac-chuoi)")

# Thư nhắc ôn buổi sáng / phần yếu: cũng ghi vào mail_sends (nhac-sang, nhac-phan-yeu) và đo bấm link
os.environ["APP_URL"] = "https://starlyweb.onrender.com"
log.clear(); sent.clear()
en.send_email = lambda to, s, h, t: sent.append((to, s, h))
fake = ("Nhắc ôn", '<html><body><a href="https://starlyweb.onrender.com/study-plans?a=1&amp;b=2">Ôn ngay</a>'
        '<a href="https://evil.com/x">x</a></body></html>', "text")
ok = en._send_scheduled("u3", {"email": "c@x.com"}, "daily", lambda uid, tr: en._apply_track(fake, tr), campaign=en.DAILY_CAMPAIGN)
assert ok and log == [("new", "c@x.com", "nhac-sang")], log
h = sent[0][2]
assert "/api/m/c/TOK12345abc?u=https%3A%2F%2Fstarlyweb.onrender.com%2Fstudy-plans%3Fa%3D1%26b%3D2" in h, h
assert 'href="https://evil.com/x"' in h and "/api/m/o/TOK12345abc.gif" in h
# không có gì để nhắc -> xoá mã, không đếm khống
log.clear()
ok = en._send_scheduled("u4", {"email": "d@x.com"}, "weak", lambda uid, tr: en._apply_track(None, tr), campaign=en.WEAK_CAMPAIGN)
assert ok and log == [("new", "d@x.com", "nhac-phan-yeu"), ("drop", "TOK12345abc")], log
print("OK: thư nhắc ôn sáng / phần yếu ghi vào mail_sends")
