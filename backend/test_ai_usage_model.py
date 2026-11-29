"""Kiểm tra: mỗi lần gọi Claude được ghi đúng model (chỉ Haiku) và đúng giá vào ai_usage."""
import types

import ai_usage
import claude_client

recorded = []
ai_usage._send = lambda record: recorded.append(record)
ai_usage._current_user.set({"id": "u1", "email": "a@test.vn"})


class FakeMessages:
    def create(self, **kwargs):
        text = types.SimpleNamespace(type="text", text='{"ok": true}')
        usage = types.SimpleNamespace(input_tokens=1000, output_tokens=200,
                                      cache_read_input_tokens=0, cache_creation_input_tokens=0)
        return types.SimpleNamespace(content=[text], usage=usage, stop_reason="end_turn", model=kwargs["model"])


claude_client._get_client = lambda: types.SimpleNamespace(messages=FakeMessages())

claude_client.generate_structured(system="s", prompt="p", input_schema={"type": "object"}, tier="heavy")
claude_client.generate_structured(system="s", prompt="p", input_schema={"type": "object"}, tier="light")
claude_client.generate_claude_text("p", tier="light")

models = [r["model"] for r in recorded]
assert models == [claude_client.CLAUDE_MODEL_HEAVY, claude_client.CLAUDE_MODEL_LIGHT, claude_client.CLAUDE_MODEL_LIGHT], models
# Mọi tier đều là Haiku: 1000 x 0.1 + 200 x 0.5 = 200 / 1e6 = 0.0002
assert set(models) == {"claude-haiku-5-5"}, models
for r in recorded:
    assert abs(r["cost_usd"] - 0.0002) < 1e-9, r["cost_usd"]
print("OK: ai_usage ghi đúng model")
