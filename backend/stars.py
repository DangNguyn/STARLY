"""
Sao Starly: nhiệm vụ hằng ngày, mốc chuỗi và sổ sao.

Cách hoạt động
- Tiến độ nhiệm vụ được TÍNH từ dữ liệu học thật (buổi học, bài kiểm tra, flashcard, giây học),
  nên không tự đánh dấu "xong" được.
- Làm xong thì nhiệm vụ chuyển sang "Nhận"; bấm Nhận mới ghi sao vào sổ `star_ledger`
  (chạy supabase_stars.sql). Mỗi khoá nhận một lần: nhiệm vụ ngày có ngày trong khoá nên
  qua 0:00 giờ Việt Nam là làm mới.
- Số sao = tổng sổ sao. Sau này "Chợ Starly" chỉ cần ghi dòng âm vào cùng sổ để tiêu sao.

Nhiệm vụ hằng ngày (làm mới lúc 0:00 giờ VN)
- Giữ chuỗi: vào học bài từ 30 giây                 +3
- Hoàn thành 1 buổi học                             +10
- Nộp 1 bài kiểm tra                                +5
- Đạt từ 80% một bài kiểm tra                       +5
- Ôn 10 thẻ flashcard                               +5
- Hoàn thành tất cả nhiệm vụ trên                   +10

Mốc chuỗi: 3 ngày +10, 7 ngày +25, 14 ngày +50, 30 ngày +100, sau đó mỗi 30 ngày +100.
Một lần: tạo kế hoạch ôn thi đầu tiên +20, gửi góp ý (khảo sát NPS) +20,
chia sẻ thành tích học xong một môn lên Cộng đồng +30 (mỗi môn một lần, trong 7 ngày sau khi học xong).

Chuỗi: một ngày được tính khi học bài từ 30 giây (bảng study_days, supabase_study_days.sql);
ngày có buổi hoàn thành hoặc nộp bài kiểm tra cũng tính. Bỏ một ngày thì chuỗi về 0.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from auth import current_user_id
from score_rules import RETAKE_REQUIRED, is_pass
from supabase_client import supabase

router = APIRouter(prefix="/api/stars")
log = logging.getLogger("studypilot.stars")

VN = timezone(timedelta(hours=7))
LEDGER = "star_ledger"
SETUP_HINT = "Chưa có sổ sao. Chạy file backend/supabase_stars.sql trong Supabase rồi thử lại."

STREAK_SECONDS = 30
FLASH_GOAL = 10
MILESTONES = [(3, 10), (7, 25), (14, 50), (30, 100)]
EVERY_30 = 100

# (khoá, tên, mô tả, sao)
DAILY = [
    ("streak_day", "Giữ chuỗi hôm nay", f"Vào học bài từ {STREAK_SECONDS} giây", 3),
    ("session", "Hoàn thành 1 buổi học", "Học xong và nộp bài kiểm tra cuối buổi", 10),
    ("quiz", "Nộp 1 bài kiểm tra", "Bài nào cũng được", 5),
    ("quiz_good", "Đạt từ 80% một bài kiểm tra", "Làm lại bài cũ cũng tính", 5),
    ("flash", f"Ôn {FLASH_GOAL} thẻ flashcard", "Lật thẻ và tự chấm", 5),
]
ALL_DONE = ("all_done", "Hoàn thành tất cả nhiệm vụ hôm nay", "Làm hết 5 nhiệm vụ ở trên", 10)
SUBJECT_SHARE = 30
SUBJECT_SHARE_DAYS = 7
ACTIVE_REVIEW = ("pending", "in_progress", "final_required")

ONCE = [
    ("first_plan", "Tạo kế hoạch ôn thi đầu tiên", "Một lần", 20),
    ("feedback", "Gửi góp ý cho Starly", "Khảo sát trải nghiệm, một lần", 20),
]


# ---------- tiện ích ----------

def _day(value) -> date | None:
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(VN).date()


def _today() -> date:
    return datetime.now(VN).date()


def _user_rows(table: str, columns: str, user_id: str, **eq) -> list[dict]:
    order = {"study_days": "day", "nps_feedback": "user_id"}.get(table, "id")
    page_size = 500
    rows = []
    while True:
        query = supabase.table(table).select(columns).eq("user_id", user_id)
        for key, value in eq.items():
            query = query.eq(key, value)
        page = query.order(order).range(len(rows), len(rows) + page_size - 1).execute().data or []
        rows.extend(page)
        if len(page) < page_size:
            return rows


def _rows(table: str, columns: str, user_id: str, **eq) -> list[dict]:
    try:
        return _user_rows(table, columns, user_id, **eq)
    except Exception as error:  # bảng chưa có thì bỏ qua phần đó
        log.warning("Không đọc được %s khi tính sao: %s", table, error)
        return []


def _ledger(user_id: str) -> list[dict] | None:
    """Sổ sao; None nếu chưa chạy supabase_stars.sql."""
    try:
        return _user_rows(LEDGER, "claim_key, stars, label, kind, created_at", user_id)
    except Exception as error:
        log.warning("Chưa đọc được sổ sao: %s", error)
        return None


def _flashcards_reviewed(user_id: str, today: date) -> int:
    start = datetime.combine(today, datetime.min.time(), tzinfo=VN)
    try:
        reviews = (
            supabase.table("flashcard_reviews").select("reviewed_at").eq("user_id", user_id)
            .gte("reviewed_at", start.isoformat()).lt("reviewed_at", (start + timedelta(days=1)).isoformat())
            .limit(FLASH_GOAL).execute().data or []
        )
        return len(reviews)
    except Exception as error:
        log.warning("Không đọc được flashcard_reviews khi tính sao: %s", error)
        return 0


def _percent(attempt: dict) -> float:
    total = attempt.get("total_questions") or 0
    if total:
        return 100.0 * float(attempt.get("correct_count") or 0) / float(total)
    return float(attempt.get("score") or 0)


def _runs(days: list[date]) -> list[tuple[date, int]]:
    """Các chuỗi ngày liên tục: (ngày cuối chuỗi, độ dài)."""
    runs: list[tuple[date, int]] = []
    for day in sorted(set(days)):
        if runs and day - runs[-1][0] == timedelta(days=1):
            runs[-1] = (day, runs[-1][1] + 1)
        else:
            runs.append((day, 1))
    return runs


def milestone_reward(length: int) -> int:
    """Sao thưởng khi chuỗi đạt đúng `length` ngày (0 nếu không phải mốc)."""
    for days, reward in MILESTONES:
        if length == days:
            return reward
    last = MILESTONES[-1][0]
    if length > last and (length - last) % 30 == 0:
        return EVERY_30
    return 0


def next_milestone(length: int) -> tuple[int, int]:
    n = length + 1
    while not milestone_reward(n):
        n += 1
    return n, milestone_reward(n)


def record_study_seconds(user_id: str, seconds: int, now: datetime | None = None) -> int | None:
    """Cộng giây học vào ngày hôm nay (giờ VN). Gọi từ nhịp "đang học"; lỗi thì bỏ qua, không chặn việc học."""
    now = now or datetime.now(timezone.utc)
    day = now.astimezone(VN).date().isoformat()
    try:
        # Hai buổi học có thể gửi nhịp cùng lúc. Chỉ cập nhật khi tổng đọc được còn đúng.
        for _ in range(4):
            rows = supabase.table("study_days").select("seconds").eq("user_id", user_id).eq("day", day).limit(1).execute().data or []
            previous = int(rows[0]["seconds"]) if rows else 0
            if seconds <= 0:
                return previous
            total = previous + seconds
            values = {"seconds": total, "updated_at": now.isoformat()}
            if rows:
                updated = supabase.table("study_days").update(values).eq("user_id", user_id).eq("day", day).eq("seconds", previous).execute()
                if updated.data:
                    return total
            else:
                try:
                    supabase.table("study_days").insert({"user_id": user_id, "day": day, **values}).execute()
                    return total
                except Exception as error:
                    if "23505" not in str(error):
                        raise
        log.warning("Không ghi được giây học do các nhịp cập nhật cùng lúc")
    except Exception as error:  # chưa chạy supabase_study_days.sql
        log.warning("Không ghi được giây học cho chuỗi: %s", error)
    return None


# ---------- học xong môn ----------

def _subjects_done(user_id: str, today: date) -> list[dict]:
    """Các môn (kế hoạch ôn thi) đã học xong trong SUBJECT_SHARE_DAYS ngày qua.

    Xong môn = mọi buổi học của kế hoạch đều completed (buổi chỉ completed khi đã nộp bài kiểm tra cuối buổi)
    và không còn bài kiểm tra lại / bài tổng hợp nào đang chờ làm.
    """
    plans = _rows("exam_plans", "id, title, subject_id", user_id)
    if not plans:
        return []
    topics = _rows("topics", "id, exam_plan_id", user_id)
    topic_plan = {str(t["id"]): str(t.get("exam_plan_id")) for t in topics if t.get("id")}
    by_plan: dict[str, list[dict]] = defaultdict(list)
    for row in _rows("study_sessions", "id, topic_id, status, completed_at, updated_at", user_id):
        plan_id = topic_plan.get(str(row.get("topic_id")))
        if plan_id:
            by_plan[plan_id].append(row)

    quizzes = _rows("quizzes", "id, exam_plan_id", user_id)
    quiz_plan = {str(q["id"]): str(q.get("exam_plan_id")) for q in quizzes if q.get("id")}
    busy_plans = set()
    for review in (_rows("review_plans", "status, retake_quiz_id, final_quiz_id", user_id) if RETAKE_REQUIRED else []):
        if review.get("status") in ACTIVE_REVIEW:
            for key in ("retake_quiz_id", "final_quiz_id"):
                if review.get(key) and quiz_plan.get(str(review[key])):
                    busy_plans.add(quiz_plan[str(review[key])])

    scores: dict[str, list[tuple[str, float]]] = defaultdict(list)
    for attempt in _rows("quiz_attempts", "quiz_id, score, correct_count, total_questions, submitted_at", user_id, status="submitted"):
        plan_id = quiz_plan.get(str(attempt.get("quiz_id")))
        if plan_id:
            scores[plan_id].append((str(attempt.get("submitted_at") or ""), _percent(attempt)))

    subjects = {str(r["id"]): r.get("name") or "" for r in _rows("subjects", "id, name", user_id) if r.get("id")}
    done = []
    for plan in plans:
        plan_id = str(plan["id"])
        sessions = by_plan.get(plan_id) or []
        if not sessions or plan_id in busy_plans or any(r.get("status") != "completed" for r in sessions):
            continue
        days = [d for d in (_day(r.get("completed_at") or r.get("updated_at")) for r in sessions) if d]
        if not days:
            continue
        finished = max(days)
        if (today - finished).days >= SUBJECT_SHARE_DAYS:
            continue
        marks = sorted(scores.get(plan_id) or [])
        done.append({
            "plan_id": plan_id,
            "name": subjects.get(str(plan.get("subject_id"))) or plan.get("title") or "Môn học",
            "sessions": len(sessions),
            "days": (finished - min(days)).days + 1,
            "avg_score": round(sum(m for _, m in marks) / len(marks)) if marks else None,
            "last_score": round(marks[-1][1]) if marks else None,
            "finished": finished.isoformat(),
            "days_left": SUBJECT_SHARE_DAYS - (today - finished).days,
        })
    return done


# ---------- tính nhiệm vụ ----------

def _facts(user_id: str, today: date) -> dict:
    sessions = _rows("study_sessions", "id, completed_at, updated_at", user_id, status="completed")
    session_days = [d for d in (_day(r.get("completed_at") or r.get("updated_at")) for r in sessions) if d]

    attempts = _rows("quiz_attempts", "id, score, correct_count, total_questions, submitted_at", user_id, status="submitted")
    quiz_days, good_days = [], []
    for row in attempts:
        day = _day(row.get("submitted_at"))
        if day:
            quiz_days.append(day)
            if is_pass(_percent(row)):
                good_days.append(day)

    flash_today = _flashcards_reviewed(user_id, today)

    seconds_by_day: dict[date, int] = defaultdict(int)
    for row in _rows("study_days", "day, seconds", user_id):
        try:
            seconds_by_day[date.fromisoformat(str(row.get("day"))[:10])] += int(row.get("seconds") or 0)
        except ValueError:
            continue
    streak_days = {d for d, sec in seconds_by_day.items() if sec >= STREAK_SECONDS} | set(session_days) | set(quiz_days)

    return {
        "subjects_done": _subjects_done(user_id, today),
        "session_today": session_days.count(today),
        "quiz_today": quiz_days.count(today),
        "good_today": good_days.count(today),
        "flash_today": flash_today,
        "today_seconds": seconds_by_day.get(today, 0),
        "streak_days": sorted(streak_days),
        "has_plan": bool(_rows("exam_plans", "id", user_id)),
        "feedback": any(r.get("submitted_at") for r in _rows("nps_feedback", "submitted_at", user_id)),
    }


def _tasks(f: dict, today: date, claimed: set[str]) -> tuple[list[dict], dict]:
    studied_today = today in f["streak_days"]
    progress = {
        "streak_day": (min(f["today_seconds"], STREAK_SECONDS) if not studied_today else STREAK_SECONDS, STREAK_SECONDS),
        "session": (min(f["session_today"], 1), 1),
        "quiz": (min(f["quiz_today"], 1), 1),
        "quiz_good": (min(f["good_today"], 1), 1),
        "flash": (min(f["flash_today"], FLASH_GOAL), FLASH_GOAL),
    }

    def entry(key, title, desc, stars, value, goal, claim_key, group, extra=None):
        done = value >= goal
        state = "claimed" if claim_key in claimed else "ready" if done else "todo"
        return {"key": key, "claim_key": claim_key, "group": group, "title": title, "desc": desc, "reward": stars,
                "state": state, "progress": {"value": value, "goal": goal}, **(extra or {})}

    day = today.isoformat()
    daily = [entry(k, t, d, s, *progress[k], f"{k}:{day}", "daily") for k, t, d, s in DAILY]
    done_count = sum(1 for t in daily if t["state"] != "todo")
    k, t, d, s = ALL_DONE
    daily.append(entry(k, t, d, s, done_count, len(DAILY), f"{k}:{day}", "daily"))

    # Mốc chuỗi của chuỗi hiện tại: mốc đã đạt mà chưa nhận thì hiện "Nhận"
    runs = _runs(f["streak_days"])
    current, start = 0, today
    if runs and runs[-1][0] in (today, today - timedelta(days=1)):
        current = runs[-1][1]
        start = runs[-1][0] - timedelta(days=current - 1)
    streak = []
    for n in range(1, current + 1):
        reward = milestone_reward(n)
        key = f"streak:{start.isoformat()}:{n}"
        if reward and key not in claimed:
            streak.append(entry("streak", f"Đạt mốc chuỗi {n} ngày", "Thưởng mốc chuỗi", reward, n, n, key, "streak"))
    goal, reward = next_milestone(current)
    if not streak:
        prev = max([0] + [m for m, _ in MILESTONES if m <= current])
        if current > MILESTONES[-1][0]:
            prev = goal - 30
        streak.append(entry("streak", f"Đạt mốc chuỗi {goal} ngày", "3 ngày +10 · 7 ngày +25 · 14 ngày +50 · 30 ngày +100",
                            reward, current - prev, goal - prev, f"streak:{start.isoformat()}:{goal}", "streak", {"next": goal}))

    once = [
        entry("first_plan", *ONCE[0][1:3], ONCE[0][3], int(f["has_plan"]), 1, "first_plan", "once"),
        entry("feedback", *ONCE[1][1:3], ONCE[1][3], int(f["feedback"]), 1, "feedback", "once"),
    ]
    # Học xong môn: đăng status chia sẻ thành tích lên Cộng đồng trong 7 ngày → +30
    for subject in f.get("subjects_done") or []:
        once.append(entry(
            "subject_done", f"Chia sẻ thành tích học xong môn {subject['name']}",
            f"Đăng status lên Cộng đồng · còn {subject['days_left']} ngày", SUBJECT_SHARE, 1, 1,
            f"subject_done:{subject['plan_id']}", "once", {"subject": subject},
        ))
    info = {"current": current, "start": start, "runs": runs, "studied_today": studied_today, "next": (goal, reward)}
    return daily + streak + once, info


def _next_on_calendar(current: int, today: date, studied_today: bool, goal: int, reward: int) -> dict:
    first = today + timedelta(days=1) if studied_today else today
    return {"date": (first + timedelta(days=goal - current - 1)).isoformat(), "length": goal, "stars": reward}


def compute(user_id: str, today: date | None = None) -> dict:
    today = today or _today()
    ledger = _ledger(user_id)
    claimed = {str(r.get("claim_key")) for r in ledger or []}
    f = _facts(user_id, today)
    tasks, info = _tasks(f, today, claimed)
    runs = info["runs"]

    milestones = []
    for end, length in runs:
        start = end - timedelta(days=length - 1)
        for n in range(1, length + 1):
            if milestone_reward(n) and start + timedelta(days=n - 1) >= today - timedelta(days=190):
                milestones.append({"date": (start + timedelta(days=n - 1)).isoformat(), "stars": milestone_reward(n), "label": f"Mốc chuỗi {n} ngày"})

    entries = sorted(ledger or [], key=lambda r: str(r.get("created_at") or ""), reverse=True)
    goal, reward = info["next"]
    return {
        "ready_ledger": ledger is not None,
        "balance": sum(int(r.get("stars") or 0) for r in ledger or []),
        "today": sum(int(r.get("stars") or 0) for r in entries if _day(r.get("created_at")) == today and int(r.get("stars") or 0) > 0),
        "ready": sum(1 for t in tasks if t["state"] == "ready"),
        "streak": info["current"],
        "best_streak": max((length for _, length in runs), default=0),
        "study_days": len(f["streak_days"]),
        "tasks": tasks,
        "history": [
            {"date": (_day(r.get("created_at")) or today).isoformat(), "kind": r.get("kind") or "", "stars": int(r.get("stars") or 0), "label": r.get("label") or ""}
            for r in entries[:60]
        ],
        "streak_seconds": STREAK_SECONDS,
        "today_seconds": f["today_seconds"],
        "studied_today": info["studied_today"],
        "calendar": {
            "days": [d.isoformat() for d in f["streak_days"] if d >= today - timedelta(days=190)],
            "milestones": milestones,
            "next": _next_on_calendar(info["current"], today, info["studied_today"], goal, reward),
        },
    }


def claim(user_id: str, claim_key: str, today: date | None = None) -> dict:
    today = today or _today()
    ledger = _ledger(user_id)
    if ledger is None:
        raise HTTPException(status_code=503, detail=SETUP_HINT)
    claimed = {str(r.get("claim_key")) for r in ledger}
    tasks, _ = _tasks(_facts(user_id, today), today, claimed)
    task = next((t for t in tasks if t["claim_key"] == claim_key), None)
    if not task:
        raise HTTPException(status_code=404, detail="Nhiệm vụ này đã hết hạn hoặc không tồn tại.")
    if task["state"] == "claimed":
        raise HTTPException(status_code=409, detail="Bạn đã nhận sao của nhiệm vụ này rồi.")
    if task["state"] != "ready":
        raise HTTPException(status_code=400, detail="Nhiệm vụ chưa hoàn thành.")
    try:
        supabase.table(LEDGER).insert({
            "user_id": user_id, "claim_key": claim_key, "stars": task["reward"], "kind": task["key"], "label": task["title"],
        }).execute()
    except Exception as error:  # trùng khoá (bấm 2 lần cùng lúc) → coi như đã nhận
        if "duplicate" in str(error).lower() or "23505" in str(error):
            raise HTTPException(status_code=409, detail="Bạn đã nhận sao của nhiệm vụ này rồi.")
        raise
    return {"stars": task["reward"], "title": task["title"], "summary": compute(user_id, today)}


class ClaimBody(BaseModel):
    claim_key: str = Field(min_length=1, max_length=120)


@router.get("")
def my_stars():
    try:
        return {"data": compute(current_user_id())}
    except Exception as error:
        log.exception("Không tính được sao")
        raise HTTPException(status_code=500, detail=f"Không tính được Sao Starly: {error}")


@router.post("/claim")
def claim_stars(body: ClaimBody):
    try:
        return {"data": claim(current_user_id(), body.claim_key)}
    except HTTPException:
        raise
    except Exception as error:
        log.exception("Không nhận được sao")
        raise HTTPException(status_code=500, detail=f"Không nhận được sao: {error}")


# ---------- giờ đọc bài (giữ chuỗi) ----------
# Trang Tài liệu gửi nhịp "đang đọc" mỗi PING_EVERY giây khi tab đang mở và người dùng có thao tác.
# Máy chủ tự đo khoảng cách giữa 2 nhịp (tối đa PING_MAX giây) nên không tự cộng giờ được.
PING_EVERY = 15
PING_MAX = 30
_last_ping: dict[str, datetime] = {}


@router.post("/study-ping")
def study_ping():
    user_id = current_user_id()
    now = datetime.now(timezone.utc)
    last = _last_ping.get(user_id)
    _last_ping[user_id] = now
    credited = 0
    if last is not None:
        gap = (now - last).total_seconds()
        if 0 < gap <= PING_MAX * 2:
            credited = int(min(gap, PING_MAX))
    record_study_seconds(user_id, credited, now)
    return {"credited_seconds": credited, "every": PING_EVERY}
