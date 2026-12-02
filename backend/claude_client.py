import json
import os
import random
import threading
import time

from dotenv import load_dotenv

load_dotenv()

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")

# Chủ dự án chốt (29/11/2026): MỌI tính năng chỉ dùng Haiku, không dùng Sonnet/Opus dưới bất kỳ hình thức nào.
# Cố định trong code, không đọc model từ .env (CLAUDE_MODEL / CLAUDE_MODEL_HEAVY / CLAUDE_MODEL_LIGHT bị bỏ qua).
# tier vẫn giữ để việc nặng (nhận diện chương, soạn bài) suy nghĩ kỹ hơn việc nhẹ (effort low).
CLAUDE_MODEL_LIGHT = "claude-haiku-5-5"
CLAUDE_MODEL_HEAVY = CLAUDE_MODEL_LIGHT
CLAUDE_MODEL = CLAUDE_MODEL_LIGHT


def model_for(tier: str) -> str:
    return CLAUDE_MODEL_LIGHT if tier == "light" else CLAUDE_MODEL_HEAVY


def _effort(tier: str) -> dict:
    # Việc nhẹ suy nghĩ ít: rẻ hơn và không ăn hết max_tokens vào phần suy nghĩ
    return {"effort": "low"} if tier == "light" else {}

_client = None
_client_lock = threading.Lock()


class ClaudeOutputTruncated(RuntimeError):
    """Claude dừng vì chạm giới hạn max_tokens, kết quả bị cắt ngang."""


def is_claude_configured() -> bool:
    return bool(ANTHROPIC_API_KEY)


_health = {"ok": None, "message": "", "at": 0.0}


def claude_health() -> tuple[bool, str]:
    """
    Khoá Claude còn dùng được không (gọi models.retrieve: không tốn token).
    Kết quả tốt giữ 10 phút, kết quả lỗi giữ 1 phút để sửa khoá xong là nhận ngay.
    """
    import time

    if not ANTHROPIC_API_KEY:
        return False, "Thiếu ANTHROPIC_API_KEY trong backend/.env"
    age = time.time() - _health["at"]
    if _health["ok"] is not None and age < (600 if _health["ok"] else 60):
        return _health["ok"], _health["message"]
    try:
        _get_client().models.retrieve(CLAUDE_MODEL_HEAVY, timeout=10)
        ok, message = True, ""
    except Exception as error:
        status = getattr(error, "status_code", None)
        reason = {401: "khoá Claude không hợp lệ", 403: "khoá Claude không có quyền", 404: f"không có model {CLAUDE_MODEL_HEAVY}"}.get(status)
        ok, message = False, reason or f"không kết nối được Claude ({str(error)[:120]})"
    _health.update(ok=ok, message=message, at=time.time())
    return ok, message


def _get_client():
    global _client

    if _client is not None:
        return _client

    with _client_lock:
        if _client is None:
            if not ANTHROPIC_API_KEY:
                raise RuntimeError(
                    "Thiếu ANTHROPIC_API_KEY trong file .env"
                )

            try:
                import anthropic
            except ImportError as error:
                raise RuntimeError(
                    "Chưa cài thư viện anthropic. "
                    "Hãy chạy: pip install anthropic"
                ) from error

            _client = anthropic.Anthropic(
                api_key=ANTHROPIC_API_KEY,
                # Tự thử lại ở _create (không để SDK thử lại ngầm) để ghi được mỗi lần lỗi vào ai_usage (CP-17)
                max_retries=0,
                timeout=600.0,
            )

    return _client


# Các từ khoá JSON Schema mà Structured Outputs của Claude không hỗ trợ.
_UNSUPPORTED_SCHEMA_KEYS = {
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "multipleOf",
    "minLength",
    "maxLength",
    "maxItems",
    "pattern",
}


def _prepare_schema(schema):
    """
    Chuẩn hoá JSON Schema cho Structured Outputs:
    - Mọi object phải có additionalProperties: false.
    - Bỏ các từ khoá không được hỗ trợ (minimum, maximum...).
    """

    if isinstance(schema, list):
        return [_prepare_schema(item) for item in schema]

    if not isinstance(schema, dict):
        return schema

    prepared = {}

    for key, value in schema.items():
        if key in _UNSUPPORTED_SCHEMA_KEYS:
            continue

        if key == "properties" and isinstance(value, dict):
            prepared[key] = {
                name: _prepare_schema(child)
                for name, child in value.items()
            }
        else:
            prepared[key] = _prepare_schema(value)

    if prepared.get("type") == "object":
        prepared["additionalProperties"] = False

    return prepared


def _parse_json_text(text: str) -> dict:
    cleaned = text.strip()

    # Phòng trường hợp model bọc JSON trong ```json ... ```
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:]

    result = json.loads(cleaned)

    if not isinstance(result, dict):
        raise ValueError("Claude trả về dữ liệu không phải object JSON.")

    return result


MAX_RETRIES = 4  # như SDK trước đây: tối đa 4 lần thử lại khi lỗi mạng, 429 hoặc 5xx


