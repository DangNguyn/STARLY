# StudyPilot: luồng hoạt động và chi phí AI

*Cập nhật 28/11/2026, theo code trên nhánh `main` (commit `daef716`).*

> **Cập nhật 29/11/2026:** mọi bước gọi Claude nay **chỉ dùng Haiku** (`claude-haiku-5-5`, giá $0,10/$0,50 mỗi triệu token), không còn dùng Sonnet. Các số tiền của bước dùng Sonnet bên dưới là số cũ; với Haiku, các bước đó rẻ hơn khoảng 20 lần.

Tài liệu này mô tả web chạy qua những bước nào, bước nào gọi AI (tốn tiền) và bước nào không, mỗi bước tốn khoảng bao nhiêu, cùng các cơ chế giảm chi phí đã có.

> **Ký hiệu độ tin cậy của số liệu**
> - **(đo)**: số token lấy từ phản hồi thật của Claude, đo trên tài liệu PDF 16 trang "Chapter 1 - Overview of Technology management".
> - **(ước tính)**: suy ra từ độ dài prompt và các số đo khác, chưa chạy thật.
>
> Tỷ giá dùng để quy đổi: khoảng 26.000đ/USD.

---

## 1. Tóm tắt nhanh

| Nhóm việc | Mô hình | Phần trong tổng chi phí một môn | Ghi chú |
|---|---|---|---|
| **Đọc tài liệu: dựng mục lục và soạn từng bài** | Claude **Sonnet 5.5** | **khoảng 60–70%** | Chạy **một lần** mỗi tài liệu |
| Học hằng ngày: quiz, câu hỏi lồng, nhận xét, kiểm tra lại | Claude **Haiku 5.5**; lỗi thì Groq | khoảng 25–35% | Tăng theo số buổi học |
| Mindmap, flashcard | Haiku / Groq | dưới 5% | Tạo một lần rồi lưu lại |
| Đăng nhập, xếp lịch, chấm điểm, danh sách, email | Không dùng AI | 0đ | |

**Một môn khoảng 100 trang PDF tốn khoảng 40–50 nghìn đồng tiền AI.** Phần lớn số tiền rơi vào lúc tải tài liệu lên. Riêng 3 file PowerPoint mẫu (198 slide) ước tính **khoảng 22–40 nghìn đồng**, xem mục 5.

---

## 2. Bảng giá các mô hình

| Mô hình | Dùng cho | Giá phần gửi vào (USD / 1 triệu token) | Giá phần AI viết ra (USD / 1 triệu token) | Ghi chú |
|---|---|---|---|---|
| `claude-sonnet-5-5` (`CLAUDE_MODEL_HEAVY`) | Mục lục, soạn bài | 2,00 | 10,00 | Ghi bộ nhớ đệm: 1,25 lần giá gửi vào. Đọc bộ nhớ đệm: 0,10 |
| `claude-haiku-5-5` (`CLAUDE_MODEL_LIGHT`) | Các việc nhẹ | 0,10 | 0,50 | Chạy ở mức suy nghĩ thấp (`effort: low`) |
| Groq `openai/gpt-oss-20b` | Dự phòng khi Claude lỗi; flashcard thử trước | gói miễn phí | gói miễn phí | Vượt giới hạn thì Groq **từ chối**, không tính tiền |

- Phần **AI viết ra** đắt gấp 5 lần phần gửi vào. Vì vậy soạn bài là bước tốn nhất.
- Giá dùng trong bảng thống kê của web nằm ở `backend/ai_usage.py` (`DEFAULT_PRICES`). Có thể ghi đè bằng biến môi trường `PRICE_<MODEL>=giá_vào,giá_ra`.

---

## 3. Luồng hoạt động và chi phí từng bước

