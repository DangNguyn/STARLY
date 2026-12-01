-- Gói ôn có sẵn (backend/study_packs.py). Chạy 1 lần trong Supabase SQL Editor.
-- 1) exam_plans.source = 'study_pack' đánh dấu môn tạo từ gói ôn (chỉ kiểm tra 1 lần, không kiểm tra lại).
alter table public.exam_plans add column if not exists source text;

-- 2) Gói người dùng đã kích hoạt: mỗi tài khoản một dòng cho mỗi gói.
create table if not exists public.study_pack_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  pack_id text not null,
  variant text not null,
  exam_plan_id uuid,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, pack_id)
);
alter table public.study_pack_purchases enable row level security;
revoke all on public.study_pack_purchases from anon, authenticated;
grant select, insert, update, delete on public.study_pack_purchases to service_role;
