"""
AI chấm lại câu điền khuyết mà quy tắc chấm sai: chấp nhận từ đồng nghĩa, cách nói khác cùng ý.
Một lần gọi Haiku (lỗi thì Groq) cho cả lượt nộp; lỗi hoặc quá hạn thì giữ kết quả của quy tắc.
"""

import contextvars
import json
import re
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout

from claude_client import generate_structured, is_claude_configured
from groq_client import generate_text

TIMEOUT_SECONDS = 15

SYSTEM = (
    "Bạn là giáo viên chấm câu điền vào chỗ trống. Với mỗi câu, quyết định câu trả lời của người học "
    "có ĐÚNG Ý với đáp án hay không, dựa trên câu hỏi và đoạn tài liệu gốc. "
    "CHẤP NHẬN: từ đồng nghĩa, cách diễn đạt khác cùng nghĩa, thêm/bớt vài chữ không đổi nghĩa, "
    "cách nói ngắn gọn vẫn giữ đủ nghĩa chính trong câu, "
    "dịch đúng sang tiếng Việt hoặc tiếng Anh, sai chính tả nhẹ. "
    "KHÔNG CHẤP NHẬN: khác khái niệm, quá chung chung hoặc chỉ đúng chủ đề, thiếu phần mang nghĩa chính, "
    "trả lời ngược nghĩa, bỏ trống hoặc nói không biết. Khi phân vân thì không chấp nhận."
)

SCHEMA = {
    "type": "object",
    "properties": {
        "results": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"index": {"type": "integer"}, "accepted": {"type": "boolean"}},
                "required": ["index", "accepted"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["results"],
    "additionalProperties": False,
}

# "không biết", "hong biết", "chịu", "idk"…: khỏi hỏi AI
_GIVE_UP = re.compile(r"(^|\s)(k|ko|khong|hong|hok|chua)\s*biet|^chiu$|^idk$|dont know|no idea")


def _plain(text: str) -> str:
    import unicodedata

    text = unicodedata.normalize("NFD", str(text or "").casefold())
    text = "".join(char for char in text if unicodedata.category(char) != "Mn").replace("đ", "d")
    return re.sub(r"[^a-z0-9 ]+", "", re.sub(r"\s+", " ", text)).strip()


def worth_asking(answer) -> bool:
    plain = _plain(answer)
    return len(plain) >= 2 and not _GIVE_UP.search(plain)


def accepted_by_ai(items: list[dict]) -> set[str]:
    """
    items: [{id, question, answers, student, source}]. Trả về tập id được AI chấp nhận.
    Không bao giờ ném lỗi: lỗi thì trả tập rỗng (giữ kết quả quy tắc).
    """
    if not items:
        return set()
    lines = []
    for index, item in enumerate(items):
        lines.append(
            f"[{index}] Câu hỏi: {item['question']}\n"
            f"Đáp án chấp nhận: {' | '.join(str(answer) for answer in item['answers'])}\n"
            f"Người học trả lời: {item['student']}\n"
            f"Tài liệu gốc: {(item.get('source') or '(không có)')[:600]}"
        )
    prompt = "Chấm từng câu dưới đây, trả về results với đúng index của mỗi câu.\n\n" + "\n\n".join(lines)

    def call():
        if is_claude_configured():
            try:
                return generate_structured(system=SYSTEM, prompt=prompt, input_schema=SCHEMA, max_tokens=1500, tier="light")
            except Exception as error:
                print("Claude lỗi khi chấm điền khuyết, chuyển sang Groq:", str(error)[:200])
        text = generate_text(
            f"{SYSTEM}\n\nCHỈ TRẢ VỀ MỘT OBJECT JSON (không markdown) dạng "
            f'{{"results": [{{"index": 0, "accepted": true}}]}}.\n\n{prompt}'
        )
        return json.loads(text[text.index("{"):text.rindex("}") + 1])

    pool = ThreadPoolExecutor(max_workers=1)
    try:
        # Giữ người dùng hiện tại (ghi chi phí AI đúng tài khoản)
        data = pool.submit(contextvars.copy_context().run, call).result(timeout=TIMEOUT_SECONDS)
    except FutureTimeout:
        print("AI chấm điền khuyết quá hạn, giữ kết quả quy tắc")
        return set()
    except Exception as error:
        print("AI chấm điền khuyết lỗi, giữ kết quả quy tắc:", str(error)[:200])
        return set()
    finally:
        pool.shutdown(wait=False)
    return {
        items[result["index"]]["id"]
        for result in data.get("results", [])
        if result.get("accepted") is True and isinstance(result.get("index"), int) and 0 <= result["index"] < len(items)
    }
