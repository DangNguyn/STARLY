# StudyPilot: phân tích luồng buổi học, buổi ôn và bài kiểm tra

Ngày rà soát: 26/11/2026, dựa trên `main` tại commit `bb64740` và dữ liệu thật trên Supabase.
Người đọc: người đang sửa code StudyPilot (và Claude Code của người đó).

Số dòng trong file chỉ để tham khảo vì code thay đổi liên tục. Hãy tìm theo **tên hàm hoặc endpoint**.

---

## 1. Flow chuẩn (chủ dự án đã chốt)

1. Tải tài liệu lên và chọn kế hoạch. Các buổi học được đưa lên **lịch tháng trong trang kế hoạch** (`/study-plans/[planId]`). Không làm lịch chung cho nhiều kế hoạch.
2. **Mỗi buổi học có 1 quiz riêng** (10 câu), kể cả khi một ngày có nhiều buổi.
3. Học xong một buổi và nộp quiz gốc lần đầu thì buổi đó **hoàn thành**, bất kể điểm.
   - Ngày chỉ được đánh **dấu X** trên lịch khi **mọi buổi của ngày** đã nộp quiz gốc.
   - Đạt (≥ 80%): **xanh**.
   - Không đạt (< 80%): người dùng **bắt buộc chọn ngày ôn**. Buổi ôn hiện trên lịch vào ngày đã chọn.
4. Buổi ôn **làm được bất cứ lúc nào**, không cần đợi tới ngày đã chọn. Ôn xong nội dung thì làm **bài kiểm tra ôn tập** (10 câu).
   - Đạt (≥ 80%): buổi ôn hoàn thành (xanh).
   - Không đạt: **khoá toàn bộ kế hoạch đó**, nghĩa là không học buổi khác và không vào buổi ôn khác. Người dùng phải ôn lại ngay rồi làm **bài tổng hợp 20 câu**: đúng 10 câu của bài kiểm tra ôn tập vừa làm + 10 câu của quiz gốc. Giữ nguyên câu hỏi, chỉ xáo thứ tự.
5. Làm xong bài 20 câu thì chấm điểm, có nhận xét AI, rồi mở khoá kế hoạch. Buổi ôn được tính **hoàn thành** trong cả hai trường hợp:
   - Đạt: hoàn thành bình thường (xanh).
   - Không đạt: vẫn hoàn thành nhưng gắn cờ **"cần chú ý"** (màu riêng, ví dụ vàng/cam). Phần đó vẫn nằm trong trang Đánh giá năng lực.
6. **Mọi bài đã nộp** (quiz gốc, bài kiểm tra ôn tập, bài 20 câu) đều phải xem lại được kết quả, có giải thích câu sai và **nhận xét AI ở mọi mức điểm**. Bài điểm cao thì AI khen và gợi ý ôn tiếp phần nào.

Ngưỡng điểm dùng chung (theo đặc tả F6): **< 50 yếu**, **50–79 cần củng cố**, **≥ 80 đạt**. Điểm đúng 80% là **đạt**.

### Giả định cho các trường hợp flow chưa nói rõ (nếu khác thì báo lại)

- **Đã qua ngày ôn mà chưa ôn:** vẫn cho ôn, buổi ôn hiện đỏ kèm chữ "trễ". Không tự chuyển sang bài 20 câu.
- **Trước bài 20 câu:** người dùng phải đi qua phần ôn lại, tức là trang tóm tắt chế độ `mode=review` có câu hỏi lồng, rồi mới mở bài. Không chọn ngày.
- **Bài 20 câu chỉ làm 1 lần.** Làm xong thì dù điểm thế nào kế hoạch cũng mở khoá lại. Nếu người dùng đóng app giữa chừng, khoá vẫn giữ nguyên.
- **Khoá kế hoạch không chặn** bài 20 câu, phần ôn lại của chính nó, và việc xem lại kết quả cũ (chỉ xem, không làm bài mới).
- **Nhiều buổi cùng ngày đều trượt:** mỗi buổi có buổi ôn riêng. Khi một bài 20 câu đang chờ làm thì các buổi ôn khác cũng bị khoá.

---

## 2. Bảng trạng thái cần thống nhất

