# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

StudyPilot: web ôn thi cho sinh viên. Người dùng tạo kế hoạch theo ngày thi, tải giáo trình lên, AI chia thành các buổi học ngắn (tóm tắt có câu hỏi lồng), cuối buổi làm quiz, phần yếu được ôn lại theo lịch, nhắc qua email. Trả lời người dùng bằng tiếng Việt.

## Quy trình làm việc (chủ dự án đã chốt)

- Sửa thẳng trên nhánh `main` ở thư mục gốc. Không tạo nhánh, không dùng worktree, chỉ chạy một bản web.
- Thư mục gốc thường có thay đổi chưa commit (kể cả đã staged) của chủ dự án: không đụng vào. Commit kèm danh sách file: `git commit -m "..." -- <các file của mình>`; file mới phải `git add` trước.
- Với yêu cầu sửa lớn: phân tích, đưa kế hoạch (file, cách sửa, rủi ro, cách kiểm tra), dừng chờ "duyệt" rồi mới code. Việc giao diện: đưa demo để duyệt trước.
- Đặc tả chuẩn: `/Users/huy/Desktop/KHỞI NGHIỆP ĐMST/StudyPilot_Feature_Flow_Spec.md` (F1–F6) và bộ prompt sửa lỗi `StudyPilot_Fix_Prompts.md` cùng thư mục (P1–P9). Chỗ đặc tả chưa rõ thì hỏi, không tự quyết.
- Giao diện: các dòng chữ + nút phải thẳng hàng (lưới cột cố định, nút cùng bề rộng, mỗi ý thông tin một dòng). Tự chụp màn hình kiểm tra trước khi báo xong.

## Lệnh

Backend (FastAPI, Python 3.13, venv ở `backend/.venv-macos`, cấu hình `backend/.env` theo `.env.example`):

```bash
cd backend && .venv-macos/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --reload
cd backend && .venv-macos/bin/python test_session_completion.py   # Supabase giả trong bộ nhớ
cd backend && .venv-macos/bin/python test_grading.py
```

Frontend (Next.js 16, React 19, Tailwind 4):

```bash
cd frontend && npm run dev            # cổng 3000
cd frontend && ./node_modules/.bin/tsc --noEmit -p .
cd frontend && npm run lint
cd frontend && node src/lib/study-calendar.test.ts   # kiểm thử .ts chạy thẳng bằng node (đã loại khỏi tsc)
```

- Không có bộ kiểm thử chung (pytest/jest): mỗi file `test_*.py` / `*.test.ts` là script assert, chạy riêng. `test_claude.py`, `test_gemini.py`, `test_groq.py` gọi API thật.
- Lỗi `tsc` thiếu `@supabase/supabase-js` và 2 lỗi lint set-state-in-effect ở `quiz-results` là lỗi có sẵn.
- Frontend phải chạy ở `localhost:3000` (CORS backend chỉ cho origin này) và backend ở cổng 8000 (vài trang gọi cứng `http://127.0.0.1:8000`, còn lại dùng `NEXT_PUBLIC_API_URL`).
- Cấu hình chạy cho khung trình duyệt của app: `.claude/launch.json` (`backend-main`).
- `frontend/AGENTS.md`: Next.js bản này có thay đổi phá vỡ; đọc `node_modules/next/dist/docs/` trước khi dùng API Next lạ.

## Kiến trúc

**Backend** gần như nằm trọn trong `backend/main.py` (~11.000 dòng, tìm theo tên hàm/endpoint, đừng tin số dòng). Router tách riêng: `email_notifications.py` (cài đặt email + bộ lập lịch gửi thư chạy nền, khởi động ở sự kiện startup, cài đặt lưu file `notification_settings.json`), `mindmaps.py`. AI: **mọi tính năng chỉ dùng Haiku `claude-haiku-5-5`, cố định trong `claude_client.py`, không đọc model từ .env, không dùng Sonnet/Opus** (chủ dự án chốt 29/11/2026; test `test_claude_usage.py`). Hai mức `tier` chỉ khác độ suy nghĩ: việc nặng (`CLAUDE_MODEL_HEAVY` = Haiku, nhận diện chương + tóm tắt trong `document_analyzer.py`; soạn bài lưu đệm hướng dẫn cố định `cache_system=True`, bài đầu chạy một mình rồi các bài sau song song đọc đệm; đầu/chân trang lặp bị bỏ trước khi gửi AI `strip_running_lines`; trần 100 trang/slide có chữ mỗi file `MAX_TEXT_PAGES`, 300 trang mỗi môn `MAX_PLAN_TEXT_PAGES` (tối đa 5 file); Word không có số trang nên `count_text_pages` tính 2.500 ký tự = 1 trang (chỉ để đếm, đoạn chia gửi AI giữ nguyên, không ghi "Trang N"); thư viện dùng chung: cùng nội dung + ngôn ngữ thì `analyze_document_with_claude` trả kết quả đã lưu (`.outline_cache/analysis`, tăng `ANALYSIS_VERSION` khi đổi prompt soạn bài, test `test_analysis_library.py`); thống kê `ai_usage` ghi đúng model thật), việc nhẹ (`CLAUDE_MODEL_LIGHT`, `tier="light"`, effort low: câu hỏi lồng, quiz, bài kiểm tra lại, đánh giá, nhận xét sau nộp, mindmap; văn bản qua `ai_text.generate_light_text`, lỗi thì rơi về Groq), Groq miễn phí (Claude lỗi thì các việc nhẹ tự chuyển sang Groq, nhưng tài liệu mới bị chặn và bước đọc tài liệu KHÔNG còn dự phòng Groq: Claude lỗi giữa chừng → 503, trang tạo kế hoạch gọi `DELETE /api/exam-plans/{id}/abandon` (chỉ xoá kế hoạch chưa có buổi học) để không để lại kế hoạch rỗng; bài AI để trống chương lấy chương bài liền trước (`fill_missing_chapters`, test `test_outline_chapters.py`, `test_abandon_plan.py`); `claude_health()` trong `claude_client.py` gọi `models.retrieve` có cache, `_require_claude()` ở preview-outline/upload/analyze trả 503, `GET /api/ai-status` để trang tạo kế hoạch hỏi trước khi tạo môn/kế hoạch, khởi động backend in cảnh báo; flashcard trước rồi `flashcard_quality.cards_look_ok`, không đạt thì Haiku; ghép câu hỏi-bài; dự phòng). File: `claude_client.py`, `groq_client.py`, `attempt_assessment.py` (đánh giá bài làm), `practice_questions.py` (câu hỏi lồng), `grading.py`. Cơ sở dữ liệu Supabase (Postgres) qua `supabase_client.py`; repo không có file schema (chỉ `supabase_grants.sql`).

**Một người dùng cố định:** mọi truy vấn lọc theo `DEMO_USER_ID` trong `.env`; `frontend/src/lib/current-user.ts` tương ứng. Đăng nhập nhiều tài khoản là việc của P8.

**Chuỗi dữ liệu chính:** `exam_plans` → `topics` (có `hierarchy` chương > mục) → `study_sessions` (`source_chunk_ids` trỏ `material_chunks`) → `quizzes` (quiz gốc có `study_session_id`; quiz làm lại có `study_session_id = null`) → `quiz_attempts` → `quiz_assessments` → `review_plans` (`retake_quiz_id`, `status`, `review_items[].review_date` là ngày ôn người dùng chọn, `origin_session_id`).

**Quy tắc nghiệp vụ đã chốt (20/11/2026):**
- `study_sessions.status`: `scheduled` → `in_progress` (đã vào học / trả lời câu hỏi lồng, quiz mở) → `completed` chỉ khi nộp quiz gốc (`_mark_session_completed_by_quiz` trong `submit_quiz_attempt`). `POST /complete` luôn trả 400.
- Cổng sang buổi kế tiếp (`_has_passed_session_quiz`/`_is_study_session_unlocked`, dùng ở `/start`, chi tiết buổi, danh sách buổi, `practice-complete`): các ngày trước phải `completed`, không xét điểm.
- Ngưỡng: <50 yếu (bài làm lại có điền khuyết, `retake_mode_for_score`), 50–79 cần củng cố, ≥80 đạt. Ngưỡng còn rải rác nhiều nơi (P4 sẽ gom). Dưới 80%: `submit` tự tạo review plan + quiz làm lại, người dùng **bắt buộc** chọn ngày ôn (`POST /api/review-plans/{id}/review-date`, từ hôm nay đến trước ngày thi, được trùng ngày có lịch học). Quiz làm lại mở sau khi trả lời câu hỏi lồng (`practice-complete` đặt review plan `in_progress`); đạt ≥80 thì review plan `completed`.
- Câu hỏi lồng không chấm điểm.
- Ngôn ngữ nội dung theo kế hoạch: `exam_plans.content_language` (`vi`/`en`, chọn lúc tạo kế hoạch). Mọi prompt AI (tóm tắt, câu hỏi lồng, quiz, bài kiểm tra lại, đánh giá, flashcard, mindmap) chèn `language_rule()` từ `backend/content_language.py`. Điền khuyết (27/11/2026, áp dụng mọi tài liệu): `correct_answer` là danh sách 3-6 đáp án chấp nhận (gồm đồng nghĩa). `fill_blank_match` trả `exact`/`close`/None: bỏ qua hoa/thường, dấu câu, gạch nối, gõ không dấu; `close` = sai 1 ký tự (đáp án ≥6 chữ) hoặc 2 ký tự (≥12), thêm/bớt chữ phụ (`_FILLER_WORDS`) hoặc chữ lặp quanh chỗ trống; gõ có dấu thì phải đúng dấu. Câu quy tắc chấm sai được `fill_blank_ai.py` (Haiku, lỗi thì Groq, quá 15 giây bỏ qua) xét đồng nghĩa lúc nộp. API kết quả trả `close_match`, trang kết quả hiện "Đúng · gần đúng". Bài đã nộp không chấm lại. Test: `test_fill_blank.py`.

