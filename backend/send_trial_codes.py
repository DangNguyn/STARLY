"""
Gửi mã dùng thử riêng cho từng người đăng ký qua Google Form.

Mỗi Gmail nhận một mã 6 ký tự gắn với chính Gmail đó (người khác nhập sẽ bị từ chối), thư gửi tự động.
Chạy lại không gửi trùng: người đã có mã còn hạn hoặc đã dùng thử thì bỏ qua.

Cách chạy (trong thư mục backend, đã bật .venv):
    python send_trial_codes.py form.csv --thu        xem trước, chưa tạo mã, chưa gửi thư
    python send_trial_codes.py form.csv              tạo mã và gửi thư
    python send_trial_codes.py form.csv --ngay 7     hạn nhập mã 7 ngày (mặc định 14)
    python send_trial_codes.py form.csv --gui-lai    gửi mã mới cho người đã có mã chưa dùng (mã cũ bị huỷ)
    python send_trial_codes.py --email a@gmail.com --ten "Nguyên"   gửi cho một người, không cần file
    python send_trial_codes.py form.csv --web https://tenmien.vn  link và ảnh trong thư trỏ về web thật
    python send_trial_codes.py form.csv --tai-lieu "c1.pdf=Pháp luật đại cương – Chương 1" "c2.pdf=Chương 2"
    python send_trial_codes.py --xem-thu thu-mau.html --tai-lieu ... --huong-dan "https://..."   lưu thư mẫu để xem
        kèm link tải tài liệu mẫu (file đặt trong frontend/public/tailieumau, đã cho AI học bằng hoc_truoc.py)

Web đã deploy: chạy ở máy nhưng .env phải trỏ đúng Supabase đang dùng cho web; thêm --web tên miền thật
để nút "Mở Starly" và ảnh Pilot trong thư không trỏ về localhost.

Cột trong file CSV (tải từ Google Form: Câu trả lời -> ⋮ -> Tải câu trả lời xuống):
tự nhận cột có chữ "mail" là Gmail, cột có chữ "tên"/"name" là tên. Đặt tên cột khác bằng --cot-email, --cot-ten.
Hạn nhập mã không vượt quá TRIAL_OFFER_END nếu .env có đặt.
"""

from __future__ import annotations

import argparse
import csv
import os
import re
import secrets
import sys
from datetime import datetime, timedelta, timezone

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
TYPOS = {"gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gamil.com": "gmail.com",
         "gmail.con": "gmail.com", "gmail.vn": "gmail.com", "gmal.com": "gmail.com", "gnail.com": "gmail.com"}
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def clean_email(raw: str) -> tuple[str, str]:
    """Trả (email đã chuẩn hoá, ghi chú sửa). email rỗng = không hợp lệ."""
    value = (raw or "").strip().lower().replace(" ", "")
    note = ""
    if "@" in value:
        local, domain = value.rsplit("@", 1)
        if domain in TYPOS:
            note = f"sửa {domain} -> {TYPOS[domain]}"
            domain = TYPOS[domain]
        value = f"{local}@{domain}"
    return (value, note) if EMAIL_RE.match(value) else ("", "")


def pick_column(headers: list[str], wanted: str | None, keys: tuple[str, ...], avoid: tuple[str, ...] = ()) -> str | None:
    if wanted:
        if wanted not in headers:
            sys.exit(f"Không thấy cột '{wanted}'. Các cột trong file: {headers}")
        return wanted
    for key in keys:  # ưu tiên theo thứ tự: "gmail" trước "mail" (Google Form tự có cột "Địa chỉ email")
        for header in headers:
            low = header.lower()
            if key in low and not any(bad in low for bad in avoid):
                return header
    return None


