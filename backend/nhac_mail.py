"""
Thư nhắc học cho 10 ngày kiểm chứng (07/12/2026), gửi bằng gui_nhac.py.

Ba loại thư (khớp lịch 10 ngày):
  chua-hoc   7/12 19h: đã dùng thử mà chưa học xong buổi 1 (chưa tạo môn thì nhắc tạo môn)
  lich-on    10/12 19h: hôm nay có buổi ôn theo lịch mà chưa xong
  phan-yeu   12/12: bài quiz gần nhất dưới 80%, mời ôn lại phần yếu
  khao-sat   11/12: mời toàn bộ người dùng điền khảo sát (Google Form). Đợt tên "khao-sat-..." (không bắt đầu
             bằng "nhac") nên KHÔNG tính vào thư nhắc học; vẫn đo mở thư / bấm link.
Mọi link đi qua mail_tracking để đếm mở thư / bấm link, và gắn ?src=email để đo H4.
"""

from __future__ import annotations

from billing_mail import (FONT, GREEN, GREEN_BG, INK, LAV, LINE, MUTED, PAPER, PERI, PINK, PURPLE_DEEP, _BRAND, _e,
                          _mascot_td)
from email_notifications import _app_url

KINDS = ("chua-hoc", "lich-on", "phan-yeu", "khao-sat")
FORM_KHAO_SAT = "https://docs.google.com/forms/d/e/1FAIpQLSeTpZvC2VRWpdz8GC12uUgY5FpNjcaP7znZMo60k0BSyxwnPQ/viewform"


