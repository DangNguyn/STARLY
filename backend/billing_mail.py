"""
Thư hoá đơn gửi ngay sau khi thanh toán gói thành công (billing.apply_billing_payment).

Gửi kể cả khi người dùng đã tắt thông báo học tập. HTML dùng bảng + style nội dòng để hiện đúng trong Gmail.
Logo STARLY và Starly (chú khỉ) do email_notifications.send_email xử lý: có địa chỉ web công khai thì dùng ảnh
trên web, chạy ở máy (localhost) thì gắn thẳng ảnh vào thư (backend/mail_assets).
"""

from __future__ import annotations

import html
import re
from datetime import datetime, timedelta, timezone

from email_notifications import _app_url, mail_img, send_email

PURPLE_DEEP = "#33094a"
PINK = "#e0457b"
PERI = "#5b7fe3"
INK = "#24123a"
MUTED = "#716a82"
PAPER = "#fbf8f1"
LINE = "#ece6ef"
LAV = "#eef1fd"
GREEN = "#1f7a55"
GREEN_BG = "#e6f6ee"
FONT = "'Be Vietnam Pro','Segoe UI',Roboto,Helvetica,Arial,sans-serif"
VIETNAM_TZ = timezone(timedelta(hours=7))


_MASKED_EMAIL = re.compile(r"(•••@)([A-Za-z0-9.-]+)")


def _e(value) -> str:
    text = html.escape(str(value))
    # Gmail tự biến "gmail.com" trong email đã che thành link xanh: chèn ký tự rỗng để giữ chữ thường
    return _MASKED_EMAIL.sub(lambda m: m.group(1) + "&#8203;" + m.group(2).replace(".", "&#8203;."), text)


_BRAND = (
    f'<td valign="middle"><img src="{mail_img("logo")}" width="36" height="36" alt="" style="display:block;border:0;border-radius:50%"></td>'
    f'<td valign="middle" style="padding-left:10px;font-size:19px;font-weight:800;letter-spacing:2.5px;color:{PURPLE_DEEP}">STARLY</td>'
)


def _mascot_td(width: int, name: str = "starly") -> str:
    """Kiki (chú khỉ) góc phải phần đầu thư. name: "starly" (vẫy tay) hoặc "kikidoi" (đói bụng, thư nhắc học)."""
    return (
        f'<td width="{width + 12}" valign="bottom" align="right"><img src="{mail_img(name)}" width="{width}" alt="Kiki" '
        f'style="display:block;width:{width}px;height:auto;border:0"></td>'
    )


def _vnd(amount) -> str:
    return f"{int(amount):,}".replace(",", ".") + "đ"


def _date(value) -> str:
    if not value:
        return "—"
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return str(value)
    return moment.astimezone(VIETNAM_TZ).strftime("%d/%m/%Y")


def _now_text() -> str:
    return datetime.now(VIETNAM_TZ).strftime("%d/%m/%Y, %H:%M")


def _mask(email: str) -> str:
    if "@" not in email:
        return email
    name, domain = email.split("@", 1)
    return (name[:6] + "•••" if len(name) > 6 else name[:2] + "•••") + "@" + domain


def _tile(label: str, big: str, delta: str, note: str, width: str) -> str:
    return f"""<td width="{width}" valign="top" style="padding:0 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px solid {PURPLE_DEEP};border-radius:16px">
<tr><td style="padding:14px 16px 4px;font-size:12px;font-weight:700;color:{MUTED};text-transform:uppercase;letter-spacing:.6px">{_e(label)}</td></tr>
<tr><td style="padding:0 16px;font-size:30px;line-height:1.15;font-weight:700;color:{INK}">{_e(big)}</td></tr>
<tr><td style="padding:6px 16px 14px"><span style="display:inline-block;background:{GREEN_BG};color:{GREEN};font-size:12px;font-weight:700;border-radius:999px;padding:3px 10px">{_e(delta)}</span><span style="font-size:12px;color:{MUTED};padding-left:6px">{_e(note)}</span></td></tr>
</table></td>"""


def _row(key: str, value: str) -> str:
    return (
        f'<tr><td style="padding:9px 0;font-size:14px;color:{MUTED};border-bottom:1px dashed {LINE}">{_e(key)}</td>'
        f'<td align="right" style="padding:9px 0;font-size:14px;font-weight:700;color:{INK};border-bottom:1px dashed {LINE}">{_e(value)}</td></tr>'
    )


