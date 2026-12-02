"""
Mindmap tổng hợp CẢ MÔN (tính năng gói Pro), chỉ mở khi đã học xong mọi buổi của môn (02/12/2026:
bỏ mindmap riêng từng chương; bên trong vẫn tạo và lưu theo chương rồi ghép lại thành một cây cả môn).

- Nội dung mindmap lấy từ phần tóm tắt các bài trong chương (content_sections),
  không phụ thuộc vào kết quả làm bài.
- Claude chỉ tạo MỘT lần cho mỗi chương rồi lưu lại (bảng chapter_mindmaps trên
  Supabase; nếu chưa tạo bảng thì lưu tạm trong thư mục .mindmap_cache).
- Người dùng gói miễn phí KHÔNG nhận được nội dung mindmap: API chỉ trả về khung
  (tên các bài) để giao diện làm mờ, nên không tốn credit Claude.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from claude_client import generate_structured, is_claude_configured
from supabase_client import supabase
from content_language import language_rule, plan_language
from auth import current_user_id
from payments import has_paid_pro, router as payments_router

router = APIRouter()
# Thanh toán Pro đi chung router gói tài khoản
router.include_router(payments_router)

BASE_DIR = Path(__file__).resolve().parent
ACCOUNT_FILE = BASE_DIR / "account_settings.json"
CACHE_DIR = BASE_DIR / ".mindmap_cache"
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


# ==============================
# GÓI TÀI KHOẢN (free / pro)
# ==============================

def _read_account() -> dict:
    try:
        return json.loads(ACCOUNT_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def get_user_plan() -> str:
    # Mỗi tài khoản một gói riêng: {"users": {"<user_id>": "pro"}}
    user_id = current_user_id()
    plan = (_read_account().get("users") or {}).get(user_id) or os.getenv("DEFAULT_PLAN", "free")
    if str(plan).lower() == "pro" or has_paid_pro(user_id):
        return "pro"
    from billing import full_access  # đã mua gói môn (không phải dùng thử) thì mở mindmap

    if full_access(user_id):
        return "pro"
    return "free"


def _can_switch_plan() -> bool:
    # Chỉ dùng khi phát triển/thử nghiệm. Khi có thanh toán thật thì tắt đi.
    return os.getenv("ALLOW_PLAN_SWITCH", "false").lower() in ("1", "true", "yes")


class PlanUpdate(BaseModel):
    plan: str = Field(pattern="^(free|pro)$")


@router.get("/api/account/plan")
def read_plan():
    return {"plan": get_user_plan(), "can_switch": _can_switch_plan()}


@router.put("/api/account/plan")
def update_plan(payload: PlanUpdate):
    if not _can_switch_plan():
        raise HTTPException(
            status_code=403,
            detail="Chưa mở thanh toán. Bật ALLOW_PLAN_SWITCH=true trong .env để thử gói Pro khi phát triển.",
        )
    data = _read_account()
    data.setdefault("users", {})[current_user_id()] = payload.plan
    ACCOUNT_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"plan": payload.plan, "can_switch": True}


# ==============================
# DỮ LIỆU CHƯƠNG
# ==============================

def _chapter_of(topic: dict) -> str:
    return str(topic.get("hierarchy") or "").split(">")[0].strip()


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip().casefold()


def _load_chapter(exam_plan_id: str, chapter: str):
    topics = (
        supabase.table("topics")
        .select("id, name, hierarchy, description, content_sections, source_chunk_ids")
        .eq("exam_plan_id", exam_plan_id)
        .eq("user_id", current_user_id())
        .execute()
    ).data or []

    chapter_topics = [topic for topic in topics if _norm(_chapter_of(topic)) == _norm(chapter)]
    if not chapter_topics:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài nào thuộc chương này.")

    # Thứ tự bài theo lịch học (buổi học sớm nhất của mỗi bài)
    sessions = (
        supabase.table("study_sessions")
        .select("topic_id, scheduled_start")
        .eq("user_id", current_user_id())
        .in_("topic_id", [str(topic["id"]) for topic in chapter_topics])
        .execute()
    ).data or []
    first_start: dict[str, str] = {}
    for session in sessions:
        key = str(session.get("topic_id"))
        start = str(session.get("scheduled_start") or "")
        if start and (key not in first_start or start < first_start[key]):
            first_start[key] = start
    chapter_topics.sort(key=lambda topic: first_start.get(str(topic["id"]), "9999"))

    # Trang tài liệu thật của từng bài
    chunk_ids = list({str(cid) for topic in chapter_topics for cid in (topic.get("source_chunk_ids") or [])})
    page_by_chunk: dict[str, int] = {}
    for start in range(0, len(chunk_ids), 100):
        rows = (
            supabase.table("material_chunks")
            .select("id, page_number")
            .in_("id", chunk_ids[start:start + 100])
            .execute()
        ).data or []
        for row in rows:
            if row.get("page_number"):
                page_by_chunk[str(row["id"])] = int(row["page_number"])

    for topic in chapter_topics:
        pages = sorted({page_by_chunk[str(cid)] for cid in (topic.get("source_chunk_ids") or []) if str(cid) in page_by_chunk})
        topic["_pages"] = [pages[0], pages[-1]] if pages else []

    return chapter_topics


def _content_digest(topics: list[dict]) -> str:
    # Chỉ dựa vào danh sách bài: nội dung tóm tắt có cập nhật thêm cũng không tạo lại (tiết kiệm credit)
    raw = json.dumps(
        [[topic["id"], topic.get("name")] for topic in topics],
        ensure_ascii=False,
        sort_keys=True,
        default=str,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _lesson_text(index: int, topic: dict) -> str:
    lines = [f"[Bài {index}] {topic.get('name')}"]
    if topic.get("description"):
        lines.append(f"Mô tả: {str(topic['description'])[:300]}")
    for section in (topic.get("content_sections") or [])[:8]:
        if not isinstance(section, dict):
            continue
        heading = str(section.get("heading") or "").strip()
        points = [str(item) for item in (section.get("key_points") or [])][:4]
        formulas = [
            str(item.get("expression") or "")
            for item in (section.get("formulas") or [])
            if isinstance(item, dict) and item.get("expression")
        ][:3]
        content = " ".join(str(section.get("content") or "").split())[:260]
        lines.append(f"- Mục: {heading}")
        if content:
            lines.append(f"  Nội dung: {content}")
        if points:
            lines.append(f"  Ý chính: {' | '.join(points)}")
        if formulas:
            lines.append(f"  Công thức: {' | '.join(formulas)}")
    return "\n".join(lines)


# ==============================
# TẠO MINDMAP BẰNG CLAUDE
# ==============================

# Bản 2 (28/11/2026): cây nhiều tầng đề mục → mục → ý chính, bỏ số đề mục, đánh dấu ý trọng tâm.
MINDMAP_VERSION = 2
MAX_SECTIONS = 5
NUMBERING = re.compile(r"^\s*(?:\d+(?:\.\d+)+\.?|\d+\.|[IVXLC]+\.|[a-z]\))\s+", re.IGNORECASE)


def _clean_title(text: str, limit: int = 60) -> str:
    """Bỏ số đề mục (1.1, 1.2.1, II., a)) — vị trí trong cây đã cho biết cấp."""
    text = NUMBERING.sub("", " ".join(str(text or "").split())).strip(" -–:")
    if len(text) <= limit:
        return text
    return (text[:limit].rsplit(" ", 1)[0] or text[:limit]).rstrip(" ,;:-–") + "…"


MINDMAP_SCHEMA = {
    "type": "object",
    "properties": {
        "central": {"type": "string"},
        "summary": {"type": "string"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "subsections": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "title": {"type": "string"},
                                "lesson_indices": {"type": "array", "items": {"type": "integer"}},
                                "points": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {"text": {"type": "string"}, "key": {"type": "boolean"}},
                                        "required": ["text", "key"],
                                    },
                                },
                            },
                            "required": ["title", "lesson_indices", "points"],
                        },
                    },
                },
                "required": ["title", "subsections"],
            },
        },
        "links": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "from_section": {"type": "integer"},
                    "from_sub": {"type": "integer"},
                    "from_point": {"type": "integer"},
                    "to_section": {"type": "integer"},
                    "to_sub": {"type": "integer"},
                    "to_point": {"type": "integer"},
                    "label": {"type": "string"},
                },
                "required": ["from_section", "from_sub", "from_point", "to_section", "to_sub", "to_point", "label"],
            },
        },
    },
    "required": ["central", "summary", "sections", "links"],
}

MINDMAP_SYSTEM = f"""Bạn tạo mindmap tổng hợp KIẾN THỨC của một chương giáo trình cho sinh viên Việt Nam ôn thi.
Chỉ dùng nội dung được cung cấp, không thêm kiến thức ngoài, không nhắc tới điểm số hay bài làm.

