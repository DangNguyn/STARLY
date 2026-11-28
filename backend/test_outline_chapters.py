# Chạy: .venv-macos/bin/python test_outline_chapters.py
# Bài AI để trống tên chương: lấy chương bài liền trước, không để tên mục thành "chương" giả.
from document_analyzer import fill_missing_chapters, summarize_outline_chapters

items = [
    {"chapter": "", "section": "Mở đầu"},
    {"chapter": "Chapter 1: A", "section": "1.1"},
    {"chapter": "", "section": "1.2"},
    {"chapter": "Chapter 2: B", "section": "2.1"},
    {"chapter": " ", "section": "2.2"},
]
assert fill_missing_chapters(items) == ["Chapter 1: A", "Chapter 1: A", "Chapter 1: A", "Chapter 2: B", "Chapter 2: B"]
# Cả tài liệu không có chương: một chương mang tên tài liệu
assert fill_missing_chapters([{"section": "x"}, {"section": "y"}], "slides/Bai giang MOT.pdf") == ["Bai giang MOT"] * 2
assert fill_missing_chapters([{"section": "x"}]) == ["Giáo trình"]

outline = [
    {"kind": "lesson", "chapter": "Chapter 1: A", "section": "1.1", "source_chunk_indices": [0, 1]},
    {"kind": "non_learning", "chapter": "", "source_chunk_indices": [2]},
    {"kind": "lesson", "chapter": "", "section": "1.2", "source_chunk_indices": [3]},
    {"kind": "lesson", "chapter": "Chapter 2: B", "section": "2.1", "source_chunk_indices": [4]},
]
assert [c["name"] for c in summarize_outline_chapters(outline, "x.pdf")] == ["Chapter 1: A", "Chapter 2: B"]
print("OK: outline chapters")
