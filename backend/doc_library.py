"""
Kho kết quả AI đọc tài liệu, dùng chung cho mọi người (04/12/2026).

Cùng nội dung tài liệu thì AI chỉ đọc một lần: lần sau ai tải đúng tài liệu đó (đổi tên file cũng được)
thì dùng lại kết quả, không gọi AI. Lưu ở bảng Supabase `doc_library` để push code / Render khởi động lại
không mất (chạy supabase_doc_library.sql). Chưa có bảng thì tạm lưu trên đĩa như trước.
Khoá là mã băm nội dung (không chứa tên file hay người tải).
"""

from __future__ import annotations

import json
import os

TABLE = "doc_library"
_warned = False


def _client():
    from supabase_client import supabase

    return supabase


def _warn(error: Exception) -> None:
    global _warned
    if not _warned:
        _warned = True
        print("Kho tài liệu dùng chung chưa dùng được bảng Supabase (chạy supabase_doc_library.sql), tạm lưu trên đĩa:", str(error)[:200])


def get(key: str, disk_path: str | None = None):
    """Kết quả đã lưu (None nếu chưa có). Tìm trong Supabase trước, rồi tới bản trên đĩa."""
    try:
        rows = _client().table(TABLE).select("data").eq("key", key).limit(1).execute().data or []
        if rows and rows[0].get("data") is not None:
            return rows[0]["data"]
    except Exception as error:
        _warn(error)
    if disk_path:
        try:
            with open(disk_path, encoding="utf-8") as file:
                data = json.load(file)
        except (OSError, ValueError):
            return None
        put(key, data, None, quiet=True)  # đưa bản cũ trên đĩa lên Supabase để lần sau không mất
        return data
    return None


def put(key: str, data, disk_path: str | None = None, quiet: bool = False) -> None:
    kind = key.split(":", 1)[0]
    try:
        _client().table(TABLE).upsert({"key": key, "kind": kind, "data": data}, on_conflict="key").execute()
    except Exception as error:
        if not quiet:
            _warn(error)
    if disk_path:
        try:
            os.makedirs(os.path.dirname(disk_path), exist_ok=True)
            with open(disk_path, "w", encoding="utf-8") as file:
                json.dump(data, file, ensure_ascii=False)
        except OSError as error:
            print("Không lưu được kết quả đọc tài liệu lên đĩa:", str(error))