| Đối tượng | Trạng thái | Khi nào chuyển | Hiển thị trên lịch |
|---|---|---|---|
| Buổi học (`study_sessions.status`) | `scheduled` → `in_progress` → `completed` | `in_progress` khi vào học hoặc trả lời câu hỏi lồng; `completed` **chỉ** khi nộp quiz gốc của chính buổi đó | Chưa học / Đang học / X |
| Kết quả quiz gốc | đạt / không đạt | Theo lượt nộp **đầu tiên** | X xanh / X kèm tag buổi ôn |
| Buổi ôn (`review_plans`) | `pending` (chưa chọn ngày hoặc chưa ôn) → `in_progress` (đã ôn, mở bài kiểm tra) → `final_required` (**mới**, bài ôn trượt, chờ bài 20 câu) → `completed` (+ `needs_attention`) | Xem mục 1 | Hồng / đỏ "trễ" / xanh / vàng "cần chú ý" |
| Kế hoạch | khoá / mở | Khoá khi có buổi ôn ở `final_required` | Mọi nút "Vào học" và "Vào ôn" khác hiện ổ khoá kèm lý do |

---

## 3. Lỗi bạn đang gặp: làm quiz rồi mà kế hoạch vẫn "chưa hoàn thành"

**Bằng chứng từ dữ liệu:** 10 buổi học thì 9 buổi đã `completed`. Riêng **buổi 8 (25/11) vẫn `in_progress` và không có quiz nào gắn với nó**. Không có quiz nào tên "Bài kiểm tra buổi học 8". Ngày 25/11 có 3 buổi: 8, 9 và 10.

**Nguyên nhân 1: lúc lập kế hoạch, tạo quiz cho buổi 8 bị lỗi và không có đường tạo lại.**
- `frontend/src/app/study-plans/page.tsx` tạo quiz cho từng buổi (`/api/quizzes/generate`, thử lại 2 lần). Lỗi chỉ được gom vào `quizFailures` rồi báo một dòng "Chưa tạo được x/y bài kiểm tra".
- Sau đó không có chỗ nào tạo bù quiz cho buổi còn thiếu.

**Nguyên nhân 2: trang học coi cả ngày là một khối và chỉ lấy một quiz.**
- `frontend/src/app/study-materials/study-materials-client.tsx`, hàm `completeDay`:
  - Gọi `practice-complete` cho **mọi buổi** trong ngày, nên cả 3 buổi đều sang `in_progress`.
  - Sau đó dùng `quizzes.find(... sessionIds.includes(item.study_session_id))`, tức là chỉ lấy **quiz đầu tiên tìm được** trong ngày.
  - Quiz đó (của buổi 9 hoặc 10) đã nộp rồi, nên nút đổi thành "Xem kết quả bài kiểm tra". Đây chính là hiện tượng "bấm vào học thì lại xem kết quả".
- Buổi 8 không bao giờ có nút làm quiz, nên mãi ở trạng thái "Đang học, chưa nộp bài kiểm tra".

**Nguyên nhân 3: trang kế hoạch không báo thiếu quiz.**
- Trong `study-plans/[planId]/page.tsx`, `quizTasks` chỉ tạo việc "Làm bài kiểm tra" khi `insight.quizId` có giá trị.
- Buổi không có quiz thì không hiện việc gì, cũng không có thông báo lỗi.

Backend làm đúng: `_mark_session_completed_by_quiz` trong `submit_quiz_attempt` đánh dấu `completed` khi quiz gốc có `study_session_id`.

---

## 4. Đối chiếu từng bước: hiện tại và cần sửa

