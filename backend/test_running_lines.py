# Chạy: .venv-macos/bin/python test_running_lines.py
# Bỏ đầu/chân trang lặp lại và số trang, giữ đề mục lặp ở vài trang liên tiếp và nội dung giữa trang.
from document_processor import strip_running_lines

pages = [
    {"page_number": n, "content": f"Quản trị công nghệ - UEH\nBài {n}: nội dung\nmở đầu {n}\nthân {n}\nDòng giữa trang\nthân tiếp {n}\nkết {n}\nchốt {n}\nTrang {n}/6"}
    for n in range(1, 7)
]
pages[1]["content"] = "Quản trị công nghệ - UEH\nVòng đời công nghệ\nchi tiết 1\nTrang 2/6"
pages[2]["content"] = "Quản trị công nghệ - UEH\nVòng đời công nghệ\nchi tiết 2\nTrang 3/6"

out = strip_running_lines(pages)
text = "\n".join(page["content"] for page in out)
assert "UEH" not in text and "Trang " not in text, text
assert text.count("Vòng đời công nghệ") == 2  # đề mục lặp 2 trang: giữ
assert text.count("Dòng giữa trang") == 4  # dòng giữa trang (không ở mép) dù lặp nhiều: giữ
assert [page["page_number"] for page in out] == [1, 2, 3, 4, 5, 6]
# Tài liệu ngắn (< 3 trang) không đụng tới
assert strip_running_lines(pages[:2]) == pages[:2]
print("OK: running lines")

# Trần trang mỗi file: vượt thì báo lỗi rõ ràng trước khi gọi AI
import document_processor as dp
old = dp.MAX_TEXT_PAGES
dp.MAX_TEXT_PAGES = 5
dp.PdfReader = lambda _path: type("R", (), {"pages": [type("P", (), {"extract_text": lambda self, n=n: f"nội dung trang {n}"})() for n in range(6)]})()
try:
    dp.extract_text("x.pdf")
    raise AssertionError("phải chặn file vượt trần trang")
except ValueError as error:
    assert "vượt mức tối đa 5" in str(error)
dp.MAX_TEXT_PAGES = old
print("OK: max pages")