def read_people(path: str, email_col: str | None, name_col: str | None) -> tuple[list[dict], list[str]]:
    with open(path, encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        sys.exit("File CSV không có dòng nào.")
    headers = list(rows[0].keys())
    email_col = pick_column(headers, email_col, ("gmail", "mail"))
    name_col = pick_column(headers, name_col, ("họ và tên", "họ tên", "tên", "name"), avoid=("mail", "tài khoản"))
    if not email_col:
        sys.exit(f"Không tìm thấy cột Gmail. Các cột: {headers}. Dùng --cot-email \"Tên cột\".")
    people, problems, seen = [], [], set()
    for index, row in enumerate(rows, start=2):  # dòng 1 là tiêu đề
        email, note = clean_email(row.get(email_col, ""))
        name = (row.get(name_col, "") if name_col else "").strip()
        if not email:
            problems.append(f"dòng {index}: Gmail không hợp lệ '{row.get(email_col, '')}' ({name or 'không tên'})")
            continue
        if email in seen:
            problems.append(f"dòng {index}: {email} điền trùng, chỉ gửi 1 lần")
            continue
        seen.add(email)
        people.append({"email": email, "name": name, "note": note})
    print(f"Cột Gmail: '{email_col}'" + (f" · cột tên: '{name_col}'" if name_col else " · không thấy cột tên"))
    return people, problems


def deadline(days: int) -> datetime:
    from billing import trial_offer_end

    end = datetime.now(timezone.utc) + timedelta(days=days)
    offer_end = trial_offer_end()
    return min(end, offer_end) if offer_end else end


def existing_state(email: str) -> str:
    """'used' đã dùng thử · 'active' có mã chưa dùng còn hạn · '' chưa có."""
    from billing import TRIALS, _parse_time
    from supabase_client import supabase

    rows = supabase.table(TRIALS).select("used_by, expires_at, email").eq("email", email).execute().data or []
    now = datetime.now(timezone.utc)
    if any(row.get("used_by") for row in rows):
        return "used"
    if any(not row.get("expires_at") or _parse_time(row["expires_at"]) > now for row in rows):
        return "active"
    return ""


SAMPLE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "public", "tailieumau")


def sample_links(names: list[str], app_url: str) -> list[tuple[str, str]] | None:
    """[(tên hiển thị, link tải)]; None nếu thiếu file (web chưa có file thì người nhận bấm sẽ lỗi)."""
    from urllib.parse import quote

    links = []
    for raw in names:
        # "file.pdf=Tên hiển thị" để thư hiện tên dễ đọc thay cho tên file
        raw, _, title = raw.partition("=")
        name = os.path.basename(raw.strip())
        if not os.path.isfile(os.path.join(SAMPLE_DIR, name)):
            print(f"Không thấy frontend/public/tailieumau/{name}. Chép file vào đó, push lên web rồi chạy lại.")
            return None
        links.append((title.strip() or os.path.splitext(name)[0], f"{app_url}/tailieumau/{quote(name)}"))
    return links