CẤU TRÚC CÂY (theo đúng cấu trúc đề mục của tài liệu):
- central: tên ngắn của chương (tối đa 40 ký tự, KHÔNG có số chương, số mục).
- summary: 1-2 câu nói chương này giải quyết vấn đề gì.
- sections: 2-{MAX_SECTIONS} đề mục lớn của chương (ví dụ phần 1.1, 1.2 trong tài liệu), giữ đúng thứ tự.
  title tối đa 34 ký tự, KHÔNG ghi số đề mục (không "1.1", "1.2.1", "I.", "a)").
- subsections: 1-4 mục nhỏ trong mỗi đề mục lớn (ví dụ 1.1.1, 1.1.2), title tối đa 34 ký tự, không số.
  lesson_indices: số [Bài N] thuộc mục này; mỗi bài nằm trong đúng một mục.
- points: 2-4 ý chính của mục, mỗi ý tối đa 55 ký tự, cô đọng như ghi chú (định nghĩa, phân loại, công thức,
  quy tắc). key=true cho ý trọng tâm hay ra đề nhất (khoảng 1 ý mỗi mục, không quá 1/3 tổng số ý).
  Công thức viết dạng chữ thường, chỉ số dùng dấu gạch dưới (E_D).
- links: 0-3 liên kết giữa hai ý thuộc HAI MỤC KHÁC NHAU có quan hệ thật sự (nguyên nhân, hệ quả,
  cùng mô hình). Chỉ số đếm từ 0. label tối đa 32 ký tự."""


def _fallback_tree(topics: list[dict]) -> list[dict]:
    """Cây dựng thẳng từ phân cấp tài liệu (không gọi AI): đề mục = mục cấp 2 của hierarchy, mục = bài, ý = ý chính."""
    sections: dict[str, dict] = {}
    for topic in topics:
        parts = [part.strip() for part in str(topic.get("hierarchy") or "").split(">") if part.strip()]
        heading = _clean_title(parts[1] if len(parts) > 1 else topic.get("name") or "", 40) or "Nội dung chính"
        section = sections.setdefault(_norm(heading), {"title": heading, "kids": []})
        points = []
        for content in topic.get("content_sections") or []:
            if not isinstance(content, dict):
                continue
            points += [str(item) for item in (content.get("key_points") or [])]
        if not points:
            points = [
                _clean_title(content.get("heading"), 55)
                for content in (topic.get("content_sections") or [])
                if isinstance(content, dict) and content.get("heading")
            ]
        section["kids"].append({
            "title": _clean_title(topic.get("name"), 40),
            "topic_ids": [str(topic["id"])],
            "pages": topic.get("_pages") or [],
            "kids": [{"title": " ".join(point.split())[:70]} for point in points[:3] if point.strip()] or [{"title": "Xem phần tóm tắt của bài"}],
        })
    return list(sections.values())


def _generate(chapter: str, topics: list[dict], language: str = "vi") -> dict:
    prompt = f"{language_rule(language)}\n\nChương: {chapter}\n\n" + "\n\n".join(
        _lesson_text(index, topic) for index, topic in enumerate(topics, start=1)
    )
    data = generate_structured(
        tier="light",
        system=MINDMAP_SYSTEM,
        prompt=prompt[:60000],
        input_schema=MINDMAP_SCHEMA,
        max_tokens=4500,
    )

    used: set[int] = set()
    tree = []
    for section in (data.get("sections") or [])[:MAX_SECTIONS]:
        kids = []
        for sub in (section.get("subsections") or [])[:5]:
            indices = [
                index for index in sub.get("lesson_indices") or []
                if isinstance(index, int) and 1 <= index <= len(topics) and index not in used
            ]
            points = [
                {"title": " ".join(str(point.get("text") or "").split())[:70], **({"star": True} if point.get("key") else {})}
                for point in (sub.get("points") or [])
                if isinstance(point, dict) and str(point.get("text") or "").strip()
            ][:4]
            if not points:
                continue
            used.update(indices)
            lesson_topics = [topics[index - 1] for index in indices]
            pages = sorted({page for topic in lesson_topics for page in topic["_pages"]})
            kids.append({
                "title": _clean_title(sub.get("title") or (lesson_topics[0].get("name") if lesson_topics else ""), 40),
                "topic_ids": [str(topic["id"]) for topic in lesson_topics],
                "pages": [pages[0], pages[-1]] if pages else [],
                "kids": points,
            })
        if kids:
            tree.append({"title": _clean_title(section.get("title"), 40), "kids": kids})

    # Bài AI bỏ sót: thêm vào cây theo cây dự phòng (đúng đề mục của tài liệu)
    missing = [topic for index, topic in enumerate(topics, start=1) if index not in used]
    if missing:
        for extra in _fallback_tree(missing):
            target = next((section for section in tree if _norm(section["title"]) == _norm(extra["title"])), None)
            if target:
                target["kids"] += extra["kids"]
            else:
                tree.append(extra)

    links = []
    for link in data.get("links") or []:
        try:
            a = (int(link["from_section"]), int(link["from_sub"]), int(link["from_point"]))
            b = (int(link["to_section"]), int(link["to_sub"]), int(link["to_point"]))
        except (KeyError, TypeError, ValueError):
            continue
        def exists(ref):
            s, u, q = ref
            return 0 <= s < len(tree) and 0 <= u < len(tree[s]["kids"]) and 0 <= q < len(tree[s]["kids"][u]["kids"])
        if a[:2] != b[:2] and exists(a) and exists(b):
            links.append({"from": list(a), "to": list(b), "label": _clean_title(link.get("label"), 40)})
        if len(links) >= 3:
            break

    return {
        "version": MINDMAP_VERSION,
        "central": _clean_title(data.get("central") or chapter, 60),
        "summary": str(data.get("summary") or "").strip()[:300],
        "tree": tree,
        "links": links,
    }


# ==============================
# LƯU TRỮ (Supabase, dự phòng file)
# ==============================

def _cache_key(exam_plan_id: str, chapter: str) -> str:
    return hashlib.sha256(f"{exam_plan_id}|{_norm(chapter)}".encode("utf-8")).hexdigest()[:24]


def _load_saved(exam_plan_id: str, chapter: str):
    key = _cache_key(exam_plan_id, chapter)
    try:
        rows = (
            supabase.table("chapter_mindmaps")
            .select("data")
            .eq("user_id", current_user_id())
            .eq("exam_plan_id", exam_plan_id)
            .eq("chapter_key", key)
            .limit(1)
            .execute()
        ).data or []
        if rows:
            return rows[0]["data"]
    except Exception as error:
        print("Chưa đọc được bảng chapter_mindmaps, dùng bộ nhớ tạm:", str(error)[:200])
    try:
        return json.loads((CACHE_DIR / f"{key}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _save(exam_plan_id: str, chapter: str, data: dict):
    key = _cache_key(exam_plan_id, chapter)
    try:
        supabase.table("chapter_mindmaps").upsert(
            {
                "user_id": current_user_id(),
                "exam_plan_id": exam_plan_id,
                "chapter_key": key,
                "chapter_name": chapter[:200],
                "data": data,
            },
            on_conflict="exam_plan_id,chapter_key",
        ).execute()
        return
    except Exception as error:
        print("Chưa lưu được vào chapter_mindmaps, lưu tạm vào file:", str(error)[:200])
    CACHE_DIR.mkdir(exist_ok=True)
    (CACHE_DIR / f"{key}.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


# ==============================
# API
# ==============================

class MindmapRequest(BaseModel):
    # scope="subject": cả môn (mọi chương), bỏ qua chapter
    chapter: str = Field(default="", max_length=300)
    scope: str = Field(default="chapter", pattern="^(chapter|subject)$")


def _plan_topics(exam_plan_id: str) -> list[dict]:
    return (
        supabase.table("topics")
        .select("id, name, hierarchy")
        .eq("exam_plan_id", exam_plan_id)
        .eq("user_id", current_user_id())
        .execute()
    ).data or []


def _chapter_list(exam_plan_id: str) -> list[str]:
    """Các chương theo thứ tự học (buổi sớm nhất của chương); chương chưa có buổi xếp cuối."""
    topics = _plan_topics(exam_plan_id)
    first_day: dict[str, str] = {}
    if topics:
        sessions = (
            supabase.table("study_sessions")
            .select("topic_id, scheduled_start")
            .in_("topic_id", [str(topic["id"]) for topic in topics])
            .eq("user_id", current_user_id())
            .execute()
        ).data or []
        for session in sessions:
            key, start = str(session.get("topic_id")), str(session.get("scheduled_start") or "")
            if start and (key not in first_day or start < first_day[key]):
                first_day[key] = start
    chapters: list[str] = []
    starts: dict[str, str] = {}
    for topic in topics:
        chapter = _chapter_of(topic)
        if not chapter:
            continue
        norm = _norm(chapter)
        if norm not in starts:
            chapters.append(chapter)
            starts[norm] = "\uffff"
        start = first_day.get(str(topic["id"]))
        if start and start < starts[norm]:
            starts[norm] = start
    return sorted(chapters, key=lambda chapter: starts[_norm(chapter)])


def _subject_name(exam_plan_id: str) -> str:
    try:
        plan = (
            supabase.table("exam_plans").select("title, subject_id").eq("id", exam_plan_id).eq("user_id", current_user_id()).limit(1).execute()
        ).data or []
        if plan and plan[0].get("subject_id"):
            subject = supabase.table("subjects").select("name").eq("id", plan[0]["subject_id"]).limit(1).execute().data or []
            if subject:
                return str(subject[0]["name"])
        return str(plan[0].get("title") or "Môn học") if plan else "Môn học"
    except Exception:
        return "Môn học"


def _chapter_data(exam_plan_id: str, chapter: str, topics: list[dict]) -> dict:
    """Mindmap một chương: đọc bản đã lưu (đúng phiên bản), chưa có thì nhờ AI tạo một lần rồi lưu."""
    digest = _content_digest(topics)
    saved = _load_saved(exam_plan_id, chapter)
    if saved and saved.get("digest") == digest and saved.get("version") == MINDMAP_VERSION:
        return saved
    lock_key = _cache_key(exam_plan_id, chapter)
    with _locks_guard:
        lock = _locks.setdefault(lock_key, threading.Lock())
    with lock:
        saved = _load_saved(exam_plan_id, chapter)
        if saved and saved.get("digest") == digest and saved.get("version") == MINDMAP_VERSION:
            return saved
        if is_claude_configured():
            try:
                data = _generate(chapter, topics, plan_language(supabase, exam_plan_id))
            except Exception as error:
                print("AI chưa tạo được mindmap, dùng cây theo đề mục tài liệu:", str(error)[:200])
                data = None
        else:
            data = None
        if not data or not data.get("tree"):
            data = {"version": MINDMAP_VERSION, "central": _clean_title(chapter, 60), "summary": "", "tree": _fallback_tree(topics), "links": []}
        data["digest"] = digest
        _save(exam_plan_id, chapter, data)
    return data


def _chapter_label(chapter: str) -> tuple[str | None, str]:
    match = re.match(r"^\s*(?:chương|chapter|unit|phần|part)\s*([0-9]+|[ivxlc]+)\s*[:.\-–—]?\s*(.*)$", chapter, re.IGNORECASE)
    return (f"Chương {match.group(1).upper()}", match.group(2).strip() or chapter) if match else (None, chapter)


def plan_progress(exam_plan_id: str, user_id: str | None = None) -> tuple[int, int]:
    """(số buổi đã hoàn thành, tổng số buổi) của một môn."""
    user_id = user_id or current_user_id()
    topic_ids = [
        str(row["id"])
        for row in (supabase.table("topics").select("id").eq("exam_plan_id", exam_plan_id).eq("user_id", user_id).execute()).data or []
    ]
    if not topic_ids:
        return 0, 0
    sessions = (
        supabase.table("study_sessions").select("id, status").in_("topic_id", topic_ids).eq("user_id", user_id).execute()
    ).data or []
    return sum(1 for row in sessions if row.get("status") == "completed"), len(sessions)


@router.post("/api/exam-plans/{exam_plan_id}/chapter-mindmap")
def chapter_mindmap(exam_plan_id: str, payload: MindmapRequest):
    chapters = _chapter_list(exam_plan_id)
    # Chỉ còn mindmap cả môn (yêu cầu cũ scope="chapter" cũng trả về cả môn)
    payload = MindmapRequest(scope="subject")
    targets = chapters
    if not targets:
        raise HTTPException(status_code=404, detail="Kế hoạch chưa có bài học nào.")
    done, total = plan_progress(exam_plan_id)
    if total == 0 or done < total:
        # Chưa học xong môn: chưa tạo mindmap (không gọi AI), chỉ báo tiến độ
        return {
            "plan": get_user_plan(), "scope": "subject", "chapter": "", "chapters": chapters, "lessons": [],
            "locked": True, "reason": "unfinished", "progress": {"done": done, "total": total},
            "skeleton": {"central": _subject_name(exam_plan_id), "tree": []},
        }

    loaded = [(chapter, _load_chapter(exam_plan_id, chapter)) for chapter in targets]
    lessons = [
        {"id": str(topic["id"]), "name": topic.get("name"), "pages": topic["_pages"]}
        for _, topics in loaded for topic in topics
    ]
    plan = get_user_plan()
    base = {"plan": plan, "scope": payload.scope, "chapter": payload.chapter, "chapters": chapters, "lessons": lessons}

    if plan != "pro":
        # Gói miễn phí: khung cây dựng từ đề mục tài liệu để làm mờ, không gọi AI
        skeleton = [
            {"title": _chapter_label(chapter)[1], "tag": _chapter_label(chapter)[0], "kids": _fallback_tree(topics)}
            for chapter, topics in loaded
        ] if payload.scope == "subject" else _fallback_tree(loaded[0][1])
        central = _subject_name(exam_plan_id) if payload.scope == "subject" else _chapter_label(payload.chapter)[1]
        return {**base, "locked": True, "can_switch": _can_switch_plan(), "skeleton": {"central": central, "tree": skeleton}}

    if payload.scope == "chapter":
        return {**base, "locked": False, "data": _chapter_data(exam_plan_id, payload.chapter, loaded[0][1])}

    # Cả môn: môn ở giữa → từng chương (mindmap đã lưu của chương) → đề mục → mục → ý
    tree, links = [], []
    for index, (chapter, topics) in enumerate(loaded):
        data = _chapter_data(exam_plan_id, chapter, topics)
        tag, title = _chapter_label(chapter)
        tree.append({"title": data.get("central") or title, "tag": tag or f"Chương {index + 1}", "kids": data.get("tree") or []})
        links += [{"from": [index, *link["from"]], "to": [index, *link["to"]], "label": link["label"]} for link in data.get("links") or []]
    return {
        **base,
        "locked": False,
        "data": {"version": MINDMAP_VERSION, "central": _subject_name(exam_plan_id), "summary": "", "tree": tree, "links": links},
    }
