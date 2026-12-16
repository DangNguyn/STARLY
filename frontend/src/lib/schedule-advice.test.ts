// node src/lib/schedule-advice.test.ts
import assert from "node:assert/strict";
import { scheduleAdvice } from "./schedule-advice.ts";
import { SESSION_MAX_CHARS } from "./plan-limits.ts";

const hours = (h: number) => Math.round(h * SESSION_MAX_CHARS); // tài liệu cần đúng h giờ bài mới

// 1. Vừa lịch: không gợi ý
assert.equal(scheduleAdvice(hours(3), 5, 1, 20), null);

// 2. 10 giờ bài mới, 5 ngày × 1 giờ (4 giờ) → tăng lên 3 giờ/ngày (5×3×0,8 = 12), hoặc 13 ngày × 1 giờ
let a = scheduleAdvice(hours(10), 5, 1, 30)!;
assert.equal(a.raiseHours, 3);
assert.equal(a.daysAtCurrent, 13);
assert.equal(a.daysAtMax, null);
assert.equal(a.cutPagesAtBest, 0);

// 3. 10 giờ, 2 ngày × 1 giờ, thi sau 5 ngày: 4 giờ/ngày vẫn thiếu, giữ 1 giờ cần 13 ngày (không đủ) → 4 giờ × 4 ngày
a = scheduleAdvice(hours(10), 2, 1, 5)!;
assert.equal(a.raiseHours, null);
assert.equal(a.daysAtCurrent, null);
assert.equal(a.daysAtMax, 4);

// 4. 30 giờ, thi sau 3 ngày: chọn gì cũng không đủ → phải bỏ bớt trang
a = scheduleAdvice(hours(30), 3, 2, 3)!;
assert.equal(a.raiseHours, null);
assert.equal(a.daysAtCurrent, null);
assert.equal(a.daysAtMax, null);
assert.ok(a.cutPagesAtBest > 0);

// 5. Gói dùng thử 5 buổi: vượt trần môn
a = scheduleAdvice(hours(8), 10, 2, 30, 5)!;
assert.equal(a.overCourse, true);
assert.equal(a.sessionLimit, 5);
assert.equal(a.daysAtCurrent, null);

// 6. Tài liệu 60 trang thật, lịch quá ít: số trang cần bỏ không vượt 59
a = scheduleAdvice(hours(15), 1, 1, 40, 50, 60)!;
assert.ok(a.cutPages <= 59 && a.cutPages >= 1, String(a.cutPages));

console.log("OK: schedule-advice");
