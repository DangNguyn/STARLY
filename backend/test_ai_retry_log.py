# Chạy: .venv-macos/bin/python test_ai_retry_log.py
# CP-17: mỗi lần gọi Claude lỗi (429, 529, mất kết nối) được ghi status=error rồi tự thử lại;
# lần bị cắt (max_tokens) ghi truncated (vẫn tốn tiền); lỗi 400 không thử lại. Claude giả, không tốn API.
from types import SimpleNamespace

import ai_usage
import claude_client as cc

oks, errors = [], []
ai_usage.record_ai_call = lambda provider, model, i, o, **k: oks.append((k.get("status", "ok"), k.get("attempt", 1)))
ai_usage.record_ai_error = lambda provider, model, kind, attempt: errors.append((kind, attempt))
cc.time.sleep = lambda _s: None


class StatusError(Exception):
    def __init__(self, status):
        super().__init__(f"lỗi {status}")
        self.status_code = status


class APIConnectionError(Exception):
    pass


def reply(stop="end_turn", text='{"ok": true}'):
    return SimpleNamespace(content=[SimpleNamespace(type="text", text=text)], stop_reason=stop,
                           usage=SimpleNamespace(input_tokens=10, output_tokens=5))


class Script:
    def __init__(self, steps):
        self.steps = list(steps)

    def create(self, **kw):
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        return step


def use(steps):
    cc._client = SimpleNamespace(messages=Script(steps))
    cc._get_client = lambda: cc._client


# 1. 429 rồi 529 rồi mất kết nối, lần 4 thành công
use([StatusError(429), StatusError(529), APIConnectionError("rớt mạng"), reply()])
assert cc.generate_claude_text("x") == '{"ok": true}'
assert errors == [("429_vuot_han_muc", 1), ("529_claude_qua_tai", 2), ("mat_ket_noi", 3)], errors
assert oks == [("ok", 4)], oks

# 2. Lỗi 400: không thử lại
errors.clear(); oks.clear()
use([StatusError(400)])
try:
    cc.generate_claude_text("x")
    raise AssertionError("phải báo lỗi")
except StatusError:
    pass
assert errors == [("400_loi_yeu_cau", 1)] and oks == []

# 3. Lỗi mãi: thử 1 + 4 lần rồi báo lỗi
errors.clear()
use([StatusError(500)] * 5)
try:
    cc.generate_claude_text("x")
    raise AssertionError("phải báo lỗi")
except StatusError:
    pass
assert [a for _, a in errors] == [1, 2, 3, 4, 5]

# 4. Bị cắt (tốn tiền) → truncated; JSON hỏng → invalid; thành công → ok
oks.clear()
use([reply(stop="max_tokens")])
try:
    cc.generate_structured(system="s", prompt="p", input_schema={"type": "object", "properties": {}})
except cc.ClaudeOutputTruncated:
    pass
use([reply(text="không phải json")])
try:
    cc.generate_structured(system="s", prompt="p", input_schema={"type": "object", "properties": {}})
except Exception:
    pass
use([reply()])
assert cc.generate_structured(system="s", prompt="p", input_schema={"type": "object", "properties": {}}) == {"ok": True}
assert [s for s, _ in oks] == ["truncated", "invalid", "ok"], oks
print("OK: ghi lỗi và thử lại khi gọi AI (CP-17)")
