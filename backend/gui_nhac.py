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

Loại thư:
    chua-hoc  đã dùng thử mà chưa học xong buổi 1 (ai chưa tạo môn thì thư nhắc tạo môn)
    lich-on   hôm nay (giờ VN) có buổi ôn theo lịch mà chưa xong
    phan-yeu  bài quiz gần nhất trong 7 ngày dưới 80%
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


def recipients(kind: str) -> list[dict]:
    from supabase_client import supabase

    if kind == "chua-hoc":
        rows = supabase.table("report_chua_hoc_buoi_1").select("email,so_mon,so_gio_tu_luc_nhan").execute().data or []
        return [{"email": r["email"], "so_mon": r.get("so_mon") or 0,
                 "note": f"{'chưa tạo môn' if not r.get('so_mon') else 'có môn, chưa xong buổi 1'}, nhận thử {r.get('so_gio_tu_luc_nhan')} giờ trước"}
                for r in rows if r.get("email")]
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
    return [{"email": p["email"], "so_buoi": counts[p["user_id"]], "note": f"{counts[p['user_id']]} buổi hôm nay"}
            for p in people if p.get("email")]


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
    parser.add_argument("loai", choices=KINDS, help="chua-hoc | lich-on | phan-yeu")
    parser.add_argument("--thu", action="store_true", help="chỉ xem danh sách, không gửi")
    parser.add_argument("--web", help="địa chỉ web thật cho link trong thư, ví dụ https://starlyweb.onrender.com")
    parser.add_argument("--xem-thu", help="lưu thư mẫu ra file .html để xem, không gửi")
    parser.add_argument("--chi-gui", help="chỉ gửi cho Gmail này (phải có trong danh sách), để thử")
    args = parser.parse_args(argv)

    if args.web:
        os.environ["APP_URL"] = args.web.strip().rstrip("/")
    app_url = os.getenv("APP_URL") or "http://localhost:3000"

    if args.xem_thu:
        subject, body, _ = build_reminder(args.loai, "Nguyễn Văn A", {"so_mon": 0, "so_buoi": 2, "diem_phan_tram": 60})
        with open(args.xem_thu, "w", encoding="utf-8") as handle:
            handle.write(body)
        print(f"Đã lưu thư mẫu vào {args.xem_thu} (tiêu đề: {subject}).")
        return 0

    campaign = f"nhac-{args.loai}-{datetime.now(VN):%d%m}"  # bắt đầu bằng "nhac" để tính H4
    people = recipients(args.loai)
    if args.chi_gui:
        people = [p for p in people if p["email"].lower() == args.chi_gui.strip().lower()]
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
        print("Xem kết quả: Supabase > Table Editor > report_email_nhac (mở thư, bấm link, học trong 24h).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