def _content(kind: str, info: dict) -> dict:
    app = _app_url()
    if kind == "chua-hoc" and info.get("nhom") == "co_ma":
        return {
            "subject": "🔑 Mã dùng thử Starly của bạn vẫn đang chờ, nhập mã để bắt đầu",
            "pill": "Chưa nhập mã",
            "title": "Mã dùng thử vẫn đang chờ bạn",
            "lead": "Bạn đã đăng ký dùng thử Starly và mã 7 ngày vẫn còn hạn. Mã nằm trong thư "
                    "\"Chào mừng bạn đến với STARLY\" đã gửi vào Gmail này. Chỉ mất 1 phút để bắt đầu.",
            "cta": ("Mở Starly để nhập mã", app),
            "steps": [
                ("Tìm thư có mã", "Trong Gmail, tìm \"STARLY mã trải nghiệm\" (xem cả mục Quảng cáo, Spam)."),
                ("Đăng nhập bằng đúng Gmail này", "Mã chỉ dùng được với Gmail đã nhận thư."),
                ("Nhập mã rồi học buổi 1", "Dán mã vào ô \"Nhập mã kích hoạt\", tải 1 file giáo trình hoặc dùng tài liệu mẫu, làm quiz cuối buổi."),
            ],
        }
    if kind == "chua-hoc" and not info.get("so_mon"):
        return {
            "subject": "⏰ Mã dùng thử Starly của bạn đang chạy, tạo môn đầu tiên chỉ mất 2 phút",
            "pill": "Còn bản dùng thử",
            "title": "Bạn chưa tạo môn nào",
            "lead": "Bản dùng thử 7 ngày đã bắt đầu từ lúc bạn nhập mã. Tải một file giáo trình lên, chọn ngày thi, "
                    "AI soạn buổi học đầu tiên cho bạn ngay.",
            "cta": ("Tạo môn đầu tiên", f"{app}/study-plans"),
            "steps": [
                ("Bấm Tạo môn", "Đặt tên môn và chọn ngày thi."),
                ("Tải 1 file giáo trình", "PDF, Word hoặc slide, tối đa 30 trang. Chưa có thì dùng tài liệu mẫu trong thư trước."),
                ("Học buổi 1 khoảng 15 phút", "Đọc bài AI soạn, làm quiz cuối buổi để Starly biết phần nào bạn còn yếu."),
            ],
        }
    if kind == "chua-hoc":
        return {
            "subject": "📚 Buổi học đầu tiên trên Starly đang chờ bạn (khoảng 15 phút)",
            "pill": "Buổi 1 đang chờ",
            "title": "Buổi 1 đã soạn xong",
            "lead": "Môn của bạn đã có lộ trình. Học buổi 1 và nộp quiz cuối buổi để Starly xếp lịch ôn đúng phần bạn còn yếu.",
            "cta": ("Học buổi 1 ngay", app),
            "steps": [
                ("Mở Starly", "Buổi hôm nay nằm ngay trang chủ."),
                ("Đọc bài AI soạn", "Mỗi ý đều có trích nguồn từ chính tài liệu của bạn."),
                ("Nộp quiz cuối buổi", "Làm xong là tính hoàn thành buổi 1."),
            ],
        }
    if kind == "lich-on":
        count = int(info.get("so_buoi") or 1)
        streak = int(info.get("chuoi") or 0)
        keep = f" và giữ chuỗi {streak} ngày" if streak > 0 else ""
        return {
            "subject": f"🍌 Kiki đói bụng rồi, cho Kiki ăn {count} buổi học hôm nay nhé",
            "pill": "Kiki đang đói",
            "title": "Kiki đang đói bụng…",
            "lead": f"Kiki chỉ no khi bạn học, mỗi buổi học là một trái chuối cho Kiki. Hôm nay bạn có {count} buổi ôn "
                    f"đến hạn, khoảng 15 phút mỗi buổi. Học xong trước 24h để Kiki no bụng{keep} nha.",
            "cta": ("Cho Kiki ăn chuối ngay", app),
            "mascot": "kikidoi",
            "steps": [
                ("Mở Starly", "Buổi đến hạn nằm ngay trang chủ, Kiki đang nằm chờ ở đó."),
                ("Học và nộp quiz", "Nộp quiz là buổi được tính hoàn thành, Kiki có chuối và vui lại ngay."),
                ("Bận hôm nay?", "Bạn có thể dời buổi này sang ngày khác trong trang lịch học của môn."),
            ],
        }
    if kind == "khao-sat":
        so_buoi = int(info.get("so_buoi_xong") or 0)
        da_hoc = f"Bạn đã học {so_buoi} buổi cùng Starly và Kiki. " if so_buoi > 0 else "Cảm ơn bạn đã tạo tài khoản Starly. "
        return {
            "subject": "💬 Starly cần bạn 5 phút: góp ý để Starly học cùng bạn tốt hơn",
            "pill": "Khảo sát · khoảng 5 phút",
            "title": "Bạn thấy Starly thế nào?",
            "lead": da_hoc + "Nhóm Starly là sinh viên đang làm sản phẩm này, mỗi câu trả lời của bạn đều được đọc kỹ "
                    "và dùng để sửa web ngay trong tuần. Khen hay chê đều quý, cứ nói thật nhé.",
            "cta": ("Điền khảo sát (5 phút)", info.get("form") or FORM_KHAO_SAT),
            "mascot": "kikivui",
            "steps": [
                ("Bấm nút phía trên", "Khảo sát mở bằng Google Form, không cần đăng nhập Starly."),
                ("Trả lời theo trải nghiệm thật", "Phần nào dễ dùng, phần nào khó hiểu, AI soạn bài có đúng không."),
                ("Bấm Gửi là xong", "Kiki cảm ơn bạn bằng một nải chuối 🍌. Nhóm sẽ báo lại những gì đã sửa nhờ góp ý của bạn."),
            ],
        }
    score = info.get("diem_phan_tram")
    return {
        "subject": "🎯 Ôn lại phần còn yếu trên Starly trước khi thi",
        "pill": "Phần cần ôn lại",
        "title": "Còn vài chỗ chưa chắc",
        "lead": (f"Bài quiz gần nhất bạn đạt {int(score)}%. " if score is not None else "")
                + "Starly đã gom các câu sai thành phần ôn lại ngắn, kèm trích nguồn trong tài liệu của bạn.",
        "cta": ("Ôn phần yếu", f"{app}/weak-areas"),
        "steps": [
            ("Mở phần cần ôn", "Mỗi phần yếu có tóm tắt ngắn và trích nguồn."),
            ("Làm lại quiz", "Đạt từ 80% là phần đó được tính đã vững."),
        ],
    }