| # | Bước trong flow | Code hiện tại | Đánh giá |
|---|---|---|---|
| A | Mỗi buổi 1 quiz, ngày có nhiều buổi | `completeDay` chỉ mở 1 quiz/ngày; quiz tạo lỗi thì không tạo lại | **Sai** (mục 3) |
| B | Đánh dấu X khi xong ngày | `lib/study-calendar.ts`: `done = mọi entry của ngày done` rồi hiện `DoneStamp`. Đã đúng ý "mọi buổi". | Gần đúng, nhưng thiếu màu đạt/không đạt (xem E) |
| C | Ngưỡng 80 = đạt | Lẫn lộn: `submit_quiz_attempt` có `if score > 80` (mastery) và `elif score <= 80` (nhận xét dự phòng); `get_quiz_attempts` có `score <= 80`; analytics có `score > 80`. Chỗ khác dùng `< 80` / `>= 80`. | **Sai ở biên 80%** (bài 8/10 bị gắn "cần ôn lại") |
| D | Buổi ôn làm bất cứ lúc nào | Backend `practice-complete` không xét ngày (đúng). Nhưng trang kết quả `quiz-results/[attemptId]` chỉ hiện nút làm lại khi `!reviewDate \|\| reviewDatePassed` (`reviewDate < today`), tức là **ẩn từ trước tới hết ngày ôn**. Trang kế hoạch chỉ đưa buổi ôn vào "Hôm nay" khi `reviewDate <= today` hoặc khẩn. | **Sai một phần**: phải cho vào ôn ngay sau khi chọn ngày |
| E | Lịch: xanh nếu đạt, buổi ôn hiện trên lịch | Lịch có entry `review` theo `reviewDate` (đúng). Ô ngày chỉ có `DoneStamp` chung, không phân biệt đạt / không đạt / cần chú ý. | **Thiếu** |
| F | Bài ôn trượt thì khoá kế hoạch + bài 20 câu | `submit_quiz_attempt` mục 14.1: bài ôn < 80% thì review plan về `pending`, xoá thời gian ôn, bắt ôn lại và **làm lại đúng bài ôn đó, lặp vô hạn**. Không có bài 20 câu, không khoá kế hoạch. `_is_study_session_unlocked` chỉ xét các ngày trước đã `completed`. | **Chưa có** |
| G | Bài 20 câu trượt thì vẫn hoàn thành + "cần chú ý" | Không có trạng thái hay cờ nào như vậy | **Chưa có** |
| H | Mọi bài có nhận xét AI, kể cả điểm cao | Trang kết quả luôn gọi `POST /api/quiz-attempts/{id}/assessment` (đúng). Nhưng: (1) **`ANTHROPIC_API_KEY` trong `backend/.env` đang bị Anthropic trả 401 `invalid x-api-key`**, nên mọi nhận xét đều lỗi và rơi về câu mẫu `ai_model = "Fallback"`. Ví dụ bài 90% chỉ có câu "Xuất sắc! ..." và `recommendations = []`. (2) `build_attempt_assessment` chỉ gọi Claude, **không rơi về Groq** như các việc "light" khác. (3) Nhận xét dự phòng cho ≥ 80% không gợi ý ôn phần tiếp theo. | **Sai**: điểm cao không có nhận xét thật |
| I | Xem lại kết quả + giải thích câu sai cho mọi loại bài | `quiz-results/[attemptId]` + `wrong-answer-review.tsx` dùng chung cho mọi lượt làm | Đúng; cần kiểm tra thêm cho bài 20 câu mới |

**Dữ liệu cũ cần dọn** (không bắt buộc, nhưng làm lệch số liệu): 4 quiz "Bài kiểm tra buổi học 1/2" không gắn buổi nào, 2 review plan `pending` không có bài kiểm tra lại, và nhiều lượt làm `in_progress` bị bỏ dở.

---

## 5. Prompt sửa (gửi lần lượt cho Claude Code, mỗi prompt một lượt)

Theo `CLAUDE.md`: với thay đổi lớn, Claude phải đưa kế hoạch và **chờ duyệt** rồi mới code.

Thứ tự nên làm: **L1 → L2 → L7 → L3 → L4 → L5 → L6 → L8**. L7 (trạng thái bài học dùng chung, ở mục 8) dựa vào L2. L3, L4 và L5 nên viết trên hàm dùng chung của L7 để khỏi sửa 4 trang nhiều lần.

### L1. Mỗi buổi một quiz, tạo bù quiz bị thiếu (sửa lỗi buổi 8)

```text
Lỗi: ngày có nhiều buổi học (vd 25/11 có buổi 8, 9, 10) thì chỉ mở được 1 quiz; buổi 8 không có quiz (tạo lỗi lúc lập kế hoạch) nên mãi "Đang học, chưa nộp bài kiểm tra".
Quy tắc đã chốt: MỖI BUỔI 1 QUIZ RIÊNG. Ngày chỉ hoàn thành khi mọi buổi của ngày đã nộp quiz gốc.

Sửa:
1. Backend: thêm endpoint POST /api/study-sessions/{session_id}/ensure-quiz. Nếu buổi chưa có quiz gốc (quizzes.study_session_id = buổi, không phải bài làm lại) thì tạo bằng đúng logic của /api/quizzes/generate (10 câu, tiêu đề "Bài kiểm tra buổi học N" với N là thứ tự buổi trong kế hoạch). Đã có thì trả quiz đó. Chỉ 1 quiz gốc cho mỗi buổi: kiểm tra trước khi tạo.
2. frontend/src/app/study-materials/study-materials-client.tsx, hàm completeDay: thay quizzes.find(...) bằng danh sách theo TỪNG buổi của ngày. Mỗi buổi một nút: chưa có quiz thì gọi ensure-quiz rồi mở; chưa nộp thì "Làm bài kiểm tra buổi N"; đã nộp thì "Xem kết quả buổi N". Nút thẳng hàng theo cột cố định, mỗi buổi một dòng.
3. frontend/src/app/study-plans/[planId]/page.tsx: buổi in_progress mà không có quizId cũng phải hiện việc "Làm bài kiểm tra" (gọi ensure-quiz khi bấm), không được im lặng.
4. Trang tạo kế hoạch: nếu quizFailures khác rỗng, vẫn cho đi tiếp (ensure-quiz sẽ tạo bù khi người dùng tới buổi đó), báo rõ buổi nào sẽ được tạo bù.
Kiểm tra: buổi 8 ngày 25/11 trên dữ liệu thật phải làm được quiz, nộp xong thì buổi 8 = completed và ngày 25/11 có dấu X. Chụp màn hình trang kế hoạch và trang học ngày 25/11.
```

