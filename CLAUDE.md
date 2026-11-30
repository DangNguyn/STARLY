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
- Thiết kế: token màu `--sp-*` trong `app/globals.css` (tím `--sp-purple`, hồng `--sp-pink`, đỏ `--sp-red*` cho mức khẩn/hôm nay), viền 2px + bóng lệch (`sp-card-pop`, `sp-btn-primary`), font Anton (tiêu đề), Be Vietnam Pro (chữ), Playfair italic (`sp-accent`).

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
