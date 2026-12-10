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
    python gui_nhac.py khao-sat --gui-mau a@gmail.com --web ...          gửi 1 thư khảo sát mẫu cho mình xem
    python gui_nhac.py khao-sat --web https://starlyweb.onrender.com     gửi thật (link form mặc định, đổi bằng --link-form)

Loại thư:
    chua-hoc  mọi tài khoản chưa học xong buổi 1 (chưa mua gói):
              đang dùng thử -> nhắc tạo môn / học buổi 1; có mã chưa nhập -> nhắc nhập mã;
              chưa có mã -> gửi thư mời kèm mã dùng thử mới. Thêm --bo "a@gmail.com,b@gmail.com" để bỏ tài khoản nhóm.
              Thêm --form form.csv để nhắc cả người đăng ký form chưa tạo tài khoản
    lich-on   hôm nay (giờ VN) có buổi ôn theo lịch mà chưa xong
    phan-yeu  bài quiz gần nhất trong 7 ngày dưới 80%
    khao-sat  mọi người đã kích hoạt dùng thử hoặc đã mua gói (đã thực sự dùng Starly). Đợt "khao-sat-ddmm",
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
        rows = [r for r in rows if r.get("email") and (r.get("trial_used_at") or (r.get("purchases") or 0))]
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
            kind_note = "đã mua gói" if (r.get("purchases") or 0) else "dùng thử"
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


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    from nhac_mail import KINDS, build_reminder

    parser = argparse.ArgumentParser(description="Gửi thư nhắc học (10 ngày kiểm chứng)")
    parser.add_argument("loai", choices=KINDS, help="chua-hoc | lich-on | phan-yeu | khao-sat")
    parser.add_argument("--thu", action="store_true", help="chỉ xem danh sách, không gửi")
    parser.add_argument("--web", help="địa chỉ web thật cho link trong thư, ví dụ https://starlyweb.onrender.com")
    parser.add_argument("--xem-thu", help="lưu thư mẫu ra file .html để xem, không gửi")
    parser.add_argument("--chi-gui", help="chỉ gửi cho Gmail này (phải có trong danh sách), để thử")
    parser.add_argument("--form", help="file CSV form đăng ký: nhắc cả người trong form chưa tạo tài khoản (chỉ với chua-hoc)")
    parser.add_argument("--chi-form", action="store_true", help="chỉ gửi cho người có trong file --form (bỏ các tài khoản ngoài form)")
    parser.add_argument("--gui-mau", help="gửi 1 thư MẪU (dữ liệu giả) tới Gmail này để xem thử, không cần có trong danh sách")
    parser.add_argument("--bo", default="", help="bỏ qua các Gmail này, cách nhau bằng dấu phẩy (ví dụ tài khoản của nhóm)")
    parser.add_argument("--link-form", help="link Google Form khảo sát (chỉ với khao-sat), mặc định link ngày 11/12")
    parser.add_argument("--chi-da-hoc", action="store_true", help="khao-sat: chỉ gửi người đã học xong buổi 1")
    args = parser.parse_args(argv)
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
        subject, body, text = build_reminder(args.loai, "Minh Anh", sample)
        send_email(to, "[THƯ MẪU] " + subject, body, text)
        print(f"Đã gửi thư mẫu \"{subject}\" tới {to}. Link trong thư: {app_url}")
        return 0

    if args.xem_thu:
        subject, body, _ = build_reminder(args.loai, "Nguyễn Văn A", sample)
        with open(args.xem_thu, "w", encoding="utf-8") as handle:
            handle.write(body)
        print(f"Đã lưu thư mẫu vào {args.xem_thu} (tiêu đề: {subject}).")
        return 0

    if args.loai == "khao-sat":
        campaign = f"khao-sat-{datetime.now(VN):%d%m}"  # KHÔNG bắt đầu bằng "nhac": không tính là thư nhắc học
    else:
        campaign = f"nhac-{args.loai}-{datetime.now(VN):%d%m}"  # bắt đầu bằng "nhac" để tính H4
    people = recipients(args.loai, args.form if args.loai == "chua-hoc" else None)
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
        from send_trial_codes import read_people

        form_emails = {(r.get("email") or "").lower() for r in read_people(args.form, None, None)[0]}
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
    print("-" * 60)

    from email_notifications import send_email
    from mail_tracking import drop_send, new_send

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
        if args.loai == "khao-sat":
            print(f"Xem kết quả: Supabase > SQL: select * from report_mail_people where dot_gui = '{campaign}';")
        else:
            print("Xem kết quả: Supabase > Table Editor > report_email_nhac (mở thư, bấm link, học trong 24h).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