### L2. Gom ngưỡng điểm về một chỗ (P4), đúng 80% là đạt

```text
Ngưỡng đang rải rác và sai ở biên 80%: trong backend/main.py có "if score > 80" (mastery_level trong submit_quiz_attempt và trong analytics), "elif score <= 80" (nhận xét dự phòng trong submit_quiz_attempt và get_quiz_attempts).
Quy tắc (đặc tả F6): <50 yếu (not_mastered), 50–79 cần củng cố (needs_review), >=80 đạt (mastered); 50 thuộc nhóm giữa, 80 thuộc nhóm đạt.
Sửa: tạo một chỗ duy nhất cho hằng số và hàm mastery_for_score(score), dùng lại review_tier trong attempt_assessment.py hoặc gom chung với nó. Thay MỌI chỗ so sánh 50/80 trong backend (grep "score [<>]=\? *[58]0"), và PASS_SCORE/levelKey ở frontend (study-plans/[planId], quiz-results, lib/review-urgency.ts) cùng đọc theo quy tắc này.
Thêm test assert (script chạy thẳng như các test_*.py khác): điểm 49, 50, 79, 80, 100 ra đúng nhóm.
```

### L3. Buổi ôn vào được bất cứ lúc nào sau khi đã chọn ngày

```text
Quy tắc: không đạt quiz gốc thì BẮT BUỘC chọn ngày ôn (giữ nguyên). Nhưng chọn xong là vào ôn và làm bài kiểm tra ôn tập được NGAY, không cần đợi tới ngày đó. Ngày ôn chỉ để hiện trên lịch và nhắc email.
Sửa:
1. frontend/src/app/quiz-results/[attemptId]/page.tsx: điều kiện hiện nút làm bài kiểm tra lại đang là (!reviewDate || reviewDatePassed), tức là ẩn trước ngày ôn. Đổi thành: hiện khi đã có reviewDate và buổi ôn chưa completed.
2. frontend/src/app/study-plans/[planId]/page.tsx: buổi ôn đã có ngày nhưng chưa tới ngày vẫn phải có nút "Vào ôn" (ở mục Sắp tới và trong ô lịch), không chỉ khi reviewDate <= hôm nay.
3. Quá ngày ôn mà chưa làm: vẫn cho vào, hiện đỏ "trễ" (đã có late/hasLate).
Kiểm tra: một bài < 80%, chọn ngày ôn là ngày mai, rồi phải vào ôn và làm bài kiểm tra lại được ngay hôm nay.
```

### L4. Bài ôn trượt: khoá kế hoạch + bài tổng hợp 20 câu

```text
Quy tắc đã chốt:
- Bài kiểm tra ôn tập (retake) < 80% thì KHÔNG lặp lại bài ôn nữa. Review plan chuyển sang trạng thái mới "final_required"; khoá TOÀN BỘ kế hoạch đó (mọi buổi học và buổi ôn khác) cho tới khi nộp bài 20 câu. Kế hoạch môn khác không bị ảnh hưởng.
- Người dùng ôn lại ngay: mở trang ôn (mode=review) của buổi đó, trả lời câu hỏi lồng, rồi mở bài tổng hợp 20 câu. Không chọn ngày.
- Bài 20 câu = đúng 10 câu của bài kiểm tra ôn tập vừa làm + 10 câu của quiz gốc, giữ nguyên câu hỏi, xáo thứ tự câu (nếu xáo đáp án trắc nghiệm thì phải đổi correct_answer theo). Không gọi AI để tạo câu.
- Bài 20 câu chỉ làm 1 lần. Nộp xong: >=80% thì review plan completed; <80% thì vẫn completed nhưng needs_attention = true. Mở khoá kế hoạch trong cả hai trường hợp.
Sửa (đưa kế hoạch trước, có thể cần SQL: thêm cột review_plans.final_quiz_id, review_plans.needs_attention boolean default false, cho phép status "final_required"; ghi SQL vào backend/supabase_grants.sql như các lần trước):
1. submit_quiz_attempt, nhánh 14.1 (bài là retake của review plan): thay việc đặt lại "pending" bằng: tạo quiz tổng hợp (quizzes.study_session_id = null, gắn với review plan qua final_quiz_id; copy quiz_questions của 2 bài), đặt status = "final_required". Thêm nhánh: bài vừa nộp là final_quiz_id thì đặt completed + needs_attention theo điểm.
2. _is_study_session_unlocked và mọi endpoint mở bài (/start, practice-complete, review-material, start-review, /api/quizzes/{id}/start): nếu kế hoạch có review plan "final_required" thì từ chối mọi buổi và bài khác (403, nêu lý do và link tới buổi cần ôn), trừ phần ôn và bài 20 câu của chính review plan đó.
3. Frontend: banner khoá ở trang kế hoạch và trang học (giải thích vì sao, nút "Ôn lại ngay"); các nút khác hiện ổ khoá. Trang kết quả bài ôn trượt: nút chính "Ôn lại và làm bài tổng hợp 20 câu".
4. Viết test script với Supabase giả (theo kiểu test_session_completion.py) cho chuỗi: quiz gốc 60% → retake 50% → final_required + khoá → final 70% → completed + needs_attention + mở khoá; và final 85% → completed, không cờ.
```

