# Chạy: .venv-macos/bin/python test_preview_no_ai.py
# Lúc chọn file (detect_chapters=False) chỉ đếm trang + mã nội dung, không gọi AI; bấm xem kế hoạch (True) mới gọi AI.
import io

from docx import Document
from fastapi import UploadFile

import main
from auth import acting_as


def upload():
    doc = Document()
    for i in range(30):
        doc.add_paragraph(f"Chương 1. Đoạn {i}: nội dung ôn tập " * 5)
    buffer = io.BytesIO()
    doc.save(buffer)
    buffer.seek(0)
    return UploadFile(file=buffer, filename="on-tap.docx")


ai_calls = []
main._require_claude = lambda: ai_calls.append("health")
main.build_outline = lambda chunks: ai_calls.append("outline") or []
main.billing.require_credit = lambda *args, **kwargs: None  # test này chỉ kiểm tra AI, không kiểm tra lượt

with acting_as("u1"):
    free = main.preview_material_outline(file=upload(), detect_chapters=False)
assert ai_calls == [], ai_calls
assert free["text_pages"] >= 1 and free["content_hash"] and free["data"] == [], free

with acting_as("u1"):
    paid = main.preview_material_outline(file=upload(), detect_chapters=True)
assert ai_calls == ["health", "outline"], ai_calls
assert paid["content_hash"] == free["content_hash"]
print("OK: preview no AI")
