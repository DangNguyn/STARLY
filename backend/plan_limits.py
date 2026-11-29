"""Mức trần mỗi môn (chốt 29/11/2026), cùng công thức với frontend/src/lib/plan-limits.ts."""

MAX_SESSIONS = 50
MAX_SESSIONS_PER_DAY = 4
MAX_HOURS_PER_DAY = 4
REVIEW_SHARE = 0.2  # chừa thời gian ôn lại, làm lại bài kiểm tra
SESSION_MAX_CHARS = 11_250  # buổi 60 phút


def session_cap(study_days: int) -> int:
    """Số buổi tối đa của môn: 50, và không quá 4 buổi mỗi ngày học."""
    return max(1, min(MAX_SESSIONS, max(0, study_days) * MAX_SESSIONS_PER_DAY))


def new_material_hours(study_days: int, daily_hours: float) -> float:
    return min(MAX_SESSIONS, study_days * min(MAX_HOURS_PER_DAY, daily_hours) * (1 - REVIEW_SHARE))


def fits(total_chars: int, study_days: int, daily_hours: float) -> bool:
    if total_chars <= 0 or study_days <= 0 or daily_hours <= 0:
        return True
    return total_chars / SESSION_MAX_CHARS <= new_material_hours(study_days, daily_hours) + 1e-9
