"""
Tạo mã dùng thử (6 ký tự, nhập ở ô "Nhập mã kích hoạt") và lưu bản băm vào bảng trial_codes.
Chạy: python create_trial_codes.py 10 "Gửi nhóm lớp K48"     -> in 10 mã, hạn 30 ngày
Mã gốc chỉ in ra một lần ở đây; gửi cho người dùng qua Gmail.
"""

import secrets
import string
import sys
from datetime import datetime, timedelta, timezone

from billing import hash_code
from supabase_client import supabase

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # bỏ 0/O, 1/I cho dễ đọc


def main() -> None:
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 5
    note = sys.argv[2] if len(sys.argv) > 2 else ""
    expires = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    codes = ["".join(secrets.choice(ALPHABET) for _ in range(6)) for _ in range(count)]
    supabase.table("trial_codes").insert(
        [{"code_hash": hash_code(code), "note": note or None, "expires_at": expires} for code in codes]
    ).execute()
    print("\n".join(codes))


if __name__ == "__main__":
    main()