```mermaid
flowchart TD
    A[Tạo kế hoạch] --> B["Kiểm tra AI còn chạy<br/>GET /api/ai-status · 0đ"]
    B --> C["Xem trước mục lục chương<br/>Sonnet · lưu lại theo nội dung file"]
    C --> D["Tải file lên + trích chữ trên máy chủ<br/>0đ · bỏ đầu/chân trang · trần 100 trang/file, 300 trang/môn"]
    D --> E{"File này đã có người tải?<br/>(cùng nội dung + ngôn ngữ)"}
    E -- Có --> F["Dùng lại kết quả đã lưu · 0đ"]
    E -- Chưa --> G["Soạn nội dung từng bài<br/>Sonnet · lưu đệm phần hướng dẫn"]
    F --> H["Xếp lịch theo ngày thi · 0đ"]
    G --> H
    H --> I["Tạo quiz gốc cho mỗi buổi<br/>Haiku (Groq dự phòng)"]
    I --> J[Học từng buổi]
    J --> K["Câu hỏi lồng<br/>Haiku · tạo 1 lần mỗi bài"]
    K --> L["Nộp quiz gốc · chấm điểm 0đ"]
    L --> M{"≥ 80%?"}
    M -- Đạt --> N["Nhận xét soạn sẵn · 0đ"]
    M -- Chưa đạt --> O["Nhận xét AI + nội dung bổ trợ<br/>+ tạo bài kiểm tra lại · Haiku"]
    O --> P["Nộp kiểm tra lại"]
    P --> Q{"≥ 80%?"}
    Q -- Đạt --> N
    Q -- Chưa đạt --> R["Bài tổng hợp 20 câu<br/>xáo câu cũ · 0đ tạo câu<br/>nhận xét AI khi nộp"]
```

### 3.1. Tạo kế hoạch: tốn nhiều nhất, chạy một lần mỗi tài liệu

| Bước | API / hàm | Mô hình | Chi phí | Ghi chú |
|---|---|---|---|---|
| Kiểm tra AI còn chạy | `GET /api/ai-status` → `claude_health()` | gọi `models.retrieve` | **0đ** | Kết quả được nhớ 10 phút |
| Xem trước mục lục chương | `POST /api/study-materials/preview-outline` → `build_outline` | Sonnet | khoảng $0,03–0,04 cho 16 trang (ước tính) | Lưu theo nội dung file (`.outline_cache/`), nên bước đọc chính **không phải trả lại** khoản này |
| Tải file lên, trích chữ | `upload` → `process` → `extract_text` | không dùng AI | **0đ** | pypdf / python-docx / python-pptx. Bỏ đầu trang, chân trang lặp lại. Vượt **100 trang hoặc slide có chữ mỗi file** (Word tính 2.500 ký tự là 1 trang), hoặc **300 trang mỗi môn**, thì báo lỗi trước khi gọi AI |
| **Soạn nội dung từng bài** | `POST /api/study-materials/{id}/analyze` → `analyze_document_with_claude` → `_write_lesson` | **Sonnet** | **Bài đầu khoảng $0,034, mỗi bài sau khoảng $0,019** (đo) | Phần hướng dẫn cố định (3.975 token) được lưu đệm: bài đầu chạy một mình để ghi đệm, các bài sau chạy song song 4 bài một lúc và đọc lại |
| ↳ Tài liệu trùng nội dung | như trên | không gọi AI | **0đ** | Thư viện dùng chung (`.outline_cache/analysis/`) |
| Xếp lịch | `generate_exam_schedule` | không dùng AI | **0đ** | |
| Tạo quiz gốc (10 câu) cho mỗi buổi | `POST /api/quizzes/generate` (hoặc `ensure-quiz` để tạo bù) | Haiku; lỗi thì Groq | khoảng $0,0025 mỗi buổi (ước tính) | Buổi đã có quiz thì dùng lại. Nhiều yêu cầu cùng lúc phải xếp hàng, không tạo trùng |
| Claude lỗi giữa chừng | | | Phần đã chạy vẫn bị tính | Trả lỗi 503, **không chuyển sang Groq**. Trang tạo kế hoạch tự xoá kế hoạch rỗng (`DELETE /api/exam-plans/{id}/abandon`) |

