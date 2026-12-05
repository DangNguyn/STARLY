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


SECTION = {"title": "Cung cầu", "content": "Khi giá tăng thì lượng cầu giảm, các yếu tố khác không đổi. " * 3}


def fake_uncached(chunks, document_name="", language="vi", max_sessions=None, info=None):
    calls.append(language)
    return [{"hierarchy": "Chương 1 > Mục 1", "name": f"Bài {i}", "source_chunk_indices": [i],
             "content_sections": [dict(SECTION)]} for i in range(3)]


# AI giả cho bài kiểm tra và câu hỏi ôn
import json as _json
import ai_text
import practice_questions as pq
ai_calls = []


def fake_light(prompt):
    ai_calls.append("quiz")
    q = {"question_text": "Câu hỏi?", "options": [{"key": k, "text": k} for k in "ABCD"], "correct_answer": "A",
         "explanation": "Vì vậy.", "difficulty_level": 2, "source_chunk_id": "x-sai"}
    return _json.dumps({"questions": [dict(q) for _ in range(5)]})


def fake_structured(**kw):
    ai_calls.append("practice")
    return {"questions": [{"section_index": 0, "question": f"Hỏi {i}?", "options": ["a", "b", "c", "d"], "correct_index": 1} for i in range(3)]}


ai_text.generate_light_text = fake_light
pq.generate_structured = fake_structured
pq.is_claude_configured = lambda: True


da._analyze_document_uncached = fake_uncached
hoc_truoc.chunks_of = lambda path: ([{"chunk_index": i, "content": f"đoạn {i}", "page_number": 1} for i in range(3)], 12)
import claude_client
claude_client.is_claude_configured = lambda: True

sample = os.path.join(disk, "Kinh te vi mo.pdf")
open(sample, "wb").write(b"x")
assert hoc_truoc.main([sample]) == 0 and calls == ["vi"], calls
assert any(k.startswith("analysis:") for k in store), store.keys()
assert ai_calls.count("quiz") == 3 and ai_calls.count("practice") == 3, ai_calls
assert sum(k.startswith("quiz:") for k in store) == 3

# Người dùng thử tải đúng file: bài kiểm tra lấy từ kho, đổi về mã đoạn của họ; câu hỏi ôn không gọi AI
import quiz_ai
user_chunks = [{"id": f"uuid-{i}", "content": f"đoạn {i}", "chunk_index": i, "page_number": 1} for i in range(3)]
mine = quiz_ai.cached_questions([user_chunks[1]], 5, "vi")
assert mine and len(mine) == 5 and all(q["source_chunk_id"] == "uuid-1" for q in mine), mine
assert quiz_ai.cached_questions([user_chunks[1]], 5, "en") is None  # khác ngôn ngữ: chưa có
before = len(ai_calls)
sections, changed = pq.ensure_practice_questions({"name": "Bài 1", "content_sections": [dict(SECTION)]}, language="vi")
assert changed and sections[0][pq.PRACTICE_KEY] and len(ai_calls) == before
assert hoc_truoc.main([sample]) == 0 and len(ai_calls) == before  # chạy lại: không tốn gì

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