def _layout(*, pill: str, title_html: str, lead_html: str, tiles: list[tuple[str, str, str, str]], cta: tuple[str, str],
            code: str, rows: list[tuple[str, str]], amount: int, steps_title: str, steps: list[tuple[str, str]], tip_html: str) -> str:
    width = f"{100 // len(tiles)}%"
    tiles_html = "".join(_tile(*tile, width) for tile in tiles)
    steps_html = "".join(
        f'<tr><td width="40" valign="top" style="padding:8px 0"><div style="width:30px;height:30px;line-height:30px;border-radius:50%;'
        f'background:{PERI};color:#fff;text-align:center;font-weight:700;font-size:14px">{index + 1}</div></td>'
        f'<td style="padding:8px 0;font-size:14px;line-height:1.5;color:#4d4366"><b style="color:{INK}">{_e(head)}</b><br>{_e(body)}</td></tr>'
        for index, (head, body) in enumerate(steps)
    )
    rows_html = "".join(_row(key, value) for key, value in rows)
    label, href = cta
    return f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700&amp;display=swap" rel="stylesheet"></head>
<body style="margin:0;background:{PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};font-family:{FONT};color:{INK}">
<tr><td align="center" style="padding:26px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
{_BRAND}</tr></table></td></tr>
<tr><td style="background:#fff;border:2px solid {PURPLE_DEEP};border-radius:24px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="background:{LAV};border-bottom:2px solid {PURPLE_DEEP};padding:26px 28px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="padding-bottom:24px">
<span style="display:inline-block;background:{GREEN_BG};border:1.5px solid {GREEN};color:{GREEN};font-size:12.5px;font-weight:700;border-radius:999px;padding:5px 12px">&#10003;&nbsp; {_e(pill)}</span>
<div style="font-size:30px;line-height:1.15;font-weight:700;color:{PURPLE_DEEP};margin-top:14px">{title_html}</div>
<div style="font-size:15px;line-height:1.6;color:#4d4366;margin-top:10px">{lead_html}</div>
</td>
{_mascot_td(140)}
</tr></table></td></tr>
<tr><td style="padding:22px 22px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{tiles_html}</tr></table></td></tr>
<tr><td align="center" style="padding:18px 28px 8px">
<a href="{_e(href)}" style="display:inline-block;background:{PINK};color:#fff;text-decoration:none;font-size:16px;font-weight:700;padding:15px 34px;border-radius:14px;border:2px solid {PURPLE_DEEP}">{_e(label)} &rarr;</a>
</td></tr>
<tr><td style="padding:18px 28px 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};border-radius:16px">
<tr><td style="padding:16px 18px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:13px;font-weight:700;color:{PURPLE_DEEP};text-transform:uppercase;letter-spacing:.6px">Hoá đơn</td>
<td align="right" style="font-size:13px;color:{MUTED}">#{_e(code)}</td></tr></table></td></tr>
<tr><td style="padding:4px 18px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows_html}
<tr><td style="padding:12px 0 4px;font-size:15px;font-weight:700;color:{INK}">Đã thanh toán</td><td align="right" style="padding:12px 0 4px;font-size:22px;font-weight:700;color:{PINK}">{_vnd(amount)}</td></tr>
</table></td></tr>
<tr><td style="padding:0 18px 14px;font-size:12px;color:{MUTED}">Chuyển khoản ngân hàng · {_now_text()}</td></tr>
</table></td></tr>
<tr><td style="padding:16px 28px 8px">
<div style="font-size:13px;font-weight:700;color:{PERI};text-transform:uppercase;letter-spacing:.6px;margin-bottom:2px">{_e(steps_title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{steps_html}</table>
</td></tr>
<tr><td style="padding:14px 28px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff5d6;border:1.5px solid #f3dc9b;border-radius:14px"><tr>
<td style="padding:12px 16px;font-size:13px;line-height:1.55;color:#7a5200">{tip_html}</td></tr></table>
</td></tr>
</table></td></tr>
<tr><td style="padding:18px 8px 0;font-size:12px;line-height:1.7;color:{MUTED};text-align:center">
Thư gửi tự động sau khi thanh toán, kể cả khi bạn đã tắt thông báo học tập.<br>
Cần hỗ trợ? Trả lời thư này kèm mã đơn <b style="color:{INK}">{_e(code)}</b>.<br>
<span style="color:#a39db3">STARLY · Học đúng cách hơn mỗi ngày</span>
</td></tr>
</table></td></tr></table></body></html>"""


def build_receipt(order: dict, change: dict) -> tuple[str, str, str]:
    """(tiêu đề, html, văn bản thường) cho thư hoá đơn."""
    from billing import ADDON_MAX_PER_SUBJECT, PRODUCTS

    code = order["code"]
    amount = int(order["amount"])
    email = order.get("email") or ""

    if change["kind"] == "course":
        product = PRODUCTS[order["product"]]
        before, after, added = change["before"], change["after"], change["added"]
        subject = f"Cảm ơn bạn! {product['name']} đã sẵn sàng"
        body = _layout(
            pill="Đã thanh toán",
            title_html=f"Cảm ơn bạn!<br>{_e(product['name'])} đã sẵn sàng",
            lead_html=f"Starly đã cộng thêm <b>{added} lượt tạo môn</b> và gia hạn toàn bộ lượt còn lại thêm 6 tháng.",
            tiles=[
                ("Lượt tạo môn", str(after["credits"]), f"+{added} lượt", f"trước: {before['credits']}"),
                ("Dùng đến", _date(after["expires_at"]), "+6 tháng", f"trước: {_date(before['expires_at'])}"),
            ],
            cta=("Tạo môn mới ngay", f"{_app_url()}/study-plans"),
            code=code,
            rows=[("Gói", product["name"]), ("Đơn giá", f"{_vnd(amount // product['credits'])} / môn"), ("Tài khoản", _mask(email))],
            amount=amount,
            steps_title="Bắt đầu một môn trong 3 bước",
            steps=[
                ("Tải giáo trình lên", "PDF, Word hoặc slide, tối đa 300 trang mỗi môn."),
                ("Chọn ngày thi và giờ học mỗi ngày", "AI chia thành các buổi học ngắn, vừa lịch của bạn."),
                ("Học mỗi ngày, làm bài kiểm tra", "Phần sai được ôn lại đúng lúc, nhắc qua Gmail."),
            ],
            tip_html="<b>Mẹo:</b> bấm <b>Kiểm tra hạn mức</b> trước khi tạo môn để biết tài liệu có vừa 300 trang, 5 file, 50 buổi không. Kiểm tra không trừ lượt.",
        )
        text = (
            f"Cảm ơn bạn! {product['name']} đã sẵn sàng.\n"
            f"Lượt tạo môn: {before['credits']} -> {after['credits']}. Dùng đến: {_date(after['expires_at'])}.\n"
            f"Mã đơn: {code}. Đã thanh toán: {_vnd(amount)}.\n"
            f"Tạo môn mới: {_app_url()}/study-plans\n"
        )
        return subject, body, text

    if change["kind"] == "pack":
        name = change["subject"]
        sessions = int(change.get("sessions") or 0)
        subject = f"Gói ôn {name} đã mở"
        body = _layout(
            pill="Đã thanh toán",
            title_html=f"Gói ôn {_e(name)}<br>đã mở",
            lead_html="Các buổi học đã được xếp vào lịch, bạn học được ngay bây giờ.",
            tiles=[
                ("Buổi học", str(sessions), "đã vào lịch", "mở hết ngay"),
                ("Dùng đến", _date(change["expires_at"]) if change.get("expires_at") else "—", "2 tuần", "tính từ hôm nay"),
            ],
            cta=("Bắt đầu học", f"{_app_url()}/study-plans/{change['exam_plan_id']}" if change.get("exam_plan_id") else f"{_app_url()}/study-packs"),
            code=code,
            rows=[("Gói", f"Gói ôn {name}"), ("Tài khoản", _mask(email))],
            amount=amount,
            steps_title="Học gói ôn thế nào",
            steps=[
                ("Học lần lượt từng buổi", "Mỗi buổi có bài soạn sẵn và câu hỏi ôn nhanh."),
                ("Làm bài kiểm tra cuối buổi", "Phần sai được nhắc ôn lại trước ngày thi."),
            ],
            tip_html="Gói ôn soạn sẵn <b>không trừ lượt tạo môn</b>. Trước khi hết hạn 2 ngày, Starly sẽ nhắc bạn.",
        )
        text = (
            f"Gói ôn {name} đã mở: {sessions} buổi đã vào lịch.\n"
            f"Mã đơn: {code}. Đã thanh toán: {_vnd(amount)}.\n"
            f"Bắt đầu học: {_app_url()}/study-packs\n"
        )
        return subject, body, text

    name = change["subject"]
    before, after, addons = change["before"], change["after"], change["addons"]
    quantity = int(order.get("quantity") or 1)
    left = ADDON_MAX_PER_SUBJECT - addons
    subject = f"Đã nạp thêm cho môn {name}"
    body = _layout(
        pill="Đã nạp thêm",
        title_html=f"{_e(name)}<br>được nới hạn mức",
        lead_html=f"Gói nạp đã áp dụng ngay cho môn <b>{_e(name)}</b>, không cần tạo lại môn.",
        tiles=[
            ("Trang", str(after["pages"]), f"+{after['pages'] - before['pages']}", f"trước: {before['pages']}"),
            ("File", str(after["files"]), f"+{after['files'] - before['files']}", f"trước: {before['files']}"),
            ("Buổi học", str(after["sessions"]), f"+{after['sessions'] - before['sessions']}", f"trước: {before['sessions']}"),
        ],
        cta=(f"Mở môn {name}", f"{_app_url()}/study-plans/{change['exam_plan_id']}"),
        code=code,
        rows=[("Gói", f"{quantity} gói nạp thêm"), ("Áp dụng cho", name), ("Đã nạp", f"{addons} / {ADDON_MAX_PER_SUBJECT} gói")],
        amount=amount,
        steps_title="Tiếp theo",
        steps=[
            ("Tài liệu dài hơn đã được nhận", "Môn này giờ chứa được nhiều trang, nhiều file và nhiều buổi học hơn."),
            ("Lịch học vừa với hạn mức mới", "Các buổi học vẫn xếp trước ngày thi, giữ 20% thời gian để ôn."),
        ],
        tip_html=(
            f"Mỗi file vẫn tối đa <b>100 trang và 50 MB</b>. "
            + (f"Môn này còn nạp thêm được <b>{left} gói</b> nữa." if left > 0 else "Môn này đã nạp tối đa 2 gói.")
        ),
    )
    text = (
        f"Đã nạp thêm cho môn {name}.\n"
        f"Trang: {before['pages']} -> {after['pages']}, File: {before['files']} -> {after['files']}, "
        f"Buổi: {before['sessions']} -> {after['sessions']}.\n"
        f"Mã đơn: {code}. Đã thanh toán: {_vnd(amount)}.\n"
    )
    return subject, body, text


def send_receipt(order: dict, change: dict) -> None:
    email = order.get("email")
    if not email:
        raise RuntimeError("Đơn không có email người mua")
    subject, body, text = build_receipt(order, change)
    send_email(email, subject, body, text)


# ============================================================
# Thư gửi mã kích hoạt (thanh toán gói môn xong)
# ============================================================

def build_code_email(order: dict, activation: dict) -> tuple[str, str, str]:
    from billing import PRODUCTS

    product = PRODUCTS[activation["product"]]
    code = activation["code"]
    amount = int(order["amount"])
    email = order.get("email") or ""
    expires = _date(activation.get("expires_at")) if activation.get("expires_at") else "Không giới hạn"
    gift = bool(order.get("gift"))  # quà tặng (tang_qua.py, 06/12/2026): không có hoá đơn, đổi lời chào
    subject = (
        f"🎁 Chúc mừng bạn! Starly tặng bạn {product['name']} miễn phí – mã kích hoạt: {code}"
        if gift else f"Mã kích hoạt {product['name']} của bạn: {code}"
    )
    rows_html = "".join(
        _row(key, value)
        for key, value in [
            ("Gói", product["name"]),
            ("Sau khi kích hoạt", f"{product['credits']} lượt tạo môn, dùng 6 tháng"),
            ("Tài khoản", _mask(email)),
            ("Hạn nhập mã", expires),
        ]
    )
    steps = [
        ("Mở Starly và đăng nhập", "Đúng tài khoản Gmail đã nhận thư này." if gift else "Đúng tài khoản Gmail đã mua gói."),
        ("Nhập mã 6 ký tự", "Ô nhập mã hiện ngay khi vào trang chủ, hoặc trong cửa sổ gói."),
        ("Tạo môn đầu tiên", "Tải giáo trình lên, chọn ngày thi, AI soạn lộ trình cho bạn."),
    ]
    steps_html = "".join(
        f'<tr><td width="40" valign="top" style="padding:8px 0"><div style="width:30px;height:30px;line-height:30px;border-radius:50%;'
        f'background:{PERI};color:#fff;text-align:center;font-weight:700;font-size:14px">{index + 1}</div></td>'
        f'<td style="padding:8px 0;font-size:14px;line-height:1.5;color:#4d4366"><b style="color:{INK}">{_e(head)}</b><br>{_e(body)}</td></tr>'
        for index, (head, body) in enumerate(steps)
    )
    body = f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700&amp;display=swap" rel="stylesheet"></head>
<body style="margin:0;background:{PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};font-family:{FONT};color:{INK}">
<tr><td align="center" style="padding:26px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
{_BRAND}</tr></table></td></tr>
<tr><td style="background:#fff;border:2px solid {PURPLE_DEEP};border-radius:24px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="background:{LAV};border-bottom:2px solid {PURPLE_DEEP};padding:24px 28px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="padding-bottom:22px">
<span style="display:inline-block;background:{GREEN_BG};border:1.5px solid {GREEN};color:{GREEN};font-size:12.5px;font-weight:700;border-radius:999px;padding:5px 12px">{"&#127873;&nbsp; Quà tặng may mắn" if gift else "&#10003;&nbsp; Đã thanh toán"}</span>
<div style="font-size:28px;line-height:1.2;font-weight:700;color:{PURPLE_DEEP};margin-top:14px">Mã kích hoạt<br>{_e(product['name'])}</div>
<div style="font-size:15px;line-height:1.6;color:#4d4366;margin-top:8px">{"Chúc mừng bạn là một trong những bạn may mắn nhận quà từ Starly! Gói này hoàn toàn miễn phí, nhập mã bên dưới lúc bạn muốn bắt đầu học." if gift else "Cảm ơn bạn đã mua gói. Nhập mã bên dưới lúc bạn muốn bắt đầu học."}</div>
</td>
{_mascot_td(128)}
</tr></table></td></tr>
<tr><td align="center" style="padding:26px 28px 8px">
<div style="font-size:13px;color:{MUTED}">Mã kích hoạt của bạn</div>
<div style="margin-top:10px;display:inline-block;border:2px dashed {PINK};border-radius:18px;background:#fdedf3;padding:14px 28px;font-size:40px;line-height:1;font-weight:700;letter-spacing:12px;color:#a3204f;font-family:'Courier New',Courier,monospace">{_e(code)}</div>
<div style="font-size:13px;color:#4d4366;margin-top:12px">Chỉ dùng được cho tài khoản <b>{_e(_mask(email))}</b>, mỗi mã một lần.</div>
</td></tr>
<tr><td align="center" style="padding:16px 28px 6px">
<a href="{_e(_app_url())}" style="display:inline-block;background:{PINK};color:#fff;text-decoration:none;font-size:16px;font-weight:700;padding:14px 32px;border-radius:14px;border:2px solid {PURPLE_DEEP}">Mở Starly để nhập mã &rarr;</a>
</td></tr>
<tr><td style="padding:18px 28px 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};border-radius:16px">
<tr><td style="padding:16px 18px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:13px;font-weight:700;color:{PURPLE_DEEP};text-transform:uppercase;letter-spacing:.6px">{"Quà tặng" if gift else "Hoá đơn"}</td>
<td align="right" style="font-size:13px;color:{MUTED}">#{_e(order['code'])}</td></tr></table></td></tr>
<tr><td style="padding:4px 18px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows_html}
<tr><td style="padding:12px 0 4px;font-size:15px;font-weight:700;color:{INK}">{"Bạn trả" if gift else "Đã thanh toán"}</td><td align="right" style="padding:12px 0 4px;font-size:22px;font-weight:700;color:{PINK}">{"0đ" if gift else _vnd(amount)}{f' <span style="font-size:13px;color:{MUTED};text-decoration:line-through;font-weight:600">{_vnd(product["price"])}</span>' if gift and product.get("price") else ""}</td></tr>
</table></td></tr>
<tr><td style="padding:0 18px 14px;font-size:12px;color:{MUTED}">{"Quà tặng từ Starly" if gift else "Chuyển khoản ngân hàng"} · {_now_text()}</td></tr>
</table></td></tr>
<tr><td style="padding:16px 28px 20px">
<div style="font-size:13px;font-weight:700;color:{PERI};text-transform:uppercase;letter-spacing:.6px;margin-bottom:2px">Cách kích hoạt</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{steps_html}</table>
</td></tr>
<tr><td style="padding:0 28px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff5d6;border:1.5px solid #f3dc9b;border-radius:14px"><tr>
<td style="padding:12px 16px;font-size:13px;line-height:1.55;color:#7a5200"><b>Giữ mã cẩn thận:</b> không gửi mã cho người khác. Thời hạn 6 tháng của lượt tạo môn tính từ lúc bạn nhập mã, không phải từ hôm nay.</td></tr></table>
</td></tr>
</table></td></tr>
<tr><td style="padding:18px 8px 0;font-size:12px;line-height:1.7;color:{MUTED};text-align:center">
{"Thư quà tặng từ Starly." if gift else "Thư gửi tự động sau khi thanh toán, kể cả khi bạn đã tắt thông báo học tập."}<br>
Cần hỗ trợ? Trả lời thư này kèm mã đơn <b style="color:{INK}">{_e(order['code'])}</b>.<br>
<span style="color:#a39db3">STARLY · Học đúng cách hơn mỗi ngày</span>
</td></tr>
</table></td></tr></table></body></html>"""
    if gift:
        text = (
            f"Chúc mừng bạn! Starly tặng bạn {product['name']} miễn phí.\n"
            f"Mã kích hoạt: {code} (chỉ dùng cho tài khoản {_mask(email)}, hạn nhập: {expires}).\n"
            f"Mở {_app_url()} , đăng nhập và nhập mã để nhận {product['credits']} lượt tạo môn (dùng 6 tháng từ lúc kích hoạt).\n"
        )
        return subject, body, text
    text = (
        f"Cảm ơn bạn đã mua {product['name']}.\n"
        f"Mã kích hoạt: {code} (chỉ dùng cho tài khoản {_mask(email)}, hạn nhập: {expires}).\n"
        f"Mở {_app_url()} , đăng nhập và nhập mã để nhận {product['credits']} lượt tạo môn (dùng 6 tháng từ lúc kích hoạt).\n"
        f"Mã đơn: {order['code']}. Đã thanh toán: {_vnd(amount)}.\n"
    )
    return subject, body, text


def send_code(order: dict, activation: dict) -> None:
    email = order.get("email")
    if not email:
        raise RuntimeError("Đơn không có email người mua")
    subject, body, text = build_code_email(order, activation)
    send_email(email, subject, body, text)


# ============================================================
# Thư gửi mã dùng thử cho người đăng ký qua form (send_trial_codes.py)
# ============================================================

def build_trial_email(name: str, email: str, code: str, expires_at: str | None,
                      samples: list[tuple[str, str]] | None = None, guide: str | None = None,
                      track: str | None = None) -> tuple[str, str, str]:
    """samples: [(tên tài liệu mẫu, link tải)] cho người chưa có tài liệu (AI đã học trước, xem hoc_truoc.py).
    guide: link bài viết hướng dẫn nhập mã (05/12/2026)."""
    # Đo thư (07/12/2026): link đi qua máy chủ để đếm lượt bấm, ảnh 1x1 để đếm lượt mở (mail_tracking.py)
    from mail_tracking import link as _track_link, pixel as _track_pixel

    def go(url: str) -> str:
        return _track_link(track, url)

    tracking_pixel = _track_pixel(track)

    from billing import TRIAL_DAYS, TRIAL_LIMITS

    deadline = _date(expires_at) if expires_at else "Không giới hạn"
    greeting = f"Chào {name}," if name else "Chào bạn,"
    # 06/12/2026: tiêu đề báo Starly ra mắt (nội dung thư giữ nguyên)
    subject = f"🎉 Chào mừng bạn đến với STARLY: Mã trải nghiệm miễn phí {TRIAL_DAYS} ngày đã sẵn sàng!"
    rows_html = "".join(
        _row(key, value)
        for key, value in [
            ("Thời gian dùng thử", f"{TRIAL_DAYS} ngày, tính từ lúc nhập mã"),
            ("Số môn", "1 môn"),
            ("Tài liệu", f"1 file, tối đa {TRIAL_LIMITS['file_mb']} MB và {TRIAL_LIMITS['pages']} trang"),
            ("Buổi học", f"Tối đa {TRIAL_LIMITS['sessions']} buổi"),
            ("Tài khoản", _mask(email)),
            ("Hạn nhập mã", deadline),
        ]
    )
    steps = [
        ("Mở Starly và đăng nhập", f"Bằng đúng Gmail {_mask(email)} bạn đã điền khi đăng ký."),
        ("Nhập mã 6 ký tự", "Ô nhập mã hiện ngay khi vào trang chủ." + (" Có bài hướng dẫn trên Facebook bên dưới." if guide else "")),
        ("Tạo môn đầu tiên", "Tải giáo trình lên, chọn ngày thi, AI soạn lộ trình cho bạn."
         + (" Chưa có tài liệu? Dùng tài liệu mẫu bên dưới." if samples else "")),
    ]
    guide_html = ""
    if guide:
        guide_html = f"""<tr><td style="padding:0 28px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1.5px dashed {PERI};border-radius:16px"><tr><td style="padding:14px 18px">
<div style="font-size:13px;font-weight:700;color:{PERI};text-transform:uppercase;letter-spacing:.6px">&#128214;&nbsp; Hướng dẫn nhập mã</div>
<div style="font-size:13.5px;line-height:1.55;color:#4d4366;margin:4px 0 10px">Bạn có thể xem bài viết hướng dẫn nhập mã từng bước trên Facebook. Nếu thấy hay, đừng ngại chia sẻ cho bạn bè cùng học nhé! &#128153;</div>
<a href="{_e(go(guide))}" style="display:inline-block;background:#1877f2;border:2px solid {PURPLE_DEEP};border-radius:12px;padding:9px 16px;color:#fff;font-size:14px;font-weight:700;text-decoration:none">Xem bài viết hướng dẫn trên Facebook &rarr;</a>
</td></tr></table></td></tr>
"""
    samples_html = ""
    if samples:
        links = "".join(
            f'<tr><td style="padding:5px 0"><a href="{_e(go(url))}" style="display:inline-block;background:#fff;border:1.5px solid {PURPLE_DEEP};'
            f'border-radius:12px;padding:9px 14px;color:{PURPLE_DEEP};font-size:14px;font-weight:700;text-decoration:none">&#128196;&nbsp; {_e(title)}</a></td></tr>'
            for title, url in samples
        )
        samples_html = f"""<tr><td style="padding:0 28px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{LAV};border-radius:16px"><tr><td style="padding:14px 18px">
<div style="font-size:13px;font-weight:700;color:{PURPLE_DEEP};text-transform:uppercase;letter-spacing:.6px">Chưa có tài liệu để thử?</div>
<div style="font-size:13.5px;line-height:1.55;color:#4d4366;margin:4px 0 6px">Tải một file mẫu dưới đây rồi tải lên Starly khi tạo môn. Hoặc dùng giáo trình của chính bạn cũng được.</div>
<table role="presentation" cellpadding="0" cellspacing="0">{links}</table>
</td></tr></table></td></tr>
"""
    steps_html = "".join(
        f'<tr><td width="40" valign="top" style="padding:8px 0"><div style="width:30px;height:30px;line-height:30px;border-radius:50%;'
        f'background:{PERI};color:#fff;text-align:center;font-weight:700;font-size:14px">{index + 1}</div></td>'
        f'<td style="padding:8px 0;font-size:14px;line-height:1.5;color:#4d4366"><b style="color:{INK}">{_e(head)}</b><br>{_e(body)}</td></tr>'
        for index, (head, body) in enumerate(steps)
    )
    body = f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700&amp;display=swap" rel="stylesheet"></head>
<body style="margin:0;background:{PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};font-family:{FONT};color:{INK}">
<tr><td align="center" style="padding:26px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
{_BRAND}</tr></table></td></tr>
<tr><td style="background:#fff;border:2px solid {PURPLE_DEEP};border-radius:24px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="background:{LAV};border-bottom:2px solid {PURPLE_DEEP};padding:24px 28px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="padding-bottom:22px">
<span style="display:inline-block;background:{GREEN_BG};border:1.5px solid {GREEN};color:{GREEN};font-size:12.5px;font-weight:700;border-radius:999px;padding:5px 12px">&#127873;&nbsp; Quà đăng ký</span>
<div style="font-size:28px;line-height:1.2;font-weight:700;color:{PURPLE_DEEP};margin-top:14px">Dùng thử miễn phí<br>{TRIAL_DAYS} ngày</div>
<div style="font-size:15px;line-height:1.6;color:#4d4366;margin-top:8px">{_e(greeting)} cảm ơn bạn đã đăng ký. Đây là mã dùng thử dành riêng cho bạn.</div>
</td>
{_mascot_td(128)}
</tr></table></td></tr>
<tr><td align="center" style="padding:26px 28px 8px">
<div style="font-size:13px;color:{MUTED}">Mã dùng thử của bạn</div>
<div style="margin-top:10px;display:inline-block;border:2px dashed {PINK};border-radius:18px;background:#fdedf3;padding:14px 28px;font-size:40px;line-height:1;font-weight:700;letter-spacing:12px;color:#a3204f;font-family:'Courier New',Courier,monospace">{_e(code)}</div>
<div style="font-size:13px;color:#4d4366;margin-top:12px">Chỉ dùng được cho tài khoản <b>{_e(_mask(email))}</b>. Nhập trước <b>{_e(deadline)}</b>.</div>
</td></tr>
<tr><td align="center" style="padding:16px 28px 6px">
<a href="{_e(go(_app_url()))}" style="display:inline-block;background:{PINK};color:#fff;text-decoration:none;font-size:16px;font-weight:700;padding:14px 32px;border-radius:14px;border:2px solid {PURPLE_DEEP}">Mở Starly để nhập mã &rarr;</a>
</td></tr>
<tr><td style="padding:18px 28px 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};border-radius:16px">
<tr><td style="padding:16px 18px 4px;font-size:13px;font-weight:700;color:{PURPLE_DEEP};text-transform:uppercase;letter-spacing:.6px">Bản dùng thử gồm</td></tr>
<tr><td style="padding:4px 18px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows_html}</table></td></tr>
</table></td></tr>
<tr><td style="padding:16px 28px 20px">
<div style="font-size:13px;font-weight:700;color:{PERI};text-transform:uppercase;letter-spacing:.6px;margin-bottom:2px">Cách kích hoạt</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{steps_html}</table>
</td></tr>
{guide_html}{samples_html}<tr><td style="padding:0 28px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff5d6;border:1.5px solid #f3dc9b;border-radius:14px"><tr>
<td style="padding:12px 16px;font-size:13px;line-height:1.55;color:#7a5200"><b>Lưu ý:</b> đăng nhập Starly bằng đúng Gmail đã nhận thư này thì mới nhập được mã. Bản dùng thử có AI soạn bài, câu hỏi, làm lại phần sai và nhắc học; chưa có flashcard và mindmap.</td></tr></table>
</td></tr>
</table></td></tr>
<tr><td style="padding:18px 8px 0;font-size:12px;line-height:1.7;color:{MUTED};text-align:center">
Bạn nhận thư này vì đã đăng ký dùng thử Starly.<br>
<span style="color:#a39db3">STARLY · Học đúng cách hơn mỗi ngày</span>
</td></tr>
</table></td></tr></table>{tracking_pixel}</body></html>"""
    text = (
        f"{greeting}\n"
        f"Mã dùng thử Starly {TRIAL_DAYS} ngày của bạn: {code}\n"
        f"Chỉ dùng cho tài khoản {_mask(email)}, nhập trước {deadline}.\n"
        f"Mở {_app_url()} , đăng nhập bằng đúng Gmail này và nhập mã ở trang chủ.\n"
    )
    if guide:
        text += f"Bạn có thể xem bài viết hướng dẫn nhập mã trên Facebook: {guide}\nNếu thấy hay, đừng ngại chia sẻ cho bạn bè cùng học nhé!\n"
    if samples:
        text += "Chưa có tài liệu để thử? Tải file mẫu:\n" + "".join(f"- {title}: {url}\n" for title, url in samples)
    return subject, body, text


def send_trial_code(name: str, email: str, code: str, expires_at: str | None,
                    samples: list[tuple[str, str]] | None = None, guide: str | None = None,
                    track: str | None = None) -> None:
    subject, body, text = build_trial_email(name, email, code, expires_at, samples, guide, track)
    send_email(email, subject, body, text)
