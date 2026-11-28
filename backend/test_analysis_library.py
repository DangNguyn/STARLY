# Chạy: .venv-macos/bin/python test_analysis_library.py
# Thư viện tài liệu dùng chung: cùng nội dung + ngôn ngữ thì AI chỉ đọc 1 lần; đổi tên chương theo tên file
# của người tải sau (không lộ tên file người trước); khác ngôn ngữ / khác nội dung thì đọc lại.
import tempfile
import document_analyzer as da

da._ANALYSIS_CACHE_DIR = tempfile.mkdtemp()
calls = []


def fake_uncached(chunks, document_name="", language="vi"):
    calls.append((document_name, language))
    label = da._document_label(document_name)
    return [{"hierarchy": f"{label} > Mục 1", "name": "Bài 1", "source_chunk_indices": [0, 1]},
            {"hierarchy": "Chương 2 > Mục 2", "name": "Bài 2", "source_chunk_indices": [2]}]


da._analyze_document_uncached = fake_uncached
chunks = [{"chunk_index": i, "content": f"đoạn {i}"} for i in range(3)]

first = da.analyze_document_with_claude(chunks, "Bai giang cua An.pdf", "vi")
again = da.analyze_document_with_claude(list(reversed(chunks)), "Slide MOT.pdf", "vi")  # thứ tự khác, cùng nội dung
assert len(calls) == 1, calls
assert again[0]["hierarchy"] == "Slide MOT > Mục 1" and "An" not in str(again), again
assert again[1]["hierarchy"] == "Chương 2 > Mục 2"
assert first[0]["hierarchy"] == "Bai giang cua An > Mục 1"  # bản lưu không bị sửa theo người sau

da.analyze_document_with_claude(chunks, "x.pdf", "en")  # khác ngôn ngữ: đọc lại
da.analyze_document_with_claude(chunks[:2], "x.pdf", "vi")  # khác nội dung: đọc lại
assert len(calls) == 3, calls
print("OK: analysis library")
