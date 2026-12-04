"""
Cộng đồng STARLY (bản thật, 04/12/2026; thay bản demo lưu trên trình duyệt).

Chỉ có bài của người dùng thật: bài viết, tim, bình luận, lưu, chia sẻ lại, theo dõi, báo cáo lưu trên Supabase
(chạy supabase_community.sql). Hồ sơ người dùng (tên, Gmail, ảnh đại diện, ảnh bìa, trường, giới thiệu) đọc thẳng
từ auth.users qua view community_people, nên đổi ảnh ở Cài đặt / Trang cá nhân là mọi nơi (kể cả tìm kiếm) thấy ngay.
Gmail hiện công khai cho người đã đăng nhập để tìm tài khoản.

Mọi API cần đăng nhập (middleware xác thực trong main.py).
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from auth import current_user_id
from supabase_client import supabase

router = APIRouter(prefix="/api/community")
log = logging.getLogger("studypilot.community")

PEOPLE = "community_people"
POSTS = "community_posts"
LIKES = "community_likes"
SAVES = "community_saves"
COMMENTS = "community_comments"
FOLLOWS = "community_follows"
REPORTS = "community_reports"

POST_TYPES = {"status", "lesson", "review", "progress", "share"}
TEXT_MAX = 1500
COMMENT_MAX = 400
ATTACH_MAX = 60_000  # ký tự JSON của phần đính kèm (flashcard, câu hỏi…)
PAGE = 30
COLORS = ["#e0457b", "#22a06b", "#9a6400", "#4a4fb8", "#c42a63", "#4566d1", "#2b8a8a", "#7a3cbc", "#d4472a"]
SETUP_HINT = "Cộng đồng chưa sẵn sàng: hãy chạy backend/supabase_community.sql trong Supabase."


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _uid(pid: str) -> str:
    return current_user_id() if pid in ("", "me") else pid


def _color(user_id: str) -> str:
    return COLORS[int(hashlib.md5(user_id.encode()).hexdigest(), 16) % len(COLORS)]


def _initials(name: str) -> str:
    words = [w for w in (name or "").split() if w]
    if not words:
        return "?"
    letters = [words[0][0], words[-1][0]] if len(words) > 1 else [words[0][0]]
    return "".join(letters).upper()


def _setup(error: Exception) -> HTTPException:
    log.warning("Cộng đồng lỗi Supabase: %s", error)
    text = str(error).lower()
    if "does not exist" in text or "schema cache" in text or "pgrst205" in text or "42p01" in text:
        return HTTPException(status_code=503, detail=SETUP_HINT)
    return HTTPException(status_code=500, detail="Cộng đồng đang lỗi, thử lại sau nhé.")


# ============================================================
# Hồ sơ người dùng
# ============================================================

def _people(ids: list[str]) -> dict[str, dict]:
    ids = sorted({str(i) for i in ids if i})
    if not ids:
        return {}
    rows = supabase.table(PEOPLE).select("*").in_("user_id", ids).execute().data or []
    return {str(row["user_id"]): row for row in rows}


def _following_set(me: str) -> set[str]:
    rows = supabase.table(FOLLOWS).select("followee_id").eq("follower_id", me).execute().data or []
    return {str(r["followee_id"]) for r in rows}


def _followers_set(user_id: str) -> set[str]:
    rows = supabase.table(FOLLOWS).select("follower_id").eq("followee_id", user_id).execute().data or []
    return {str(r["follower_id"]) for r in rows}


def person_view(row: dict | None, user_id: str, me: str, following: set[str] | None = None) -> dict:
    row = row or {}
    name = str(row.get("name") or "").strip() or str(row.get("email") or "").split("@")[0] or "Người dùng Starly"
    created = str(row.get("created_at") or "")
    joined = ""
    if created:
        try:
            moment = datetime.fromisoformat(created.replace("Z", "+00:00"))
            joined = f"{moment.month}/{moment.year}"
        except ValueError:
            joined = ""
    return {
        "id": user_id,
        "name": name,
        "short": _initials(name),
        "color": _color(user_id),
        "email": row.get("email") or "",
        "avatar": row.get("avatar") or None,
        "banner": row.get("banner") or None,
        "school": row.get("school") or "",
        "bio": row.get("bio") or "",
        "joined": joined,
        "me": user_id == me,
        "following": bool(following and user_id in following),
    }


def _clean_query(q: str) -> str:
    # Bỏ các ký tự có nghĩa trong bộ lọc PostgREST (dấu phẩy, ngoặc, %, *)
    return re.sub(r"[,()%*\\]", " ", q or "").strip()[:80]


@router.get("/people/search")
def search_people(q: str = ""):
    """Tìm tài khoản theo tên hoặc Gmail (gõ ít nhất 2 ký tự)."""
    me = current_user_id()
    text = _clean_query(q)
    if len(text) < 2:
        return {"data": []}
    try:
        rows = (
            supabase.table(PEOPLE).select("*").or_(f"name.ilike.%{text}%,email.ilike.%{text}%").limit(20).execute().data or []
        )
        following = _following_set(me)
    except Exception as error:
        raise _setup(error)
    people = [person_view(row, str(row["user_id"]), me, following) for row in rows]
    low = text.lower()
    # Trùng khớp đầu tên / đầu Gmail lên trước, chính mình xuống cuối
    people.sort(key=lambda p: (p["me"], not (p["name"].lower().startswith(low) or p["email"].lower().startswith(low)), p["name"].lower()))
    return {"data": people}


@router.get("/people/{pid}")
def get_person(pid: str):
    me = current_user_id()
    user_id = _uid(pid)
    try:
        row = _people([user_id]).get(user_id)
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy người này.")
        mine_following = _following_set(me)
        their_following = mine_following if user_id == me else _following_set(user_id)
        followers = _followers_set(user_id)
        posts = (
            supabase.table(POSTS).select("id").eq("user_id", user_id).is_("deleted_at", "null").execute().data or []
        )
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    friends = their_following & followers
    return {
        "data": {
            "person": person_view(row, user_id, me, mine_following),
            "stats": {"posts": len(posts), "followers": len(followers), "following": len(their_following), "friends": len(friends)},
            "follows_me": user_id != me and me in their_following,
            "is_friend": user_id != me and user_id in mine_following and me in their_following,
        }
    }


@router.get("/people/{pid}/connections")
def connections(pid: str, kind: str = "friends"):
    """Bạn bè (theo dõi lẫn nhau), người đang theo dõi, hoặc người theo dõi."""
    me = current_user_id()
    user_id = _uid(pid)
    try:
        following = _following_set(user_id)
        followers = _followers_set(user_id)
        ids = following & followers if kind == "friends" else followers if kind == "followers" else following
        mine = _following_set(me) if user_id != me else following
        rows = _people(list(ids))
    except Exception as error:
        raise _setup(error)
    people = [person_view(rows.get(i), i, me, mine) for i in ids if i in rows]
    people.sort(key=lambda p: p["name"].lower())
    return {"data": people}


@router.post("/people/{pid}/follow")
def toggle_follow(pid: str):
    me = current_user_id()
    user_id = _uid(pid)
    if user_id == me:
        raise HTTPException(status_code=400, detail="Không thể tự theo dõi chính mình.")
    try:
        if not _people([user_id]):
            raise HTTPException(status_code=404, detail="Không tìm thấy người này.")
        existing = (
            supabase.table(FOLLOWS).select("followee_id").eq("follower_id", me).eq("followee_id", user_id).execute().data or []
        )
        if existing:
            supabase.table(FOLLOWS).delete().eq("follower_id", me).eq("followee_id", user_id).execute()
            return {"data": {"following": False}}
        supabase.table(FOLLOWS).insert({"follower_id": me, "followee_id": user_id}).execute()
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"data": {"following": True}}


@router.get("/suggestions")
def suggestions():
    """Gợi ý theo dõi: người đăng bài gần đây mà mình chưa theo dõi."""
    me = current_user_id()
    try:
        following = _following_set(me)
        recent = (
            supabase.table(POSTS).select("user_id, created_at").is_("deleted_at", "null")
            .order("created_at", desc=True).limit(200).execute().data or []
        )
        ids: list[str] = []
        for row in recent:
            uid = str(row["user_id"])
            if uid != me and uid not in following and uid not in ids:
                ids.append(uid)
            if len(ids) >= 5:
                break
        rows = _people(ids)
    except Exception as error:
        raise _setup(error)
    return {"data": [person_view(rows.get(i), i, me, following) for i in ids if i in rows]}


@router.get("/trends")
def trends():
    """Môn có nhiều bài trong 7 ngày qua."""
    current_user_id()
    since = (_now() - timedelta(days=7)).isoformat()
    try:
        rows = (
            supabase.table(POSTS).select("subject").is_("deleted_at", "null").gte("created_at", since).limit(1000).execute().data or []
        )
    except Exception as error:
        raise _setup(error)
    counts: dict[str, int] = {}
    for row in rows:
        subject = str(row.get("subject") or "").strip()
        if subject and subject != "Chung":
            counts[subject] = counts.get(subject, 0) + 1
    top = sorted(counts.items(), key=lambda kv: -kv[1])[:6]
    return {"data": [{"subject": s, "posts": n} for s, n in top]}


@router.get("/subjects")
def subjects():
    """Mọi môn đã có bài (cho bộ lọc ở thanh bên)."""
    current_user_id()
    try:
        rows = supabase.table(POSTS).select("subject").is_("deleted_at", "null").limit(2000).execute().data or []
    except Exception as error:
        raise _setup(error)
    return {"data": sorted({str(r.get("subject") or "").strip() for r in rows} - {"", "Chung"})}


# ============================================================
# Bài viết
# ============================================================

def _build(rows: list[dict], me: str) -> list[dict]:
    """Ghép tác giả, tim, lưu, bình luận, số lượt chia sẻ và bài gốc (bài chia sẻ lại) cho danh sách bài."""
    if not rows:
        return []
    orig_ids = [str(r["orig_id"]) for r in rows if r.get("orig_id")]
    origs = {
        str(r["id"]): r
        for r in (supabase.table(POSTS).select("*").in_("id", orig_ids).execute().data or [] if orig_ids else [])
    }
    ids = [str(r["id"]) for r in rows] + list(origs)
    likes = supabase.table(LIKES).select("post_id, user_id").in_("post_id", ids).execute().data or []
    saves = supabase.table(SAVES).select("post_id").eq("user_id", me).in_("post_id", ids).execute().data or []
    comments = (
        supabase.table(COMMENTS).select("*").in_("post_id", [str(r["id"]) for r in rows]).order("created_at").execute().data or []
    )
    shares = (
        supabase.table(POSTS).select("orig_id").in_("orig_id", ids).is_("deleted_at", "null").execute().data or []
    )
    following = _following_set(me)
    people = _people([r["user_id"] for r in rows] + [r["user_id"] for r in origs.values()] + [c["user_id"] for c in comments])

    like_count: dict[str, int] = {}
    liked: set[str] = set()
    for like in likes:
        pid = str(like["post_id"])
        like_count[pid] = like_count.get(pid, 0) + 1
        if str(like["user_id"]) == me:
            liked.add(pid)
    saved = {str(s["post_id"]) for s in saves}
    share_count: dict[str, int] = {}
    for share in shares:
        oid = str(share["orig_id"])
        share_count[oid] = share_count.get(oid, 0) + 1
    by_post: dict[str, list[dict]] = {}
    for c in comments:
        uid = str(c["user_id"])
        by_post.setdefault(str(c["post_id"]), []).append({
            "id": str(c["id"]),
            "by": person_view(people.get(uid), uid, me, following),
            "text": c.get("text") or "",
            "at": c.get("created_at"),
        })

    def view(row: dict, with_comments: bool = True) -> dict:
        pid, uid = str(row["id"]), str(row["user_id"])
        return {
            "id": pid,
            "by": person_view(people.get(uid), uid, me, following),
            "at": row.get("created_at"),
            "type": row.get("type") or "status",
            "subject": row.get("subject") or "Chung",
            "text": row.get("text") or "",
            "item": row.get("item"),
            "review": row.get("review"),
            "progress": row.get("progress"),
            "likes": like_count.get(pid, 0),
            "liked": pid in liked,
            "shares": share_count.get(pid, 0),
            "saved": pid in saved,
            "comments": by_post.get(pid, []) if with_comments else [],
            "deleted": bool(row.get("deleted_at")),
        }

    out = []
    for row in rows:
        post = view(row)
        if row.get("orig_id"):
            orig = origs.get(str(row["orig_id"]))
            post["orig"] = view(orig, with_comments=False) if orig and not orig.get("deleted_at") else None
        out.append(post)
    return out


@router.get("/feed")
def feed(tab: str = "all", subject: str = "", author: str = "", before: str = "", limit: int = PAGE):
    """Bảng tin. tab: all | follow | lesson | review | saved. author: id người đăng ("me" = chính mình)."""
    me = current_user_id()
    limit = max(1, min(limit, 50))
    try:
        query = supabase.table(POSTS).select("*").is_("deleted_at", "null")
        if author:
            query = query.eq("user_id", _uid(author))
        if subject:
            query = query.eq("subject", subject)
        if tab == "follow":
            query = query.in_("user_id", sorted(_following_set(me) | {me}))
        elif tab == "lesson":
            query = query.in_("type", ["lesson", "share"])
        elif tab == "review":
            query = query.eq("type", "review")
        elif tab == "saved":
            saved_ids = [
                str(r["post_id"]) for r in supabase.table(SAVES).select("post_id").eq("user_id", me).execute().data or []
            ]
            if not saved_ids:
                return {"data": []}
            query = query.in_("id", saved_ids)
        if before:
            query = query.lt("created_at", before)
        rows = query.order("created_at", desc=True).limit(limit).execute().data or []
        posts = _build(rows, me)
    except Exception as error:
        raise _setup(error)
    if tab == "lesson":  # bài chia sẻ lại chỉ tính khi bài gốc là bài ôn
        posts = [p for p in posts if p["type"] == "lesson" or (p.get("orig") or {}).get("type") == "lesson"]
    return {"data": posts}


class PostRequest(BaseModel):
    type: str = Field(default="status", max_length=20)
    subject: str = Field(default="", max_length=120)
    text: str = Field(default="", max_length=TEXT_MAX)
    item: dict | None = None
    review: dict | None = None
    progress: dict | None = None
    orig_id: str | None = Field(default=None, max_length=64)


@router.post("/posts")
def create_post(request: PostRequest):
    me = current_user_id()
    if request.type not in POST_TYPES:
        raise HTTPException(status_code=400, detail="Loại bài viết không hợp lệ.")
    text = request.text.strip()
    attach = {k: v for k, v in {"item": request.item, "review": request.review, "progress": request.progress}.items() if v}
    if len(json.dumps(attach, ensure_ascii=False)) > ATTACH_MAX:
        raise HTTPException(status_code=400, detail="Bài chia sẻ quá dài, hãy chọn bài ôn ngắn hơn.")
    if request.type == "status" and len(text) < 2:
        raise HTTPException(status_code=400, detail="Viết vài chữ rồi hãy đăng nhé.")
    if request.type == "lesson" and not request.item:
        raise HTTPException(status_code=400, detail="Chọn bài ôn để chia sẻ.")
    row = {
        "user_id": me,
        "type": request.type,
        "subject": request.subject.strip() or "Chung",
        "text": text,
        **attach,
    }
    try:
        if request.type == "share":
            if not request.orig_id:
                raise HTTPException(status_code=400, detail="Thiếu bài viết gốc.")
            orig = supabase.table(POSTS).select("*").eq("id", request.orig_id).limit(1).execute().data or []
            if not orig or orig[0].get("deleted_at"):
                raise HTTPException(status_code=404, detail="Bài viết gốc không còn.")
            base = orig[0]
            # Chia sẻ lại một bài chia sẻ thì trỏ về bài gốc đầu tiên
            row["orig_id"] = str(base.get("orig_id") or base["id"])
            row["subject"] = base.get("subject") or row["subject"]
        saved = supabase.table(POSTS).insert(row).execute().data or []
        return {"data": _build(saved, me)[0] if saved else None}
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)


def _post_or_404(post_id: str) -> dict:
    rows = supabase.table(POSTS).select("*").eq("id", post_id).limit(1).execute().data or []
    if not rows or rows[0].get("deleted_at"):
        raise HTTPException(status_code=404, detail="Bài viết không còn.")
    return rows[0]


@router.delete("/posts/{post_id}")
def delete_post(post_id: str):
    me = current_user_id()
    try:
        row = _post_or_404(post_id)
        if str(row["user_id"]) != me:
            raise HTTPException(status_code=403, detail="Chỉ người đăng mới xoá được bài này.")
        supabase.table(POSTS).update({"deleted_at": _now().isoformat()}).eq("id", post_id).execute()
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"message": "Đã xoá bài viết."}


def _toggle(table: str, post_id: str, me: str) -> bool:
    existing = supabase.table(table).select("post_id").eq("post_id", post_id).eq("user_id", me).execute().data or []
    if existing:
        supabase.table(table).delete().eq("post_id", post_id).eq("user_id", me).execute()
        return False
    supabase.table(table).insert({"post_id": post_id, "user_id": me}).execute()
    return True


@router.post("/posts/{post_id}/like")
def like(post_id: str):
    me = current_user_id()
    try:
        _post_or_404(post_id)
        on = _toggle(LIKES, post_id, me)
        count = len(supabase.table(LIKES).select("user_id").eq("post_id", post_id).execute().data or [])
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"data": {"liked": on, "likes": count}}


@router.post("/posts/{post_id}/save")
def save(post_id: str):
    me = current_user_id()
    try:
        _post_or_404(post_id)
        on = _toggle(SAVES, post_id, me)
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"data": {"saved": on}}


class CommentRequest(BaseModel):
    text: str = Field(min_length=1, max_length=COMMENT_MAX)


@router.post("/posts/{post_id}/comments")
def comment(post_id: str, request: CommentRequest):
    me = current_user_id()
    text = request.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Bình luận trống.")
    try:
        _post_or_404(post_id)
        saved = supabase.table(COMMENTS).insert({"post_id": post_id, "user_id": me, "text": text}).execute().data or []
        row = saved[0] if saved else {"id": "", "created_at": _now().isoformat()}
        following = _following_set(me)
        person = person_view(_people([me]).get(me), me, me, following)
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"data": {"id": str(row.get("id")), "by": person, "text": text, "at": row.get("created_at")}}


@router.delete("/comments/{comment_id}")
def delete_comment(comment_id: str):
    me = current_user_id()
    try:
        rows = supabase.table(COMMENTS).select("user_id, post_id").eq("id", comment_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Bình luận không còn.")
        owner = str(rows[0]["user_id"])
        post_owner = str((_post_or_404(str(rows[0]["post_id"])))["user_id"])
        if me not in (owner, post_owner):
            raise HTTPException(status_code=403, detail="Bạn không xoá được bình luận này.")
        supabase.table(COMMENTS).delete().eq("id", comment_id).execute()
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"message": "Đã xoá bình luận."}


class ReportRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=200)


@router.post("/posts/{post_id}/report")
def report(post_id: str, request: ReportRequest):
    me = current_user_id()
    try:
        _post_or_404(post_id)
        supabase.table(REPORTS).upsert(
            {"post_id": post_id, "user_id": me, "reason": request.reason.strip(), "created_at": _now().isoformat()},
            on_conflict="post_id,user_id",
        ).execute()
    except HTTPException:
        raise
    except Exception as error:
        raise _setup(error)
    return {"message": "Cảm ơn bạn, nhóm sẽ xem xét bài viết này."}