### L5. Lịch: dấu X, xanh, buổi ôn, "cần chú ý"

```text
Lịch tháng trong trang kế hoạch (components/study-calendar.tsx, lib/study-calendar.ts, calendarEntries trong study-plans/[planId]/page.tsx). Không làm lịch chung nhiều kế hoạch.
Quy tắc hiển thị:
- Ngày học: chưa xong thì như hiện tại. Mọi buổi của ngày đã nộp quiz gốc thì có dấu X (DoneStamp). Màu X: xanh nếu mọi buổi của ngày đạt (>=80% lần đầu), hoặc buổi trượt đã được ôn đạt; đỏ/hồng nếu còn buổi ôn chưa xong; vàng/cam nếu có buổi needs_attention.
- Ngày ôn: entry "review" (đã có) hiện đúng ngày đã chọn; ôn đạt thì xanh, trễ thì đỏ (đã có), xong mà needs_attention thì vàng "cần chú ý".
- Ngày có review plan final_required: tag nổi bật "Cần làm bài tổng hợp".
Thêm field cho CalendarEntry (vd result: "passed" | "pending_review" | "needs_attention") thay vì chỉ done. Thêm chú giải màu dưới lịch. Mỗi ý một dòng, chữ và nút thẳng hàng; tự chụp màn hình kiểm tra trên desktop và mobile.
```

### L6. Mọi bài đều có nhận xét AI và giải thích câu sai

```text
Hiện trạng: trang quiz-results luôn gọi POST /api/quiz-attempts/{id}/assessment, nhưng
(1) build_attempt_assessment (backend/attempt_assessment.py) chỉ gọi Claude, Claude lỗi thì endpoint trả 502 và trang chỉ còn câu mẫu "Fallback";
(2) nhận xét dự phòng cho >=80% không có gợi ý (recommendations = []).
Sửa:
1. build_attempt_assessment: Claude lỗi thì rơi về Groq (ai_text.generate_light_text hoặc groq_client), giống các việc tier "light" khác; ghi ai_model đúng nguồn. Frontend coi đánh giá Groq là hợp lệ (đang chỉ nhận ai_model === "Claude", nên gọi lại AI mỗi lần mở trang).
2. Mọi mức điểm phải có summary + recommendations. Với >=80%: khen cụ thể phần làm tốt và gợi ý buổi tiếp theo trong kế hoạch (tên chủ đề buổi kế tiếp, ngày học). Không liệt kê điểm yếu.
3. Bài kiểm tra ôn tập và bài 20 câu (L4) cũng có prompt riêng: so sánh với lần làm trước (tiến bộ hay chưa), nêu phần vẫn sai; bài 20 câu trượt thì nói rõ phần "cần chú ý" và cách ôn trước ngày thi.
4. Kiểm tra wrong-answer-review hiện giải thích cho mọi câu sai ở cả 3 loại bài, kể cả câu điền khuyết.
Kiểm tra: mở kết quả bài 90% (attempt ac3c4048...), bài retake và bài 20 câu: cả 3 đều có nhận xét không phải "Fallback".
```

---

## 6. Việc cần làm ngay, không phải sửa code

- **Thay `ANTHROPIC_API_KEY` trong `backend/.env`.** Khoá hiện tại bị Anthropic trả 401 `invalid x-api-key`, nên không có nhận xét AI, tóm tắt hay quiz mới nào dùng Claude chạy được. Tạo khoá mới tại console.anthropic.com, rồi khởi động lại backend.
- Sau khi sửa L1, mở lại buổi 8 (25/11) để tạo và làm quiz bù.

## 7. Kịch bản kiểm tra toàn luồng (sau khi sửa xong)

