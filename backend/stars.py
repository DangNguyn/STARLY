"""
Sao Starly: nhiệm vụ hằng ngày, mốc chuỗi và sổ sao.

Cách hoạt động
- Tiến độ nhiệm vụ được TÍNH từ dữ liệu học thật (buổi học, bài kiểm tra, flashcard, giây học),
  nên không tự đánh dấu "xong" được.
- Làm xong thì nhiệm vụ chuyển sang "Nhận"; bấm Nhận mới ghi sao vào sổ `star_ledger`
  (chạy supabase_stars.sql). Mỗi khoá nhận một lần: nhiệm vụ ngày có ngày trong khoá nên
  qua 0:00 giờ Việt Nam là làm mới.
- Số sao = tổng sổ sao. Tiêu sao (mở đồ trong tủ đồ Starly) = ghi dòng âm vào cùng sổ,
  khoá "unlock:<món>" nên mỗi món chỉ mua một lần (POST /api/stars/unlock).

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

Chuỗi (2/12/2026): tính theo MỐC THỜI GIAN học thật, không theo ngày lịch. Mốc học = lúc một ngày đủ 30 giây học
(study_days.reached_at), lần học cuối trong ngày (updated_at), lúc hoàn thành buổi học, lúc nộp bài kiểm tra.
Hai mốc liên tiếp cách nhau quá 24 giờ thì chuỗi đứt. Độ dài chuỗi = số ngày (giờ VN) có học trong chuỗi.
Thẻ (đổi ở Khu đổi sao, cất vào túi): Đóng băng (tự dùng khi lỡ quá hạn, mỗi thẻ +24 giờ, giữ tối đa 2);
Khôi phục (người dùng bấm dùng trong 48 giờ sau khi chuỗi đứt, 1 lần mỗi 30 ngày: "use:streak.restore:<mốc>");
Ngày nghỉ phép (người dùng chọn một ngày trên lịch: "use:streak.leave:<ngày>", ngày đó không học vẫn giữ chuỗi).
Ngày được thẻ che không cộng vào độ dài chuỗi nên không sinh thêm sao mốc.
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

# Khu đổi sao. Món "unlock": mua một lần, khoá "unlock:<món>" (tên món = tên ảnh tủ đồ / phụ kiện nhà).
# Món dùng dần: khoá "buy:<món>:<phần riêng>" (thời điểm, ngày, tháng...).
SHOP = {
    "outfit.pajama": (100, "Đồ ngủ chuối"),
    "outfit.grad": (100, "Đồ tốt nghiệp"),
    "outfit.aodai": (100, "Áo dài, nón lá"),
    "house.rug": (40, "Thảm chuối"),
    "house.lights": (45, "Dây đèn lấp lánh"),
    "house.lamp": (50, "Đèn ngủ ngôi sao"),
    "house.tree": (50, "Cây chuối con"),
    "house.bag": (60, "Ghế lười"),
    "house.fish": (70, "Bể cá mini"),
    "streak.freeze": (50, "Đóng băng chuỗi"),
    "streak.leave": (80, "Ngày nghỉ phép"),
    "streak.restore": (100, "Khôi phục chuỗi"),
    "boost.double": (80, "Nhân đôi sao 24 giờ"),
    "voucher.10k": (500, "Phiếu giảm 10.000đ"),
}
UNLOCK = "unlock:"
BUY = "buy:"
USE = "use:"
LEAVE_AHEAD_DAYS = 60
CONSUMABLE = {"streak.freeze", "streak.leave", "streak.restore", "boost.double", "voucher.10k"}
FREEZE_MAX = 2
STREAK_WINDOW = timedelta(hours=24)
RESTORE_WINDOW = timedelta(hours=48)
RESTORE_EVERY = timedelta(days=30)
VOUCHER_VALUE = 10000
DOUBLE_WINDOW = timedelta(hours=24)  # thẻ Nhân đôi sao: hiệu lực 24 giờ kể từ lúc đổi (05/12/2026)


def restore_price(length: int) -> int:  # noqa: ARG001 - giá cố định (2/12/2026), giữ tham số cho chỗ gọi cũ
    return SHOP["streak.restore"][0]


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


def _moment(value) -> datetime | None:
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _study_day_rows(user_id: str) -> list[dict]:
    if _REACHED_COLUMN[0]:
        try:
            return _user_rows("study_days", "day, seconds, updated_at, reached_at", user_id)
        except Exception as error:
            if "reached_at" not in str(error):
                log.warning("Không đọc được study_days khi tính sao: %s", error)
                return []
            _REACHED_COLUMN[0] = False
    return _rows("study_days", "day, seconds, updated_at", user_id)


def _today() -> date:
    return datetime.now(VN).date()


def _user_rows(table: str, columns: str, user_id: str, **eq) -> list[dict]:
    order = {"study_days": "day", "nps_feedback": "user_id", "subject_feedback": "exam_plan_id"}.get(table, "id")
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


def double_until(ledger: list[dict] | None, now: datetime) -> datetime | None:
    """Thẻ Nhân đôi sao còn hiệu lực đến lúc nào (None nếu không có thẻ nào đang chạy)."""
    best = None
    for row in ledger or []:
        key = str(row.get("claim_key") or "")
        if not key.startswith(f"{BUY}boost.double:"):
            continue
        bought = _moment(row.get("created_at"))
        if bought is None:  # dòng cũ không có giờ: coi như đổi lúc đầu ngày ghi trong mã
            try:
                bought = datetime.fromisoformat(key[len(f"{BUY}boost.double:"):]).replace(tzinfo=VN)
            except ValueError:
                continue
        until = bought + DOUBLE_WINDOW
        if until > now and (best is None or until > best):
            best = until
    return best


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


_REACHED_COLUMN = [True]  # False khi chưa chạy SQL thêm cột study_days.reached_at


def record_study_seconds(user_id: str, seconds: int, now: datetime | None = None) -> int | None:
    """Cộng giây học vào ngày hôm nay (giờ VN). Gọi từ nhịp "đang học"; lỗi thì bỏ qua, không chặn việc học.
    Lúc tổng vượt STREAK_SECONDS thì ghi reached_at: mốc thời gian giữ chuỗi của ngày đó."""
    now = now or datetime.now(timezone.utc)
    day = now.astimezone(VN).date().isoformat()
    try:
        # Hai buổi học có thể gửi nhịp cùng lúc. Chỉ cập nhật khi tổng đọc được còn đúng.
        for _ in range(5):
            rows = supabase.table("study_days").select("seconds").eq("user_id", user_id).eq("day", day).limit(1).execute().data or []
            previous = int(rows[0]["seconds"]) if rows else 0
            if seconds <= 0:
                return previous
            total = previous + seconds
            values = {"seconds": total, "updated_at": now.isoformat()}
            if _REACHED_COLUMN[0] and previous < STREAK_SECONDS <= total:
                values["reached_at"] = now.isoformat()
            try:
                if rows:
                    updated = supabase.table("study_days").update(values).eq("user_id", user_id).eq("day", day).eq("seconds", previous).execute()
                    if updated.data:
                        return total
                else:
                    supabase.table("study_days").insert({"user_id": user_id, "day": day, **values}).execute()
                    return total
            except Exception as error:
                if "reached_at" in str(error) and "reached_at" in values:
                    _REACHED_COLUMN[0] = False  # chưa chạy SQL thêm cột: ghi như cũ
                    continue
                if rows or "23505" not in str(error):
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


# ---------- chuỗi 24 giờ ----------

def _gap_key(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _tokens(ledger: list[dict] | None) -> tuple[list[datetime], list[date], dict[str, datetime]]:
    """Thẻ đóng băng đã đổi (lúc đổi), ngày nghỉ phép đã chọn, khoảng trống đã dùng thẻ khôi phục (mốc → lúc dùng)."""
    freezes, leave_days, restores = [], [], {}
    for row in ledger or []:
        key, at = str(row.get("claim_key") or ""), _moment(row.get("created_at"))
        if not at:
            continue
        if key.startswith(BUY + "streak.freeze:"):
            freezes.append(at)
        elif key.startswith(USE + "streak.leave:"):
            try:
                leave_days.append(date.fromisoformat(key[len(USE + "streak.leave:"):]))
            except ValueError:
                continue
        elif key.startswith(USE + "streak.restore:"):
            restores[key[len(USE + "streak.restore:"):]] = at
    return sorted(freezes), sorted(set(leave_days)), restores


def _cards(ledger: list[dict] | None) -> dict:
    """Thẻ trong túi: đã đổi trừ đã dùng (khôi phục, nghỉ phép)."""
    keys = [str(r.get("claim_key") or "") for r in ledger or []]
    count = lambda prefix: sum(1 for k in keys if k.startswith(prefix))
    return {
        "restore": count(BUY + "streak.restore:") - count(USE + "streak.restore:"),
        "leave": count(BUY + "streak.leave:") - count(USE + "streak.leave:"),
    }


def streak_state(moments: list[datetime], ledger: list[dict] | None, now: datetime) -> dict:
    """Chuỗi theo mốc học thật: quá 24 giờ không có mốc mới là đứt (trừ khi có thẻ che).

    Trả: current (số ngày học của chuỗi đang sống), start, chains (mọi chuỗi: danh sách ngày học),
    frozen (ngày được thẻ che), last_at, deadline, freezes_left, leave_used, broken (chuỗi vừa đứt, nếu có).
    """
    freezes, leave_days, restores = _tokens(ledger)
    used_f: set[int] = set()

    def bridge(prev: datetime, until: datetime) -> tuple[datetime, bool, int, int]:
        deadline = prev + STREAK_WINDOW
        leave_n = 0
        for day in leave_days:  # ngày nghỉ phép bắt đầu trước hạn: hạn lùi thêm 24 giờ
            start = datetime.combine(day, datetime.min.time(), tzinfo=VN)
            if start + timedelta(days=1) > prev and start <= deadline:
                deadline += STREAK_WINDOW
                leave_n += 1
        restored = restores.get(_gap_key(prev))
        if restored:
            deadline = max(deadline, restored + STREAK_WINDOW)
        freeze_n = 0
        while until > deadline:  # đóng băng: tự dùng lúc tới hạn, thẻ phải có trước hạn
            idx = next((i for i, at in enumerate(freezes) if i not in used_f and at <= deadline), None)
            if idx is None:
                break
            used_f.add(idx)
            deadline += STREAK_WINDOW
            freeze_n += 1
        return deadline, until <= deadline, leave_n, freeze_n

    def vn(moment: datetime) -> date:
        return moment.astimezone(VN).date()

    points: list[datetime] = []
    for m in sorted(m for m in moments if m <= now + timedelta(minutes=5)):
        if not points or (m - points[-1]).total_seconds() > 1:
            points.append(m)

    chains: list[dict] = []
    cur: dict | None = None
    for m in points:
        if cur is None:
            cur = {"days": {vn(m)}, "frozen": set(), "last": m}
            continue
        _, ok, _, _ = bridge(cur["last"], m)
        if ok:
            gap = [vn(cur["last"]) + timedelta(days=k) for k in range(1, (vn(m) - vn(cur["last"])).days)]
            cur["frozen"] |= {d for d in gap if d not in cur["days"]}
            cur["days"].add(vn(m))
            cur["last"] = m
        else:
            chains.append(cur)
            cur = {"days": {vn(m)}, "frozen": set(), "last": m}

    state = {"current": 0, "start": None, "chains": [], "frozen": set(), "last_at": None, "deadline": None,
             "alive": False, "freezes_left": 0, "leave_used": False, "broken": None, "leave_days": leave_days}
    if cur is not None:
        deadline, alive, leave_n, _ = bridge(cur["last"], now)
        if alive:
            gap = [vn(cur["last"]) + timedelta(days=k) for k in range(1, (vn(now) - vn(cur["last"])).days)]
            cur["frozen"] |= {d for d in gap if d not in cur["days"]}
        chains.append(cur)
        state.update(last_at=cur["last"], deadline=deadline, alive=alive, leave_used=leave_n > 0)
        if alive:
            state.update(current=len(cur["days"]), start=min(cur["days"]))
        else:
            recent = [at for at in restores.values() if at > now - RESTORE_EVERY]
            length = len(cur["days"])
            state["broken"] = {
                "length": length, "gap": _gap_key(cur["last"]), "broke_at": deadline,
                "restore_until": deadline + RESTORE_WINDOW, "price": restore_price(length),
                "can_restore": now <= deadline + RESTORE_WINDOW and not recent,
                "reason": "" if not recent else "Mỗi 30 ngày chỉ khôi phục được 1 lần.",
            }
    state["chains"] = [sorted(c["days"]) for c in chains]
    for c in chains:
        state["frozen"] |= c["frozen"]
    state["freezes_left"] = len(freezes) - len(used_f)
    state["frozen"] -= set(leave_days)  # ngày nghỉ phép hiện mộc riêng trên lịch
    return state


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

    # Mốc học (để tính chuỗi 24 giờ): buổi xong, bài nộp, ngày đủ 30 giây (lúc đủ + lần học cuối)
    moments = [m for m in (_moment(r.get("completed_at") or r.get("updated_at")) for r in sessions) if m]
    moments += [m for m in (_moment(r.get("submitted_at")) for r in attempts) if m]
    seconds_by_day: dict[date, int] = defaultdict(int)
    day_rows = _study_day_rows(user_id)
    for row in day_rows:
        try:
            seconds_by_day[date.fromisoformat(str(row.get("day"))[:10])] += int(row.get("seconds") or 0)
        except ValueError:
            continue
    for row in day_rows:
        if int(row.get("seconds") or 0) >= STREAK_SECONDS:
            moments += [m for m in (_moment(row.get("reached_at")), _moment(row.get("updated_at"))) if m]
    streak_days = {d for d, sec in seconds_by_day.items() if sec >= STREAK_SECONDS} | set(session_days) | set(quiz_days)

    return {
        "subjects_done": _subjects_done(user_id, today),
        "session_today": session_days.count(today),
        "quiz_today": quiz_days.count(today),
        "good_today": good_days.count(today),
        "flash_today": flash_today,
        "today_seconds": seconds_by_day.get(today, 0),
        "streak_days": sorted(streak_days),
        "moments": sorted(moments),
        "has_plan": bool(_rows("exam_plans", "id", user_id)),
        "feedback": any(r.get("submitted_at") for r in _rows("subject_feedback", "submitted_at", user_id))
        or any(r.get("submitted_at") for r in _rows("nps_feedback", "submitted_at", user_id)),
    }


def _tasks(f: dict, today: date, claimed: set[str], st: dict | None = None) -> tuple[list[dict], dict]:
    st = st or streak_state(f.get("moments") or [], [], datetime.combine(today, datetime.min.time(), tzinfo=VN) + timedelta(hours=12))
    studied_today = today in f["streak_days"]
    progress = {
        "streak_day": (min(f["today_seconds"], STREAK_SECONDS) if not studied_today else STREAK_SECONDS, STREAK_SECONDS),
        "session": (min(f["session_today"], 1), 1),
        "quiz": (min(f["quiz_today"], 1), 1),
        "quiz_good": (min(f["good_today"], 1), 1),
        "flash": (min(f["flash_today"], FLASH_GOAL), FLASH_GOAL),
    }
    boost = 2 if f.get("double") else 1  # thẻ Nhân đôi sao: sao nhiệm vụ trong ngày ×2

    def entry(key, title, desc, stars, value, goal, claim_key, group, extra=None):
        done = value >= goal
        state = "claimed" if claim_key in claimed else "ready" if done else "todo"
        return {"key": key, "claim_key": claim_key, "group": group, "title": title, "desc": desc, "reward": stars,
                "state": state, "progress": {"value": value, "goal": goal}, **(extra or {})}

    day = today.isoformat()
    daily = [entry(k, t, d, s * boost, *progress[k], f"{k}:{day}", "daily", {"boosted": boost > 1}) for k, t, d, s in DAILY]
    done_count = sum(1 for t in daily if t["state"] != "todo")
    k, t, d, s = ALL_DONE
    daily.append(entry(k, t, d, s * boost, done_count, len(DAILY), f"{k}:{day}", "daily", {"boosted": boost > 1}))

    # Mốc chuỗi của chuỗi hiện tại (chuỗi 24 giờ): mốc đã đạt mà chưa nhận thì hiện "Nhận"
    current = st["current"]
    start = st["start"] or today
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
    info = {"current": current, "start": start, "chains": st["chains"], "studied_today": studied_today, "next": (goal, reward)}
    return daily + streak + once, info


def _next_on_calendar(current: int, today: date, studied_today: bool, goal: int, reward: int) -> dict:  # noqa: D401
    first = today + timedelta(days=1) if studied_today else today
    return {"date": (first + timedelta(days=goal - current - 1)).isoformat(), "length": goal, "stars": reward}


def _clock(today: date | None, now: datetime | None) -> tuple[date, datetime]:
    """Kiểm thử truyền `today` (ngày): coi như 12:00 trưa hôm đó, giờ VN."""
    if now is None:
        now = datetime.combine(today, datetime.min.time(), tzinfo=VN) + timedelta(hours=12) if today else datetime.now(timezone.utc)
    return today or now.astimezone(VN).date(), now


def _iso(value: datetime | None) -> str | None:
    return value.astimezone(timezone.utc).isoformat() if value else None


def vouchers(user_id: str, ledger: list[dict] | None = None) -> list[str]:
    """Phiếu giảm 10.000đ còn dùng được: đã mua bằng sao, chưa gắn với đơn gói đã trả / đang chờ trả."""
    ledger = _ledger(user_id) if ledger is None else ledger
    keys = [str(r.get("claim_key")) for r in ledger or [] if str(r.get("claim_key") or "").startswith(BUY + "voucher.10k:")]
    if not keys:
        return []
    try:
        orders = supabase.table("billing_orders").select("voucher, status, expires_at").in_("voucher", keys).execute().data or []
    except Exception:  # chưa chạy SQL thêm cột voucher: coi như chưa dùng
        orders = []
    now = datetime.now(timezone.utc)
    used = set()
    for order in orders:
        live = order.get("status") in ("paid", "review") or (
            order.get("status") == "pending" and (_moment(order.get("expires_at")) or now) > now)
        if live:
            used.add(order.get("voucher"))
    return sorted(k for k in keys if k not in used)


def _summary(user_id: str, today: date, now: datetime, ledger: list[dict] | None) -> dict:
    claimed = {str(r.get("claim_key")) for r in ledger or []}
    f = _facts(user_id, today)
    double_end = double_until(ledger, now)
    f["double"] = double_end is not None
    st = streak_state(f["moments"], ledger, now)
    tasks, info = _tasks(f, today, claimed, st)
    milestones = []
    for days in info["chains"]:
        for n, day in enumerate(days, start=1):
            if milestone_reward(n) and day >= today - timedelta(days=190):
                milestones.append({"date": day.isoformat(), "stars": milestone_reward(n), "label": f"Mốc chuỗi {n} ngày"})

    entries = sorted(ledger or [], key=lambda r: str(r.get("created_at") or ""), reverse=True)
    goal, reward = info["next"]
    broken = st["broken"]
    cards = _cards(ledger)
    shop = {item: price for item, (price, _name) in SHOP.items()}
    return {
        "ready_ledger": ledger is not None,
        "owned": sorted(key[len(UNLOCK):] for key in claimed if key.startswith(UNLOCK)),
        "shop": shop,
        "balance": sum(int(r.get("stars") or 0) for r in ledger or []),
        "today": sum(int(r.get("stars") or 0) for r in entries if _day(r.get("created_at")) == today and int(r.get("stars") or 0) > 0),
        "ready": sum(1 for t in tasks if t["state"] == "ready"),
        "streak": info["current"],
        "best_streak": max((len(days) for days in info["chains"]), default=0),
        "study_days": len(f["streak_days"]),
        "tasks": tasks,
        "history": [
            {"date": (_day(r.get("created_at")) or today).isoformat(), "kind": r.get("kind") or "", "stars": int(r.get("stars") or 0), "label": r.get("label") or ""}
            for r in entries[:60]
        ],
        "streak_seconds": STREAK_SECONDS,
        "today_seconds": f["today_seconds"],
        "studied_today": info["studied_today"],
        # Chuỗi 24 giờ: hạn chót tính từ lần học gần nhất; thẻ đóng băng tự dùng khi quá hạn
        "streak_clock": {
            "now": _iso(now), "last_at": _iso(st["last_at"]), "deadline": _iso(st["deadline"]) if st["alive"] else None,
            "window_hours": int(STREAK_WINDOW.total_seconds() // 3600),
            "freezes": st["freezes_left"], "freeze_max": FREEZE_MAX, "leave_used": st["leave_used"],
            # Thẻ trong túi (đổi ở Khu đổi sao, bấm dùng ở Nhật ký) và các ngày đã chọn nghỉ phép
            "restores": cards["restore"], "leaves": cards["leave"],
            "leave_days": [d.isoformat() for d in st["leave_days"] if d >= today - timedelta(days=190)],
            "broken": None if not broken else {
                "length": broken["length"], "broke_at": _iso(broken["broke_at"]), "restore_until": _iso(broken["restore_until"]),
                "price": broken["price"], "can_restore": broken["can_restore"], "reason": broken["reason"],
            },
        },
        "double_today": f["double"],
        "double_until": _iso(double_end) if double_end else None,
        "vouchers": len(vouchers(user_id, ledger)),
        "voucher_value": VOUCHER_VALUE,
        "voucher_month": f"{BUY}voucher.10k:{today.strftime('%Y-%m')}" in claimed,
        "calendar": {
            "days": [d.isoformat() for d in f["streak_days"] if d >= today - timedelta(days=190)],
            "frozen": sorted(d.isoformat() for d in st["frozen"] if d >= today - timedelta(days=190)),
            "milestones": milestones,
            "next": _next_on_calendar(info["current"], today, info["studied_today"], goal, reward),
        },
    }


def compute(user_id: str, today: date | None = None, now: datetime | None = None) -> dict:
    today, now = _clock(today, now)
    return _summary(user_id, today, now, _ledger(user_id))


def streak_status(user_id: str, now: datetime | None = None) -> dict:
    """Cho thư nhắc: chuỗi đang sống, hạn chót, số thẻ đóng băng."""
    today, now = _clock(None, now)
    ledger = _ledger(user_id)
    f = _facts(user_id, today)
    st = streak_state(f["moments"], ledger, now)
    return {"current": st["current"], "alive": st["alive"], "deadline": st["deadline"], "last_at": st["last_at"], "freezes": st["freezes_left"]}


def claim(user_id: str, claim_key: str, today: date | None = None, now: datetime | None = None) -> dict:
    today, now = _clock(today, now)
    ledger = _ledger(user_id)
    if ledger is None:
        raise HTTPException(status_code=503, detail=SETUP_HINT)
    claimed = {str(r.get("claim_key")) for r in ledger}
    f = _facts(user_id, today)
    f["double"] = double_until(ledger, now) is not None
    tasks, _ = _tasks(f, today, claimed, streak_state(f["moments"], ledger, now))
    task = next((t for t in tasks if t["claim_key"] == claim_key), None)
    if not task:
        raise HTTPException(status_code=404, detail="Nhiệm vụ này đã hết hạn hoặc không tồn tại.")
    if task["state"] == "claimed":
        raise HTTPException(status_code=409, detail="Bạn đã nhận sao của nhiệm vụ này rồi.")
    if task["state"] != "ready":
        raise HTTPException(status_code=400, detail="Nhiệm vụ chưa hoàn thành.")
    label = task["title"] + (" (×2)" if task.get("boosted") else "")
    try:
        supabase.table(LEDGER).insert({
            "user_id": user_id, "claim_key": claim_key, "stars": task["reward"], "kind": task["key"], "label": label,
        }).execute()
    except Exception as error:  # trùng khoá (bấm 2 lần cùng lúc) → coi như đã nhận
        if "duplicate" in str(error).lower() or "23505" in str(error):
            raise HTTPException(status_code=409, detail="Bạn đã nhận sao của nhiệm vụ này rồi.")
        raise
    return {"stars": task["reward"], "title": task["title"], "summary": compute(user_id, today, now)}


def unlock(user_id: str, item: str, today: date | None = None, now: datetime | None = None) -> dict:
    """Đổi sao lấy một món ở Khu đổi sao: ghi dòng âm vào sổ. Món mở khoá: một lần; thẻ: theo luật từng loại."""
    today, now = _clock(today, now)
    if item not in SHOP:
        raise HTTPException(status_code=404, detail="Món này không bán bằng sao.")
    price, name = SHOP[item]
    ledger = _ledger(user_id)
    if ledger is None:
        raise HTTPException(status_code=503, detail=SETUP_HINT)
    claimed = {str(r.get("claim_key")) for r in ledger}
    label = f"Mở {name}"
    if item not in CONSUMABLE:
        key = UNLOCK + item
        if key in claimed:
            raise HTTPException(status_code=409, detail=f"Bạn đã mở {name} rồi.")
    else:
        f = _facts(user_id, today)
        st = streak_state(f["moments"], ledger, now)
        key = f"{BUY}{item}:{_gap_key(now)}"
        label = f"Đổi {name}"
        if item == "streak.freeze" and st["freezes_left"] >= FREEZE_MAX:
            raise HTTPException(status_code=409, detail=f"Bạn đang giữ đủ {FREEZE_MAX} thẻ Đóng băng chuỗi.")
        if item == "streak.restore":
            label = "Đổi thẻ Khôi phục chuỗi"
        if item == "streak.leave":
            label = "Đổi thẻ Ngày nghỉ phép"
        if item == "boost.double":
            active = double_until(ledger, now)
            if active:
                raise HTTPException(status_code=409, detail=f"Thẻ Nhân đôi sao đang chạy tới {active.astimezone(VN).strftime('%H:%M %d/%m')}.")
            key = f"{BUY}boost.double:{now.astimezone(VN).strftime('%Y-%m-%dT%H:%M')}"
        if item == "voucher.10k":
            key = f"{BUY}voucher.10k:{today.strftime('%Y-%m')}"
            if key in claimed:
                raise HTTPException(status_code=409, detail="Mỗi tháng chỉ đổi được 1 phiếu giảm giá.")
    balance = sum(int(r.get("stars") or 0) for r in ledger)
    if balance < price:
        raise HTTPException(status_code=400, detail=f"Bạn cần {price} sao để đổi {name}, hiện có {balance} sao.")
    try:
        supabase.table(LEDGER).insert({
            "user_id": user_id, "claim_key": key, "stars": -price, "kind": "unlock", "label": label,
        }).execute()
    except Exception as error:  # bấm 2 lần cùng lúc: khoá trùng → đã đổi rồi
        if "duplicate" in str(error).lower() or "23505" in str(error):
            raise HTTPException(status_code=409, detail=f"Bạn đã đổi {name} rồi.")
        raise
    # Đổi 2 món cùng lúc có thể làm sao âm: kiểm tra lại, âm thì trả lại món vừa đổi
    after = _ledger(user_id) or []
    if sum(int(r.get("stars") or 0) for r in after) < 0:
        supabase.table(LEDGER).delete().eq("user_id", user_id).eq("claim_key", key).execute()
        raise HTTPException(status_code=400, detail=f"Không đủ sao để đổi {name}.")
    return {"item": item, "price": price, "name": name, "summary": compute(user_id, today, now)}


def use_card(user_id: str, item: str, day: date | None = None, today: date | None = None, now: datetime | None = None) -> dict:
    """Dùng thẻ trong túi: khôi phục chuỗi vừa đứt, hoặc chọn một ngày nghỉ phép trên lịch. Ghi dòng 0 sao vào sổ."""
    today, now = _clock(today, now)
    ledger = _ledger(user_id)
    if ledger is None:
        raise HTTPException(status_code=503, detail=SETUP_HINT)
    cards = _cards(ledger)
    claimed = {str(r.get("claim_key")) for r in ledger}
    if item == "streak.restore":
        if cards["restore"] <= 0:
            raise HTTPException(status_code=400, detail="Bạn chưa có thẻ Khôi phục chuỗi. Đổi thẻ ở Khu đổi sao nhé.")
        st = streak_state(_facts(user_id, today)["moments"], ledger, now)
        broken = st["broken"]
        if not broken:
            raise HTTPException(status_code=400, detail="Chuỗi của bạn vẫn đang giữ, chưa cần khôi phục. Thẻ vẫn nằm trong túi.")
        if not broken["can_restore"]:
            raise HTTPException(status_code=400, detail=broken["reason"] or "Chuỗi đã đứt quá 48 giờ nên không khôi phục được nữa.")
        key, label = f"{USE}streak.restore:{broken['gap']}", f"Dùng thẻ khôi phục chuỗi {broken['length']} ngày"
    elif item == "streak.leave":
        if cards["leave"] <= 0:
            raise HTTPException(status_code=400, detail="Bạn chưa có thẻ Ngày nghỉ phép. Đổi thẻ ở Khu đổi sao nhé.")
        if day is None or day < today or day > today + timedelta(days=LEAVE_AHEAD_DAYS):
            raise HTTPException(status_code=400, detail=f"Chọn hôm nay hoặc một ngày trong {LEAVE_AHEAD_DAYS} ngày tới.")
        key, label = f"{USE}streak.leave:{day.isoformat()}", f"Nghỉ phép ngày {day.strftime('%d/%m')}"
        if key in claimed:
            raise HTTPException(status_code=409, detail="Ngày này đã là ngày nghỉ phép rồi.")
    else:
        raise HTTPException(status_code=404, detail="Thẻ này không dùng được.")
    try:
        supabase.table(LEDGER).insert({"user_id": user_id, "claim_key": key, "stars": 0, "kind": "use", "label": label}).execute()
    except Exception as error:
        if "duplicate" in str(error).lower() or "23505" in str(error):
            raise HTTPException(status_code=409, detail="Thẻ này đã được dùng rồi.")
        raise
    return {"item": item, "summary": compute(user_id, today, now)}


class UseBody(BaseModel):
    item: str = Field(min_length=1, max_length=40)
    day: date | None = None


class UnlockBody(BaseModel):
    item: str = Field(min_length=1, max_length=60)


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


@router.post("/unlock")
def unlock_item(body: UnlockBody):
    try:
        return {"data": unlock(current_user_id(), body.item)}
    except HTTPException:
        raise
    except Exception as error:
        log.exception("Không mở được món bằng sao")
        raise HTTPException(status_code=500, detail=f"Không mở được: {error}")


@router.post("/use")
def use_star_card(body: UseBody):
    try:
        return {"data": use_card(current_user_id(), body.item, body.day)}
    except HTTPException:
        raise
    except Exception as error:
        log.exception("Không dùng được thẻ")
        raise HTTPException(status_code=500, detail=f"Không dùng được thẻ: {error}")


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
