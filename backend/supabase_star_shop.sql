-- Khu đổi sao + chuỗi 24 giờ (2/12/2026). Chạy 1 lần trong Supabase → SQL Editor. Chạy lại nhiều lần cũng được.

-- 1. Chuỗi 24 giờ: lúc một ngày đủ 30 giây học (mốc giữ chuỗi). Chưa chạy thì backend dùng giờ học cuối ngày.
alter table public.study_days add column if not exists reached_at timestamptz;

-- 2. Phiếu giảm 10.000đ đổi bằng sao: đơn gói môn ghi phiếu đã dùng (khoá trong star_ledger)
alter table public.billing_orders add column if not exists voucher text;
create index if not exists billing_orders_voucher_idx on public.billing_orders (voucher) where voucher is not null;

-- Thẻ và món đổi bằng sao ghi thẳng vào star_ledger (dòng sao âm), không cần bảng mới:
--   unlock:<món>                 trang phục / phụ kiện nhà (mua 1 lần)
--   buy:streak.freeze:<lúc mua>  thẻ đóng băng · buy:streak.leave:<lúc mua> nghỉ phép
--   buy:streak.restore:<mốc>     khôi phục chuỗi · buy:boost.double:<ngày> · buy:voucher.10k:<tháng>