1. Ngày có 2 buổi: học buổi 1, nộp quiz 90%. Ngày chưa có X. Học buổi 2, nộp quiz 85%. Ngày có X xanh.
2. Quiz gốc 60%: bắt buộc chọn ngày ôn (ngày mai). Ôn và làm bài ôn được ngay hôm nay. Bài ôn 80% thì buổi ôn xanh.
3. Quiz gốc 40%, bài ôn 30%: cả kế hoạch khoá, có banner. Ôn lại rồi làm bài 20 câu (10 + 10 câu cũ, đã xáo). Đạt 70% thì buổi ôn hoàn thành vàng "cần chú ý", kế hoạch mở khoá.
4. Biên điểm: 8/10 (80%) là đạt ở mọi nơi (lịch, trang kết quả, Đánh giá năng lực).
5. Mỗi bài ở trên: mở lại trang kết quả, phải có giải thích câu sai và nhận xét AI (không phải câu mẫu).
6. Đồng bộ giữa các trang (sau L7, L8): chọn 3 bài (một bài ≥ 80%, một bài 50–79%, một bài < 50% đã làm kiểm tra lại). Mở Tổng quan, Kế hoạch, Đánh giá năng lực và Kiểm tra kiến thức. Với mỗi bài, cả 4 trang phải ghi cùng điểm lần đầu, cùng điểm mới nhất, cùng nhãn, cùng số thứ tự buổi, và cùng nút dẫn tới cùng một trang. Mục "Hôm nay" của Tổng quan và Kế hoạch phải có cùng danh sách việc.

---

## 8. Hiển thị không đồng bộ giữa các trang

Phần này kiểm tra ngày 26/11/2026 bằng cách mở 4 trang trên dữ liệu thật: Tổng quan (`app/page.tsx`), Kế hoạch (`app/study-plans/[planId]/page.tsx`), Đánh giá năng lực (`app/weak-areas/page.tsx`) và Kiểm tra kiến thức (`app/quizzes/page.tsx`).

### Lỗi logic nằm ở đâu

**Nguyên nhân gốc:** không có chỗ nào định nghĩa chung "trạng thái của một bài học". Mỗi trang tự tải dữ liệu thô (sessions, quizzes, attempts, review plans) rồi tự tính lại theo cách riêng:

| Trang | Tự tính ở đâu | Ngưỡng đạt | Lấy điểm nào |
|---|---|---|---|
| Tổng quan | `buildView` → `latestBySession`, `reviewFor` | `MASTERY_SCORE = 80` | Lượt **mới nhất**, tính cả bài kiểm tra lại |
| Kế hoạch | `insights` (useMemo), `calendarEntries`, `stats` | `PASS_SCORE = 50` (và `< 80` ở lịch) | Quiz **gốc** cho nhãn; `currentScore` = mới nhất, chỉ dùng để sắp xếp |
| Đánh giá năng lực | các hàm nhóm theo chương, `PASS_SCORE` | `PASS_SCORE = 50` (và 80 cho "Nắm vững") | Cả lần đầu và kiểm tra lại, "hiện tại" = mới nhất |
| Kiểm tra kiến thức | `getAttemptPercent`, nhóm theo kế hoạch | 80 / 50 cho màu | Lượt mới nhất của từng quiz |

Vì vậy cùng một bài, mỗi trang cho ra điểm, nhãn và nút khác nhau.

### 8 chỗ lệch (kèm ví dụ trên dữ liệu thật)

1. **Ngưỡng đạt sai ở 2 trang.** `PASS_SCORE = 50` trong trang Kế hoạch và trang Đánh giá năng lực.
   - Trang Kế hoạch: `passed = score >= 50`. Bài *Life cycle of technology* (70%) có bước Quiz trong "Hành trình của bài này" hiện ✓ đạt. Trong khi đó trang kết quả bắt làm bài kiểm tra lại, và lịch ghi "Cần củng cố".
   - Trang Đánh giá năng lực: `pendingReviewId` chỉ được gắn khi `< 50`. Vì vậy 5 bài 50–79% chỉ hiện dòng "Còn 5 bài học khác dưới 80%", không có nút vào ôn.

2. **Mục "Hôm nay" khác nhau.**
   - Trang Kế hoạch có `overdueLearning` (buổi học đã qua ngày mà chưa xong), nên hiện *Definitions of MOT – trễ lịch từ 25/11, nên học bù hôm nay* (chính là buổi 8 thiếu quiz).
   - Trang Tổng quan chỉ lấy buổi có `scheduled_start` đúng hôm nay, nên buổi trễ không bao giờ hiện. Hôm nay trang Tổng quan có 5 việc, trang Kế hoạch có 6.

3. **"Lần trước bao nhiêu %" lấy từ lượt làm khác nhau.** Bài *Life cycle*: lịch ghi "Quiz 7/10 (70%)" (quiz gốc), trang Tổng quan ghi "Lần trước 50%" (bài kiểm tra lại), trang Đánh giá năng lực ghi "Lần đầu 70% · Kiểm tra lại 50%".

