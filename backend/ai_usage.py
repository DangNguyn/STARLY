"""
Ghi lại mỗi lần gọi AI (và mỗi tài liệu được đọc) vào bảng ai_usage trên Supabase:
ai gọi, chức năng nào, model nào, bao nhiêu token, ước tính bao nhiêu tiền, bao nhiêu trang.

Xem tổng hợp theo người dùng trong Supabase: view admin_usage_by_user, admin_usage_by_feature,
admin_usage_by_document (tạo bằng SQL trong supabase_grants.sql).

Giá ở đây là ƯỚC TÍNH theo bảng giá công bố (USD / 1 triệu token).
Số tiền chính xác để thanh toán xem ở trang Cost của Claude Console / Groq Console.
"""

import os
import re
import threading

from auth import _current_user, current_path, current_user_email, request_state

# Giá USD / 1 triệu token: (đầu vào, đầu ra). Có thể ghi đè bằng biến môi trường
# PRICE_<TÊN MODEL VIẾT HOA, thay - . / bằng _>=dau_vao,dau_ra  (ví dụ PRICE_CLAUDE_SONNET_5_5=2,10)
DEFAULT_PRICES = {
    "claude-opus-5-5": (4.0, 20.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    # Haiku 5.5: prompt tới 100.000 token; dài hơn thì x5 (xem _price_for)
    "claude-haiku-5-5": (0.10, 0.50),
    "openai/gpt-oss-20b": (0.075, 0.30),
    "openai/gpt-oss-120b": (0.15, 0.60),
}

_FEATURE_RULES = (
    ("preview-outline", "xem_truoc_muc_luc"),
    ("/process", "phan_tich_tai_lieu"),
    ("/analyze", "phan_tich_tai_lieu"),
    ("generate-schedule", "lap_lich_hoc"),
    ("flashcard-decks", "flashcard_tu_tai_lieu"),
    ("flashcards", "flashcard"),
    ("mindmap", "so_do_tu_duy"),
    ("/assessment", "danh_gia_bai_lam"),
    ("/submit", "danh_gia_bai_lam"),
    ("retake", "quiz_lam_lai"),
    ("practice-questions", "cau_hoi_luyen_tap"),
    ("quizzes", "quiz"),
    ("review-plans", "on_tap"),
    ("notifications", "thong_bao"),
)


def _feature_from_path(path: str) -> str:
    lowered = path.lower()
    for needle, feature in _FEATURE_RULES:
        if needle in lowered:
            return feature
    return "khac"


def _price_for(model: str, input_tokens: int) -> tuple[float, float]:
    env_key = "PRICE_" + "".join(ch if ch.isalnum() else "_" for ch in model).upper()
    override = os.getenv(env_key)
    if override:
        try:
            first, second = override.split(",")
            return float(first), float(second)
        except ValueError:
            pass
    price_in, price_out = DEFAULT_PRICES.get(model, (0.0, 0.0))
    if model.startswith("claude-haiku-5") and input_tokens > 100_000:
        price_in, price_out = price_in * 5, price_out * 5
    return price_in, price_out


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int,
                      cache_read_tokens: int = 0, cache_write_tokens: int = 0) -> float:
    price_in, price_out = _price_for(model, input_tokens + cache_read_tokens + cache_write_tokens)
    cost = (
        input_tokens * price_in
        + cache_write_tokens * price_in * 1.25
        + cache_read_tokens * price_in * 0.05
        + output_tokens * price_out
    ) / 1_000_000
    return round(cost, 6)


def set_usage_exam_plan(exam_plan_id) -> None:
    """Gắn chi phí AI của lần gọi API này vào một môn (exam plan) khi đường dẫn không chứa id môn."""
    if exam_plan_id:
        request_state()["exam_plan"] = str(exam_plan_id)


def set_usage_document(material_id: str | None, file_name: str | None) -> None:
    """Đánh dấu tài liệu đang xử lý trong lần gọi API này (để gắn chi phí AI vào đúng tài liệu)."""
    request_state()["document"] = (str(material_id) if material_id else None, file_name)


