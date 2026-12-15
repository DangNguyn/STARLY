"""Kiểm thử Cộng đồng thật với Supabase giả trong bộ nhớ. Chạy: python test_community.py"""

import itertools
import os
import re
import time

os.environ.setdefault("SUPABASE_URL", "x")
os.environ.setdefault("SUPABASE_SECRET_KEY", "x")

from fastapi import HTTPException

import community
from auth import acting_as

ids = itertools.count(1)


class Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.op, self.payload, self.sort, self.cap = [], "select", None, None, None

    def rows(self):
        return self.db.setdefault(self.name, [])

    def select(self, *_):
        return self

    def eq(self, k, v):
        self.filters.append(lambda r: str(r.get(k)) == str(v))
        return self

    def in_(self, k, vs):
        vs = {str(v) for v in vs}
        self.filters.append(lambda r: str(r.get(k)) in vs)
        return self

    def is_(self, k, v):
        self.filters.append(lambda r: r.get(k) is None)
        return self

    def gte(self, k, v):
        self.filters.append(lambda r: str(r.get(k)) >= v)
        return self

    def lt(self, k, v):
        self.filters.append(lambda r: str(r.get(k)) < v)
        return self

    def or_(self, expr):
        parts = [p.split(".ilike.") for p in expr.split(",")]
        def match(r):
            return any(re.search(re.escape(pat.strip("%")), str(r.get(col) or ""), re.I) for col, pat in parts)
        self.filters.append(match)
        return self

    def order(self, k, desc=False):
        self.sort = (k, desc)
        return self

    def limit(self, n):
        self.cap = n
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def upsert(self, payload, on_conflict=None):
        self.op, self.payload, self.conflict = "upsert", payload, on_conflict
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def execute(self):
        rows = self.rows()
        hit = [r for r in rows if all(f(r) for f in self.filters)]
        if self.op == "insert":
            row = {"created_at": f"{__import__('datetime').date.today().isoformat()}T10:{next(ids):05d}", **self.payload}
            row.setdefault("id", f"id{next(ids)}")
            if self.name == "community_posts":
                row.setdefault("deleted_at", None)
                row.setdefault("orig_id", None)
            rows.append(row)
            return type("R", (), {"data": [row]})
        if self.op == "upsert":
            keys = self.conflict.split(",")
            old = next((r for r in rows if all(r.get(k) == self.payload.get(k) for k in keys)), None)
            old.update(self.payload) if old else rows.append(dict(self.payload))
            return type("R", (), {"data": [self.payload]})
        if self.op == "update":
            for r in hit:
                r.update(self.payload)
            return type("R", (), {"data": hit})
        if self.op == "delete":
            for r in hit:
                rows.remove(r)
            return type("R", (), {"data": hit})
        if self.sort:
            hit = sorted(hit, key=lambda r: str(r.get(self.sort[0])), reverse=self.sort[1])
        return type("R", (), {"data": hit[: self.cap] if self.cap else hit})


class DB:
    def __init__(self):
        self.tables = {}

    def table(self, name):
        return Query(self.tables, name)


db = DB()
community.supabase = db
db.tables["community_people"] = [
    {"user_id": "u1", "email": "nguyen@st.ueh.edu.vn", "name": "Lý Đăng Nguyên", "avatar": "https://x/a1.jpg", "banner": None, "school": "UEH", "bio": "", "created_at": "2026-11-01T00:00:00+00:00"},
    {"user_id": "u2", "email": "minhanh@gmail.com", "name": "Minh Anh", "avatar": None, "banner": "https://x/b2.jpg", "school": "", "bio": "Ôn LSĐ", "created_at": "2026-11-20T00:00:00+00:00"},
    {"user_id": "u3", "email": "bao@gmail.com", "name": "Gia Bảo", "avatar": None, "banner": None, "school": "", "bio": "", "created_at": "2026-12-01T00:00:00+00:00"},
]


def fails(fn, code):
    try:
        fn()
    except HTTPException as error:
        assert error.status_code == code, (error.status_code, error.detail)
        return
    raise AssertionError(f"phải lỗi {code}")


# 1. Chưa ai đăng bài: bảng tin trống (không còn bài mẫu)
with acting_as("u1"):
    assert community.feed()["data"] == []
    assert community.suggestions()["data"] == []

# 2. Tìm theo tên / Gmail, Gmail hiện cho người khác, ảnh lấy từ hồ sơ
with acting_as("u1"):
    found = community.search_people("minh")["data"]
    assert [p["name"] for p in found] == ["Minh Anh"] and found[0]["email"] == "minhanh@gmail.com"
    assert found[0]["banner"] == "https://x/b2.jpg" and found[0]["me"] is False
    assert community.search_people("a")["data"] == []           # dưới 2 ký tự
    assert community.search_people("st.ueh")["data"][0]["me"] is True
    assert community.search_people("x,y(z)%")["data"] == []     # ký tự lạ không làm hỏng bộ lọc
# Đổi ảnh đại diện → tìm lại thấy ảnh mới ngay
db.tables["community_people"][1]["avatar"] = "https://x/new.jpg"
with acting_as("u1"):
    assert community.search_people("Minh Anh")["data"][0]["avatar"] == "https://x/new.jpg"