4. **Cùng một việc, nút và đích đến khác nhau.** Bài *Development chain* (18/11) có bài kiểm tra lại đã mở:
   - Tổng quan: "Làm bài", mở thẳng `/quizzes/{retake}`.
   - Đánh giá năng lực: "Làm bài ôn".
   - Kế hoạch: "Vào ôn", mở trang tóm tắt `mode=review` (`getTaskAction` luôn trả "Vào ôn" cho việc ôn).

5. **Tên mức điểm khác nhau.**
   - 50–79%: trang Kế hoạch ghi "Cần củng cố", Đánh giá năng lực ghi "Cần cải thiện".
   - Dưới 50%: trang Kế hoạch ghi "Yếu", Đánh giá năng lực ghi "Cần ôn lại".

6. **Đánh số buổi khác nhau.** Cùng bài *Classification* (17/11): quiz gốc tên "Bài kiểm tra buổi học **3**" (đếm theo buổi), bài kiểm tra lại tên "Kiểm tra lại ngày học **2**" (đếm theo ngày), trang Đánh giá năng lực ghi "NGÀY HỌC 2". Một vài bài kiểm tra lại cũ còn tên "Kiểm tra lại ngày 2".

7. **Số liệu tổng mâu thuẫn.**
   - Trang Kế hoạch ghi "1 chương · **0 đã học** · 1 cần ôn lại" ngay cạnh "90% · 9/10 buổi". Lý do: `stats.chaptersDone` chỉ đếm chương có **mọi** buổi đã xong, mà chương duy nhất còn thiếu buổi 8. Các trang khác đếm theo bài ("8 bài cần ôn").
   - Kiểm tra kiến thức ghi "25 lượt đã làm" (đếm mọi lượt nộp), Đánh giá năng lực ghi "16 lượt kiểm tra" (thực ra là số bài đã có điểm).

8. **"Môn ma" ở trang Kiểm tra kiến thức.** Trang ghi "2 môn"; môn thứ hai là "Chưa xác định môn học · Kế hoạch ôn tập · 12 bài · 3/12 đã làm · 15%". Đó là các quiz cũ không gắn với buổi học nào (xem phần "dữ liệu cũ cần dọn" ở mục 4). Chúng kéo lệch cả số "29 bài kiểm tra" và "điểm TB".

### Quy tắc hiển thị chung (đề xuất, chủ dự án duyệt)

- **Điểm lần đầu** = quiz gốc, lượt nộp đầu tiên. Dùng để quyết định đạt hay không và có cần buổi ôn không.
- **Điểm hiện tại** = lượt nộp mới nhất của quiz gốc, bài kiểm tra ôn tập hoặc bài 20 câu. Dùng cho "Lần trước", điểm tuần và xếp ưu tiên. Chỗ nào có đủ chỗ thì ghi cả hai: "Lần đầu 70% · Kiểm tra lại 50%".
- **Nhãn mức điểm** (một bộ duy nhất): < 50 "Yếu", 50–79 "Cần củng cố", ≥ 80 "Đạt" (riêng trang Đánh giá năng lực có thể ghi "Nắm vững"), cộng thêm "Cần chú ý" cho bài 20 câu trượt (L4).
- **Số thứ tự**: một cách đánh số duy nhất. Đề xuất "Buổi N" (đếm theo buổi trong kế hoạch) cho cả quiz gốc, bài kiểm tra lại và bài 20 câu, kèm ngày: "Buổi 3 · 17/11".
- **Việc tiếp theo của một bài** (một nút duy nhất, giống nhau ở mọi trang):
  - Chưa học: "Vào học".
  - Đang học, chưa nộp quiz: "Làm bài kiểm tra".
  - Trượt, chưa chọn ngày ôn: "Chọn ngày ôn".
  - Đã chọn ngày, chưa ôn xong nội dung: "Vào ôn".
  - Đã ôn xong, bài kiểm tra ôn tập đã mở: "Làm bài kiểm tra lại".
  - Bị khoá chờ bài 20 câu: "Ôn lại và làm bài tổng hợp".
  - Xong: "Xem lại".
- **"Hôm nay"** (Tổng quan và Kế hoạch giống hệt nhau): buổi học xếp hôm nay, buổi học trễ chưa xong, buổi ôn đến hạn hoặc trễ, bài chưa chọn ngày ôn, bài tổng hợp đang chờ.

### L7. Gom trạng thái bài học vào một hàm dùng chung

