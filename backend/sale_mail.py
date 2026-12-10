"""
Thư "Siêu sale 12.12" (11/12/2026): gói môn giảm 50% trong ngày 12/12 (giá thật do billing.course_price tính).
Gửi bằng: python gui_nhac.py sale-1212 ... (xem gui_nhac.py). Đợt "sale-1212" không bắt đầu bằng "nhac"
nên không tính vào thư nhắc học; vẫn đo mở thư / bấm link.

Mỗi nhóm người nhận một lời mời hợp với họ:
  da_mua          đã mua gói        -> mua thêm môn cho mùa thi
  dung_thu        đang / đã dùng thử -> lên gói đầy đủ với nửa giá
  chua_kich_hoat  có tài khoản, chưa kích hoạt -> nhập mã STARLY dùng thử hoặc mua luôn nửa giá
  form            điền form nhưng chưa tạo tài khoản -> tạo tài khoản, dùng thử, hoặc mua nửa giá
"""

from __future__ import annotations

from billing_mail import FONT, GREEN, GREEN_BG, INK, LAV, LINE, MUTED, PAPER, PERI, PINK, PURPLE_DEEP, _BRAND, _e
from email_notifications import _app_url, mail_img

CAMPAIGN = "sale-1212"
PRICES = (("Gói 1 môn", 59000, 29500, 1), ("Gói 3 môn", 159000, 79500, 3), ("Gói 5 môn", 259000, 129500, 5))
PREHEADER = "Riêng 12/12: mọi gói môn Starly giảm một nửa, gói 1 môn chỉ 29.500đ. Hết 23h59 là về giá cũ."


def _vnd(value: int) -> str:
    return f"{value:,}".replace(",", ".") + "đ"


def _content(group: str) -> dict:
    if group == "da_mua":
        return {
            "title": "Thêm môn cho mùa thi, chỉ nửa giá 🎄",
            "lead": "Cảm ơn bạn đã tin Starly! Mùa thi cuối kỳ đang tới gần, riêng ngày <b>12/12</b> mọi gói "
                    "môn giảm <b>50%</b>. Môn nào còn lo, cứ tải giáo trình lên, Kiki xếp lịch ôn tới tận ngày thi cho bạn.",
            "cta": "Thêm môn giảm 50%",
        }
    if group == "dung_thu":
        return {
            "title": "Học tiếp với Starly, giảm ngay 50% 🎄",
            "lead": "Bạn đã thử học cùng Starly và Kiki rồi. Riêng ngày <b>12/12</b>, gói đầy đủ giảm một nửa: "
                    "học hết cả môn, không giới hạn như bản thử, lịch ôn tự xếp tới ngày thi và quiz cuối mỗi buổi.",
            "cta": "Lên gói đầy đủ, giảm 50%",
        }
    return {
        "title": "12.12 Siêu sale: Starly giảm 50% 🎄",
        "lead": "Mùa thi cuối kỳ tới rồi! Tải giáo trình lên, AI soạn bài từ chính tài liệu của bạn, tự xếp lịch ôn "
                "tới ngày thi, có quiz cuối buổi và thư nhắc ôn để không sót bài nào. Riêng ngày <b>12/12</b>, mọi "
                "gói môn giảm <b>một nửa</b>.",
        "cta": "Săn sale 50% ngay",
    }


def build_sale(name: str, info: dict, track: str | None = None) -> tuple[str, str, str]:
    from mail_tracking import link as track_link, pixel as track_pixel

    app = _app_url()
    group = info.get("nhom") or "chua_kich_hoat"
    c = _content(group)
    buy = track_link(track, f"{app}/?goi=1")
    trial = track_link(track, f"{app}/?ma=STARLY")
    greeting = f"Chào {name}," if name else "Chào bạn,"
    subject = "🎄 12.12 Starly giảm 50%: gói 1 môn chỉ còn 29.500đ, duy nhất ngày 12/12!"

    rows = "".join(
        f'<tr><td style="padding:11px 0;border-bottom:1px dashed {LINE};font-size:15px;font-weight:700;color:{INK}">{_e(label)}'
        f'<div style="font-size:12.5px;font-weight:400;color:{MUTED};margin-top:2px">'
        f'{"Chỉ " + _vnd(round(sale / count / 100) * 100) + " mỗi môn" if count > 1 else "Một môn, học trọn tới ngày thi"}</div></td>'
        f'<td align="right" style="padding:11px 0;border-bottom:1px dashed {LINE};white-space:nowrap">'
        f'<span style="font-size:13px;color:{MUTED};text-decoration:line-through">{_vnd(old)}</span>&nbsp;&nbsp;'
        f'<span style="font-size:20px;font-weight:800;color:{PINK}">{_vnd(sale)}</span></td></tr>'
        for label, old, sale, count in PRICES
    )
    if group in ("da_mua", "dung_thu"):
        extra = ""
    else:
        extra = (
            f'<tr><td style="padding:4px 28px 22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            f'style="background:{GREEN_BG};border:1.5px solid {GREEN};border-radius:16px"><tr><td style="padding:14px 16px;'
            f'font-size:14px;line-height:1.6;color:#2b4a3c"><b style="color:{GREEN}">Muốn thử trước?</b> Đăng nhập Starly và nhập mã '
            f'<b style="color:{INK};letter-spacing:1.5px">STARLY</b> để dùng thử miễn phí đến hết 15/12 (mã có giới hạn lượt). '
            f'<a href="{_e(trial)}" style="color:{GREEN};font-weight:700">Nhập mã dùng thử &rarr;</a></td></tr></table></td></tr>'
        )

    body = f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:{PAPER}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">{_e(PREHEADER)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};font-family:{FONT};color:{INK}">
