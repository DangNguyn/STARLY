"""
Cho AI học trước tài liệu (04/12/2026), không cần tạo môn.

AI đọc file một lần, kết quả (mục lục, chia buổi, nội dung bài) lưu vào kho dùng chung (bảng doc_library).
Sau đó ai tải đúng tài liệu này lên Starly (đổi tên file cũng được, miễn không sửa nội dung) thì có kết quả
ngay, không gọi AI, không tốn credit. Dùng cho tài liệu mẫu gửi kèm mã dùng thử.

Cách chạy (trong thư mục backend, đã bật .venv, .env trỏ đúng Supabase đang dùng cho web):
    python hoc_truoc.py "D:\\tai-lieu\\Kinh te vi mo.pdf" "D:\\tai-lieu\\Triet hoc.pdf"
    python hoc_truoc.py file.pdf --ngon-ngu vi en     học cho cả người chọn tiếng Anh (tốn thêm 1 lần mỗi file)
    python hoc_truoc.py file.pdf --buoi 50             tài liệu cho gói môn (mặc định 5 buổi = bản dùng thử)

Chạy lại với file đã học thì không tốn gì (lấy luôn kết quả đã lưu).
"""

from __future__ import annotations

import argparse
import os
import sys


def chunks_of(path: str) -> tuple[list[dict], int]:
    """Đọc và chia đoạn y như lúc người dùng tải file lên web, để khớp "dấu vân tay" nội dung."""
    from document_processor import count_text_pages, extract_text, split_into_chunks

    pages = extract_text(path)
    chunks, index = [], 0
    for page in pages:
        for content in split_into_chunks(page["content"]):
            chunks.append({"chunk_index": index, "content": content, "page_number": page["page_number"]})
            index += 1
    return chunks, count_text_pages(pages)


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # PowerShell hiện đúng tiếng Việt
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Cho AI học trước tài liệu, lưu vào kho dùng chung")
    parser.add_argument("files", nargs="+", help="đường dẫn file PDF / Word / PowerPoint")
    parser.add_argument("--ngon-ngu", nargs="+", default=["vi"], choices=["vi", "en"], help="ngôn ngữ bài soạn (mặc định vi)")
    parser.add_argument("--buoi", type=int, default=None, help="trần số buổi (mặc định = bản dùng thử)")
    args = parser.parse_args(argv)

    from billing import TRIAL_LIMITS
    from claude_client import is_claude_configured
    from document_analyzer import analyze_document_with_claude

    if not is_claude_configured():
        print("Chưa cấu hình Claude trong file .env của backend.")
        return 1
    cap = args.buoi or TRIAL_LIMITS["sessions"]
    failed = 0
    for path in args.files:
        name = os.path.basename(path)
        print("-" * 60)
        print(name)
        if not os.path.isfile(path):
            print("  x Không thấy file này.")
            failed += 1
            continue
        size_mb = os.path.getsize(path) / 1024 / 1024
        try:
            chunks, pages = chunks_of(path)
        except Exception as error:
            print(f"  x Không đọc được file: {error}")
            failed += 1
            continue
        chars = sum(len(c["content"]) for c in chunks)
        print(f"  {pages} trang có chữ · {chars:,} ký tự · {size_mb:.1f} MB".replace(",", "."))
        if args.buoi is None and (pages > TRIAL_LIMITS["pages"] or size_mb > TRIAL_LIMITS["file_mb"]):
            print(f"  ! Vượt giới hạn bản dùng thử ({TRIAL_LIMITS['pages']} trang, {TRIAL_LIMITS['file_mb']} MB): người dùng thử sẽ không tải lên được.")
        for language in args.ngon_ngu:
            try:
                topics = analyze_document_with_claude(chunks, name, language, max_sessions=cap)
            except Exception as error:
                print(f"  x [{language}] AI không đọc được: {error}")
                failed += 1
                continue
            print(f"  v [{language}] Đã học xong: {len(topics)} buổi")
            for topic in topics:
                print(f"      · {topic.get('name')}")
            if args.buoi is None and len(topics) > 4:
                print("  ! Hơn 4 buổi: người chọn học trong 1 ngày (tối đa 4 buổi/ngày) sẽ phải để AI đọc lại. Nên dùng tài liệu ngắn hơn.")
    print("-" * 60)
    print("Xong. Ai tải đúng các file này lên Starly sẽ có bài ngay, không tốn credit." if not failed else f"Có {failed} lỗi, xem ở trên.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
