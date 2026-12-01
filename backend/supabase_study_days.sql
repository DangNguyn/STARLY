-- Sao Pilot: số giây học mỗi ngày để tính chuỗi (backend/stars.py). Chạy 1 lần trong Supabase SQL Editor.
-- Một dòng cho mỗi tài khoản mỗi ngày (giờ Việt Nam). Học từ 30 giây trở lên trong ngày = ngày đó có trong chuỗi.
-- Backend tự cộng giây mỗi lần trang học gửi nhịp "đang học" (POST /api/study-sessions/{id}/activity).
create table if not exists public.study_days (
  user_id text not null,
  day date not null,
  seconds int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.study_days enable row level security;
revoke all on public.study_days from anon, authenticated;
grant select, insert, update, delete on public.study_days to service_role;