<tr><td align="center" style="padding:26px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>{_BRAND}</tr></table></td></tr>
<tr><td style="background:#fff;border:2px solid {PURPLE_DEEP};border-radius:24px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="background:{LAV};border-bottom:2px solid {PURPLE_DEEP};padding:24px 28px 22px">
<span style="display:inline-block;background:{PINK};border:1.5px solid {PURPLE_DEEP};color:#fff;font-size:12.5px;font-weight:700;border-radius:999px;padding:5px 12px">Chỉ trong ngày 12/12</span>
<div style="font-size:27px;line-height:1.25;font-weight:700;color:{PURPLE_DEEP};margin-top:14px">{_e(c["title"])}</div>
<div style="font-size:15px;line-height:1.65;color:#4d4366;margin-top:8px"><b style="color:{INK}">{_e(greeting)}</b><br>{c["lead"]}</div>
</td></tr>
<tr><td style="padding:0"><a href="{_e(buy)}"><img src="{mail_img("sale1212")}" width="576" alt="Starly 12.12 Siêu sale: giảm 50% mọi gói môn"
 style="display:block;width:100%;max-width:576px;height:auto;border:0"></a></td></tr>
<tr><td style="padding:22px 28px 4px">
<div style="font-size:13px;font-weight:700;letter-spacing:1.5px;color:{PERI}">BẢNG GIÁ NGÀY 12/12</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px">{rows}</table>
</td></tr>
<tr><td align="center" style="padding:22px 28px 8px">
<a href="{_e(buy)}" style="display:inline-block;background:{PINK};color:#fff;text-decoration:none;font-size:17px;font-weight:700;padding:15px 34px;border-radius:14px;border:2px solid {PURPLE_DEEP}">{_e(c["cta"])} &rarr;</a>
<div style="font-size:12.5px;color:{MUTED};margin-top:10px">Không cần mã giảm giá: từ 0h ngày 12/12, giá trong bảng gói đã giảm sẵn</div>
</td></tr>
<tr><td style="padding:12px 28px 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:6px 0;font-size:14px;line-height:1.5;color:#4d4366">📚 <b style="color:{INK}">Tạo kế hoạch từ tài liệu:</b> tải giáo trình, AI soạn bài và trích nguồn từng ý</td></tr>
<tr><td style="padding:6px 0;font-size:14px;line-height:1.5;color:#4d4366">🗓️ <b style="color:{INK}">Lịch ôn tự xếp</b> tới ngày thi, kèm thư nhắc để không bỏ buổi nào</td></tr>
<tr><td style="padding:6px 0;font-size:14px;line-height:1.5;color:#4d4366">✅ <b style="color:{INK}">Quiz cuối buổi và flashcard</b>, phần nào còn yếu Starly tự cho ôn lại</td></tr>
</table></td></tr>
{extra}
<tr><td style="padding:14px 28px 22px;border-top:1px dashed {LINE};font-size:12.5px;line-height:1.6;color:{MUTED}">
Ưu đãi áp dụng từ <b style="color:{INK}">0h00 đến 23h59 ngày 12/12/2026</b> (giờ Việt Nam) cho gói 1, 3 và 5 môn.
Qua 12/12 giá trở về như cũ. Phiếu giảm giá đổi bằng sao vẫn được trừ thêm.
</td></tr>
</table></td></tr>
<tr><td style="padding:18px 8px 0;font-size:12px;line-height:1.7;color:{MUTED};text-align:center">
Bạn nhận thư này vì đã đăng ký Starly. Không muốn nhận thư? Trả lời thư này để báo nhóm.<br>
<span style="color:#a39db3">STARLY · Học đúng cách hơn mỗi ngày</span>
</td></tr>
</table></td></tr></table>{track_pixel(track)}</body></html>"""
    text = (
        f"{greeting}\nRiêng ngày 12/12, mọi gói môn Starly giảm 50%: gói 1 môn 29.500đ (giá cũ 59.000đ), "
        f"gói 3 môn 79.500đ (159.000đ), gói 5 môn 129.500đ (259.000đ). Áp dụng 0h00 đến 23h59 ngày 12/12/2026.\n"
        f"{c['cta']}: {app}/?goi=1\n"
        + ("" if group in ("da_mua", "dung_thu") else f"Muốn thử trước: nhập mã STARLY để dùng thử miễn phí đến hết 15/12: {app}/?ma=STARLY\n")
    )
    return subject, body, text