```text
Vấn đề: Tổng quan (app/page.tsx), Kế hoạch (app/study-plans/[planId]/page.tsx), Đánh giá năng lực (app/weak-areas/page.tsx) và Kiểm tra kiến thức (app/quizzes/page.tsx) mỗi trang tự tính trạng thái bài học, nên lệch nhau: PASS_SCORE = 50 ở Kế hoạch và Đánh giá năng lực (phải là 80); "Lần trước %" chỗ lấy quiz gốc, chỗ lấy lượt mới nhất; cùng một việc ôn có nút "Làm bài" / "Làm bài ôn" / "Vào ôn" dẫn tới các trang khác nhau; nhãn "Cần củng cố" và "Cần cải thiện", "Yếu" và "Cần ôn lại" lẫn lộn; "Hôm nay" của Tổng quan thiếu buổi học trễ mà trang Kế hoạch có.
Chi tiết và ví dụ ở mục 8 của docs/phan-tich-luong-kiem-tra.md.

Sửa (đưa kế hoạch trước, chờ duyệt):
1. Tạo frontend/src/lib/lesson-status.ts, hàm thuần (không gọi API, chạy được bằng node như lib/study-calendar.ts):
   buildLessonStatuses({ sessions, quizzes, attempts, todayKey, examKey }) trả về cho mỗi buổi học:
   { sessionId, order (Buổi N), dateKey, firstScore, currentScore, level ("weak" | "mid" | "pass" | "attention"), levelLabel, review: { planId, status, reviewDate, late }, next: { kind, label, href, locked } }.
   Ngưỡng lấy từ chỗ gom của L2 (<50 / 50–79 / >=80). Quy tắc nhãn, nút và "Hôm nay" theo mục "Quy tắc hiển thị chung".
   Thêm buildTodayTasks(statuses, todayKey) dùng chung cho mục "Hôm nay" của Tổng quan và Kế hoạch (gồm cả buổi học trễ chưa xong).
2. Cho 4 trang đọc từ hàm này. Xoá các PASS_SCORE, MASTERY_SCORE, scoreBand, reviewFor, latestBySession và getTaskAction tự tính riêng. Giữ nguyên giao diện, chỉ thay nguồn dữ liệu và chữ.
3. Trang Kế hoạch: bỏ dòng "x chương · y đã học" khi kế hoạch chỉ có 1 chương; nếu giữ thì đếm theo bài (số buổi đã học / tổng) cho khớp các trang khác.
4. Đổi chữ "lượt kiểm tra" ở Đánh giá năng lực thành "bài đã kiểm tra" nếu đó là số bài; hoặc đếm đúng số lượt nộp như trang Kiểm tra kiến thức.
5. Test: lib/lesson-status.test.ts (assert, chạy bằng node) cho các trường hợp: 49, 50, 79, 80; bài gốc 70 rồi kiểm tra lại 50; buổi trễ chưa học; buổi đã chọn ngày ôn ngày mai; bài kiểm tra lại đã mở.
Kiểm tra: mở 4 trang, so 3 bài (Life cycle 70→50, Development chain 10%, Strategic considerations 90%): cùng điểm, cùng nhãn, cùng nút, cùng đích. "Hôm nay" của Tổng quan và Kế hoạch có cùng danh sách. Chụp màn hình 4 trang.
```

### L8. Đánh số buổi thống nhất và dọn dữ liệu mồ côi

```text
1. Đánh số: dùng một cách duy nhất "Buổi N" (thứ tự buổi trong kế hoạch theo scheduled_start) cho quiz gốc ("Bài kiểm tra · Buổi N"), bài kiểm tra lại ("Kiểm tra lại · Buổi N") và bài tổng hợp ("Bài tổng hợp · Buổi N"). Tìm chỗ đặt tiêu đề trong backend/main.py (grep "Kiểm tra lại ngày") và chỗ tạo quiz ở trang tạo kế hoạch. Giao diện nên hiển thị số buổi tính từ lesson-status (L7) thay vì đọc từ tiêu đề đã lưu, để dữ liệu cũ cũng đúng.
2. Dọn dữ liệu cũ (viết script backend/cleanup_orphans.py, chạy thử ở chế độ chỉ in ra trước, xoá thật chỉ khi chủ dự án đồng ý):
   - quiz gốc không có study_session_id và cũng không phải bài kiểm tra lại của review plan nào (hiện có 4 bài "Bài kiểm tra buổi học 1/2");
   - review plan "pending" không có retake_quiz_id và review_items không có origin_session_id;
   - lượt làm "in_progress" của quiz đã có lượt nộp.
3. Trang Kiểm tra kiến thức: không hiện nhóm "Chưa xác định môn học" cho quiz không thuộc kế hoạch nào (hoặc ẩn nếu rỗng sau khi dọn).
Kiểm tra: trang Kiểm tra kiến thức chỉ còn 1 môn "quản trị công nghệ"; số bài, số lượt và điểm TB khớp với trang Đánh giá năng lực.
```
