# Chạy: .venv-macos/bin/python test_fill_blank.py (chấm điền khuyết tiếng Việt/Anh)
from main import is_fill_blank_correct as ok

assert ok("công việc văn phòng", ["công việc văn phòng", "văn phòng", "office work"]) is True
assert ok("cong viec van phong", ["công việc văn phòng"]) is True, "gõ không dấu"
assert ok("văn phòng", ["công việc văn phòng", "văn phòng"]) is True, "cách nói ngắn"
assert ok("Office Work.", ["công việc văn phòng", "office work"]) is True, "thuật ngữ gốc"
assert ok("T-H-I-O", ["THIO"]) is True, "gạch nối"
assert ok("công việc văn phòg", ["công việc văn phòng"]) is True, "gõ nhầm 1 ký tự"
assert ok("cong viec van phng", ["công việc văn phòng"]) is True
assert ok("kinh tế vi mô", ["kinh tế vĩ mô"]) is False, "khác dấu thanh là khác từ"
assert ok("kinh te vi mo", ["kinh tế vĩ mô"]) is True, "không dấu thì bỏ qua dấu"
assert ok("orgware", ["Inforware"]) is False
assert ok("ac", ["ab"]) is False, "đáp án ngắn phải khớp"
assert ok("", [""]) is False
assert ok("hcm", ["TP.HCM / HCM"]) is True

# Gần đúng: thêm/bớt chữ phụ, lặp chữ quanh chỗ trống, gõ nhầm (áp dụng cho mọi môn)
from main import fill_blank_match as match
assert match("người", ["người", "people"]) == "exact"
assert match("con người", ["người", "people"]) == "close", "thừa chữ phụ"
assert match("chi phí marketing", ["marketing", "tiếp thị"], "Một thách thức là chi phí ____ ban đầu cao.") == "close", "lặp chữ trước chỗ trống"
assert match("gián đoạn", ["phá vỡ", "gây gián đoạn", "disrupt"]) == "close", "bỏ chữ phụ"
assert match("the final products", ["final products"]) == "close"
assert match("Informware", ["Inforware"]) == "close", "gõ nhầm 1 ký tự"
assert match("information sistem", ["information system"]) == "close", "đáp án dài được nhầm 2 ký tự"
assert match("informasion sistem", ["information system"]) == "close"
assert match("sản phẩm", ["định giá sản phẩm"]) is None, "bỏ chữ mang nghĩa chính là sai"
assert match("văn phòng xanh", ["văn phòng"]) is None, "thừa chữ có nghĩa là sai"
assert match("kinh tế vi mô", ["kinh tế vĩ mô"]) is None
assert match("hong biết", ["ngắn", "short"]) is None
assert match("knowlege", ["máy móc", "machine"]) is None
assert match("con", ["con người"]) is None
print("OK: fill_blank")

from main import trim_blank_overlap as trim
assert trim("Công nghệ ___ là loại giảm tác động môi trường.", "công nghệ xanh") == "xanh"
assert trim("Một hệ thống ___ có tổ chức.", "hệ thống thông tin") == "thông tin"
assert trim("Công nghệ có một _____ vòng đời.", "vòng đời") == "vòng đời", "không cắt hết đáp án"
assert trim("Thủ đô là ____.", "Hà Nội") == "Hà Nội"
print("OK: trim_blank_overlap")

# AI chấm lại (giả lập, không gọi API thật)
import fill_blank_ai
assert not fill_blank_ai.worth_asking("hong biết") and not fill_blank_ai.worth_asking("Không biết")
assert not fill_blank_ai.worth_asking("idk") and fill_blank_ai.worth_asking("nguồn lực")
fill_blank_ai.is_claude_configured = lambda: True
fill_blank_ai.generate_structured = lambda **_: {"results": [{"index": 0, "accepted": True}, {"index": 1, "accepted": False}, {"index": 9, "accepted": True}]}
items = [{"id": "a", "question": "q", "answers": ["x"], "student": "y"}, {"id": "b", "question": "q", "answers": ["x"], "student": "z"}]
assert fill_blank_ai.accepted_by_ai(items) == {"a"}, "chỉ nhận index hợp lệ được chấp nhận"
def boom(**_):
    raise RuntimeError("API lỗi")
fill_blank_ai.generate_structured = boom
fill_blank_ai.generate_text = boom
assert fill_blank_ai.accepted_by_ai(items) == set(), "AI lỗi thì giữ kết quả quy tắc"
print("OK: fill_blank_ai")