**Frontend** (`frontend/src`, alias `@/*`): App Router, các trang là client component gọi thẳng API backend.
- `app/study-plans/[planId]`: trang kế hoạch (mục Hôm nay, Sắp tới, lịch tháng `components/study-calendar.tsx` + `lib/study-calendar.ts`, mức ưu tiên ôn `lib/review-urgency.ts`).
- `app/study-materials` (alias `app/materials`): trang tóm tắt có câu hỏi lồng; môn từ 2 chương có hàng Chương ("Tất cả" = thanh ngày học, một chương = các bài/phần của chương ghi tên bài + ngày, bấm mở đúng ngày và phần; mặc định chương của ngày đang xem); mọi nút Vào học / Vào ôn / Xem lại dẫn tới `/materials?subject=&session=&mode=learn|review|revisit` (`components/session-mode.tsx`). `app/study-sessions/[id]` chỉ còn chuyển hướng.
- `app/quiz-results/[attemptId]`: kết quả, câu sai (`components/wrong-answer-review.tsx`), hộp chọn ngày ôn bắt buộc.
- Thiết kế (concept "Kẹo bông" theo Starly, 2/12/2026): token màu `--sp-*` trong `app/globals.css` (tên cũ giữ nguyên: `--sp-purple` nay là chàm #4a4fb8, `--sp-peri` xanh dừa nhạt, hồng `--sp-pink`, vàng chuối `--sp-yellow`, đỏ `--sp-red*` cho mức khẩn/hôm nay; không viết mã tím cứng), viền 2px + bóng lệch (`sp-card-pop`, `sp-btn-primary`), font Baloo 2 (tiêu đề, biến `--font-sp-display`), Be Vietnam Pro (chữ), Playfair italic (`sp-accent`). Không còn nền động (2/12/2026: đã xoá `study-backdrop.tsx`, `lib/bg-motion.ts` và công tắc "Hiệu ứng nền" ở Cài đặt); nền chỉ là màu giấy chấm của body.
- Tổng quan (`app/page.tsx`): hàng chọn môn `SubjectTabs` điều khiển MỌI thẻ (kế hoạch, Hôm nay học gì, Cần ôn lại thêm, Sắp tới); chỉ lời chào tóm tắt việc của mọi môn. Hàng việc theo lưới cố định 64px | nội dung | nút 168px.

## Phần gộp từ bản StudyPilot của Đăng Nguyên (21/11/2026)

- **Đăng nhập thật bằng Supabase Auth (chỉ ở frontend):** `components/auth-provider.tsx`, `lib/auth.ts`, trang `/login` `/register` `/reset-password` (`components/auth-screen.tsx`, giao diện cuốn sách), mã 6 số qua Gmail, nút Google. `AppShell` chặn trang khi chưa đăng nhập. Cần `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` trong `frontend/.env.local`. **Backend vẫn dùng `DEMO_USER_ID`** (dữ liệu chưa tách theo tài khoản, vẫn là việc của P8).
- **Màn hình chào sau đăng nhập:** `components/login-splash.tsx`.
- **Trang Cài đặt `/settings`:** tên, ảnh đại diện (khung căn chỉnh `components/avatar-cropper.tsx`, lưu Supabase Storage bucket `avatars`), đổi mật khẩu, giờ nhắc học, ngôn ngữ. Tuỳ chọn lưu ở `user_metadata` với tiền tố `sp_` (`sp_name`, `sp_avatar`, `sp_reminder`, `sp_language`). Giờ nhắc học chưa nối với bộ gửi thư.
- **Đa ngôn ngữ Việt/Anh:** `lib/i18n.ts` (`tx("câu tiếng Việt", [biến])`, `currentLocale()`), bản dịch `lib/i18n-en.ts` (khoá là câu tiếng Việt). Chữ mới trên giao diện phải bọc `tx(...)` và thêm bản dịch. Ngôn ngữ đọc từ localStorage `sp-lang` lúc tải trang, đổi thì tải lại trang. `lib/review-urgency.ts` dùng `globalThis.__spTx` để vẫn chạy được bằng `node`.
- `AppShell` chỉ vẽ nội dung sau khi hydrate (tránh lệch máy chủ/trình duyệt); `next.config.ts` đặt `instantInsights.validationLevel = "manual-warning"`.
- **Flashcards (21/11/2026):** bỏ 4 ô chấm mức nhớ, thay bằng vuốt thẻ: vuốt phải = đã nhớ (rating 3), vuốt trái = chưa nhớ (rating 1), phím ← → và Space. Có **bộ thẻ tự tải tài liệu lên, không cần kế hoạch ôn thi**: router `backend/flashcard_decks.py` (`POST/GET /api/flashcard-decks`, `DELETE /api/flashcard-decks/{id}`), thẻ lưu chung bảng `flashcards` với `deck_id` (để trống `topic_id`). Cần chạy SQL "Bộ flashcard tự tải lên" trong `backend/supabase_grants.sql`.

## Việc còn lại theo bộ prompt

Đã xong P1 (buổi hoàn thành gắn với quiz) và phần lịch/ôn lại. Còn: P8 đăng nhập đa người dùng → P2 Email A nhắc 19h (gồm buổi ôn có `review_date` hôm nay chưa xong) → P3 Email B (bỏ qua phần yếu đã có ngày ôn sắp tới) → P4 gom ngưỡng → ~~P5 cảnh báo thiếu thời gian~~ (xong 28/11) → P6 trích nguồn → P7 ẩn flashcards/mindmap/Pro → P9 kiểm tra toàn luồng.


## Mỗi tài khoản một bộ dữ liệu (11/2026)
- Frontend: `src/lib/api-auth.ts` bọc `window.fetch`, tự gắn `Authorization: Bearer <Supabase access token>` cho mọi request tới backend `/api/*` (cài trong `auth-provider.tsx`). Token hết hạn → refresh rồi thử lại 1 lần.
- Backend: `auth.py` (middleware xác thực token qua Supabase `/auth/v1/user`, cache 5 phút) → `current_user_id()` thay cho `DEMO_USER_ID` cũ. Ngoài request (script, scheduler) dùng `with acting_as(user_id):`.
- Dữ liệu cũ dưới `DEMO_USER_ID` được giữ nguyên nhưng không tài khoản nào thấy.
- Chi phí AI: `ai_usage.py` ghi mỗi lần gọi Claude/Groq + mỗi tài liệu đọc (số trang) vào bảng `ai_usage`; SQL + view thống kê trong `backend/supabase_usage.sql` (`admin_usage_by_user`, `admin_usage_by_feature`, `admin_usage_by_document`, `admin_usage_by_day`, `admin_exam_plans`). Giá ước tính trong `DEFAULT_PRICES`, ghi đè bằng `PRICE_<MODEL>=in,out`.
- ThreadPoolExecutor phải chạy task trong `contextvars.copy_context()` để giữ người dùng (xem document_analyzer.py, practice_questions.py).
- Thông báo Gmail: cài đặt lưu theo user_id trong `notification_settings.json`; scheduler chạy cho từng người.
- Hosting: thêm địa chỉ web vào `FRONTEND_ORIGINS` (CORS).

## Luồng kiểm tra L1–L8 (27/11/2026, theo `phan-tich-luong-kiem-tra.md`)

> **Từ 02/12/2026: môn tự tạo được KIỂM TRA LẠI 1 LẦN (không bắt buộc, `RETAKE_ONCE = True`): quiz gốc dưới 80% → trang kết quả có nút "Kiểm tra lại (còn 1 lần)" gọi `ensure-retake` (soạn bài, review plan `in_progress` mở ngay, không bắt ôn/chọn ngày) → làm 1 lần (`start_quiz` chặn lượt 2); vẫn thấp thì `completed` + cần chú ý, chỉ xem kết quả/đánh giá. Gói ôn có sẵn (`exam_plans.source = "study_pack"`, `_is_pack_plan`; chưa có cột thì coi là môn tự tạo) chỉ kiểm tra 1 lần. `review_context.retake_once = {available, taken, quiz_id, pack}`. Test `test_flow_l4.py` mục J.**
> **Từ 01/12/2026: KHÔNG bắt buộc kiểm tra lại / bài tổng hợp 20 câu.** Cờ `RETAKE_REQUIRED = False` (`backend/score_rules.py`) và `RETAKE_REQUIRED = false` (`frontend/src/lib/score-rules.ts`, hàm `retakeRequired()`; test bật luồng cũ bằng `globalThis.__spRetakeRequired`). Khi tắt: nộp quiz gốc không tạo review plan/bài kiểm tra lại (không gọi AI nội dung bổ trợ), `ensure-retake` trả `retake: None`, `_final_lock_for_plan` luôn None (không khoá kế hoạch), bài kiểm tra lại cũ còn dở mà nộp trượt thì review plan `completed` + `needs_attention` (không tạo bài tổng hợp), `GET /api/quizzes` ẩn bài kiểm tra lại/bài tổng hợp cũ chưa nộp, Sao "học xong môn" không chờ buổi ôn. Frontend: `buildLessonStatuses` bỏ `review` → nút chính sau khi nộp là "Xem lại", trạng thái "Đã làm · Yếu/Cần củng cố", sơ đồ các bước ôn "Không cần" (lượt cũ vẫn hiện); trang kết quả bỏ chọn ngày ôn / lộ trình kiểm tra lại, hiện khối "Bạn đã hoàn thành bài kiểm tra". Test: `test_flow_l4.py` mục I, `lesson-status.test.ts` mục cuối, `test_stars.py`. Các mục dưới mô tả luồng cũ (bật lại bằng cờ).
- Ngưỡng điểm chỉ lấy từ `backend/score_rules.py` và `frontend/src/lib/score-rules.ts`: < 50 Yếu, 50–79 Cần củng cố, ≥ 80 Đạt (đúng 80 là đạt), thêm "Cần chú ý" khi bài tổng hợp trượt. Không viết số 50/80 trực tiếp trong trang.
- Trạng thái bài học dùng chung: `frontend/src/lib/lesson-status.ts` (`buildLessonStatuses`, `buildTodayTasks`, `lessonLinksFor`, `deriveLock`, `lessonCalendarResult`). Tổng quan, Kế hoạch, Đánh giá năng lực, Kiểm tra kiến thức đều đọc từ đây: cùng "Buổi N", điểm lần đầu / lần gần nhất, nhãn, nút "việc tiếp theo" và mục "Hôm nay".
- Mỗi buổi 1 bài kiểm tra gốc; thiếu thì `POST /api/study-sessions/{id}/ensure-quiz` tạo bù. Tạo kế hoạch chỉ tạo bài kiểm tra buổi đầu tiên (29/11/2026); trang học (`mode=learn`, ngày đang mở) gọi `ensure-quiz` ngầm, lần lượt từng buổi của ngày, để bài sẵn khi người học bấm làm bài (khoá `_session_quiz_lock` chống tạo trùng).
- Kiểm tra lại < 80% → review plan `final_required`, cả kế hoạch khoá (`GET /api/exam-plans/{id}/lock`, `_raise_if_plan_locked`), tạo bài tổng hợp 20 câu (10 gốc + 10 kiểm tra lại, chỉ xáo thứ tự). Làm 1 lần → `completed` (+ `needs_attention` nếu < 80%). Nhiều buổi cùng chờ thì `_final_lock_for_plan` trả `pending` (mọi buổi chờ), buổi nào trong đó cũng vào được; xong hết mới mở khoá. Tạo bài tổng hợp lỗi thì giữ nguyên buổi ôn (không quay về `pending`).
- **Câu hỏi lồng chỉ có ở lần đầu học (`mode=learn`)** (27/11/2026). Vào ôn (`mode=review`): bảng `components/wrong-retry-panel.tsx` cho trả lời lại câu sai của lượt đầu quiz gốc (không chấm), hết câu thì gọi `practice-complete` mở bài kiểm tra lại. Xem lại (`mode=revisit`): cùng danh sách câu sai, chỉ đọc. Trước bài tổng hợp: trang `/final-prep/[reviewPlanId]` (`GET/POST /api/review-plans/{id}/final-prep`) hiện câu sai quiz gốc + kiểm tra lại, nút làm bài 20 câu (POST ghi đã ôn rồi mở bài). Mọi nút bài tổng hợp (`lesson-status` kind `final`, nhãn "Ôn câu sai") dẫn tới trang này.
- Mọi lượt đã nộp xem lại được kể cả khi khoá: `LessonStatus.trail` → `lessonPath` (luôn đủ 5 bước: Học → Quiz gốc → Ôn câu sai → Kiểm tra lại → Bài tổng hợp, bước không cần = `skip`) → `components/lesson-path.tsx` (sơ đồ ngang, cỡ `full`/`compact`, điểm bấm được). Dùng ở Đánh giá năng lực (cỡ gọn, hàng thẳng cột 58/112/118px) và thẻ việc mục Hôm nay (thẻ mở cỡ đầy đủ, thẻ thu gọn cỡ gọn). Chữ trạng thái dùng chung: `lessonStateText`.
- Trang Kế hoạch (27/11/2026): không còn khung đỏ liệt kê bài tổng hợp; mục Hôm nay có dòng khoá và nhóm "Bắt buộc" / "Mở sau bài tổng hợp". Lịch tháng (`components/study-calendar.tsx`): ô ngày ghi việc bằng chữ (`CalendarEntry.pill`: Học B3 · 40%, Ôn B2 · trễ, Tổng hợp B3), khung "Chi tiết ngày" vẽ sơ đồ `lessonPath` (Học → Quiz gốc → Ôn câu sai → Kiểm tra lại → Bài tổng hợp, "Bạn đang ở đây"), chuyển tháng không giới hạn (`shiftMonth`).
- `backend/migrate_failed_retakes.py`: chuyển buổi ôn kẹt ở vòng lặp cũ sang `final_required` (mặc định chỉ liệt kê, `--apply` khi chủ dự án đồng ý; đã chạy 27/11 cho 5 buổi của tài khoản Đăng Nguyên).
- Tên bài: "Bài kiểm tra · Buổi N", "Kiểm tra lại · Buổi N", "Bài tổng hợp · Buổi N". Giao diện tính số buổi từ lesson-status, không đọc từ tiêu đề cũ.
- Lượt nộp chưa đạt (< 80%) có nhận xét AI (Claude, lỗi thì Groq); lượt đạt dùng nhận xét soạn sẵn `ai_model="Template"` (không gọi AI, cả lúc nộp lẫn `POST /assessment`; câu sai vẫn ghi đáp án đúng).
- SQL cần chạy: `backend/supabase_flow_l4.sql`. Dọn dữ liệu mồ côi: `backend/cleanup_orphans.py` (mặc định chỉ liệt kê; `--apply` chỉ khi chủ dự án đồng ý).
- Kiểm thử: `python test_flow_l4.py`, `python test_score_rules.py`, `node src/lib/lesson-status.test.ts`, `node src/lib/study-calendar.test.ts`.

## Linh vật Pilot (27/11/2026)

> **Từ 01/12/2026 linh vật là STARLY (khỉ 3D), xem mục "Linh vật Starly thay Pilot" cuối file.**
- Mọi chỗ có Pilot vẽ bằng một hình dùng chung `frontend/src/components/pilot-figure.tsx` (viewBox 220x220, tư thế `pose`: idle/wave/fly/read/gift/jump/cheer/run/surprised/sleep/sign/point, mặt `face`). Chuyển động ở `globals.css` (`.spf[data-pose]`). `PilotMascot` (loading-play.tsx) và `HomePilot` chỉ bọc hình này.
- Tủ đồ `pilot-wear.tsx`: đồ cũ giữ nguyên, đồ Noel có `noel: true`; thêm ngăn `gloves`, `shoes`. Bộ đồ đã lưu thiếu ngăn thì `normalizeOutfit` lấy đồ gốc.

## Quy chuẩn nút (27/11/2026)
- Nút chính của một buổi ở MỌI trang (Tổng quan, Kế hoạch, lịch, Đánh giá năng lực, Kiểm tra kiến thức, Kết quả bài làm) lấy từ `LessonStatus.next` (lesson-status.ts): Vào học / Làm bài kiểm tra / Chọn ngày ôn / Vào ôn / Làm bài kiểm tra lại / Ôn câu sai (→ /final-prep) / Xem lại; kế hoạch khoá thì "Mở sau bài tổng hợp" không bấm được.
- Nhiều buổi cùng chờ bài tổng hợp: buổi số nhỏ nhất làm trước ở mọi trang (`firstRequiredFinal`, `compareRequiredFinal` trong lesson-status.ts). Chế độ theo chương thì chương chứa buổi đó đứng đầu; nút của thẻ chương là việc ưu tiên nhất trong chương.
- Link trang học chỉ ghép bằng `lessonHref(subject, session, mode, attemptId?)` (đường `/study-materials`). Nút phụ của một lượt làm: "Xem kết quả" (/quiz-results) và "Xem lại bài học" (`mode=revisit&attempt=<lượt>` → trang học hiện câu sai của đúng lượt đó).

## Bộ nhớ đệm API chỉ đọc (28/11/2026)
- `backend/read_cache.py`: `@cached_read` (đặt ngay dưới `@app.get`) nhớ kết quả theo người dùng + ngày; mọi lệnh ghi Supabase (insert/update/upsert/delete) xoá sạch bộ nhớ (`install_write_hooks`). Đang dùng cho kết quả bài làm, overview, khoá kế hoạch, final-prep, danh sách bài/lượt làm/buổi học/kế hoạch/môn/tài liệu/chunks, weak-areas, câu hỏi quiz. API GET nào có ghi dữ liệu (vd. `/api/topics`) thì KHÔNG gắn. Supabase giả trong test tự bỏ qua bộ nhớ. Test: `test_read_cache.py`.
- Lần mở đầu của API kết quả chạy song song các nhóm truy vấn độc lập (`_run_parallel`).

## Mindmap kiến thức (28/11/2026)
- `backend/mindmaps.py` bản 2 (`MINDMAP_VERSION`): cây `tree` nhiều tầng đề mục → mục → ý (`star` = trọng tâm), `links` trỏ theo chỉ số đường dẫn trong cây; bỏ số đề mục bằng `_clean_title`. AI lỗi thì `_fallback_tree` dựng từ `topics.hierarchy` + `content_sections`. `scope="subject"` ghép mindmap đã lưu của từng chương (môn → chương → …), chương xếp theo buổi học sớm nhất (`test_mindmap_chapters.py`). Gói miễn phí nhận `skeleton` (không gọi AI). Bản lưu cũ (không có version 2) tự tạo lại một lần.
- `frontend/src/components/chapter-mindmap.tsx`: vẽ SVG (dải thon, ý liên quan đi vòng ngoài), zoom chụm 2 ngón/Ctrl+cuộn, kéo, toàn màn hình, thu gọn mục; >10 ý thì mở đầu ở dạng gọn. Buổi Tổng ôn chỉ có MỘT khung: thanh chọn "Cả môn" + từng chương theo thứ tự học (chấm tiến độ), chỉ tải lựa chọn hiện tại, mở sẵn chương đang học (xong hết thì Cả môn); môn 1 chương ẩn thanh chọn.

## Thiếu thời gian khi tạo kế hoạch (P5, 28/11/2026)
- `generate_exam_schedule`: cần học > ngày học × giờ/ngày thì nâng giới hạn mỗi ngày vừa đủ để CHIA ĐỀU (không dồn ngày cuối, không ngắt ngày theo chương), trả `capacity_warning` {need_minutes, capacity_minutes, extra_minutes_per_day, busiest_day_minutes}. Chia đều tính cả phần đã xếp trong ngày đang xét. Sang chương mới chỉ tách ngày khi số ngày còn lại đủ cho mọi chương còn lại (nhiều chương hơn ngày thì chia đều, không dồn ngày cuối). Test: `test_schedule_capacity.py`.
- Bước nhận diện chương trả `estimated_minutes` mỗi chương; trang tạo kế hoạch so với thời gian có → `CapacityWarning` (gọn cạnh nút, đủ trong hộp xem trước: tăng giờ / chọn thêm ngày / chia theo trọng tâm, nút "Vẫn tạo kế hoạch"). Trang kế hoạch nhắc khi ngày học còn lại vượt giờ đã chọn.

## AI chỉ đọc tài liệu khi bấm nút (29/11/2026)
- Chọn file trên trang tạo kế hoạch gọi `preview-outline` với `detect_chapters=false`: chỉ đếm trang + mã nội dung (báo file trùng, scan, vượt trang), KHÔNG gọi AI. Chèn nhầm file rồi bỏ thì không mất tiền.
- AI nhận diện chương chỉ chạy khi bấm "Xem kế hoạch dự kiến" (`openPreview`), file đã nhận diện thì không gọi lại. Chọn chương trọng tâm nằm trong hộp xem trước (`PlanPreviewDialog` nhận `focusPicker`); nút tạo khoá khi AI đang đọc (tránh trả tiền đọc lần hai) hoặc chế độ trọng tâm chưa chọn chương. Test: `test_preview_no_ai.py`.

## Buổi học vừa sức (29/11/2026)
- `document_analyzer.group_small_lessons`: sau khi AI chia bài, gom các bài liền nhau CÙNG chương tới khoảng `SESSION_TARGET_CHARS` (2.500 ký tự giáo trình), tối đa `SESSION_MAX_PARTS` (4) phần/buổi; bài lớn hơn `MAX_TOPIC_CHARS` (6.000) bị chia. Mỗi bài cũ thành một mục của bài gộp (`lesson_parts` đưa vào prompt soạn bài). `ANALYSIS_VERSION = 2`.
- Thời lượng buổi = `_estimate_minutes` (15 + ký tự/250, 15–60 phút), không dùng số phút AI đoán. Bước xem trước (`summarize_outline_chapters(..., chunk_by_index)`) tính số buổi/phút giống hệt để cảnh báo thiếu giờ khớp lịch.
- `generate_exam_schedule`: mỗi chủ đề là MỘT buổi (không cắt bài sang ngày khác, không tách từng đoạn ở ngày cuối); chia đều số buổi cho các ngày, giờ/ngày chỉ là mức tối đa.
- Bài kiểm tra buổi: chia đều câu hỏi cho các phần; buổi < 1.500 ký tự giáo trình chỉ 5 câu; AI trả thiếu (≥ 80% số câu) vẫn nhận, không gọi lại. Test: `test_session_grouping.py`, `test_schedule_capacity.py`.
- Trang học: ngày nhiều buổi hiện hàng chọn buổi, mỗi lần một buổi (nội dung, câu hỏi lồng, 1 nút bài kiểm tra); buổi đã trả lời câu hỏi lồng (`in_progress`) hiện ngay nút bài kiểm tra (`PracticeQuizPanel alreadyDone`).

## Trần mỗi môn (29/11/2026)
- Tối đa 50 buổi/môn, 4 buổi/ngày, buổi ≤ 60 phút (~11.250 ký tự giáo trình). Giờ cho bài mới = số ngày × min(giờ/ngày, 4) × 80% (20% để ôn). `frontend/src/lib/plan-limits.ts` và `backend/plan_limits.py` phải cùng công thức. Bán: 59.000đ/môn; gói nạp thêm 29.000đ (+100 trang, +25 buổi) chưa làm.
- Không vừa: trang tạo kế hoạch hiện `FitBlock`, khoá "Xem kế hoạch dự kiến" (kiểm tra bằng `total_chars` từ bước chọn file, miễn phí); `analyze?study_days=N` kiểm tra lại (400).
- Trang tạo kế hoạch tải + chia đoạn mọi file trước rồi mới `analyze`; trần buổi chia cho file theo tỉ lệ chữ. Vượt trần thì `group_small_lessons(max_sessions)` gom buổi dài hơn (bản bị gom lưu riêng trong thư viện). Test: `test_plan_limits.py`, `plan-limits.test.ts`.

## Gói môn và gói nạp (30/11/2026)
- Bán theo lượt môn: gói 1/3/5 môn 59k/159k/259k (cộng lượt, gia hạn toàn bộ lượt còn lại 6 tháng), gói nạp 29k/môn (+100 trang, +2 file, +25 buổi, tối đa 2 gói). Giá và quyền chỉ do máy chủ tính: `backend/billing.py` (`/api/billing/products|me|orders|orders/{code}`), bảng trong `backend/supabase_billing.sql` (`billing_orders`, `billing_accounts`, `plan_addons`, có RLS).
- Tiền vào: webhook SePay sẵn có `POST /api/payments/sepay-webhook` (`payments.py`) tìm mã SP… trong `billing_orders` rồi gọi `billing.apply_billing_payment`: sai số tiền hoặc đến sau khi đơn hết hạn → `review` (không cấp); gửi trùng chỉ cấp 1 lần. Xong thì gửi thư hoá đơn `billing_mail.py` (gửi cả khi tắt thông báo học tập; ảnh `{APP_URL}/brand/pilot-wave.png`). Test: `test_billing.py`.
- Hạn mức theo môn: `billing.plan_limits(plan_id)` dùng ở `_check_plan_page_cap` (trang) và `_material_session_cap` (buổi, truyền `max_sessions` vào `plan_limits.py`). Số file (5) vẫn chỉ chặn ở `material-dropzone.tsx`.
- Giao diện: `components/plan-wallet.tsx` (nút "Còn N lượt môn" cạnh chuông, khung hạn mức từng môn, cửa sổ gói `PlanModal` gắn vào `<body>` bằng `createPortal`), API ở `lib/billing.ts`, bản dịch `lib/i18n-en-billing.ts`. Backend chưa có `/api/billing/me` (404) thì nút "Gói" chỉ báo lý do; `NEXT_PUBLIC_BILLING_DEMO=true` trong `frontend/.env.local` để xem bằng dữ liệu giả (mã dùng thử demo `THU7NG`; không bật trên hosting).
- Mã kích hoạt (bảng `activation_codes`): đăng ký / đăng nhập trước (trang đăng nhập không bán gói). `/api/billing/me` trả `locked` = `BILLING_ENFORCE` và chưa mua gói, chưa dùng thử → cửa sổ gói phủ trang chủ, không có nút đóng, phải nhập mã. Mua gói môn: tiền vào thì `billing.issue_code` tạo mã 6 ký tự (bảng chữ không có 0/O/1/I, hạn nhập 6 tháng, mỗi đơn một mã, gắn `user_id`) và `billing_mail.send_code` gửi thư mã; CHƯA cộng lượt. `POST /api/billing/redeem {code}`: mã của tài khoản khác → 403, đã dùng / hết hạn → 400, đúng thì đánh dấu `used_at` (chỉ khi còn null) rồi cộng lượt. Gói nạp vẫn áp dụng ngay khi tiền vào (gửi hoá đơn). `me.codes` chỉ trả mã đã che (2 ký tự cuối).
- Dùng thử nhập cùng ô `/redeem` (mã băm trong `trial_codes`, tạo bằng `python create_trial_codes.py 10`, 6 ký tự; hoặc `TRIAL_DEMO_CODE` để demo): 1 lượt, 7 ngày, mỗi tài khoản 1 lần, người đã mua không dùng. Chỉ nhận khi `trial_offer_active()`: `TRIAL_OFFER_END=YYYY-MM-DD` (hết 23:59 giờ VN), qua ngày đó `me.trial_offer.active=false` → giao diện ẩn thẻ dùng thử, chỉ còn 3 gói tiền và dải "Đã có mã kích hoạt?".
- Giả lập nhận tiền (`billing.simulate_allowed()`): `BILLING_ALLOW_SIMULATE` để trống thì tự bật khi `APP_URL` là localhost (hoặc chưa đặt) và tự tắt khi có biến `RENDER` hay `APP_URL` là tên miền thật; `true`/`false` để ép. Bật thì bấm Mua/Thanh toán là coi như đã nhận tiền (không hiện QR, vẫn gửi thư; gói môn trả `activation_code` để hiện trên màn hình); tắt thì hiện QR SePay.
- Trừ lượt (bảng `plan_credits`, khoá chính `exam_plan_id`): `billing.require_credit` chặn 402 ở `POST /api/exam-plans` và preview-outline có AI khi hết lượt; `billing.consume_credit` trừ 1 lượt ở bước analyze (trước khi gọi AI, môn nhiều file chỉ trừ một lần); `billing.refund_credit` hoàn lượt trong `/abandon`. Xoá môn đã có buổi học thì không hoàn.
- Hạn mức thật của môn: `billing.effective_limits(user, plan)` (dùng thử 30 trang / 1 file / 5 buổi; gói môn 300 / 5 / 50 + gói nạp), dùng trong `_check_plan_page_cap` (trang + số file) và `_material_session_cap`; dung lượng file `billing.max_file_bytes` (dùng thử 20 MB, còn lại 50 MB). Mindmap (`mindmaps.get_user_plan`) và bộ flashcard tự tải (`flashcard_decks.py`) mở khi `billing.full_access` (đã mua, không phải dùng thử).
- `BILLING_ENFORCE=false` tắt toàn bộ việc trừ lượt / chặn (mặc định bật).

## Khảo sát trải nghiệm + NPS (30/11/2026)
- Backend `backend/feedback.py` (`/api/feedback/nps` GET trạng thái, POST gửi; `/api/feedback/nps/dismiss`), bảng `nps_feedback` + view `admin_nps`, `admin_nps_responses` trong `backend/supabase_feedback.sql`. Test: `test_feedback.py`.
- Đủ điều kiện (`eligible`): có ít nhất 1 `study_sessions.status = completed` (tức đã nộp quiz gốc của buổi) và trang chủ không khoá chờ mã (`billing.locked_from`). `due` = đủ điều kiện, chưa gửi, `dismiss_count < 3`, đã qua `next_ask_at`. Để sau / ✕ / Esc: +1 lần, hẹn 3 ngày. Mỗi tài khoản gửi 1 lần (gửi trùng giữ câu đầu). Bảng chưa tạo thì GET trả tất cả false.
- Frontend: `components/nps-survey.tsx` (gắn trong `SignedInShell`, tự mở khi về `/` và `due`; bấm nền mờ không đóng; thông báo "Mở lại" sau khi tắt), trạng thái chung ở `lib/nps.ts`; menu tài khoản có mục "Góp ý cho StudyPilot" + chấm hồng khi `eligible` chưa gửi, đổi thành "Đã gửi đánh giá ✓". Link giới thiệu = `window.location.origin` hoặc `NEXT_PUBLIC_SITE_URL`.

## Mã dùng thử theo Google Form (1/12/2026)
- `backend/send_trial_codes.py form.csv [--thu] [--ngay 14] [--gui-lai]` hoặc `--email x@gmail.com --ten "..."`: mỗi Gmail một mã 6 ký tự, lưu băm trong `trial_codes` kèm `email`, `name`, `sent_at` (cột thêm cuối `supabase_billing.sql`), gửi thư `billing_mail.send_trial_code`. Gửi lỗi thì xoá mã để chạy lại; đã có mã còn hạn / đã dùng thử thì bỏ qua. Hạn nhập không quá `TRIAL_OFFER_END`.
- `/api/billing/redeem`: mã thử có `email` mà khác Gmail tài khoản đang đăng nhập → 403. Mã tạo bằng `create_trial_codes.py` (không email) ai nhập trước thì dùng.
- Mã gói đã mua (`activation_codes`) không hết hạn nhập (`CODE_VALID_MONTHS=None`); gói dùng 6 tháng từ lúc nhập.
- Test: `test_send_trial_codes.py`.

## Chi phí AI theo môn (1/12/2026)
- `ai_usage.exam_plan_id`: `ai_usage._resolve_exam_plan` gắn môn ở luồng ghi (id trong đường dẫn exam-plans / study-sessions / quizzes / study-materials / review-plans, hoặc `material_id`); endpoint không có id trong đường dẫn gọi `set_usage_exam_plan` (quiz/flashcard generate). Chưa có cột thì vẫn ghi phần còn lại.
- SQL `backend/supabase_usage_by_subject.sql`: thêm cột, gắn môn cho dữ liệu cũ, view `admin_usage_by_subject`, `admin_usage_by_subject_feature` (chỉ xem trong Supabase). Test: `test_usage_subject.py`.

## Gói ôn sẵn – bản giao diện (1/12/2026)
- Nhóm StudyPilot soạn gói ôn theo môn, bán theo thời hạn 1/2/3 tuần (LSĐ: 29k/39k/49k, 18/32/45 buổi). Người mua không bị trừ lượt môn, AI không tạo lại.
- Hiện CHỈ có giao diện: `frontend/src/lib/study-packs.ts` (danh mục mẫu + "gói đã mua" lưu localStorage `sp-study-packs-demo`), `components/study-pack-ui.tsx`, trang `/study-packs` và `/study-packs/[id]`. Thanh toán và gia hạn là giả lập, không thu tiền.
- Bật khi chạy máy (`npm run dev`); bản build trên hosting ẩn mục này, trừ khi đặt `NEXT_PUBLIC_STUDY_PACKS=1`. KHÔNG đặt biến này trên hosting khi chưa có backend.
- Quy ước đã chọn: thời hạn tính từ lúc thanh toán; nhắc trước 2 ngày; hết hạn thì xem lại được phần đã học nhưng không học buổi mới; gia hạn 15k/7 ngày.
- Còn làm: bảng `study_packs` (biến thể có phiên bản), đơn SePay cho gói, sao chép bài khi mua, trang admin soạn gói, lưu đánh giá (yêu cầu học ≥30% gói), nối "Gói của tôi" vào Kế hoạch ôn thi.

## Cộng đồng – bản giao diện (1/12/2026)
- Trang `/community` (`frontend/src/app/community/page.tsx`, `lib/community.ts`), nhóm "Kết nối" ở thanh bên. Bật khi chạy máy; hosting ẩn trừ khi `NEXT_PUBLIC_COMMUNITY=1` (chưa có backend thì KHÔNG đặt).
- ĐÃ NỐI THẬT (chỉ đọc, không gọi AI): ô "Chia sẻ bài ôn" lấy flashcard (gom theo kế hoạch qua topics, và bộ thẻ tự tải), bộ câu hỏi (`/api/quizzes`, bỏ bài chưa mở khoá; xem trước câu hỏi qua `/api/quizzes/{id}/questions`, không có đáp án) và mindmap (mỗi kế hoạch một mục, không tạo mindmap mới). Khi đăng, bài giữ "bản chụp" nội dung (tối đa 30 thẻ, 10 câu).
- CÒN DEMO (localStorage `sp-community-demo`): bảng tin, bài mẫu của người khác, tim, bình luận, chia sẻ lại, lưu, theo dõi, ẩn, báo cáo; "Lưu vào của tôi"/"Làm thử" chỉ hiện thông báo; tab Đánh giá và Tiến độ dùng dữ liệu mẫu.
- Còn làm: bảng community_posts / post_likes / post_comments / post_reports + API, chép bản sao khi "Lưu vào của tôi", trang duyệt báo cáo, đánh giá chỉ khi đã mua gói thật.

## Trang cá nhân (1/12/2026)
- `/profile/me` (của mình) và `/profile/<id>` (người khác, hiện là người mẫu trong `PEOPLE` của `lib/community.ts`); `/profile` chuyển về `/profile/me`. Mở từ dòng đầu menu tài khoản, hoặc bấm tên/ảnh ở Cộng đồng. Ẩn cùng cờ với Cộng đồng.
- THẬT: tên, Gmail (chỉ chủ trang thấy), ảnh đại diện (khung `AvatarCropper`, lưu như trang Cài đặt), ảnh bìa (thu nhỏ ≤1600px JPG, bucket `avatars`, file `<userId>/banner-*.jpg`, `user_metadata.sp_banner`), giới thiệu `sp_bio` (≤160) và trường/ngành `sp_school` (≤80), ngày tham gia. Trang Cài đặt nay chỉ dọn file `avatar-*` cũ, không xoá ảnh bìa.
- DEMO: bài viết, đã lưu, bạn bè (= theo dõi lẫn nhau), đang theo dõi, trang người khác — lấy từ kho localStorage của Cộng đồng. Mục Đã lưu chỉ chủ trang thấy.
- Khối dùng chung Cộng đồng/Trang cá nhân: `components/community-ui.tsx` (Avatar, PersonName, PostBody, SnapshotCard).

## Sao Pilot (1/12/2026)
- `backend/stars.py`: `GET /api/stars`, `POST /api/stars/claim {claim_key}`. Tiến độ nhiệm vụ TÍNH từ dữ liệu học thật (study_sessions completed, quiz_attempts submitted, flashcard_reviews, study_days, exam_plans, nps_feedback; giờ VN). Sao chỉ cộng khi bấm Nhận → ghi sổ `star_ledger` (chạy `supabase_stars.sql`, khoá `unique(user_id, claim_key)` nên mỗi nhiệm vụ nhận một lần). Số sao = tổng sổ; Chợ Pilot sau này ghi dòng âm.
- Nhiệm vụ ngày (khoá có ngày, vd `session:2026-12-01`, làm mới 0:00 giờ VN): giữ chuỗi (học 30 giây) +3, hoàn thành 1 buổi +10, nộp 1 bài +5, đạt ≥80% một bài +5, ôn 10 flashcard +5, làm hết 5 việc +10.
- Mốc chuỗi (khoá `streak:<ngày bắt đầu chuỗi>:<n>`): 3 ngày +10, 7 +25, 14 +50, 30 +100, sau đó mỗi 30 ngày +100. Một lần: kế hoạch đầu tiên +20, gửi khảo sát NPS +20.
- Chuỗi: ngày học bài ≥30 giây (bảng `study_days`, `supabase_study_days.sql`; `record_study_seconds` gọi trong POST /api/study-sessions/{id}/activity) hoặc có buổi hoàn thành / nộp bài. API trả `calendar` cho lịch chuỗi.
- Frontend: `lib/stars.ts` (claimStar, takeNewlyReady nhớ nhiệm vụ đã báo trong localStorage `sp-stars-notified`), `components/stars-wallet.tsx`: nút ⭐ có chấm hồng = số nhiệm vụ chờ Nhận; thông báo nhỏ góc dưới phải khi vừa hoàn thành nhiệm vụ và khi nhận sao; tải lại khi đổi trang, khi quay lại tab và mỗi 60 giây. Bảng dạng sách: trang trái nhiệm vụ (Hôm nay / Mốc chuỗi / Một lần / Sắp có, đếm ngược làm mới) + Lịch sử; trang phải lịch chuỗi. Mở sách thì khoá cuộn trang phía sau.
- Chưa chạy `supabase_stars.sql`: vẫn xem tiến độ, bấm Nhận báo lỗi 503.
- Test: `test_stars.py`.

## Gói ôn sẵn: chỉ còn gói 2 tuần (1/12/2026)
- Lịch sử Đảng chỉ bán gói 2 tuần 39.000đ (32 buổi, 300 câu). Một gói thì ẩn mũi tên/chọn thời gian; đánh giá mẫu chỉ giữ của gói 2 tuần.

## Cộng đồng là trang đầu, "Ôn tập cá nhân" cần gói (1/12/2026)
- Chỉ áp dụng khi bật Cộng đồng (`COMMUNITY_FIRST` = `COMMUNITY_ENABLED` trong `lib/access.ts`). Tắt Cộng đồng (mặc định trên hosting) thì giữ như cũ: bảng gói bắt buộc ngay sau đăng nhập.
- Đăng nhập xong vào `/community` (`homeAfterLogin`, dùng trong auth-screen và app-shell); logo cũng về `/community`. Bấm Đăng xuất (`beginSignOut`) thì về `/login` không kèm `next`, xoá trạng thái khoá và số sao của tài khoản cũ, nên tài khoản khác đăng nhập vẫn vào Cộng đồng trước. Hết phiên (không bấm đăng xuất) thì vẫn nhớ `next`.
- Thanh bên: Cộng đồng, rồi Gói ôn sẵn (vào tự do, chưa có gói vẫn mua được); các mục còn lại gom vào nhóm thu gọn "Ôn tập cá nhân" (`PersonalSection`, nhớ đóng/mở ở localStorage `sp-personal-open`).
- Chưa kích hoạt gói (`wallet.locked`, PlanWallet báo qua `setPersonalLocked`): bấm "Ôn tập cá nhân" → `openPlans()` mở bảng gói, có ✕; vào thẳng trang ôn tập cũng hiện bảng gói, đóng thì về `/community`. Cộng đồng, Trang cá nhân, Cài đặt vào tự do. Thanh trên có nút "Kích hoạt gói".
- Chưa kích hoạt: menu tài khoản khoá (xám, ổ khoá) "Nhà của Pilot" và "Đánh giá StudyPilot"; thẻ Nhà của Pilot ở thanh bên xám, bấm vào thì ổ khoá lắc (`.sp-lock-shake`).

## Học xong môn → chia sẻ +30 sao (1/12/2026)
- Backend `stars.py::_subjects_done`: một kế hoạch "xong môn" khi mọi study_sessions của nó (qua topics) đều completed và không còn review_plans pending/in_progress/final_required của quiz thuộc kế hoạch. Trong 7 ngày sau ngày học xong, Sao Pilot có nhiệm vụ một lần `subject_done:<plan_id>` +30 (kèm `subject`: tên môn, số buổi, số ngày, điểm TB, điểm bài cuối, số ngày còn lại). Test trong `test_stars.py` (mục 9).
- Frontend `components/subject-done-popup.tsx` (gắn trong app-shell, chỉ khi bật Cộng đồng): tự hiện một lần cho môn vừa xong; bên trái chúc mừng + số liệu, bên phải ô status điền sẵn, 3 gợi ý nội dung, thẻ thành tích, tuỳ chọn hiện điểm. Đăng = `claimStar` (sổ sao thật) + `addPost` (bảng tin demo). ✕ → hỏi "Bạn có thể mất 30 sao…", "Vẫn tắt" thì nhớ ở localStorage `sp-subject-done-dismissed`, không tự hiện lại; mở lại từ Sao Pilot (nút "Chia sẻ", `openSubjectShare`).

## Đổi thương hiệu: StudyPilot → Starly (1/12/2026)
- Logo góc trên bên trái: `public/brand/starly-logo.png` (khỉ + chữ STARLY + khẩu hiệu), component `BrandLogo` trong `components/brand-mark.tsx`; `BrandMark` giờ là biểu tượng tròn `public/brand/starly-icon.png` (điện thoại). Cả hai giữ `data-sp-logo` cho màn chào bay vào logo.
- Favicon/biểu tượng: `src/app/favicon.ico` (16/32/48), `icon.png` (192), `apple-icon.png` (180, nền kem). Tên tab "Starly | Đồng hành học tập cùng AI".
- Mọi chữ "StudyPilot" người dùng thấy (frontend, email, tên người gửi, prompt AI, Apps Script) đã đổi thành "Starly". Linh vật vẫn tên Pilot (robot) cho tới khi thay khỉ 3D.
- Apps Script đang chạy phải dán lại `backend/apps_script_mailer.gs` và triển khai lại thì tên người gửi mới đổi.

## Nhà của Starly + Starly ló đầu (1/12/2026)
- Thẻ "Nhà của Starly" cuối thanh bên (`HouseArt`/`HouseCard` trong `app-shell.tsx`) dùng `components/starly-house.tsx`: `StarlyHouseArt` (SVG nhà theo kiểu Starly, tô khối 3D, id gradient tiền tố `sh`) và `StarlyPeek` (rê chuột/chạm thẻ: khỉ 3D ló từ góc dưới phải, cảnh cách nhau 6,5 giây: vẫy tay → chuối rơi trúng đầu choáng → ăn chuối → nháy mắt → ngáp → thả tim; rời chuột 5–8 giây thì thụp xuống). CSS `.sp-starly-*` trong `globals.css`.
- Tài nguyên tĩnh `frontend/public/mascot/`: `starly.glb` (~5,4 MB: file khỉ của nhóm + 16 động tác thêm: biểu cảm, PeekWave/Bonk/Eat/Yawn, nút "Mouth open" để há miệng; đã bỏ TEXCOORD và nén NORMAL int8 bằng `KHR_mesh_quantization`), `model-viewer.min.js` (+ LICENSE, BSD-3), `peek/*.png` (ảnh tĩnh cùng khung với khỉ 3D: idle, wave, dizzy, eatopen, eatshut, wink, yawn, love). Khỉ 3D tải ngầm 2,5 giây sau khi thẻ hiện (`PRELOAD_AFTER_MS`); khi chưa tải xong / lỗi WebGL các cảnh diễn bằng ảnh tĩnh (`STILLS`, ăn chuối đổi ảnh há/ngậm miệng), lỗi ghi `console.warn`.
- Đổi chữ "Nhà của Pilot" → "Nhà của Starly" (thẻ, menu, cài đặt, tiêu đề hộp nhà). Bên trong hộp nhà vẫn là Pilot 2D + tủ đồ (chưa thay linh vật toàn web).

## Linh vật Starly thay Pilot ở mọi chỗ (1/12/2026)
- Mọi linh vật đi qua `PilotFigure` (`components/pilot-figure.tsx`; dùng bởi `PilotMascot` trong `loading-play.tsx` và `home-pilot.tsx`), nay vẽ Starly bằng ảnh dựng sẵn `public/mascot/starly/*.png` (17 ảnh: idle, wave, read, gift, jump, cheer, surprised, sleep, point, happy, wink, dizzy, worried, shy, pout, run1/run2) trong viewBox cũ 0 0 220 220, nên các trang không đổi bố cục. Tư thế → ảnh `POSE_SHOT`, biểu cảm → ảnh `FACE_SHOT` (trừ chạy/đọc/ngủ/cầm biển giữ dáng). Chuyển động cả người vẫn từ `.spf[data-pose] .spf-whole`; chạy đổi 2 khung `.spf-frame-*`. Tên/hàm vẫn giữ chữ Pilot (PilotMascot, usePilotOutfit…) để khỏi đổi hàng loạt.
- Ảnh dựng từ `starly.glb` bằng Chrome headless (camera 0deg 80deg 5.4m, đích 0 1.15 0), cắt (60,0,420,340) → 300×283. Muốn thêm dáng: dựng thêm ảnh rồi thêm vào `StarlyShot`, `HEAD` (mốc đỉnh đầu để đội mũ).
- Tủ đồ: Starly chỉ đội được mũ (đặt theo `HEAD`), tab khác ẩn (`STARLY_SLOTS` trong `pilot-house.tsx`); đồ mặc định không đội mũ. Kính/khăn/găng/giày/đồ cầm tay chờ phụ kiện 3D của nhóm.
- Ảnh tĩnh `public/brand/pilot-wave*.png`, `pilot-noel.png` (thư, khảo sát, gói, màn chào đăng nhập) đã thay bằng Starly (giữ tên file và kích thước; `pilot-wave-hand.png` để trống vì Starly vẫy cả người).
- Chữ "Pilot" (tên linh vật) trong giao diện, bản dịch EN và chuỗi backend đổi thành "Starly" (vd. Sao Starly).

## Khung chào Tổng quan: Starly đứng + chuối rơi (1/12/2026)
- Bỏ Starly bay/né chuột/đậu các ô (`HomePilot`, `data-pilot-perch` đã xoá; `home-pilot.tsx` chỉ còn `usePilotRest`). Lời chào đầu trang Tổng quan thành thẻ `.sp-hello`: chữ bên trái, `components/starly-stage.tsx` bên phải (khỉ 3D `model-viewer`, tự diễn nhẹ AMBIENT xen chớp mắt, bong bóng lời nói lấy từ `starlyLines`, bấm Starly hoặc nút "Chào Starly 👋" thì phản ứng).
- Chuối 3D (`components/banana-3d.tsx`, SVG có khối sáng/tối, bóng, cuống trụ) rơi xuống chỗ trống bên trái Starly mỗi 9–15 giây khi tab đang mở và Starly rảnh: rơi, nảy, lăn nhẹ, nằm ~5 giây rồi mờ (CSS `.sp-banana-*`); lần đầu Starly giật mình "Ơ, chuối kìa!"; bấm chuối thì Starly ăn (clip Eat). Màn hình < 1024px không có chuối.
- Cài đặt "Starly chuyển động ở Tổng quan" tắt thì Starly hiện ảnh ngủ, không diễn, không rơi chuối. Góc đọc của Starly hiện ảnh Starly đọc sách.
- Chuyển động mượt (1/12/2026): không dùng sự kiện `finished` (clip dừng ở khung cuối rồi bật về tư thế gốc gây giật). Mỗi động tác `play({repetitions: Infinity})` và hẹn giờ chuyển sang động tác sau ở `duration - 0,5 s`, `animation-crossfade-duration` 500 ms để hoà hai động tác (`starly-stage.tsx` hàm `play`, `starly-house.tsx` hàm `clip`). Bong bóng lời nói đặt tuyệt đối phía trên Starly để câu dài/ngắn không đẩy Starly lên xuống.

## Màn tải Starly chibi + game "Starly chạy rừng chuối" (1/12/2026)
- `components/starly-runner.tsx`: `StarlyChaseLoader` (Starly chibi 100×106, clip "Chase", đuổi chuối mập lăn; thanh sọc vàng đầy theo vị trí Starly; tiến độ ước lượng tới 95%, cập nhật bằng rAF + transform) dùng trong `LoadingMascot` và chặng đầu `SmartLoading` (`loading-play.tsx`), nên mọi trang đang dùng hai màn chờ này đều có. `JungleRunnerGame` thay `RunnerGame` cũ trong `LoadingPlay`: rừng nhiệt đới nhiều lớp cuộn (núi, cọ, bụi, đất cỏ), chướng ngại khúc gỗ/tảng đá/bụi gai/dừa lăn, ăn chuối mập (+1), kỷ lục mét lưu `sp-runner-best`; Starly là khỉ 3D clip "Sprint" (vấp thì "Bonk"); khi chưa chơi cảnh vẫn trôi chậm.
- SVG khối 3D ở `components/jungle-assets.ts` (vẽ lên canvas bằng `drawImage` từ data URI). Chưa có khỉ 3D thì hiện 2 ảnh `run1/run2` đổi nhau (`.sp-run-still`).
- `starly.glb` có thêm clip "Sprint" (chân đung đưa, tay đánh) và "Chase" (chibi: đầu ×1,22, tay duỗi kéo dài, mặt hối hả); hai bàn chân tách thành node "Foot L/R" (`split_feet` trong gen_clips, phần chồng lùi 3 mm tránh nhấp nháy).
- Mọi thanh loading dùng `StarlyChaseBar({percent})` (starly-runner.tsx): Starly chibi đuổi chuối, thanh đầy theo vị trí Starly. Đang dùng ở `StarlyChaseLoader` (màn tải trang, tiến độ ước lượng) và thanh tiến độ trên cùng của `LoadingPlay` (tạo kế hoạch / AI soạn bài / mở tài liệu, tiến độ theo bước thật). Các thanh khác trong web là thanh số liệu (tiến độ kế hoạch, số ngày đã chọn, câu đã làm…), không phải thanh tải, nên giữ nguyên.
- Tải xong vẫn phải chạy HẾT thanh (2/12/2026): `StarlyChaseLoader` nhớ vị trí ô màn tải (`data-loader-box`) và % đang hiện; khi bị gỡ (trang có dữ liệu), `StarlyLoaderFinisher` (gắn trong AppShell, portal vào body) dựng lớp phủ đúng chỗ đó cho Starly chạy nốt tới 100% (~1 s), báo "Bắt được chuối rồi! 🍌", mờ 0,45 s rồi lộ trang. `cover="page"` phủ cả vùng `main` (màn tải cả trang), `"self"` chỉ phủ ô màn tải (LoadingMascot `bare`). SmartLoading gọi `skipLoaderFinish()` khi chuyển sang khung game. StrictMode: chờ một nhịp (setTimeout 0) mới đẩy việc chạy nốt, gắn lại thì huỷ.
- Tài liệu học tập: `LoadingPlay appearAfterMs={FAST_LOAD_MS}` (700 ms) — tải nhanh thì vào thẳng, không nháy màn chờ (2/12/2026).


## Gói ôn có sẵn: backend thật, gói Lịch sử Đảng 4 buổi (2/12/2026)
- Nội dung gói: `backend/pack_data/lich-su-dang.json` (4 buổi = Ch.1 1930–1945, Ch.2 phần I 1945–1954, Ch.2 phần II 1954–1975, Ch.3 1975–nay; mỗi buổi 5 mục `content_sections` có sẵn `practice_pool` 3 câu/mục + 15 câu kiểm tra A–D). Soạn từ 3 file PPTX của Nguyên + Giáo trình 2021. Sửa nội dung: sửa JSON (giữ `evidence` là cụm có NGUYÊN VĂN trong `content` của mục), chạy `test_study_packs.py`. Người đã kích hoạt giữ bản cũ (đã sao chép).
- `backend/study_packs.py`: `POST /api/study-packs/{pack_id}/activate {variant}` sao chép gói thành môn của người dùng (subjects, exam_plans `source="study_pack"`, study_materials `processed` + `storage_path="study-packs/…"` (không có file), 4 material_chunks, 4 topics, 4 study_sessions ngày 0/3/7/10 lúc 19:00 VN, 4 quizzes "Bài kiểm tra · Buổi N" × 15 câu). Không gọi AI, ghi sẵn `plan_credits` nên không trừ lượt. Lỗi giữa chừng thì dọn sạch. Kích hoạt lại khi môn còn → trả môn cũ; môn đã xoá → tạo lại nhưng giữ hạn cũ. `GET /api/study-packs/mine` (kèm `sessions`, `done`).
- Thanh toán thật CHƯA có: chỉ kích hoạt khi `billing.simulate_allowed()` (chạy trên máy); hosting trả 402. Vì vậy vẫn CHƯA đặt `NEXT_PUBLIC_STUDY_PACKS=1` trên hosting cho tới khi nối đơn SePay.
- Hết hạn (`study_pack_purchases.expires_at`): `start_study_session` chặn buổi chưa bắt đầu (403), buổi đã học vẫn xem lại. Có gói còn hạn → `/api/billing/me` không khoá trang chủ. Tải file gốc của tài liệu gói → 404 thân thiện.
- Cần chạy `backend/supabase_study_packs.sql` (cột `exam_plans.source` + bảng `study_pack_purchases`).
- Frontend `lib/study-packs.ts`: `activatePack` (nút "Giả lập đã thanh toán" trong CheckoutDialog), `syncOwnedPacks` (trang Gói ôn sẵn + chi tiết), `packLearnHref` → `/study-plans/{exam_plan_id}` cho nút "Vào học".

## Starly dịch chuyển ninja + Góc đọc cây chuối (2/12/2026)
- `components/starly-teleport.tsx`: `useStarlyTeleport(enabled)` điều phối Starly giữa khung chào (`StarlyStage`, prop `teleport`) và Góc đọc (`StarlyNook`). Cứ 60–90 giây (`STAY_TOP_MS`) Starly nhún, kết ấn, bật xoay (clip `NinjaOut`) rồi biến trong khói, khói hiện ở chỗ kia và Starly xoay đáp xuống (`NinjaIn`), vẫy tay; ở Góc đọc 40 giây (`STAY_NOOK_MS`) rồi về. Khung chào khi vắng hiện "Starly đang ở Góc đọc ↓" + nút "Gọi Starly về"; nút "Chào Starly" lúc vắng cũng gọi về.
- Chỉ chạy khi: không bật "cho Starly nghỉ", không giảm chuyển động, màn ≥ 1024px (Góc đọc ẩn ở màn hẹp), tab đang mở, không rê chuột lên Starly. Tắt giữa chừng (màn hẹp lại…) thì huỷ lượt dở và Starly về khung chào ngay (biến đếm `run`). Starly không có mặt ở chỗ nào thì `StarlyModel active={false}` (dừng diễn).
- Khói: `smoke(el)` vẽ canvas `.sp-smoke` (22 làn khói từ đốm nhiễu fBm, vẽ dọc vết đi nên thành dải mảnh cong theo dòng xoáy, toả ngang là là, tan sau ~2,5 giây).
- Góc đọc: cây chuối SVG đung đưa, mặt trời, nền cỏ, chiếu; Starly 3D (đồ của người dùng) diễn vòng cảnh `SCENES`: đọc → ngó quanh → chuối rụng → giật mình → ăn → ngủ gật (z z) → "A! Nhớ ra rồi!". Vắng Starly thì còn quyển sách trên chiếu. CSS `.sp-nook-*`, `.sp-tp-actor`, `.sp-stage-away` trong `globals.css`.
- Hai clip `NinjaOut`/`NinjaIn` thêm vào `public/mascot/starly-wardrobe.glb` bằng `tools/add_ninja.py vào.glb ra.glb` (ghi thẳng khung xoay/dịch của các node "Mascot master", "Landing squash", "Shoulder L/R", "Head motion"; kênh khác chép từ Idle; chạy lại được, tự xoá bản cũ). Không xuất lại glb qua Blender (mất `extras.wearMesh` của tủ đồ).
- Thẻ "Cần ôn lại thêm": lưới cố định 64px (số % + "trung bình"/mức điểm, kẻ đứt) | nội dung; `WeakItem.facts` mỗi ý một dòng, nhãn trái số phải ("Bài dưới 80%" 2/3, "Yếu nhất: …" 20%); nút rộng hết cột.
- Thẻ kế hoạch: 4 ô số liệu dùng container query (`@[30rem]:grid-cols-4`), khung hẹp thì 2 × 2.


## Màn chào sau đăng nhập: Starly nhảy vào logo (2/12/2026)
- `components/login-splash.tsx`: Starly 3D (`starly-wardrobe.glb`, khung `model-viewer` phủ cả màn hình, đặt chỗ/cỡ bằng camera `place()`) vẫy tay, bấm vào thì cười; lời chào + việc hôm nay; rồi clip `LeapAway` (quay lưng, ngoái lại, nhún, bật lên, bay) và bay parabol (`parabola()`: đỉnh cao hơn đích, đầu không ra khỏi mép trên, nghiêng người theo hướng vận tốc bằng cách xoay cả khung 3D quanh Starly) tới đầu chú khỉ trong logo (`[data-sp-logo]`, ảnh logo: 37% ngang, 27,5% dọc; biểu tượng tròn: giữa hình). Tiến độ bay đọc theo thời gian của clip (0,8 → 1,58 s) nên đường bay và dáng người luôn khớp. Chạm logo: `.sp-logo-catch` nảy một lần + lấp lánh.
- 3D chưa tải trong 3,5 giây / lỗi WebGL / giảm chuyển động: ảnh `mascot/starly/wave.png`, mờ đi rồi logo nảy.
- Logo không cử động khi rê chuột (`BrandLogo`).
- Clip `LeapAway` thêm bằng `tools/add_ninja.py` (khoá được làm mượt kiểu "Auto Clamped" của Blender, 60 khung/giây, chỉ áp cho clip này). Chạy lại tool từ bản glb gốc để khỏi dồn dữ liệu thừa.


## CP-17: ghi lỗi khi gọi AI (2/12/2026)
- `claude_client._create`: SDK `max_retries=0`, tự thử lại tối đa 4 lần khi 429/529/5xx/mất kết nối/hết giờ (chờ theo retry-after hoặc 0,5→8 giây); MỖI lần lỗi ghi `ai_usage` (`status=error`, `error_type`, `attempt`, 0 đồng). 4xx khác không thử lại.
- `_finish`: kiểm tra kết quả rồi mới ghi chi phí: `ok` | `truncated` (bị cắt, bên gọi gọi lại) | `invalid` (rỗng/JSON hỏng) | `refusal`.
- `backend/supabase_ai_errors.sql`: thêm cột + view `admin_ai_retry_rate` (theo ngày), `admin_ai_retry_total` (cộng dồn), `admin_ai_errors` (theo loại lỗi). CP-17 = tiền gọi lại do lỗi ÷ tiền lần gọi cần thiết. Chưa chạy SQL thì backend tự bỏ cột thiếu khi ghi. Test `test_ai_retry_log.py`.


## Tủ đồ: mục "Đồ bộ" (2/12/2026)
- Ngăn thứ 8 `outfit` trong `pilot-wear.tsx`: `none` | `pajama` (đồ ngủ chuối cyan: áo, quần, nón ngủ, dép, gối ở tay trái) | `grad` (áo choàng navy, 2 dải băng, dải phải của Starly in chữ STARLY, mũ tốt nghiệp, giày đen, cuộn bằng 1 tay) | `aodai` (áo dài đỏ 2 vạt, quần trắng, nón lá có quai).
- Trong `starly-wardrobe.glb` mỗi bộ có 4 nút: `Wear.outfit.<id>` (thân, con của Landing squash), `Wear.outfitHead.<id>` (Head motion), `Wear.outfitL.<id>` (Shoulder L, gồm đồ cầm), `Wear.outfitR.<id>`. `starly-model.tsx`: đang mặc đồ bộ thì bỏ mũ / khăn / đồ cầm / giày, ẩn ngôi sao trên đầu và balo; kính, găng tay vẫn theo lựa chọn riêng.
- `OUTFIT_TAKES`: chọn món ở ngăn mũ / khăn / cầm tay / balo / giày thì tự cởi đồ bộ. Trang phục đã lưu trước đây (không có `outfit`) đọc thành `none`.
- Tạo lại bằng `tools/outfits/build.py` (numpy + Pillow) từ bản glb chưa có đồ bộ; ảnh tủ đồ `public/mascot/wardrobe/outfit.<id>.png` (192×192, nền trong).
- Đồ bộ mở bằng sao (100 sao mỗi bộ): bảng giá `SHOP` trong `backend/stars.py`, `POST /api/stars/unlock {item: "outfit.pajama"}` ghi dòng âm khoá `unlock:<món>` vào `star_ledger` (mỗi món một lần, thiếu sao báo 400). `GET /api/stars` trả thêm `owned`, `shop`. Tủ đồ: món chưa mở hiện khoá "100 sao", bấm vào mở popup xác nhận; lịch sử sao hiện số âm. Test: `test_stars.py` mục 11.

## Chuỗi 24 giờ + Khu đổi sao (2/12/2026)
- Chuỗi tính theo MỐC THỜI GIAN học thật (`stars.streak_state`): lúc ngày đủ 30 giây (`study_days.reached_at`), lần học cuối ngày (`updated_at`), buổi xong, bài nộp. Hai mốc cách nhau > 24 giờ là đứt. Độ dài = số ngày (giờ VN) có học trong chuỗi; ngày được thẻ che không tính nên không sinh sao mốc.
- Khu đổi sao: `SHOP` trong `stars.py`, `POST /api/stars/unlock {item}`. Món mở khoá (`outfit.*`, `house.*`) khoá `unlock:<món>`; thẻ khoá `buy:<món>:...`: `streak.freeze` (50, giữ ≤ 2, tự dùng khi quá hạn, thẻ phải có trước hạn), `streak.leave` (80, +24 giờ cho hạn hiện tại, 1 lần mỗi khoảng chờ), `streak.restore` (100, trong 48 giờ sau khi đứt, 1 lần / 30 ngày), `boost.double` (80, nhiệm vụ ngày ×2), `voucher.10k` (500, 1 lần/tháng). Phụ kiện nhà: thảm 40, dây đèn 45, đèn sao 50, cây chuối 50, ghế lười 60, bể cá 70.
- `GET /api/stars` thêm `streak_clock` (last_at, deadline, freezes, leave_used, broken), `double_today`, `vouchers`, `calendar.frozen`.
- Phiếu giảm: `billing.create_order(use_voucher=true)` chỉ cho gói môn, trừ 10.000đ, ghi `billing_orders.voucher`; phiếu quay lại nếu đơn hết hạn chưa trả (`stars.vouchers`). Ô chọn ở `purchase-gate.tsx` và `plan-wallet.tsx` (`voucher-toggle.tsx`).
- Mail "sắp mất chuỗi": `email_notifications._run_for_user`, còn ≤ 3 giờ tới hạn, mỗi hạn chót 1 lần (`last_sent.streak`), tính lại mỗi 10 phút/người, tắt bằng `streak_enabled` (Cài đặt › Thông báo).
- Giao diện: `star-shop.tsx` (đồng hồ chuỗi, 2 trang đổi sao, popup), `stars-wallet.tsx` lật trang lịch qua gáy (CSS 3D); màn hẹp thì thay chỗ. Nhà của Starly: nút "Bày đồ", ảnh `public/mascot/house/*.svg`, bày/cất lưu `user_metadata.sp_house`.
- SQL: `backend/supabase_star_shop.sql` (cột `study_days.reached_at`, `billing_orders.voucher`). Test: `test_stars.py` mục 12–13, `test_billing.py` mục 16, `test_streak_mail.py`.
- Thẻ trong túi (2/12/2026): Khôi phục chuỗi (100 sao) và Ngày nghỉ phép (80 sao) đổi lúc nào cũng được, cất vào túi (`buy:streak.*`). Dùng ở trang Nhật ký: 2 nút "Thẻ khôi phục ×N", "Ngày nghỉ phép ×N" → `POST /api/stars/use` (`use:streak.restore:<mốc>` khi chuỗi vừa đứt ≤ 48 giờ; `use:streak.leave:<YYYY-MM-DD>` chọn trên lịch, từ hôm nay tới 60 ngày). Ngày nghỉ phép bắt đầu trước hạn chót thì hạn +24 giờ; lịch đóng mộc đỏ "Nghỉ phép". `streak_clock` có `restores`, `leaves`, `leave_days`.