_warned_missing_table = False


def _insert(record: dict) -> None:
    global _warned_missing_table
    try:
        from supabase_client import supabase

        _resolve_exam_plan(record)
        # Chưa chạy SQL thêm cột (exam_plan_id, status/error_type/attempt): bỏ cột thiếu rồi ghi phần còn lại
        optional = ["exam_plan_id", "status", "error_type", "attempt"]
        while True:
            try:
                supabase.table("ai_usage").insert(record).execute()
                break
            except Exception as error:
                missing = [column for column in optional if column in record and column in str(error)]
                if not missing:
                    raise
                for column in missing:
                    record.pop(column, None)
    except Exception as error:
        message = str(error)
        if "ai_usage" in message and not _warned_missing_table:
            _warned_missing_table = True
            print("Chưa có bảng ai_usage trên Supabase: hãy chạy SQL mới trong supabase_grants.sql.")
        elif "ai_usage" not in message:
            print("Không ghi được chi phí AI:", message[:200])


def _base_record() -> dict:
    user = _current_user.get() or {}
    path = current_path()
    material_id, file_name = request_state().get("document") or (None, None)
    return {
        "user_id": user.get("id"),
        "user_email": current_user_email() or None,
        "feature": _feature_from_path(path),
        "request_path": path[:200] or None,
        "material_id": material_id,
        "file_name": (file_name or "")[:300] or None,
        "exam_plan_id": request_state().get("exam_plan"),
    }


_UUID = r"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"
_PATH_PLAN = re.compile(r"/api/exam-plans/" + _UUID)
_PATH_LOOKUPS = (
    (re.compile(r"/api/study-sessions/" + _UUID), "study_sessions"),  # buổi học → chủ đề (topics) → môn
    (re.compile(r"/api/quizzes/" + _UUID), "quizzes"),
    (re.compile(r"/api/study-materials/" + _UUID), "study_materials"),
)
_PATH_REVIEW = re.compile(r"/api/review-plans/" + _UUID)
_plan_cache: dict[tuple[str, str], str | None] = {}


def _plan_of(table: str, row_id: str) -> str | None:
    """exam_plan_id của một dòng (buổi học, quiz, tài liệu); nhớ tạm để không hỏi lại."""
    key = (table, row_id)
    if key in _plan_cache:
        return _plan_cache[key]
    plan = None
    try:
        from supabase_client import supabase

        if table == "study_sessions":
            # Bảng buổi học không có exam_plan_id: đi qua chủ đề của buổi
            rows = supabase.table("study_sessions").select("topic_id").eq("id", row_id).limit(1).execute().data or []
            topic_id = rows[0].get("topic_id") if rows else None
            plan = _plan_of("topics", str(topic_id)) if topic_id else None
        else:
            rows = supabase.table(table).select("exam_plan_id").eq("id", row_id).limit(1).execute().data or []
            plan = rows[0].get("exam_plan_id") if rows else None
    except Exception:
        plan = None
    if len(_plan_cache) > 5000:
        _plan_cache.clear()
    _plan_cache[key] = plan
    return plan


def _review_plan_exam(review_id: str) -> str | None:
    try:
        from supabase_client import supabase

        rows = (
            supabase.table("review_plans").select("retake_quiz_id, final_quiz_id").eq("id", review_id).limit(1).execute().data
            or []
        )
    except Exception:
        return None
    for quiz_id in ((rows[0].get("retake_quiz_id"), rows[0].get("final_quiz_id")) if rows else ()):
        if quiz_id:
            plan = _plan_of("quizzes", str(quiz_id))
            if plan:
                return plan
    return None


