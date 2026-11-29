"""
Chuyển các buổi ôn bị kẹt ở vòng lặp cũ sang luồng L4. MẶC ĐỊNH CHỈ IN RA, không ghi gì.

    python migrate_failed_retakes.py           # xem trước
    python migrate_failed_retakes.py --apply   # ghi thật (chỉ khi chủ dự án đồng ý)

Trước khi chạy SQL L4 (supabase_flow_l4.sql), bài kiểm tra lại < 80% đưa buổi ôn về "pending"
để làm lại chính bài đó. Script tìm buổi ôn "pending"/"in_progress" mà lượt nộp mới nhất của
bài kiểm tra lại < 80%, tạo bài tổng hợp 20 câu và chuyển sang "final_required" (khoá kế hoạch),
giống hệt nhánh 14.1 trong submit_quiz_attempt.
"""

import argparse

import main
from auth import acting_as
from score_rules import is_pass
from supabase_client import supabase


def find_stuck_plans() -> list[dict]:
    plans = (
        supabase.table("review_plans")
        .select("id, user_id, status, retake_quiz_id, final_quiz_id, review_items")
        .in_("status", ["pending", "in_progress"])
        .not_.is_("retake_quiz_id", "null")
        .execute()
    ).data or []
    stuck = []
    for plan in plans:
        if plan.get("final_quiz_id"):
            continue
        attempts = (
            supabase.table("quiz_attempts")
            .select("id, score, submitted_at")
            .eq("quiz_id", str(plan["retake_quiz_id"]))
            .eq("status", "submitted")
            .order("submitted_at", desc=True)
            .limit(1)
            .execute()
        ).data or []
        if attempts and not is_pass(attempts[0].get("score") or 0):
            stuck.append({**plan, "last_score": attempts[0].get("score")})
    return stuck


def migrate(plan: dict) -> str:
    with acting_as(str(plan["user_id"])):
        final_quiz_id = main._create_final_quiz(plan, plan["retake_quiz_id"])
        try:
            (
                supabase.table("review_plans")
                .update({
                    "status": "final_required",
                    "final_quiz_id": final_quiz_id,
                    # Phải ôn lại (câu hỏi lồng) trước khi mở bài tổng hợp
                    "review_study_started_at": None,
                    "review_study_last_activity_at": None,
                    "review_study_seconds": 0,
                    "review_study_completed_at": None,
                })
                .eq("id", str(plan["id"]))
                .execute()
            )
        except Exception:
            supabase.table("quiz_questions").delete().eq("quiz_id", final_quiz_id).execute()
            supabase.table("quizzes").delete().eq("id", final_quiz_id).execute()
            raise
    return final_quiz_id


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="ghi thật vào Supabase")
    args = parser.parse_args()

    stuck = find_stuck_plans()
    print(f"{len(stuck)} buổi ôn đã trượt bài kiểm tra lại nhưng chưa có bài tổng hợp:")
    for plan in stuck:
        topic = next((item.get("topic_name") for item in plan.get("review_items") or [] if isinstance(item, dict)), "")
        print(f"  - {plan['id']} · {plan['status']} · lần gần nhất {plan['last_score']}% · {topic}")
    if not args.apply:
        print("Chế độ xem trước: chưa ghi gì. Thêm --apply để chuyển sang final_required.")
    else:
        for plan in stuck:
            print(f"  ✓ {plan['id']} → final_required, bài tổng hợp {migrate(plan)}")
