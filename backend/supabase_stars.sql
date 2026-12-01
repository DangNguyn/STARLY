-- Sao Pilot: sổ sao (backend/stars.py). Chạy 1 lần trong Supabase SQL Editor.
-- Mỗi lần bấm "Nhận" ở một nhiệm vụ ghi một dòng. Khoá claim_key không trùng nên mỗi nhiệm vụ chỉ nhận một lần
-- (nhiệm vụ ngày có ngày trong khoá, vd "session:2026-12-01", nên qua ngày là nhận lại được).
-- Sau này Chợ Pilot tiêu sao bằng cách ghi dòng có stars âm.
create table if not exists public.star_ledger (
  id bigint generated always as identity primary key,
  user_id text not null,
  claim_key text not null,
  stars int not null,
  kind text,
  label text,
  created_at timestamptz not null default now(),
  unique (user_id, claim_key)
);
create index if not exists star_ledger_user_idx on public.star_ledger (user_id, created_at desc);
alter table public.star_ledger enable row level security;
revoke all on public.star_ledger from anon, authenticated;
grant select, insert, update, delete on public.star_ledger to service_role;

-- Xem nhanh: ai đang có bao nhiêu sao (chỉ chủ dự án, không mở cho trình duyệt)
create or replace view public.admin_stars
with (security_invoker = true) as
select u.email, sum(l.stars) as so_sao, count(*) as so_lan_nhan, max(l.created_at) as lan_nhan_cuoi
from public.star_ledger l
left join auth.users u on u.id::text = l.user_id
group by u.email
order by so_sao desc;
revoke all on public.admin_stars from anon, authenticated;
