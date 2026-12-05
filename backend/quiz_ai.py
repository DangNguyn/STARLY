"""
Bài kiểm tra gốc của buổi học (10 câu): đề bài cho AI, đọc kết quả, và dùng lại theo nội dung (05/12/2026).

Đề gửi AI có mã đoạn tài liệu (riêng của từng người). Khi lưu để dùng chung, câu hỏi nhớ "đoạn thứ mấy" của
buổi (xếp theo thứ tự trong tài liệu), lúc dùng lại thì đổi về mã đoạn của người đang học.
main.py (_generate_quiz) và hoc_truoc.py cùng dùng file này.
"""

from __future__ import annotations

import json

import ai_cache
from content_language import language_rule

SMALL_SESSION_CHARS = 1500  # buổi rất ít nội dung: 5 câu


def question_count(chunks: list[dict], wanted: int) -> int:
    if sum(len(str(chunk.get("content") or "")) for chunk in chunks) < SMALL_SESSION_CHARS:
        return min(5, wanted)
    return wanted


def _ordered(chunks: list[dict]) -> list[dict]:
    return sorted(chunks, key=lambda chunk: (int(chunk.get("chunk_index") or 0), str(chunk.get("content") or "")))


def _cache_payload(chunks: list[dict], count: int, language: str) -> dict:
    return {"v": 1, "n": count, "lang": language, "chunks": [str(chunk.get("content") or "") for chunk in _ordered(chunks)]}


def cached_questions(chunks: list[dict], count: int, language: str) -> list[dict] | None:
    """Câu hỏi đã có cho đúng nội dung này (đã đổi về mã đoạn của người đang học), None nếu chưa có."""
    stored = ai_cache.get("quiz", _cache_payload(chunks, count, language))
    if not isinstance(stored, list) or not stored:
        return None
    ordered = _ordered(chunks)
    questions = []
    for item in stored:
        position = item.get("source_chunk_position")
        if not isinstance(position, int) or not 0 <= position < len(ordered):
            return None
        question = {k: v for k, v in item.items() if k != "source_chunk_position"}
        question["source_chunk_id"] = str(ordered[position]["id"])
        questions.append(question)
    return questions


def store_questions(chunks: list[dict], count: int, language: str, questions: list[dict]) -> None:
    ordered = _ordered(chunks)
    position_of = {str(chunk["id"]): index for index, chunk in enumerate(ordered)}
    stored = []
    for question in questions:
        position = position_of.get(str(question.get("source_chunk_id")))
        if position is None:
            return  # câu nào trỏ sai đoạn thì thôi không lưu, lần sau AI tạo lại
        stored.append({**{k: v for k, v in question.items() if k != "source_chunk_id"}, "source_chunk_position": position})
    ai_cache.put("quiz", _cache_payload(chunks, count, language), stored)


def build_prompt(topics: list[dict], chunks: list[dict], count: int, language: str) -> str:
    topics_text = json.dumps(topics, ensure_ascii=False)
    chunks_text = json.dumps(chunks, ensure_ascii=False)
    return f"""
Bạn là trợ lý AI của Starly, chuyên tạo câu hỏi
trắc nghiệm phục vụ sinh viên ôn thi.

Dựa trên các chủ đề và nội dung giáo trình sau:

DANH SÁCH CHỦ ĐỀ:
{topics_text}

NỘI DUNG GIÁO TRÌNH:
{chunks_text}

Hãy tạo chính xác {count} câu hỏi
trắc nghiệm.

{language_rule(language)}

Yêu cầu:
- Mỗi câu có 4 phương án A, B, C, D.
- Chỉ có một đáp án đúng.
- Câu hỏi phải dựa trên nội dung giáo trình.
- Độ khó từ 1 đến 5.
- Giải thích ngắn gọn đáp án đúng.
- Nội dung gồm nhiều phần/mục thì chia ĐỀU câu hỏi cho các phần (phần nào cũng có câu hỏi),
  mỗi câu hỏi một ý khác nhau, không hỏi lại cùng một ý bằng cách diễn đạt khác.
- source_chunk_id phải là ID của đoạn tài liệu
  thực sự được sử dụng để tạo câu hỏi.

Trả về JSON hợp lệ theo cấu trúc:

{{
    "questions": [
        {{
            "question_text": "Nội dung câu hỏi",
            "options": [
                {{"key": "A", "text": "Phương án A"}},
                {{"key": "B", "text": "Phương án B"}},
                {{"key": "C", "text": "Phương án C"}},
                {{"key": "D", "text": "Phương án D"}}
            ],
            "correct_answer": "A",
            "explanation": "1-2 câu ngắn: vì sao đáp án đúng (không chép lại đoạn tài liệu)",
            "difficulty_level": 2,
            "source_chunk_id": "ID đoạn tài liệu"
        }}
    ]
}}

Chỉ trả về JSON, không thêm Markdown hoặc nội dung khác.
"""


def parse(text: str) -> list | None:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    try:
        result = json.loads(cleaned)
    except json.JSONDecodeError:
        return None
    questions = result.get("questions") if isinstance(result, dict) else None
    return questions if isinstance(questions, list) else None


def valid(question, chunk_ids: set[str]) -> bool:
    try:
        keys = {option.get("key") for option in question["options"]}
        return (
            isinstance(question["question_text"], str) and question["question_text"].strip() != ""
            and isinstance(question["explanation"], str) and question["explanation"].strip() != ""
            and len(question["options"]) == 4 and keys == {"A", "B", "C", "D"}
            and all(isinstance(o.get("text"), str) and o["text"].strip() for o in question["options"])
            and question["correct_answer"] in keys
            and question["difficulty_level"] in (1, 2, 3, 4, 5) and not isinstance(question["difficulty_level"], bool)
            and str(question["source_chunk_id"]) in chunk_ids
        )
    except (KeyError, TypeError, AttributeError):
        return False
