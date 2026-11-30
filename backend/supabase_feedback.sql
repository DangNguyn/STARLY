-- Khảo sát trải nghiệm + NPS (backend/feedback.py). Chạy 1 lần trong Supabase SQL Editor.
-- Mỗi tài khoản một dòng: số lần bấm "Để sau", hẹn hỏi lại, và câu trả lời khi đã gửi.
create table if not exists public.nps_feedback (
  user_id text primary key,
  csat int check (csat between 1 and 5),        -- câu 1: buổi học đầu tiên thế nào (1 rất tệ … 5 rất tốt)
  score int check (score between 0 and 10),     -- câu 2: sẵn lòng giới thiệu (0 … 10)
  category text,                                -- detractor (0–6) | passive (7–8) | promoter (9–10)
  tags jsonb not null default '[]'::jsonb,      -- các lựa chọn bấm nhanh
  comment text,
  dismiss_count int not null default 0,         -- số lần bấm "Để sau" / ✕
  next_ask_at timestamptz,                      -- hẹn hỏi lại
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.nps_feedback enable row level security;
grant select, insert, update, delete on public.nps_feedback to service_role;

-- Điểm NPS tổng: NPS = % ủng hộ (9–10) − % không ủng hộ (0–6), từ −100 đến +100
create or replace view public.admin_nps
with (security_invoker = true) as
select
  count(*) filter (where submitted_at is not null)                      as so_luot_tra_loi,
  round(100.0 * (count(*) filter (where score >= 9) - count(*) filter (where score <= 6))
        / nullif(count(*) filter (where submitted_at is not null), 0), 1) as nps,
  count(*) filter (where score >= 9)                                    as ung_ho,
  count(*) filter (where score between 7 and 8)                         as trung_lap,
  count(*) filter (where score <= 6)                                    as khong_ung_ho,
  round(avg(csat), 2)                                                   as hai_long_tb_1_5,
  count(*) filter (where submitted_at is null and dismiss_count > 0)    as chua_tra_loi_da_bam_de_sau
from public.nps_feedback;

-- Từng câu trả lời kèm email, mới nhất trước
create or replace view public.admin_nps_responses
with (security_invoker = true) as
select f.submitted_at, u.email, f.csat, f.score, f.category, f.tags, f.comment
from public.nps_feedback f
left join auth.users u on u.id::text = f.user_id
where f.submitted_at is not null
order by f.submitted_at desc;

-- Chỉ bạn xem trong Supabase, không mở cho trình duyệt
revoke all on public.admin_nps, public.admin_nps_responses from anon, authenticated;