def build_reminder(kind: str, name: str, info: dict, track: str | None = None) -> tuple[str, str, str]:
    from mail_tracking import link as track_link, pixel as track_pixel

    c = _content(kind, info)
    label, href = c["cta"]
    href = track_link(track, href)
    greeting = f"Chào {name}," if name else "Chào bạn,"
    backup_html = ""
    if kind == "khao-sat":  # link thẳng tới form, phòng khi nút đo lượt bấm không mở được
        direct = c["cta"][1]
        backup_html = (f'<tr><td align="center" style="padding:2px 28px 14px;font-size:12.5px;color:{MUTED}">'
                       f'Nút không mở được? <a href="{_e(direct)}" style="color:{PERI};font-weight:700">Mở form khảo sát tại đây</a>'
                       f'</td></tr>')
    steps_html = "".join(
        f'<tr><td width="40" valign="top" style="padding:8px 0"><div style="width:30px;height:30px;line-height:30px;border-radius:50%;'
        f'background:{PERI};color:#fff;text-align:center;font-weight:700;font-size:14px">{i + 1}</div></td>'
        f'<td style="padding:8px 0;font-size:14px;line-height:1.5;color:#4d4366"><b style="color:{INK}">{_e(head)}</b><br>{_e(body)}</td></tr>'
        for i, (head, body) in enumerate(c["steps"])
    )
    body = f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:{PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};font-family:{FONT};color:{INK}">
<tr><td align="center" style="padding:26px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>{_BRAND}</tr></table></td></tr>
<tr><td style="background:#fff;border:2px solid {PURPLE_DEEP};border-radius:24px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="background:{LAV};border-bottom:2px solid {PURPLE_DEEP};padding:24px 28px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="padding-bottom:22px">
<span style="display:inline-block;background:{GREEN_BG};border:1.5px solid {GREEN};color:{GREEN};font-size:12.5px;font-weight:700;border-radius:999px;padding:5px 12px">{_e(c["pill"])}</span>
<div style="font-size:28px;line-height:1.2;font-weight:700;color:{PURPLE_DEEP};margin-top:14px">{_e(c["title"])}</div>
<div style="font-size:15px;line-height:1.6;color:#4d4366;margin-top:8px"><b style="color:{INK}">{_e(greeting)}</b><br>{_e(c["lead"])}</div>
</td>
{_mascot_td(132 if c.get("mascot") in ("kikidoi", "kikivui") else 120, c.get("mascot") or "starly")}
</tr></table></td></tr>
<tr><td align="center" style="padding:24px 28px 8px">
<a href="{_e(href)}" style="display:inline-block;background:{PINK};color:#fff;text-decoration:none;font-size:16px;font-weight:700;padding:14px 32px;border-radius:14px;border:2px solid {PURPLE_DEEP}">{_e(label)} &rarr;</a>
</td></tr>
{backup_html}<tr><td style="padding:16px 28px 22px;border-top:1px dashed {LINE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{steps_html}</table>
</td></tr>
</table></td></tr>
<tr><td style="padding:18px 8px 0;font-size:12px;line-height:1.7;color:{MUTED};text-align:center">
Bạn nhận thư này vì đang dùng Starly. Không muốn nhận thư? Trả lời thư này để báo nhóm.<br>
<span style="color:#a39db3">STARLY · Học đúng cách hơn mỗi ngày</span>
</td></tr>
</table></td></tr></table>{track_pixel(track)}</body></html>"""
    text = f"{greeting}\n{c['lead']}\n{label}: {c['cta'][1]}\n"
    return c["subject"], body, text
