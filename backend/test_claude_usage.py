# Chạy: .venv-macos/bin/python test_claude_usage.py
# Bảng thống kê chi phí ghi đúng model thật đã gọi (Haiku/Sonnet), cả lời gọi JSON lẫn văn bản. Claude giả, không tốn API.
from types import SimpleNamespace

import ai_usage
import claude_client as cc

calls, recorded, systems = [], [], []
ai_usage.record_ai_call = lambda provider, model, i, o, **k: recorded.append((model, i, o))


class FakeMessages:
    def create(self, **kw):
        calls.append(kw["model"])
        systems.append(kw.get("system"))
        block = SimpleNamespace(type="text", text='{"ok": true}')
        return SimpleNamespace(content=[block], stop_reason="end_turn", usage=SimpleNamespace(input_tokens=10, output_tokens=5))


cc._client = SimpleNamespace(messages=FakeMessages())
cc._get_client = lambda: cc._client

cc.generate_claude_text("x", tier="light")
cc.generate_claude_text("x", tier="heavy")
try:
    cc.generate_structured(system="s", prompt="p", input_schema={"type": "object", "properties": {}}, tier="light")
except Exception:
    pass  # chỉ cần biết đã ghi thống kê trước khi đọc kết quả

assert [m for m, _, _ in recorded] == [cc.CLAUDE_MODEL_LIGHT, cc.CLAUDE_MODEL_HEAVY, cc.CLAUDE_MODEL_LIGHT], recorded
assert [m for m, _, _ in recorded] == calls, (recorded, calls)
assert set(calls) == {"claude-haiku-5-5"}, calls  # chủ dự án chốt: mọi tính năng chỉ dùng Haiku
# Soạn bài bật cache_system: hướng dẫn gửi dạng khối có cache_control; mặc định gửi chuỗi thường
try:
    cc.generate_structured(system="s", prompt="p", input_schema={"type": "object", "properties": {}}, cache_system=True)
except Exception:
    pass
assert systems[-1] == [{"type": "text", "text": "s", "cache_control": {"type": "ephemeral"}}], systems[-1]
assert systems[2] == "s"
print("OK: claude usage")