**Số đo thật (tài liệu PDF 16 trang, 8 bài):**
- Chữ gửi cho AI: **3.885 token**, sau khi đã bỏ đầu và chân trang.
- Mỗi bài: khoảng 1.000–1.500 token chữ tài liệu, 3.975 token hướng dẫn (đọc từ bộ nhớ đệm), và **1.600–2.400 token AI viết ra**.
- Tổng phần soạn bài khoảng $0,17. Tính cả mục lục, toàn bộ bước đọc tài liệu khoảng **$0,20, tức khoảng 5.200đ**, hay khoảng 330đ mỗi trang.

### 3.2. Học mỗi buổi: rẻ, nhưng tăng theo số buổi

Một buổi tương ứng một bài (hoặc một phần của bài). Theo số đo, cứ khoảng 0,6 buổi mỗi trang PDF.

| Bước | Khi nào chạy | API / hàm | Mô hình | Chi phí mỗi lần |
|---|---|---|---|---|
| Câu hỏi lồng (chỉ ở lần học đầu, `mode=learn`) | 1 lần mỗi bài, sau đó lưu lại | `POST /api/topics/{id}/practice-questions` → `practice_questions.py` | Haiku | khoảng $0,002 (ước tính) |
| Chấm bài | Mỗi lần nộp | `submit_quiz_attempt`, `grading.py`, `fill_blank_match` | không dùng AI | **0đ** |
| Xét câu điền khuyết gần nghĩa | Chỉ khi có câu điền khuyết bị chấm sai theo quy tắc | `fill_blank_ai.py` | Haiku; lỗi thì Groq; quá 15 giây thì bỏ qua | khoảng $0,0003 (ước tính) |
| Nhận xét sau khi nộp | **Chỉ khi chưa đạt (< 80%)** | `submit_quiz_attempt` → `generate_light_text` | Haiku; lỗi thì Groq | khoảng $0,0009 (đo: 4.670 token vào, 813 token ra) |
| ↳ Bài đạt (≥ 80%) | | nhận xét soạn sẵn (`ai_model="Template"`) | không dùng AI | **0đ** |
| Nội dung học bổ trợ | Nộp quiz gốc lần đầu mà chưa đạt và có phần yếu | `submit_quiz_attempt` (bước 14.2.1) | Haiku | khoảng $0,001–0,002 (ước tính) |
| Tạo bài kiểm tra lại (10 câu; dưới 50% thì 70% là câu điền khuyết) | 1 lần mỗi buổi chưa đạt | `generate_retake_quiz` | Haiku; lỗi thì Groq | khoảng $0,0025 (ước tính) |
| Ôn câu sai, xem lại | Mỗi lần mở | bảng ôn câu sai | không dùng AI | **0đ** |
| Bài tổng hợp 20 câu | Khi kiểm tra lại vẫn chưa đạt | `_create_final_quiz` (xáo 10 câu gốc + 10 câu kiểm tra lại) | không dùng AI tạo câu | **0đ** tạo câu, cộng khoảng $0,0009 nhận xét khi nộp |
| Nhận xét lại khi mở trang kết quả | Chỉ khi lúc nộp AI lỗi (lưu "Fallback") | `POST /api/quiz-attempts/{id}/assessment` → `attempt_assessment.py` | Haiku; lỗi thì Groq | khoảng $0,0009 |

**Chi phí một buổi:**
- **Trung bình** (giả định 40% số buổi phải kiểm tra lại): **khoảng $0,006, tức khoảng 155đ**.
- **Xấu nhất** (trượt quiz gốc, trượt luôn kiểm tra lại, phải làm bài tổng hợp): **khoảng $0,0097, tức khoảng 250đ**.

