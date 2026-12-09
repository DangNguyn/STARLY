"""
Tạo / xem mã dùng thử CHUNG (một mã cho nhiều người, giới hạn lượt). Cần chạy supabase_ma_chung.sql trước.

  python tao_ma_chung.py                         # xem các mã chung và số lượt còn lại
  python tao_ma_chung.py NOEL26 --so-luot 50     # tạo mã NOEL26 cho 50 người, mỗi người 7 ngày
  python tao_ma_chung.py NOEL26 --het-han 2026-12-31 --ngay 7
  python tao_ma_chung.py NOEL26 --dung-den 2026-12-31   # gói dùng thử từ mã này hết hạn muộn nhất hết ngày 31/12
  python tao_ma_chung.py STARLY --tat            # tạm dừng mã (bật lại: --bat)

Mã gồm 6 ký tự chữ/số, không dùng 0, O, 1, I (giống mã dùng thử thường).
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv

load_dotenv()

VN = timezone(timedelta(hours=7))


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    from billing import CODE_ALPHABET, CODE_LENGTH, _normalize, hash_code
    from supabase_client import supabase

    parser = argparse.ArgumentParser(description="Mã dùng thử chung")
    parser.add_argument("ma", nargs="?", help="mã, vd STARLY")
    parser.add_argument("--so-luot", type=int, default=100, help="số người được nhập (mặc định 100)")
    parser.add_argument("--ngay", type=int, default=7, help="số ngày dùng thử mỗi người (mặc định 7)")
    parser.add_argument("--het-han", help="ngày hết hạn nhập mã, vd 2026-12-31 (bỏ trống: chỉ hết khi đủ lượt)")
    parser.add_argument("--dung-den", help="gói dùng thử hết hạn muộn nhất hết ngày này, vd 2026-12-15")
    parser.add_argument("--tat", action="store_true", help="tạm dừng mã")
    parser.add_argument("--bat", action="store_true", help="mở lại mã")
    args = parser.parse_args(argv)

    if not args.ma:
        rows = supabase.table("trial_promos").select("*").order("created_at").execute().data or []
        if not rows:
            print("Chưa có mã chung nào.")
        for r in rows:
            left = int(r["max_uses"]) - int(r["used_count"])
            state = "đang mở" if r.get("active") else "đã tắt"
            print(f"{r['label']}: đã dùng {r['used_count']}/{r['max_uses']} · còn {left} · {r['trial_days']} ngày · {state}"
                  + (f" · nhập mã đến {r['expires_at'][:10]}" if r.get("expires_at") else "")
                  + (f" · dùng thử tới {r['trial_until'][:10]}" if r.get("trial_until") else ""))
        return 0

    code = _normalize(args.ma)
    if len(code) != CODE_LENGTH or any(ch not in CODE_ALPHABET for ch in code):
        print(f"! Mã phải đúng {CODE_LENGTH} ký tự, chỉ gồm: {CODE_ALPHABET}")
        return 1
    key = hash_code(code)
    if args.tat or args.bat:
        done = supabase.table("trial_promos").update({"active": bool(args.bat)}).eq("code_hash", key).execute().data
        print(("Đã mở lại" if args.bat else "Đã tạm dừng") + f" mã {code}." if done else f"! Không có mã {code}.")
        return 0 if done else 1
    def end_of(day_text: str | None) -> str | None:
        if not day_text:
            return None
        day = datetime.strptime(day_text, "%Y-%m-%d").replace(hour=23, minute=59, second=59, tzinfo=VN)
        return day.isoformat()  # hết ngày đó (giờ VN)

    expires = end_of(args.het_han)
    row = {"code_hash": key, "label": code, "max_uses": args.so_luot, "trial_days": args.ngay,
           "expires_at": expires, "trial_until": end_of(args.dung_den), "active": True}
    supabase.table("trial_promos").upsert(row, on_conflict="code_hash").execute()
    print(f"Đã tạo mã {code}: {args.so_luot} người, mỗi người {args.ngay} ngày"
          + (f", nhập trước hết ngày {args.het_han}" if args.het_han else "")
          + (f", dùng thử tới hết ngày {args.dung_den}" if args.dung_den else "") + ".")
    print(f"Link QR: https://starlyweb.onrender.com/?ma={code}&src=qr")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
