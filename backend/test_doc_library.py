# Chạy: python test_doc_library.py
# Kho dùng chung trên Supabase: hoc_truoc.py học một lần, người tải sau (đổi tên file) không gọi AI;
# push code (mất đĩa) vẫn còn; bản cũ trên đĩa được đưa lên Supabase.
import os
import shutil
import tempfile

import doc_library
import document_analyzer as da
import hoc_truoc

store = {}


class Table:
    def __init__(self):
        self.key = None
        self.row = None

    def select(self, *_):
        return self

    def eq(self, _col, value):
        self.key = value
        return self

    def limit(self, _):
        return self

    def upsert(self, row, on_conflict=None):
        self.row = row
        return self

    def execute(self):
        if self.row:
            store[self.row["key"]] = self.row
            return type("R", (), {"data": [self.row]})
        hit = store.get(self.key)
        return type("R", (), {"data": [hit] if hit else []})


doc_library._client = lambda: type("C", (), {"table": lambda self, name: Table()})()
disk = tempfile.mkdtemp()
da._ANALYSIS_CACHE_DIR = disk
calls = []


def fake_uncached(chunks, document_name="", language="vi", max_sessions=None, info=None):
    calls.append(language)
    return [{"hierarchy": "Chương 1 > Mục 1", "name": f"Bài {i}", "source_chunk_indices": [i]} for i in range(3)]


da._analyze_document_uncached = fake_uncached
hoc_truoc.chunks_of = lambda path: ([{"chunk_index": i, "content": f"đoạn {i}", "page_number": 1} for i in range(3)], 12)
import claude_client
claude_client.is_claude_configured = lambda: True

sample = os.path.join(disk, "Kinh te vi mo.pdf")
open(sample, "wb").write(b"x")
assert hoc_truoc.main([sample]) == 0 and calls == ["vi"], calls
assert any(k.startswith("analysis:") for k in store), store.keys()

shutil.rmtree(disk)  # push code: đĩa Render bị xoá
os.makedirs(disk)
chunks, _ = hoc_truoc.chunks_of("x")
topics = da.analyze_document_with_claude(chunks, "tai-lieu-mau.pdf", "vi", max_sessions=5)  # người dùng thử tải lên
assert len(topics) == 3 and calls == ["vi"], calls  # không gọi AI
da.analyze_document_with_claude(chunks, "x.pdf", "en", max_sessions=5)  # khác ngôn ngữ: AI đọc
assert calls == ["vi", "en"]

# bản cũ chỉ có trên đĩa được đưa lên kho
import json, hashlib
store.clear()
path = os.path.join(disk, "old.json")
json.dump({"a": 1}, open(path, "w"))
assert doc_library.get("outline:old", path) == {"a": 1} and "outline:old" in store
print("OK: doc library")
