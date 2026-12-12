"""
Gửi thư nhắc học theo lịch 10 ngày kiểm chứng (07/12/2026). Mỗi thư có đo mở / bấm link, và báo cáo
H4 (học lại trong 24h sau thư) tự tính ở view report_email_nhac / report_h1_h5 trên Supabase.

Cách chạy (trong thư mục backend, đã bật .venv):
    python gui_nhac.py chua-hoc --thu          xem danh sách sẽ nhận, chưa gửi
    python gui_nhac.py chua-hoc --web https://starlyweb.onrender.com     gửi thật (7/12 lúc 19h)
    python gui_nhac.py lich-on  --web https://starlyweb.onrender.com     10/12 lúc 19h
    python gui_nhac.py phan-yeu --web https://starlyweb.onrender.com     12/12
    python gui_nhac.py chua-hoc --xem-thu nhac.html                      lưu thư mẫu để xem
    python gui_nhac.py chua-hoc --chi-gui a@gmail.com --web ...          chỉ gửi cho 1 người trong danh sách (thử)
    python gui_nhac.py khao-sat --thu                                    11/12: xem ai sẽ nhận thư khảo sát
    python gui_nhac.py sale-1212 --thu                                   12/12: xem ai nhận thư Siêu sale 12.12
    python gui_nhac.py sale-1212 --web https://starlyweb.onrender.com    gửi thật (tự đọc form.csv, form1.csv, form2.csv)
    python gui_nhac.py khao-sat --gui-mau a@gmail.com --web ...          gửi 1 thư khảo sát mẫu cho mình xem
    python gui_nhac.py khao-sat --web https://starlyweb.onrender.com     gửi thật (link form mặc định, đổi bằng --link-form)

Loại thư:
    chua-hoc  mọi tài khoản chưa học xong buổi 1 (chưa mua gói):
              đang dùng thử -> nhắc tạo môn / học buổi 1; có mã chưa nhập -> nhắc nhập mã;
              chưa có mã -> gửi thư mời kèm mã dùng thử mới. Thêm --bo "a@gmail.com,b@gmail.com" để bỏ tài khoản nhóm.
              Thêm --form form.csv để nhắc cả người đăng ký form chưa tạo tài khoản
    lich-on   hôm nay (giờ VN) có buổi ôn theo lịch mà chưa xong
    phan-yeu  bài quiz gần nhất trong 7 ngày dưới 80%
    sale-1212 TOÀN BỘ tài khoản + mọi Gmail đã điền form (form / form1 / form2, .csv hoặc .xlsx trong thư mục
              backend, hoặc chỉ định bằng --form a.csv b.xlsx). Mỗi Gmail 1 thư dù điền nhiều form. Đợt "sale-1212".
    khao-sat  TOÀN BỘ người dùng có tài khoản (trừ report_exclude và --bo). Đợt "khao-sat-ddmm",
              không bắt đầu bằng "nhac" nên không tính vào thư nhắc học. Thêm --chi-da-hoc để chỉ gửi người đã học xong buổi 1
Chạy lại cùng ngày không gửi trùng (mỗi người một thư mỗi loại mỗi ngày). Gmail trong bảng report_exclude
(nhóm, tài khoản test) không nhận thư và không tính vào số liệu.
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

VN = timezone(timedelta(hours=7))


def recipients(kind: str, form_csv: str | None = None) -> list[dict]:
    from supabase_client import supabase

    if kind == "chua-hoc":
        # Mọi tài khoản chưa học xong buổi 1 (chưa mua gói, không tính nhóm / test trong report_exclude), chia 3 nhóm:
        #   dung_thu  đang dùng thử        -> thư nhắc tạo môn / học buổi 1
        #   co_ma     có mã thử chưa nhập  -> thư nhắc nhập mã (mã nằm trong thư cũ, không tạo mã mới)
        #   chua_co_ma chưa có mã nào      -> gửi thư mời kèm mã dùng thử (vì không có mã thì không học được)
        people = (
            supabase.table("report_people").select("user_id,email,trial_used_at,purchases")
            .is_("buoi1_xong_at", "null").execute().data or []
        )
        people = [p for p in people if p.get("email") and not (p.get("purchases") or 0)]
        emails = [p["email"] for p in people]
        pending = set()
        if emails:
            codes = (
                supabase.table("trial_codes").select("email,expires_at").in_("email", emails)
                .is_("used_by", "null").execute().data or []
            )
            now = datetime.now(timezone.utc).isoformat()
            pending = {(c.get("email") or "").lower() for c in codes if (c.get("expires_at") or "") > now}
        plans = Counter()
        ids = [p["user_id"] for p in people]
        if ids:
            for row in supabase.table("exam_plans").select("user_id").in_("user_id", ids).execute().data or []:
                plans[str(row["user_id"])] += 1
        out = []
        for p in people:
            email = p["email"].lower()
            if p.get("trial_used_at"):
                group, note = "dung_thu", ("chưa tạo môn" if not plans[p["user_id"]] else "có môn, chưa xong buổi 1")
            elif email in pending:
                group, note = "co_ma", "có mã thử nhưng chưa nhập"
            else:
                group, note = "chua_co_ma", "chưa có mã thử, sẽ gửi kèm mã mới"
            out.append({"email": email, "so_mon": plans[p["user_id"]], "nhom": group, "note": note})
        if form_csv:
            out += form_people(form_csv, {p["email"].lower() for p in people})
        return out
    if kind == "khao-sat":
        rows = (
            supabase.table("report_people").select("user_id,email,trial_used_at,purchases,buoi1_xong_at")
            .execute().data or []
        )
        rows = [r for r in rows if r.get("email")]  # toàn bộ người dùng đã có tài khoản
        try:
            team = {(r.get("email") or "").lower() for r in
                    supabase.table("report_exclude").select("email").execute().data or []}
        except Exception:
            team = set()
        done = Counter()
        ids = [r["user_id"] for r in rows]
        for chunk in range(0, len(ids), 100):
            for s in (supabase.table("study_sessions").select("user_id").in_("user_id", ids[chunk:chunk + 100])
                      .eq("status", "completed").execute().data or []):
                done[str(s["user_id"])] += 1
        out = []
        for r in rows:
            email = r["email"].lower()
            if email in team:
                continue
            n = done[str(r["user_id"])]
            kind_note = ("đã mua gói" if (r.get("purchases") or 0)
                         else "dùng thử" if r.get("trial_used_at") else "chưa kích hoạt gói")
            out.append({"email": email, "so_buoi_xong": n, "da_hoc": bool(r.get("buoi1_xong_at")),
                        "note": f"{kind_note}, {n} buổi đã xong"})
        return out
    if kind == "phan-yeu":
        rows = supabase.table("report_quiz_duoi_80").select("email,diem_phan_tram,mon").execute().data or []
        return [{"email": r["email"], "diem_phan_tram": r.get("diem_phan_tram"),
                 "note": f"{r.get('mon') or 'môn'}: {r.get('diem_phan_tram')}%"} for r in rows if r.get("email")]
    # lich-on: buổi có hẹn hôm nay (giờ VN), chưa xong
    start = datetime.now(VN).replace(hour=0, minute=0, second=0, microsecond=0)
    sessions = (
        supabase.table("study_sessions").select("user_id,status")
        .gte("scheduled_start", start.isoformat()).lt("scheduled_start", (start + timedelta(days=1)).isoformat())
        .neq("status", "completed").execute().data or []
    )
    counts = Counter(str(s["user_id"]) for s in sessions)
    if not counts:
        return []
    people = supabase.table("report_people").select("user_id,email").in_("user_id", list(counts)).execute().data or []
    return [{"email": p["email"], "so_buoi": counts[p["user_id"]], "chuoi": _streak(p["user_id"]),
             "note": f"{counts[p['user_id']]} buổi hôm nay"} for p in people if p.get("email")]


def _streak(user_id: str) -> int:
    """Số ngày chuỗi đang sống (để thư lich-on ghi "giữ chuỗi N ngày"); lỗi thì 0, thư vẫn gửi."""
    try:
        from stars import streak_status

        status = streak_status(user_id)
        return int(status.get("current") or 0) if status.get("alive") else 0
    except Exception:
        return 0


def form_people(path: str, listed: set[str]) -> list[dict]:
    """Người trong file form chưa có tài khoản (07/12/2026): còn mã thì nhắc nhập mã, chưa có / hết hạn thì gửi mã mới.
    Người đã có tài khoản thì đã nằm trong danh sách phía trên (hoặc đã học xong buổi 1 / đã mua gói: bỏ qua)."""
    from send_trial_codes import read_people
    from supabase_client import supabase

    rows, _ = read_people(path, None, None)
    emails = sorted({(r.get("email") or "").lower() for r in rows if r.get("email")} - listed)
    if not emails:
        return []
    have_account = set()
    for chunk in range(0, len(emails), 100):
        part = emails[chunk:chunk + 100]
        for row in supabase.table("profiles").select("email").in_("email", part).execute().data or []:
            have_account.add((row.get("email") or "").lower())
        try:
            for row in supabase.table("report_exclude").select("email").in_("email", part).execute().data or []:
                have_account.add((row.get("email") or "").lower())  # nhóm / test: bỏ qua
        except Exception:
            pass
    codes = supabase.table("trial_codes").select("email,expires_at,used_by").in_("email", emails).execute().data or []
    now = datetime.now(timezone.utc).isoformat()
    pending = {(c.get("email") or "").lower() for c in codes if not c.get("used_by") and (c.get("expires_at") or "") > now}
    used = {(c.get("email") or "").lower() for c in codes if c.get("used_by")}
    out = []
    for email in emails:
        if email in have_account or email in used:
            continue
        if email in pending:
            out.append({"email": email, "so_mon": 0, "nhom": "co_ma", "note": "form, chưa tạo tài khoản, mã còn hạn"})
        else:
            out.append({"email": email, "so_mon": 0, "nhom": "chua_co_ma", "note": "form, chưa có mã, sẽ gửi mã mới"})
    return out


FORM_FILES = ("form", "form1", "form2")


def find_form_files() -> list[str]:
    """form.csv / form.xlsx, form1..., form2... nằm cạnh file này (không đưa lên git)."""
    here = os.path.dirname(os.path.abspath(__file__))
    found = []
    for stem in FORM_FILES:
        for ext in (".csv", ".xlsx"):
            path = os.path.join(here, stem + ext)
            if os.path.exists(path):
                found.append(path)
                break
    return found


def read_form_any(path: str) -> list[dict]:
    """Đọc 1 file form (.csv hoặc .xlsx), trả [{email, name}] đã chuẩn hoá Gmail."""
    from send_trial_codes import clean_email, pick_column, read_people

    if not path.lower().endswith((".xlsx", ".xlsm")):
        import csv

        with open(path, encoding="utf-8-sig", newline="") as handle:
            raw = [row for row in csv.reader(handle) if any(cell.strip() for cell in row)]
        if raw and any("@" in cell for cell in raw[0]):
            # File không có dòng tiêu đề (dòng 1 đã là người điền): lấy mọi Gmail trong mọi ô, không bỏ sót dòng 1
            out, seen = [], set()
            for row in raw:
                for cell in row:
                    email, _ = clean_email(cell) if "@" in cell else ("", "")
                    if email and email not in seen:
                        seen.add(email)
                        out.append({"email": email, "name": ""})
            print(f"{os.path.basename(path)}: không có dòng tiêu đề, đọc Gmail ở mọi ô")
            return out
        return read_people(path, None, None)[0]
    from openpyxl import load_workbook

    sheet = load_workbook(path, read_only=True, data_only=True).active
    values = list(sheet.iter_rows(values_only=True))
    if not values:
        return []
    headers = [str(h or "").strip() for h in values[0]]
    email_col = pick_column(headers, None, ("gmail", "mail"))
    name_col = pick_column(headers, None, ("họ và tên", "họ tên", "tên", "name"), avoid=("mail", "tài khoản"))
    if not email_col:
        print(f"! {os.path.basename(path)}: không thấy cột Gmail, bỏ qua file này")
        return []
    ei, ni = headers.index(email_col), (headers.index(name_col) if name_col else None)
    out = []
    for row in values[1:]:
        email, _ = clean_email(str(row[ei] or "") if ei < len(row) else "")
        if email:
            name = str(row[ni] or "").strip() if ni is not None and ni < len(row) else ""
            out.append({"email": email, "name": name})
    return out


def sale_people(form_files: list[str]) -> list[dict]:
    """Thư Siêu sale 12.12: mọi tài khoản + mọi Gmail trong các file form (gộp, mỗi Gmail 1 lần).
    nhom: da_mua / dung_thu / chua_kich_hoat (có tài khoản) / form (điền form, chưa tạo tài khoản)."""
    from supabase_client import supabase

    try:
        team = {(r.get("email") or "").lower() for r in supabase.table("report_exclude").select("email").execute().data or []}
    except Exception:
        team = set()
    people: dict[str, dict] = {}
    for r in supabase.table("report_people").select("email,trial_used_at,purchases").execute().data or []:
        email = (r.get("email") or "").lower()
        if not email or email in team:
            continue
        group = "da_mua" if (r.get("purchases") or 0) else "dung_thu" if r.get("trial_used_at") else "chua_kich_hoat"
        people[email] = {"email": email, "nhom": group, "note": {"da_mua": "đã mua gói", "dung_thu": "đã dùng thử",
                                                                  "chua_kich_hoat": "có tài khoản, chưa kích hoạt"}[group]}
    for path in form_files:
        rows = read_form_any(path)
        added = 0
        for row in rows:
            email = row["email"].lower()
            if email in team or email in people:
                continue
            people[email] = {"email": email, "nhom": "form", "ten_form": row.get("name") or "",
                             "note": f"điền {os.path.basename(path)}, chưa tạo tài khoản"}
            added += 1
        print(f"Đọc {os.path.basename(path)}: {len(rows)} Gmail, thêm {added} người chưa có tài khoản")
    return list(people.values())


def names_for(emails: list[str]) -> dict[str, str]:
    from supabase_client import supabase

    if not emails:
        return {}
    try:
        rows = supabase.table("profiles").select("email,full_name").in_("email", emails).execute().data or []
    except Exception:
        return {}
    return {(r.get("email") or "").lower(): (r.get("full_name") or "").strip() for r in rows}


def already_sent(campaign: str) -> set[str]:
    from supabase_client import supabase

    try:
        rows = supabase.table("mail_sends").select("email").eq("campaign", campaign).execute().data or []
    except Exception:
        return set()
    return {(r.get("email") or "").lower() for r in rows}


def check_form_link(form: str) -> list[str]:
    """Trước khi gửi thư khảo sát: thử bấm nút như người nhận. Trả về danh sách lỗi (rỗng = vào form được).
    1) Backend thật phải chuyển /api/m/c/... tới đúng Google Form (backend cũ chưa deploy sẽ chuyển về trang chủ).
    2) Form phải mở được khi chưa đăng nhập Google (form giới hạn trong tổ chức sẽ bắt đăng nhập)."""
    import urllib.error
    import urllib.request
    from urllib.parse import quote

    from mail_tracking import api_url

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    problems = []
    probe = f"{api_url()}/api/m/c/x?u={quote(form, safe='')}"  # mã "x" không hợp lệ: không ghi lượt bấm giả
    try:
        urllib.request.build_opener(NoRedirect).open(probe, timeout=60)
        problems.append(f"Backend không chuyển hướng ({probe})")
    except urllib.error.HTTPError as error:
        target = error.headers.get("Location", "")
        if error.code not in (301, 302, 303, 307) or not target.startswith(("https://docs.google.com/forms/", "https://forms.gle/")):
            problems.append("Backend chưa có bản mới: bấm nút trong thư sẽ về trang chủ Starly thay vì form. "
                            "Đẩy code và đợi Render deploy xong rồi chạy lại.")
    except Exception as error:
        problems.append(f"Không gọi được backend {api_url()} (Render đang ngủ? mở link backend rồi thử lại): {error}")
    try:
        req = urllib.request.Request(form, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            final = resp.geturl()
            page = resp.read(400_000).decode("utf-8", "ignore")
        if "accounts.google.com" in final or "ServiceLogin" in final:
            problems.append("Form bắt đăng nhập Google: vào Google Form > Cài đặt > Câu trả lời, TẮT "
                            "\"Giới hạn cho người dùng trong UEH\" (và \"Thu thập email\" kiểu bắt đăng nhập) rồi thử lại.")
        elif "closedform" in final or "không còn nhận câu trả lời" in page or "no longer accepting responses" in page:
            problems.append("Form đang TẮT nhận câu trả lời: bật lại \"Chấp nhận câu trả lời\" trong Google Form.")
    except Exception as error:
        problems.append(f"Không mở được link form: {error}")
    return problems


def check_sale(web: str) -> list[str]:
    """Trước khi gửi thư sale: ảnh poster trên web phải mở được, backend phải có bản tính giá sale."""
    import json
    import urllib.error
    import urllib.request

    from mail_tracking import api_url

    problems = []
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{web}/mail/sale-1212.jpg", headers={"User-Agent": "Mozilla/5.0"}),
                                    timeout=60) as resp:
            if not (resp.headers.get("Content-Type") or "").startswith("image/"):
                problems.append(f"{web}/mail/sale-1212.jpg không phải ảnh: web chưa deploy bản mới (ảnh poster sẽ hỏng trong thư).")
    except Exception as error:
        problems.append(f"Không mở được ảnh poster {web}/mail/sale-1212.jpg (web chưa deploy bản mới?): {error}")
    try:
        with urllib.request.urlopen(f"{api_url()}/api/billing/products", timeout=60) as resp:
            courses = json.loads(resp.read().decode("utf-8")).get("data", {}).get("courses", [])
        if not courses or "sale_price" not in courses[0]:
            problems.append("Backend chưa có bản giảm giá 12.12: khách bấm mua sẽ bị tính giá cũ. Đẩy code và đợi Render deploy xong.")
    except urllib.error.HTTPError as error:
        if error.code in (401, 403):  # trang giá cần đăng nhập: backend đang chạy, không tự xem được giá
            print("! Không tự kiểm tra được giá sale (trang giá cần đăng nhập). Hãy chắc backend trên Render đã "
                  "Deploy live commit 12.12, rồi thử bấm Thanh toán trên web thấy 29.500đ.")
        else:
            problems.append(f"Backend báo lỗi {error.code} khi xem giá ({api_url()}/api/billing/products).")
    except Exception as error:
        problems.append(f"Không gọi được backend {api_url()} (Render đang ngủ? mở link backend rồi thử lại): {error}")
    return problems


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    from nhac_mail import KINDS, build_reminder
    from sale_mail import CAMPAIGN as SALE_CAMPAIGN, build_sale

    parser = argparse.ArgumentParser(description="Gửi thư nhắc học (10 ngày kiểm chứng)")
    parser.add_argument("loai", choices=KINDS + ("sale-1212",), help="chua-hoc | lich-on | phan-yeu | khao-sat | sale-1212")
    parser.add_argument("--thu", action="store_true", help="chỉ xem danh sách, không gửi")
    parser.add_argument("--web", help="địa chỉ web thật cho link trong thư, ví dụ https://starlyweb.onrender.com")
    parser.add_argument("--xem-thu", help="lưu thư mẫu ra file .html để xem, không gửi")
    parser.add_argument("--chi-gui", help="chỉ gửi cho Gmail này (phải có trong danh sách), để thử")
    parser.add_argument("--form", nargs="+", help="file form đăng ký (.csv; sale-1212 nhận cả .xlsx, nhiều file). "
                        "chua-hoc: nhắc cả người trong form chưa tạo tài khoản. sale-1212: bỏ trống thì tự tìm form/form1/form2")
    parser.add_argument("--chi-form", action="store_true", help="chỉ gửi cho người có trong file --form (bỏ các tài khoản ngoài form)")
    parser.add_argument("--gui-mau", help="gửi 1 thư MẪU (dữ liệu giả) tới Gmail này để xem thử, không cần có trong danh sách")
    parser.add_argument("--bo", default="", help="bỏ qua các Gmail này, cách nhau bằng dấu phẩy (ví dụ tài khoản của nhóm)")
    parser.add_argument("--kenh", choices=("smtp", "brevo"),
                        help="bỏ qua Apps Script (hết hạn mức ~100 thư/ngày): smtp = Gmail mật khẩu ứng dụng, brevo = Brevo")
    parser.add_argument("--link-form", help="link Google Form khảo sát (chỉ với khao-sat), mặc định link ngày 11/12")
    parser.add_argument("--chi-da-hoc", action="store_true", help="khao-sat: chỉ gửi người đã học xong buổi 1")
    args = parser.parse_args(argv)
    if args.kenh:
        import email_notifications as _mail

        _mail.FORCE_CHANNEL = args.kenh
    form_link = (args.link_form or "").strip()
    if form_link and not form_link.startswith(("https://docs.google.com/forms/", "https://forms.gle/")):
        print("! --link-form phải là link Google Form (https://docs.google.com/forms/... hoặc https://forms.gle/...)")
        return 1

    if args.web:
        os.environ["APP_URL"] = args.web.strip().rstrip("/")
    app_url = os.getenv("APP_URL") or "http://localhost:3000"

    sample = {"so_mon": 0, "so_buoi": 1, "chuoi": 5, "diem_phan_tram": 60, "so_buoi_xong": 4, "form": form_link}
    if args.gui_mau:
        from email_notifications import send_email

        to = args.gui_mau.strip()
        if args.loai == "sale-1212":
            subject, body, text = build_sale("", {"nhom": "chua_kich_hoat"})
        else:
            subject, body, text = build_reminder(args.loai, "", sample)  # thư mẫu: "Chào bạn,"
        send_email(to, "[THƯ MẪU] " + subject, body, text)
        print(f"Đã gửi thư mẫu \"{subject}\" tới {to}. Link trong thư: {app_url}")
        return 0

    if args.xem_thu:
        if args.loai == "sale-1212":
            subject, body, _ = build_sale("Nguyễn Văn A", {"nhom": "chua_kich_hoat"})
        else:
            subject, body, _ = build_reminder(args.loai, "Nguyễn Văn A", sample)
        with open(args.xem_thu, "w", encoding="utf-8") as handle:
            handle.write(body)
        print(f"Đã lưu thư mẫu vào {args.xem_thu} (tiêu đề: {subject}).")
        return 0

    if args.loai == "sale-1212":
        campaign = SALE_CAMPAIGN  # cố định: chạy lại ngày nào cũng không gửi trùng
    elif args.loai == "khao-sat":
        campaign = f"khao-sat-{datetime.now(VN):%d%m}"  # KHÔNG bắt đầu bằng "nhac": không tính là thư nhắc học
    else:
        campaign = f"nhac-{args.loai}-{datetime.now(VN):%d%m}"  # bắt đầu bằng "nhac" để tính H4
    if args.loai == "sale-1212":
        files = args.form or find_form_files()
        missing = [f for f in files if not os.path.exists(f)]
        if missing:
            print(f"! Không thấy file: {', '.join(missing)}")
            return 1
        print("File form: " + (", ".join(os.path.basename(f) for f in files) if files else "không có (chỉ gửi tài khoản)"))
        people = sale_people(files)
    elif args.loai == "chua-hoc" and args.form:
        people = recipients(args.loai, args.form[0])
        listed = {p["email"].lower() for p in people}
        for extra in args.form[1:]:
            more = form_people(extra, listed)
            people += more
            listed |= {p["email"].lower() for p in more}
    else:
        people = recipients(args.loai, None)
    if args.loai == "khao-sat":
        if args.chi_da_hoc:
            people = [p for p in people if p.get("da_hoc")]
        for p in people:
            p["form"] = form_link
    if args.chi_gui:
        people = [p for p in people if p["email"].lower() == args.chi_gui.strip().lower()]
    if args.chi_form:
        if not args.form:
            print("! --chi-form cần đi kèm --form form.csv")
            return 1
        form_emails = {(r.get("email") or "").lower() for path in args.form for r in read_form_any(path)}
        people = [p for p in people if p["email"].lower() in form_emails]
    skip = {item.strip().lower() for item in (args.bo or "").split(",") if item.strip()}
    if skip:
        people = [p for p in people if p["email"].lower() not in skip]
    sent_before = already_sent(campaign)
    names = names_for([p["email"] for p in people])

    print(f"Loại thư: {args.loai} · đợt {campaign} · {len(people)} người" + (" · XEM TRƯỚC, chưa gửi" if args.thu else ""))
    print(f"Link trong thư: {app_url}")
    if any(host in app_url for host in ("localhost", "127.0.0.1")) and not args.thu:
        print("! Link đang là localhost, người nhận bấm sẽ không mở được. Thêm --web https://starlyweb.onrender.com")
        return 1
    if args.loai == "sale-1212" and not args.thu:
        print("Kiểm tra ảnh poster và giá sale trên web thật...")
        problems = check_sale(app_url)
        if problems:
            for item in problems:
                print("! " + item)
            print("CHƯA GỬI thư nào. Sửa xong chạy lại lệnh.")
            return 1
        print("v Ảnh poster và giá sale đã sẵn sàng.")
    if args.loai == "khao-sat" and not args.thu:
        from nhac_mail import FORM_KHAO_SAT

        print("Kiểm tra link khảo sát (bấm thử như người nhận)...")
        problems = check_form_link(form_link or FORM_KHAO_SAT)
        if problems:
            for item in problems:
                print("! " + item)
            print("CHƯA GỬI thư nào. Sửa xong chạy lại lệnh.")
            return 1
        print("v Link khảo sát vào được form.")
    print("-" * 60)

    import email_notifications
    from email_notifications import send_email
    from mail_tracking import drop_send, new_send

    if args.kenh:
        email_notifications.FORCE_CHANNEL = args.kenh
        print(f"Kênh gửi: {args.kenh} (bỏ qua Apps Script)")

    sent = failed = skipped = 0
    for index, person in enumerate(people, start=1):
        email = person["email"].lower()
        label = f"{index:>3}. {email} ({person['note']})"
        if email in sent_before:
            skipped += 1
            print(f"{label}  - đã gửi đợt này rồi, bỏ qua")
            continue
        if args.thu:
            print(label)
            continue
        if person.get("nhom") == "chua_co_ma":
            # Chưa có mã: gửi thư mời kèm mã dùng thử 14 ngày (giống send_trial_codes), tính vào đợt nhắc này
            from send_trial_codes import deadline, sample_links, send_one

            samples = sample_links(["phapluatdaicuongc1.pdf=Pháp luật đại cương – Chương 1",
                                    "phapluatdaicuongc2.pdf=Pháp luật đại cương – Chương 2"], app_url)
            result = send_one({"email": email, "name": names.get(email, "")}, deadline(14), False, samples,
                              "https://www.facebook.com/share/v/153RrAwh4GJ/", campaign)
            if result.startswith("v"):
                sent += 1
            elif result.startswith("x"):
                failed += 1
            else:
                skipped += 1
            print(f"{label}  {result}")
            continue
        track = new_send(email, campaign)
        try:
            if args.loai == "sale-1212":
                subject, body, text = build_sale(names.get(email, "") or person.get("ten_form", ""), person, track)
            else:
                subject, body, text = build_reminder(args.loai, names.get(email, ""), person, track)
            send_email(email, subject, body, text)
        except Exception as error:
            drop_send(track)
            failed += 1
            print(f"{label}  x LỖI: {error}")
            continue
        sent += 1
        print(f"{label}  v đã gửi")

    print("-" * 60)
    if args.thu:
        print("Xem trước xong. Bỏ --thu (và thêm --web) để gửi thật.")
    else:
        print(f"Đã gửi {sent} · lỗi {failed} · bỏ qua {skipped}")
        if args.loai in ("khao-sat", "sale-1212"):
            print(f"Xem kết quả: Supabase > SQL: select * from report_mail_people where dot_gui = '{campaign}';")
        else:
            print("Xem kết quả: Supabase > Table Editor > report_email_nhac (mở thư, bấm link, học trong 24h).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