def _error_type(error: Exception) -> tuple[str, bool]:
    """(loại lỗi để ghi, có nên thử lại không)."""
    status = getattr(error, "status_code", None)
    name = type(error).__name__
    if status == 429:
        return "429_vuot_han_muc", True
    if status == 529:
        return "529_claude_qua_tai", True
    if isinstance(status, int) and status >= 500:
        return f"{status}_loi_may_chu", True
    if isinstance(status, int):
        return f"{status}_loi_yeu_cau", False  # 400, 401, 403... thử lại cũng không được
    if "Timeout" in name:
        return "het_gio", True
    if "Connection" in name:
        return "mat_ket_noi", True
    return f"khac_{name}"[:60], False


def _wait_seconds(error: Exception, attempt: int) -> float:
    try:
        retry_after = float(error.response.headers.get("retry-after"))  # type: ignore[attr-defined]
        if 0 < retry_after <= 60:
            return retry_after
    except Exception:
        pass
    return min(8.0, 0.5 * (2 ** (attempt - 1))) + random.uniform(0, 0.25)


def _create(model: str, **kwargs):
    """Gọi messages.create, tự thử lại khi lỗi tạm thời; MỖI lần lỗi được ghi vào ai_usage (status = error)."""
    from ai_usage import record_ai_error

    client = _get_client()
    attempt = 1
    while True:
        try:
            return client.messages.create(model=model, **kwargs), attempt
        except Exception as error:
            kind, retryable = _error_type(error)
            record_ai_error("anthropic", model, kind, attempt)
            if not retryable or attempt > MAX_RETRIES:
                raise
            time.sleep(_wait_seconds(error, attempt))
            attempt += 1


def _record_usage(response, model: str, status: str = "ok", attempt: int = 1) -> None:
    """Ghi token đã dùng vào bảng thống kê của web (kể cả khi kết quả bị cắt: vẫn bị tính tiền).
    Ghi đúng model thật đã gọi (trước đây luôn ghi Sonnet nên lượt Haiku bị tính giá Sonnet)."""
    usage = getattr(response, "usage", None)
    if usage is None:
        return
    from ai_usage import record_ai_call

    record_ai_call(
        "anthropic",
        model,
        getattr(usage, "input_tokens", 0) or 0,
        getattr(usage, "output_tokens", 0) or 0,
        cache_read_tokens=getattr(usage, "cache_read_input_tokens", 0) or 0,
        cache_write_tokens=getattr(usage, "cache_creation_input_tokens", 0) or 0,
        status=status,
        attempt=attempt,
    )


def generate_structured(
    *,
    system: str,
    prompt: str,
    input_schema: dict,
    max_tokens: int = 8000,
    tool_name: str = "",
    tool_description: str = "",
    tier: str = "heavy",
    cache_system: bool = False,
) -> dict:
    """
    Gọi Claude với Structured Outputs (output_config.format = json_schema)
    để Claude luôn trả về JSON đúng schema. Kết quả là dict đã parse sẵn.

    tool_name / tool_description được giữ lại để tương thích với code cũ,
    không còn bắt buộc.
    """

    response, attempt = _create(
        model_for(tier),
        max_tokens=max_tokens,
        # cache_system: hướng dẫn cố định dùng lại nhiều lần (soạn từng bài) → lưu đệm, lần sau đọc giá rẻ
        system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}] if cache_system else system,
        messages=[{"role": "user", "content": prompt}],
        output_config={
            "format": {
                "type": "json_schema",
                "schema": _prepare_schema(input_schema),
            },
            **_effort(tier),
        },
    )

    return _finish(response, model_for(tier), attempt, parse_json=True)


def generate_claude_text(prompt: str, *, tier: str = "light", system: str = "", max_tokens: int = 16000) -> str:
    """Gọi Claude trả về văn bản thô (dùng cho các prompt tự yêu cầu JSON)."""
    response, attempt = _create(
        model_for(tier),
        max_tokens=max_tokens,
        system=system or "Bạn là trợ lý AI của Starly, chuyên hỗ trợ sinh viên học tập.",
        messages=[{"role": "user", "content": prompt}],
        output_config=_effort(tier),
    )
    return _finish(response, model_for(tier), attempt, parse_json=False)


def _finish(response, model: str, attempt: int, *, parse_json: bool):
    """Kiểm tra kết quả rồi mới ghi chi phí, để lần bị cắt / hỏng (vẫn tốn tiền) được đánh dấu là lỗi."""
    if response.stop_reason == "max_tokens":
        _record_usage(response, model, status="truncated", attempt=attempt)  # bên gọi sẽ gọi lại với giới hạn lớn hơn
        raise ClaudeOutputTruncated("Claude trả về kết quả quá dài và bị cắt ngang.")
    if response.stop_reason == "refusal":
        _record_usage(response, model, status="refusal", attempt=attempt)
        raise ValueError("Claude từ chối xử lý yêu cầu này.")
    text = "".join(
        getattr(block, "text", "")
        for block in response.content
        if getattr(block, "type", None) == "text"
    )
    if not text.strip():
        _record_usage(response, model, status="invalid", attempt=attempt)
        raise ValueError("Claude không trả về dữ liệu.")
    if not parse_json:
        _record_usage(response, model, attempt=attempt)
        return text
    try:
        result = _parse_json_text(text)
    except Exception:
        _record_usage(response, model, status="invalid", attempt=attempt)
        raise
    _record_usage(response, model, attempt=attempt)
    return result
