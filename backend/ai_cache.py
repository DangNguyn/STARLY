"""
Dùng lại kết quả AI theo nội dung (05/12/2026): cùng nội dung tài liệu thì câu hỏi ôn nhanh và bài kiểm tra
buổi học chỉ tạo bằng AI một lần, người sau tải đúng tài liệu đó (tài liệu mẫu gửi kèm mã dùng thử, hay
cả lớp cùng tải một bộ slide) được dùng lại, không tốn credit. Lưu chung kho doc_library (doc_library.py).
Khoá là mã băm nội dung, không gắn với người dùng hay mã đoạn tài liệu trong cơ sở dữ liệu.
"""

from __future__ import annotations

import hashlib
import json

import doc_library


def key(kind: str, payload) -> str:
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    return f"{kind}:{hashlib.sha256(text.encode()).hexdigest()}"


def get(kind: str, payload):
    try:
        return doc_library.get(key(kind, payload))
    except Exception:
        return None


def put(kind: str, payload, data) -> None:
    try:
        doc_library.put(key(kind, payload), data)
    except Exception as error:
        print("Không lưu được kết quả AI dùng chung:", error)
