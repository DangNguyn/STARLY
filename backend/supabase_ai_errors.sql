-- =====================================================================
-- CP-17: tỷ lệ gọi lại do lỗi khi gọi AI. Chạy 1 lần trong Supabase → SQL Editor.
-- Backend (claude_client.py) ghi vào ai_usage:
--   status = ok         lần gọi cần thiết (kết quả dùng được)
--            error      Claude báo lỗi: 429, 529, 5xx, mất kết nối, hết giờ (không có token → 0 đồng)
--            truncated  kết quả bị cắt vì quá dài, phải gọi lại (vẫn tốn tiền)
--            invalid    trả về rỗng / JSON hỏng (vẫn tốn tiền)
--            refusal    Claude từ chối (vẫn tốn tiền)
--   error_type: loại lỗi (429_vuot_han_muc, 529_claude_qua_tai, mat_ket_noi...), attempt: lần thử thứ mấy.
-- Chỉ chủ project Supabase xem được (view tắt quyền với trình duyệt). Người dùng web không thấy.
-- =====================================================================

alter table public.ai_usage add column if not exists status text;
alter table public.ai_usage add column if not exists error_type text;
alter table public.ai_usage add column if not exists attempt integer;

-- 1. CP-17 theo ngày (giờ Việt Nam). Dòng cũ chưa có status coi là ok.
--    cp17_theo_chi_phi_pct  = tiền gọi lại do lỗi ÷ tiền lần gọi cần thiết × 100  → điền ô CP-17
--    ty_le_theo_so_lan_pct  = số lần gọi lại do lỗi ÷ số lần gọi cần thiết × 100  → ghi ở cột ghi chú
create or replace view public.admin_ai_retry_rate
with (security_invoker = true) as
select
  (created_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
  count(*) filter (where coalesce(status, 'ok') = 'ok')                       as so_lan_can_thiet,
  count(*) filter (where coalesce(status, 'ok') <> 'ok')                      as so_lan_goi_lai_do_loi,
  coalesce(sum(cost_usd) filter (where coalesce(status, 'ok') = 'ok'), 0)     as tien_can_thiet_usd,
  coalesce(sum(cost_usd) filter (where coalesce(status, 'ok') <> 'ok'), 0)    as tien_goi_lai_do_loi_usd,
  round(100.0 * count(*) filter (where coalesce(status, 'ok') <> 'ok')
        / nullif(count(*) filter (where coalesce(status, 'ok') = 'ok'), 0), 2) as ty_le_theo_so_lan_pct,
  round(100.0 * coalesce(sum(cost_usd) filter (where coalesce(status, 'ok') <> 'ok'), 0)
        / nullif(sum(cost_usd) filter (where coalesce(status, 'ok') = 'ok'), 0), 2) as cp17_theo_chi_phi_pct
from public.ai_usage
where provider in ('anthropic', 'groq')
group by 1
order by 1 desc;

-- 2. CP-17 cộng dồn từ ngày bắt đầu đo (chỉ tính các dòng đã có cột status, tức sau khi cập nhật code)
create or replace view public.admin_ai_retry_total
with (security_invoker = true) as
select
  min(created_at)                                                              as tu_luc,
  max(created_at)                                                              as den_luc,
  count(*) filter (where status = 'ok')                                        as so_lan_can_thiet,
  count(*) filter (where status <> 'ok')                                       as so_lan_goi_lai_do_loi,
  coalesce(sum(cost_usd) filter (where status = 'ok'), 0)                      as tien_can_thiet_usd,
  coalesce(sum(cost_usd) filter (where status <> 'ok'), 0)                     as tien_goi_lai_do_loi_usd,
  round(100.0 * count(*) filter (where status <> 'ok')
        / nullif(count(*) filter (where status = 'ok'), 0), 2)                 as ty_le_theo_so_lan_pct,
  round(100.0 * coalesce(sum(cost_usd) filter (where status <> 'ok'), 0)
        / nullif(sum(cost_usd) filter (where status = 'ok'), 0), 2)            as cp17_theo_chi_phi_pct
from public.ai_usage
where provider in ('anthropic', 'groq') and status is not null;

-- 3. Chi tiết từng loại lỗi (để biết lỗi gì hay gặp)
create or replace view public.admin_ai_errors
with (security_invoker = true) as
select
  (created_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
  status,
  coalesce(error_type, status)                        as loai_loi,
  count(*)                                           as so_lan,
  coalesce(sum(cost_usd), 0)                         as tien_usd
from public.ai_usage
where status is not null and status <> 'ok'
group by 1, 2, 3
order by 1 desc, so_lan desc;

-- Trình duyệt (anon / authenticated) không đọc được các view này
revoke all on public.admin_ai_retry_rate, public.admin_ai_retry_total, public.admin_ai_errors from anon, authenticated;
grant select on public.admin_ai_retry_rate, public.admin_ai_retry_total, public.admin_ai_errors to service_role;