**Giới hạn theo luật hiện tại:** mỗi buổi chỉ có 1 bài kiểm tra lại và 1 bài tổng hợp, làm 1 lần. Quiz gốc chỉ tính lượt nộp đầu. Vì vậy chi phí mỗi buổi **có trần**, người học không thể khiến AI chạy mãi.

### 3.3. Tính năng khác

| Tính năng | API / hàm | Mô hình | Chi phí | Ghi chú |
|---|---|---|---|---|
| Mindmap kiến thức (gói Pro) | `POST /api/exam-plans/{id}/chapter-mindmap` → `mindmaps.py` | Haiku | khoảng $0,002 mỗi chương (ước tính) | Tạo **1 lần mỗi chương** rồi lưu. Gói miễn phí chỉ nhận khung mờ, không gọi AI. "Cả môn" ghép từ mindmap các chương |
| Flashcard theo bài | `generate_flashcards` | **Groq trước** (miễn phí); chất lượng chưa đạt thì Haiku | 0đ đến khoảng $0,0015 mỗi lần tạo | |
| Bộ flashcard tự tải tài liệu | `POST /api/flashcard-decks` → `flashcard_decks.py` | Groq trước, rồi Haiku | 0đ đến khoảng $0,002 | Cùng trần 100 trang |
| Tổng quan, danh sách, lịch, kết quả bài làm | các API GET | không dùng AI | **0đ** | Có bộ nhớ đệm đọc (`read_cache.py`) nên nhanh và nhẹ cho cơ sở dữ liệu |
| Email nhắc học | `email_notifications.py` | không dùng AI | **0đ** | Gửi qua Gmail |

---

## 4. Cơ chế giảm chi phí đang có

| Cơ chế | Nằm ở đâu | Tác dụng |
|---|---|---|
| Trích chữ trên máy chủ, không gửi file cho AI | `document_processor.py` | Chỉ trả tiền cho chữ; slide chỉ có ảnh **không tốn tiền** |
| Bỏ đầu trang, chân trang lặp lại | `strip_running_lines` | khoảng −7% chữ gửi vào (đo) |
| Trần 100 trang hoặc slide có chữ mỗi file (Word: 2.500 ký tự = 1 trang), 300 trang mỗi môn | `MAX_TEXT_PAGES`, `count_text_pages`, `MAX_PLAN_TEXT_PAGES` | Chặn file quá lớn trước khi gọi AI |
| Lưu mục lục theo nội dung file | `build_outline`, `.outline_cache/` | Bước xem trước và bước đọc chính chỉ trả tiền một lần |
| **Thư viện tài liệu dùng chung** | `analyze_document_with_claude`, `.outline_cache/analysis/` | Tài liệu trùng nội dung: người sau 0đ cho bước đọc |
| Lưu đệm hướng dẫn soạn bài | `cache_system=True` trong `_write_lesson` | khoảng −20% tiền soạn bài (đo trên 2 bài) |
| Việc nhẹ dùng Haiku ở mức suy nghĩ thấp | `tier="light"`, `_effort` | Rẻ khoảng 20 lần so với Sonnet |
| Bài đạt không gọi AI nhận xét | `_PassedNoAI`, `_passed_template` | Mọi lượt nộp đạt không tốn AI nhận xét (nếu khoảng 60% lượt nộp đạt thì bớt được chừng ấy lượt gọi; tỷ lệ này là giả định, chưa đo) |
| Câu hỏi lồng, mindmap, bài kiểm tra lại chỉ tạo một lần | lưu vào cơ sở dữ liệu | Không tạo lại khi mở lại trang |
| Khoá theo từng buổi khi tạo quiz | `_session_quiz_lock` | Nhiều yêu cầu cùng lúc không tạo trùng |
| Groq làm dự phòng | `ai_text.generate_light_text` | Claude lỗi thì việc nhẹ chuyển sang Groq (miễn phí) |

