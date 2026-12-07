"""
Cho AI học trước tài liệu (04/12/2026), không cần tạo môn.

AI đọc file một lần rồi soạn sẵn: mục lục, chia buổi, nội dung bài, câu hỏi ôn nhanh từng mục và bài kiểm tra
10 câu của từng buổi. Tất cả lưu vào kho dùng chung (bảng doc_library).
Sau đó ai tải đúng tài liệu này lên Starly (đổi tên file cũng được, miễn không sửa nội dung) thì có kết quả
ngay, không gọi AI, không tốn credit. Dùng cho tài liệu mẫu gửi kèm mã dùng thử.

Cách chạy (trong thư mục backend, đã bật .venv, .env trỏ đúng Supabase đang dùng cho web):
    python hoc_truoc.py "D:\\tai-lieu\\Kinh te vi mo.pdf" "D:\\tai-lieu\\Triet hoc.pdf"
    python hoc_truoc.py file.pdf --ngon-ngu vi en     học cho cả người chọn tiếng Anh (tốn thêm 1 lần mỗi file)
    python hoc_truoc.py file.pdf --buoi 50             tài liệu cho gói môn (mặc định 5 buổi = bản dùng thử)

Chạy lại với file đã học thì không tốn gì (lấy luôn kết quả đã lưu).

File gốc cũng được lưu lên Supabase Storage (kho study-materials, thư mục pack-sources/) để nhóm giữ lại
tài liệu dùng soạn gói ôn sẵn (ví dụ Lịch sử Đảng). Danh sách xem ở bảng doc_library, các dòng kind = "source".
Thêm --khong-luu-file nếu không muốn lưu file gốc.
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


def save_source(path: str, pages: int, chars: int) -> str | None:
    """Lưu file gốc lên Storage + ghi một dòng vào doc_library (kind "source"). Trả về đường dẫn trên Storage."""
    import hashlib
    import mimetypes
    import re
    import unicodedata
    from datetime import datetime, timezone

    import doc_library
    from supabase_client import supabase

    data = open(path, "rb").read()
    digest = hashlib.sha256(data).hexdigest()
    name = os.path.basename(path)
    base, ext = os.path.splitext(name)
    slug = unicodedata.normalize("NFKD", base.replace("đ", "d").replace("Đ", "D")).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^A-Za-z0-9]+", "-", slug).strip("-")[:60] or "tai-lieu"
    storage_path = f"pack-sources/{digest[:12]}-{slug}{ext.lower()}"
    mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
    supabase.storage.from_("study-materials").upload(
        storage_path, data, file_options={"content-type": mime, "upsert": "true"}
    )
    doc_library.put(f"source:{digest}", {
        "file_name": name, "storage_path": storage_path, "bytes": len(data), "pages": pages, "chars": chars,
        "saved_at": datetime.now(timezone.utc).isoformat(),
    })
    return storage_path


def prepare_session(topic: dict, chunks: list[dict], language: str) -> tuple[str, str]:
    """Soạn sẵn bài kiểm tra 10 câu và câu hỏi ôn nhanh cho một buổi. Trả về (kết quả quiz, kết quả câu hỏi ôn)."""
    import quiz_ai
    from ai_text import generate_light_text
    from practice_questions import PRACTICE_KEY, ensure_practice_questions

    by_index = {c["chunk_index"]: c for c in chunks}
    session_chunks = [
        {"id": str(i), "content": by_index[i]["content"], "page_number": by_index[i]["page_number"], "chunk_index": i}
        for i in sorted({int(i) for i in topic.get("source_chunk_indices") or [] if int(i) in by_index})
    ]
    quiz_note = "không có nội dung"
    if session_chunks:
        count = quiz_ai.question_count(session_chunks, 10)
        if quiz_ai.cached_questions(session_chunks, count, language):
            quiz_note = "đã có sẵn"
        else:
            topic_info = [{"name": str(topic.get("name") or "")[:150], "description": str(topic.get("description") or ""),
                           "difficulty_level": topic.get("difficulty_level") or 3}]
            questions = quiz_ai.parse(generate_light_text(quiz_ai.build_prompt(topic_info, session_chunks, count, language))) or []
            ids = {c["id"] for c in session_chunks}
            questions = questions[:count]
            for index, question in enumerate(questions):
                if isinstance(question, dict) and str(question.get("source_chunk_id")) not in ids:
                    question["source_chunk_id"] = session_chunks[index % len(session_chunks)]["id"]
            if len(questions) >= max(1, -(-count * 4 // 5)) and all(quiz_ai.valid(q, ids) for q in questions):
                quiz_ai.store_questions(session_chunks, count, language, questions)
                quiz_note = f"{len(questions)} câu"
            else:
                quiz_note = "AI trả về chưa hợp lệ, người dùng sẽ tạo lúc học"
    sections, _ = ensure_practice_questions(
        {"name": str(topic.get("name") or "")[:150], "content_sections": topic.get("content_sections") or []}, language=language)
    practice = sum(len(s.get(PRACTICE_KEY) or []) for s in sections if isinstance(s, dict))
    return quiz_note, f"{practice} câu"


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # PowerShell hiện đúng tiếng Việt
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Cho AI học trước tài liệu, lưu vào kho dùng chung")
    parser.add_argument("files", nargs="+", help="đường dẫn file PDF / Word / PowerPoint")
    parser.add_argument("--ngon-ngu", nargs="+", default=["vi"], choices=["vi", "en"], help="ngôn ngữ bài soạn (mặc định vi)")
    parser.add_argument("--buoi", type=int, default=None, help="trần số buổi (mặc định = bản dùng thử)")
    parser.add_argument("--khong-luu-file", action="store_true", help="không lưu file gốc lên Supabase Storage")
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
        if not args.khong_luu_file:
            try:
                print(f"  v Đã lưu file gốc: study-materials/{save_source(path, pages, chars)}")
            except Exception as error:
                print(f"  ! Chưa lưu được file gốc lên Storage ({error}); AI vẫn học bình thường")
        if args.buoi is None and (pages > TRIAL_LIMITS["pages"] or size_mb > TRIAL_LIMITS["file_mb"]):
            print(f"  ! Vượt giới hạn bản dùng thử ({TRIAL_LIMITS['pages']} trang, {TRIAL_LIMITS['file_mb']} MB): người dùng thử sẽ không tải lên được.")
        for language in args.ngon_ngu:
            try:
                topics = analyze_document_with_claude(chunks, name, language, max_sessions=cap)
            except Exception as error:
                print(f"  x [{language}] AI không đọc được: {error}")
                failed += 1
                continue
            print(f"  v [{language}] Đã chia {len(topics)} buổi, đang soạn bài kiểm tra và câu hỏi ôn…")
            for topic in topics:
                try:
                    quiz_note, practice_note = prepare_session(topic, chunks, language)
                    print(f"      · {topic.get('name')}: bài kiểm tra {quiz_note} · câu hỏi ôn {practice_note}")
                except Exception as error:
                    print(f"      · {topic.get('name')}: chưa soạn được ({error}); người dùng sẽ tạo lúc học")
            if args.buoi is None and len(topics) > 4:
                print("  ! Hơn 4 buổi: người chọn học trong 1 ngày (tối đa 4 buổi/ngày) sẽ phải để AI đọc lại. Nên dùng tài liệu ngắn hơn.")
    print("-" * 60)
    print("Xong. Ai tải đúng các file này lên Starly sẽ có bài ngay, không tốn credit." if not failed else f"Có {failed} lỗi, xem ở trên.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
