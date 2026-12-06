"""
Tặng gói môn miễn phí (06/12/2026), ví dụ quay số chọn 3 bạn may mắn tặng Gói 1 môn (59.000đ).

Tạo mã kích hoạt gắn với đúng tài khoản người nhận rồi gửi thư "Quà tặng" có mã (không thu tiền).
Người chưa có tài khoản vẫn nhận được: mã gắn với Gmail, đăng nhập Starly bằng đúng Gmail đó là nhập
được (06/12/2026). Mỗi người chỉ nhận một lần cho mỗi gói, trừ khi thêm --cho-lai.

Cách chạy (trong thư mục backend, đã bật .venv):
    python tang_qua.py --email a@gmail.com b@gmail.com c@gmail.com --thu    xem trước, chưa tạo mã
    python tang_qua.py --email a@gmail.com b@gmail.com c@gmail.com          tạo mã và gửi thư
    python tang_qua.py --email a@gmail.com --goi course_3                   tặng gói 3 môn
    python tang_qua.py --xem-thu qua-mau.html                               lưu thư mẫu để xem
"""

from __future__ import annotations

import argparse
import sys


def find_users(emails: list[str]) -> dict[str, str]:
    """{email: user_id} cho các email đã có tài khoản Starly.

    06/12/2026: tìm nhanh qua bảng mã dùng thử trước (người đã nhập mã), rồi mới hỏi danh sách tài khoản
    theo trang nhỏ, có thử lại khi mạng chậm (trang 1000 người từng bị quá giờ chờ)."""
    import time

    from supabase_client import supabase

    wanted = {e.lower() for e in emails}
    found: dict[str, str] = {}
    try:
        rows = supabase.table("trial_codes").select("email, used_by").in_("email", sorted(wanted)).execute().data or []
        for row in rows:
            if row.get("used_by") and str(row.get("email") or "").lower() in wanted:
                found[str(row["email"]).lower()] = str(row["used_by"])
    except Exception as error:
        print(f"(Không đọc được bảng mã dùng thử, tìm trong danh sách tài khoản: {error})")
    page = 1
    while wanted - set(found):
        users = None
        for attempt in range(4):
            try:
                result = supabase.auth.admin.list_users(page=page, per_page=100)
                users = getattr(result, "users", result) or []
                break
            except TypeError:  # thư viện cũ không có phân trang
                result = supabase.auth.admin.list_users()
                users = getattr(result, "users", result) or []
                page = None
                break
            except Exception as error:
                if attempt == 3:
                    raise RuntimeError(f"Supabase trả lời chậm, thử lại sau 1 phút ({error})")
                print(f"  Supabase chậm, thử lại lần {attempt + 2}…")
                time.sleep(3 * (attempt + 1))
        for user in users or []:
            email = str(getattr(user, "email", "") or "").lower()
            if email in wanted:
                found[email] = str(user.id)
        if page is None or len(users or []) < 100:
            break
        page += 1
    return found


def already_gifted(user_id: str, product: str) -> bool:
    from supabase_client import supabase

    rows = (
        supabase.table("activation_codes").select("code").eq("user_id", user_id).eq("product", product)
        .like("order_code", "QUA-%").limit(1).execute().data or []
    )
    return bool(rows)


def gift_one(email: str, user_id: str, product: str) -> dict:
    import billing
    from billing_mail import send_code
    from supabase_client import supabase

    info = billing.PRODUCTS[product]
    code = billing._new_activation_code()
    row = {
        "code": code,
        "user_id": user_id,
        "product": product,
        "credits": info["credits"],
        "order_code": f"QUA-{code}",
        "expires_at": billing.add_months(billing._now(), billing.CODE_VALID_MONTHS).isoformat() if billing.CODE_VALID_MONTHS else None,
    }
    supabase.table("activation_codes").insert(row).execute()
    send_code({"code": row["order_code"], "amount": 0, "email": email, "gift": True}, row)
    return row


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Tặng gói môn miễn phí kèm thư mã kích hoạt")
    parser.add_argument("--email", nargs="+", default=[], help="Gmail người nhận (đã đăng nhập Starly ít nhất 1 lần)")
    parser.add_argument("--goi", default="course_1", choices=["course_1", "course_3", "course_5"], help="gói tặng (mặc định Gói 1 môn)")
    parser.add_argument("--thu", action="store_true", help="xem trước, chưa tạo mã, chưa gửi")
    parser.add_argument("--cho-lai", action="store_true", help="vẫn tặng dù người này đã nhận quà gói này trước đó")
    parser.add_argument("--web", help="địa chỉ web thật cho link trong thư, ví dụ https://starlyweb.onrender.com")
    parser.add_argument("--xem-thu", help="chỉ lưu thư mẫu ra file .html để xem")
    args = parser.parse_args(argv)

    import os

    if args.web:
        os.environ["APP_URL"] = args.web.rstrip("/")
    import billing

    name = billing.PRODUCTS[args.goi]["name"]
    if args.xem_thu:
        from billing_mail import build_code_email

        subject, body, _ = build_code_email(
            {"code": "QUA-K7QM2X", "amount": 0, "email": "nguyenvana@gmail.com", "gift": True},
            {"code": "K7QM2X", "product": args.goi, "credits": billing.PRODUCTS[args.goi]["credits"],
             "expires_at": billing.add_months(billing._now(), billing.CODE_VALID_MONTHS).isoformat() if billing.CODE_VALID_MONTHS else None},
        )
        with open(args.xem_thu, "w", encoding="utf-8") as handle:
            handle.write(body)
        print(f"Đã lưu thư mẫu vào {args.xem_thu} (tiêu đề: {subject}).")
        return 0
    emails = list(dict.fromkeys(e.strip().lower() for e in args.email if e.strip()))
    if not emails:
        print("Chưa có Gmail người nhận. Thêm --email a@gmail.com b@gmail.com ...")
        return 1

    users = find_users(emails)
    print(f"Tặng {name} cho {len(emails)} người" + (" · XEM TRƯỚC, chưa tạo mã" if args.thu else ""))
    print("-" * 60)
    sent = failed = skipped = 0
    for index, email in enumerate(emails, 1):
        user_id = users.get(email)
        note = ""
        if not user_id:
            # Chưa có tài khoản: gắn mã với Gmail, đăng nhập đúng Gmail đó là nhập được
            user_id = f"email:{email}"
            note = " (chưa có tài khoản: mã gắn với Gmail)"
        if not args.cho_lai and (already_gifted(user_id, args.goi) or already_gifted(f"email:{email}", args.goi)):
            print(f" {index}. {email}  - đã nhận quà {name} rồi, bỏ qua (thêm --cho-lai nếu muốn tặng tiếp)")
            skipped += 1
            continue
        if args.thu:
            print(f" {index}. {email}  - sẽ tặng{note}")
            continue
        try:
            row = gift_one(email, user_id, args.goi)
            print(f" {index}. {email}  - đã tặng, mã {row['code']}, đã gửi thư{note}")
            sent += 1
        except Exception as error:
            print(f" {index}. {email}  - lỗi: {error}")
            failed += 1
    print("-" * 60)
    print("Xem trước xong. Bỏ --thu để tạo mã và gửi thư thật." if args.thu else f"Đã tặng {sent} · lỗi {failed} · bỏ qua {skipped}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