# 3. Đăng bài, bài hiện với tên và ảnh thật
with acting_as("u2"):
    fails(lambda: community.create_post(community.PostRequest(type="status", text=" ")), 400)
    fails(lambda: community.create_post(community.PostRequest(type="lesson", text="x")), 400)
    fails(lambda: community.create_post(community.PostRequest(type="hack", text="xx")), 400)
    p1 = community.create_post(community.PostRequest(type="status", subject="Lịch sử Đảng", text="Ai ôn chương 1 chưa?"))["data"]
    assert p1["by"]["name"] == "Minh Anh" and p1["by"]["me"] is True and p1["subject"] == "Lịch sử Đảng"
    time.sleep(0.01)
    lesson = community.create_post(community.PostRequest(type="lesson", subject="Kinh tế vi mô", text="Flashcard nè",
        item={"kind": "flash", "title": "Cung cầu", "sub": "10 thẻ", "count": 10, "cards": [{"front": "Luật cầu?", "back": "…"}]}))["data"]
    big = {"kind": "flash", "title": "x", "sub": "", "count": 1, "cards": [{"front": "a" * 70000, "back": ""}]}
    fails(lambda: community.create_post(community.PostRequest(type="lesson", item=big)), 400)

with acting_as("u1"):
    posts = community.feed()["data"]
    assert [p["id"] for p in posts] == [lesson["id"], p1["id"]]
    assert posts[0]["by"]["avatar"] == "https://x/new.jpg" and posts[0]["by"]["me"] is False
    # 4. Tim, lưu, bình luận
    assert community.like(p1["id"])["data"] == {"liked": True, "likes": 1}
    assert community.like(p1["id"])["data"] == {"liked": False, "likes": 0}
    community.like(p1["id"])
    assert community.save(p1["id"])["data"]["saved"] is True
    c = community.comment(p1["id"], community.CommentRequest(text=" Mình ôn rồi "))["data"]
    assert c["text"] == "Mình ôn rồi" and c["by"]["name"] == "Lý Đăng Nguyên"
    post = next(p for p in community.feed()["data"] if p["id"] == p1["id"])
    assert post["likes"] == 1 and post["liked"] and post["saved"] and post["comments"][0]["text"] == "Mình ôn rồi"
    assert [p["id"] for p in community.feed(tab="saved")["data"]] == [p1["id"]]
    assert [p["id"] for p in community.feed(tab="lesson")["data"]] == [lesson["id"]]
    assert [p["id"] for p in community.feed(subject="Lịch sử Đảng")["data"]] == [p1["id"]]
    # 5. Theo dõi, gợi ý, bạn bè
    assert [p["id"] for p in community.suggestions()["data"]] == ["u2"]
    assert community.feed(tab="follow")["data"] == []
    fails(lambda: community.toggle_follow("me"), 400)
    fails(lambda: community.toggle_follow("u404"), 404)
    assert community.toggle_follow("u2")["data"]["following"] is True
    assert len(community.feed(tab="follow")["data"]) == 2 and community.suggestions()["data"] == []
    info = community.get_person("u2")["data"]
    assert info["person"]["following"] and info["stats"]["followers"] == 1 and info["stats"]["posts"] == 2 and not info["is_friend"]
    # 6. Chia sẻ lại → đếm lượt chia sẻ, chia sẻ bài chia sẻ thì trỏ về bài gốc
    share = community.create_post(community.PostRequest(type="share", text="Hay nè", orig_id=lesson["id"]))["data"]
    assert share["orig"]["id"] == lesson["id"] and share["subject"] == "Kinh tế vi mô"
    again = community.create_post(community.PostRequest(type="share", orig_id=share["id"]))["data"]
    assert again["orig"]["id"] == lesson["id"]
    assert next(p for p in community.feed()["data"] if p["id"] == lesson["id"])["shares"] == 2
    assert lesson["id"] in [p["id"] for p in community.feed(tab="lesson")["data"]] and share["id"] in [p["id"] for p in community.feed(tab="lesson")["data"]]
    # 7. Báo cáo, không xoá được bài người khác
    community.report(lesson["id"], community.ReportRequest(reason="Spam, quảng cáo"))
    community.report(lesson["id"], community.ReportRequest(reason="Spam, quảng cáo"))
    assert len(db.tables["community_reports"]) == 1
    fails(lambda: community.delete_post(lesson["id"]), 403)

with acting_as("u2"):
    assert community.toggle_follow("u1")["data"]["following"] is True
    me_info = community.get_person("me")["data"]
    assert me_info["stats"]["friends"] == 1 and me_info["person"]["me"]
    assert [p["id"] for p in community.connections("me", "friends")["data"]] == ["u1"]
    # Chủ bài xoá được bình luận của người khác trên bài mình
    community.delete_comment(c["id"])
    # 8. Xoá bài gốc: bài chia sẻ hiện "bài gốc không còn"
    community.delete_post(lesson["id"])
with acting_as("u1"):
    assert community.get_person("u2")["data"]["is_friend"] is True
    feed_now = community.feed()["data"]
    assert lesson["id"] not in [p["id"] for p in feed_now]
    assert next(p for p in feed_now if p["id"] == share["id"])["orig"] is None
    assert community.feed(author="u2")["data"][0]["id"] == p1["id"]
    assert community.trends()["data"][0]["subject"] in ("Kinh tế vi mô", "Lịch sử Đảng")
    fails(lambda: community.like(lesson["id"]), 404)


# 9. Chưa chạy SQL → báo rõ cách sửa
class Broken:
    def table(self, _):
        raise RuntimeError("relation community_posts does not exist")


community.supabase = Broken()
with acting_as("u1"):
    fails(lambda: community.feed(), 503)

print("OK: community")