---

## 5. Ví dụ chi phí

### 5.1. PDF 16 trang (đo)
- Dựng mục lục và soạn 8 bài: **khoảng $0,20 (khoảng 5.200đ)**.
- 10 buổi học: khoảng $0,06–0,10, tức 1.600–2.500đ.
- **Tổng: khoảng 7.000–8.000đ.**

### 5.2. Ba file PowerPoint "Chương 1–3" (ước tính, không chạy thật)

| | Chương 1 | Chương 2 | Chương 3 | Tổng |
|---|---|---|---|---|
| Tổng slide | 46 | 67 | 85 | 198 |
| Slide có chữ (bị tính tiền) | 37 | 53 | 58 | 148 |
| Slide chỉ có ảnh (không tốn tiền) | 7 | 13 | 18 | 38 |
| Token gửi cho AI | 2.609 | 6.144 | 8.150 | 16.903 |

| Khoản | Thấp | Cao |
|---|---|---|
| Mục lục (Sonnet) | ~2.800đ | ~3.200đ |
| Soạn bài, 25–35 bài (Sonnet) | ~12.900đ | ~24.700đ |
| Học 31–43 buổi (Haiku) | ~4.800đ | ~10.800đ |
| Mindmap và flashcard | ~1.100đ | ~1.500đ |
| **Tổng** | **~21.600đ** | **~40.300đ** |

Lưu ý: web chưa đọc được chữ **trong hình ảnh** (3 file có 595 hình), SmartArt và ghi chú của người thuyết trình. Nội dung nằm ở những chỗ đó sẽ không có trong bài học.

---

## 6. Rủi ro chi phí còn lại

| Rủi ro | Mức độ | Hướng xử lý |
|---|---|---|
| Người dùng tải tài liệu dày liên tục | Trung bình | Đã có trần 100 trang mỗi file, 300 trang mỗi môn. Khi bán gói thì thêm quota trang cho mỗi gói |
| Tạo kế hoạch rồi xoá đi để tạo lại cùng tài liệu | Thấp | Thư viện dùng chung giúp lần đọc sau gần như 0đ |
| Thư viện lưu trên ổ đĩa một máy chủ | Thấp | Đổi máy chủ thì mất, AI chỉ đọc lại lần đầu. Khi chạy nhiều máy chủ thì chuyển sang bảng Supabase |
| Giá API hoặc tỷ giá thay đổi | Trung bình | Theo dõi bảng `ai_usage`, chỉnh `DEFAULT_PRICES` và giá gói |
| Sửa cách soạn bài nhưng quên làm mới thư viện | Thấp | Tăng `ANALYSIS_VERSION` trong `document_analyzer.py` mỗi khi đổi prompt hoặc khung câu trả lời |

---

## 7. Theo dõi chi phí

- **Bảng `ai_usage`** (Supabase) ghi mỗi lượt gọi Claude hoặc Groq: người dùng, tính năng, mô hình **thật đã gọi**, token gửi vào, token viết ra, token đọc và ghi bộ nhớ đệm, tiền ước tính.
  - Bản sửa 28/11 làm hai việc: ghi đúng tên mô hình (trước đó lượt Haiku bị ghi là Sonnet), và ghi cả các lượt Claude trả về văn bản (trước đó bị bỏ sót).
- Các view thống kê trong `backend/supabase_usage.sql`: `admin_usage_by_user`, `admin_usage_by_feature`, `admin_usage_by_document`, `admin_usage_by_day`.
- **Số dư và hoá đơn thật:** console.anthropic.com → Settings → Billing (số dư); mục Usage / Cost (tiền đã dùng). Khoá API thường của web không xem được số dư.
- **Đếm token trước khi chạy thật:** API `count_tokens` của Anthropic miễn phí. Cách này đã dùng để ước tính 3 file PowerPoint ở mục 5.2.
