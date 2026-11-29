// Chạy: node src/lib/plan-limits.test.ts
import assert from "node:assert/strict";
import { checkFit } from "./plan-limits.ts";

assert.equal(checkFit(25_000, 6, 4), null); // Lịch sử Đảng: vừa
assert.equal(checkFit(0, 6, 4), null);
assert.equal(checkFit(5_000, 1, 1), null); // tài liệu nhỏ, 1 ngày 1 giờ: vẫn vừa

// Tính đúng theo giờ đã chọn: 4 ngày × 2 giờ chỉ có 6,4 giờ cho bài mới (chừa 20% ôn)
const twoHours = checkFit(150_000, 4, 2);
assert.ok(twoHours);
assert.equal(twoHours.newHours, 6.4);
assert.equal(twoHours.needHours, 14);
assert.equal(twoHours.needDays, 9);

// Chọn hơn 4 giờ chỉ tính 4 giờ
assert.equal(checkFit(750_000, 4, 6)?.newHours, 12.8);

const dense = checkFit(750_000, 4, 4); // 300 trang chữ dày, 4 ngày
assert.ok(dense);
assert.equal(dense.needHours, 67);
assert.equal(dense.needDays, null); // vượt 50 buổi: thêm ngày cũng không đủ
assert.equal(dense.overCourse, true);
assert.equal(dense.cutPages, 243);

assert.equal(checkFit(600_000, 30, 4)?.newHours, 50); // trần môn

// Cần 7 ngày nhưng chỉ còn 5 ngày trước thi: không gợi ý thêm ngày
const tight = checkFit(250_000, 4, 4, 5);
assert.equal(tight?.needDays, null);
assert.equal(tight?.overCourse, false);
assert.equal(checkFit(250_000, 4, 4, 10)?.needDays, 7);
console.log("OK: plan limits");