def _resolve_exam_plan(record: dict) -> None:
    """Tìm môn cho dòng chi phí: từ id trong đường dẫn hoặc tài liệu. Chạy ở luồng ghi, không làm chậm API."""
    if record.get("exam_plan_id"):
        return
    path = record.get("request_path") or ""
    found = _PATH_PLAN.search(path)
    plan = found.group(1) if found else None
    for pattern, table in _PATH_LOOKUPS:
        if plan:
            break
        match = pattern.search(path)
        if match:
            plan = _plan_of(table, match.group(1))
    if not plan:
        match = _PATH_REVIEW.search(path)
        if match:
            plan = _review_plan_exam(match.group(1))
    if not plan and record.get("material_id"):
        plan = _plan_of("study_materials", str(record["material_id"]))
    if plan:
        record["exam_plan_id"] = str(plan)


def _send(record: dict) -> None:
    if not record.get("user_id"):
        return  # gọi ngoài một lần đăng nhập (script, kiểm thử): bỏ qua
    # Ghi ở luồng riêng để không làm chậm phản hồi cho người dùng
    threading.Thread(target=_insert, args=(record,), daemon=True).start()


def record_ai_call(provider: str, model: str, input_tokens: int, output_tokens: int,
                   cache_read_tokens: int = 0, cache_write_tokens: int = 0,
                   status: str = "ok", attempt: int = 1) -> None:
    """status: ok (dùng được) · truncated (bị cắt, gọi lại) · invalid (trả về hỏng) · refusal (từ chối).
    Chỉ "ok" là lần gọi cần thiết; còn lại là gọi lại do lỗi (CP-17), vẫn bị tính tiền."""
    try:
        record = _base_record()
        record.update({
            "provider": provider,
            "model": model,
            "status": status,
            "attempt": int(attempt or 1),
            "input_tokens": int(input_tokens or 0) + int(cache_read_tokens or 0) + int(cache_write_tokens or 0),
            "output_tokens": int(output_tokens or 0),
            "cost_usd": estimate_cost_usd(
                model, int(input_tokens or 0), int(output_tokens or 0),
                int(cache_read_tokens or 0), int(cache_write_tokens or 0),
            ),
        })
        _send(record)
    except Exception as error:
        print("Không ghi được chi phí AI:", str(error)[:200])


def record_ai_error(provider: str, model: str, error_type: str, attempt: int) -> None:
    """Một lần gọi AI bị lỗi (429, 5xx, mất kết nối, hết giờ...). Không có token nên tiền = 0.
    Dùng để đo CP-17 (tỷ lệ gọi lại do lỗi) trong view admin_ai_retry_rate."""
    try:
        record = _base_record()
        record.update({
            "provider": provider,
            "model": model,
            "status": "error",
            "error_type": (error_type or "")[:80] or None,
            "attempt": int(attempt or 1),
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0,
        })
        _send(record)
    except Exception as error:
        print("Không ghi được lỗi AI:", str(error)[:200])


def link_preview_usage(material_id: str | None, file_name: str | None) -> None:
    """
    Lúc người dùng mới chọn file (xem trước mục lục), tài liệu chưa có id nên token được ghi theo
    tên file. Khi tài liệu đã được lưu, gắn các dòng đó vào đúng tài liệu để cộng chung chi phí.
    """
    user = _current_user.get() or {}
    if not material_id or not file_name or not user.get("id"):
        return

    def run() -> None:
        try:
            from supabase_client import supabase

            (
                supabase.table("ai_usage")
                .update({"material_id": material_id})
                .eq("user_id", user["id"])
                .eq("file_name", file_name[:300])
                .is_("material_id", "null")
                .execute()
            )
        except Exception as error:
            print("Không gắn được chi phí xem trước vào tài liệu:", str(error)[:200])

    threading.Thread(target=run, daemon=True).start()


def record_document(file_name: str, pages: int, material_id: str | None = None) -> None:
    """Ghi lại một tài liệu được đọc: tên file + số trang (để thống kê ai tải bao nhiêu trang)."""
    try:
        record = _base_record()
        record.update({
            "provider": "document",
            "model": None,
            "file_name": (file_name or record.get("file_name") or "")[:300] or None,
            "material_id": material_id or record.get("material_id"),
            "pages": int(pages or 0),
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0,
        })
        _send(record)
    except Exception as error:
        print("Không ghi được thông tin tài liệu:", str(error)[:200])