def send_one(person: dict, expires: datetime, resend: bool, samples: list[tuple[str, str]] | None = None, guide: str | None = None,
             campaign: str = "dung-thu", show_code: bool = False) -> str:
    from billing import TRIALS, hash_code
    from billing_mail import send_trial_code
    from supabase_client import supabase

    email, name = person["email"], person["name"]
    state = existing_state(email)
    if state == "used":
        return "- đã dùng thử rồi, bỏ qua"
    if state == "active" and not resend:
        return "- đã có mã còn hạn, bỏ qua (thêm --gui-lai để gửi mã mới)"
    now = datetime.now(timezone.utc)
    if state == "active":  # gửi lại: huỷ mã cũ chưa dùng
        supabase.table(TRIALS).update({"expires_at": now.isoformat()}).eq("email", email).is_("used_by", "null").execute()
    code = "".join(secrets.choice(ALPHABET) for _ in range(6))
    supabase.table(TRIALS).insert({
        "code_hash": hash_code(code), "email": email, "name": name or None,
        "note": "Form dùng thử", "expires_at": expires.isoformat(),
    }).execute()
    from mail_tracking import drop_send, new_send

    track = new_send(email, campaign)  # đo mở thư / bấm link (None nếu chưa bật: thư vẫn gửi)
    try:
        send_trial_code(name, email, code, expires.isoformat(), samples, guide, track)
    except Exception as error:
        # Không gửi được thì xoá mã để chạy lại lệnh sẽ thử lại
        supabase.table(TRIALS).delete().eq("code_hash", hash_code(code)).execute()
        drop_send(track)
        return f"x LỖI gửi thư: {error}"
    supabase.table(TRIALS).update({"sent_at": now.isoformat()}).eq("code_hash", hash_code(code)).execute()
    # Mã chỉ lưu dạng mã hoá trên Supabase, không xem lại được. --hien-ma in mã ra màn hình ngay lúc gửi
    # để nhóm nhắn trực tiếp cho người cần hỗ trợ (đừng dán mã vào nhóm chat công khai).
    return f"v đã gửi · MÃ: {code}" if show_code else "v đã gửi"


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # PowerShell hiện đúng tiếng Việt
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Gửi mã dùng thử cho người đăng ký qua Google Form")
    parser.add_argument("csv", nargs="?", help="file CSV tải từ Google Form")
    parser.add_argument("--thu", action="store_true", help="chỉ xem trước, không tạo mã, không gửi thư")
    parser.add_argument("--ngay", type=int, default=14, help="hạn nhập mã (ngày), mặc định 14")
    parser.add_argument("--gui-lai", action="store_true", help="gửi mã mới cho người đã có mã chưa dùng")
    parser.add_argument("--cot-email", help="tên cột Gmail trong file")
    parser.add_argument("--cot-ten", help="tên cột họ tên trong file")
    parser.add_argument("--email", help="gửi cho một Gmail, không cần file")
    parser.add_argument("--ten", default="", help="tên người nhận khi dùng --email")
    parser.add_argument("--web", help="địa chỉ web thật cho link và ảnh trong thư, ví dụ https://studypilot.vn")
    parser.add_argument("--tai-lieu", nargs="+", default=[], help="tên file tài liệu mẫu trong frontend/public/tailieumau")
    parser.add_argument("--huong-dan", "--facebook", dest="huong_dan",
                        help="link bài viết Facebook ra mắt / hướng dẫn nhập mã (bắt đầu bằng https://)")
    parser.add_argument("--xem-thu", help="chỉ lưu thư mẫu ra file .html để xem, không tạo mã, không gửi")
    parser.add_argument("--hien-ma", action="store_true", help="in mã vừa tạo ra màn hình (để nhắn trực tiếp cho người cần hỗ trợ)")
    parser.add_argument("--dot", default="dung-thu", help="tên đợt gửi để xem báo cáo mở thư riêng, ví dụ ra-mat-0712")
    args = parser.parse_args(argv)

    if args.web:
        os.environ["APP_URL"] = args.web.strip().rstrip("/")
    app_url = os.getenv("APP_URL") or "http://localhost:3000"
    samples = sample_links(args.tai_lieu, app_url)
    if samples is None:
        return 1
    if args.huong_dan and not args.huong_dan.startswith(("https://", "http://")):
        print("Link hướng dẫn phải bắt đầu bằng https:// (dán nguyên link bài viết, để trong dấu ngoặc kép).")
        return 1

    if args.xem_thu:
        # Thư mẫu để xem trước giao diện: mã và người nhận giả, không đụng tới cơ sở dữ liệu
        from billing_mail import build_trial_email

        until = (datetime.now(timezone.utc) + timedelta(days=args.ngay)).isoformat()
        subject, body, _ = build_trial_email("Nguyễn Văn A", "nguyenvana@gmail.com", "K7QM2X", until, samples, args.huong_dan)
        with open(args.xem_thu, "w", encoding="utf-8") as handle:
            handle.write(body)
        print(f"Đã lưu thư mẫu vào {args.xem_thu} (tiêu đề: {subject}). Mở file bằng trình duyệt để xem.")
        return 0

    if args.email:
        email, note = clean_email(args.email)
        if not email:
            print(f"Gmail không hợp lệ: {args.email}")
            return 1
        people, problems = [{"email": email, "name": args.ten.strip(), "note": note}], []
    elif args.csv:
        people, problems = read_people(args.csv, args.cot_email, args.cot_ten)
    else:
        parser.print_help()
        return 1

    for problem in problems:
        print(f"! {problem}")
    if not people:
        print("Không có ai để gửi.")
        return 1

    expires = deadline(args.ngay)
    expires_vn = expires.astimezone(timezone(timedelta(hours=7))).strftime("%d/%m/%Y %H:%M")
    print(f"{len(people)} người · hạn nhập mã đến {expires_vn} (giờ VN)" + (" · XEM TRƯỚC, chưa gửi" if args.thu else ""))
    print(f"Link trong thư: {app_url}")
    for title, url in samples:
        print(f"Tài liệu mẫu: {title} -> {url}")
    if args.huong_dan:
        print(f"Hướng dẫn nhập mã: {args.huong_dan}")
    if any(host in app_url for host in ("localhost", "127.0.0.1")):
        print("! Link trong thư đang là localhost: người nhận bấm sẽ không mở được web. Thêm --web https://<tên miền thật>")
    print("-" * 60)

    sent = failed = 0
    for index, person in enumerate(people, start=1):
        label = f"{index:>3}. {person['email']}" + (f" ({person['name']})" if person["name"] else "")
        if person["note"]:
            label += f" [{person['note']}]"
        if args.thu:
            print(label)
            continue
        result = send_one(person, expires, args.gui_lai, samples, args.huong_dan, args.dot, args.hien_ma)
        sent += result.startswith("v")
        failed += result.startswith("x")
        print(f"{label}  {result}")

    print("-" * 60)
    if args.thu:
        print("Xem trước xong. Bỏ --thu để tạo mã và gửi thư thật.")
    else:
        print(f"Đã gửi {sent} · lỗi {failed} · bỏ qua {len(people) - sent - failed}")
        if failed:
            print("Có thư lỗi: sửa nguyên nhân rồi chạy lại đúng lệnh này, người đã gửi sẽ không bị gửi trùng.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
