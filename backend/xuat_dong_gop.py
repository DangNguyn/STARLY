"""
Chụp lại nội dung các môn được phép dùng để soạn gói ôn sẵn (07/12/2026).

Gồm các môn người dùng chọn "Có, mình muốn đóng góp" ở popup cuối môn. Mỗi lần chạy, nội dung mới nhất (bài soạn, flashcard,
mindmap, file gốc) được lưu lại vào bảng community_materials, rồi in danh sách kèm link tải file gốc (hạn 1 ngày).

Cách chạy (trong thư mục backend, đã bật .venv):
    python xuat_dong_gop.py              cập nhật + in danh sách
    python xuat_dong_gop.py --xem        chỉ in danh sách, không cập nhật
"""

from __future__ import annotations

import argparse
import sys


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Chụp lại nội dung môn được phép dùng để soạn gói ôn")
    parser.add_argument("--xem", action="store_true", help="chỉ in danh sách, không cập nhật")
    args = parser.parse_args(argv)

    from feedback import CONTRIB, TABLE, save_contribution
    from supabase_client import supabase

    pairs: dict[tuple[str, str], str] = {}
    for row in supabase.table(TABLE).select("user_id, exam_plan_id").eq("share", True).execute().data or []:
        if row.get("exam_plan_id") and row["exam_plan_id"] != "general":
            pairs[(str(row["user_id"]), str(row["exam_plan_id"]))] = "người dùng đồng ý"
    print(f"{len(pairs)} môn được phép dùng để soạn gói ôn" + (" (chỉ xem)" if args.xem else ""))
    print("-" * 70)
    ok = failed = 0
    for index, ((user_id, plan_id), why) in enumerate(sorted(pairs.items()), start=1):
        try:
            if args.xem:
                rows = (
                    supabase.table(CONTRIB).select("subject, stats").eq("user_id", user_id).eq("exam_plan_id", plan_id)
                    .limit(1).execute().data or []
                )
                data = rows[0] if rows else {"subject": "(chưa chụp)", "stats": {}}
            else:
                data = save_contribution(user_id, plan_id)
            stats = data.get("stats") or {}
            ok += 1
            print(f"{index:>3}. {data.get('subject')} · {why} · {stats.get('lessons', 0)} bài, "
                  f"{stats.get('flashcards', 0)} flashcard, {stats.get('mindmap_chapters', 0)} mindmap")
            for item in stats.get("files") or []:
                try:
                    signed = supabase.storage.from_("study-materials").create_signed_url(item["storage_path"], 86400)
                    link = signed.get("signedURL") or signed.get("signedUrl") or ""
                except Exception:
                    link = "(không tạo được link)"
                print(f"       file: {item.get('name')}  {link}")
        except Exception as error:
            failed += 1
            print(f"{index:>3}. môn {plan_id[:8]} · x LỖI: {error}")
    print("-" * 70)
    print(f"Xong: {ok} môn" + (f", lỗi {failed}" if failed else "") + ". Xem đầy đủ: Supabase > Table Editor > community_materials")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
