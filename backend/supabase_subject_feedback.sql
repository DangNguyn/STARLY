-- Khảo sát khi hoàn thành môn + đóng góp tài liệu cho cộng đồng STARLY (backend/feedback.py, 02/12/2026).
-- Chạy 1 lần trong Supabase → SQL Editor. Chạy lại nhiều lần cũng được.

-- 1. Mỗi (tài khoản, môn) một dòng. exam_plan_id = 'general' là góp ý chung từ menu tài khoản.
create table if not exists public.subject_feedback (
  user_id text not null,
  exam_plan_id text not null,
  subject text,                                 -- tên môn lúc đánh giá
  first_subject boolean not null default false, -- môn hoàn thành đầu tiên của tài khoản
  csat int check (csat between 1 and 5),        -- câu 1: học môn này với Starly thế nào
  score int check (score between 0 and 10),     -- câu 2: sẵn lòng giới thiệu (NPS)
  category text,                                -- detractor (0–6) | passive (7–8) | promoter (9–10)
  tags jsonb not null default '[]'::jsonb,
  comment text,
  share boolean,                                -- câu 3: đồng ý đóng góp tài liệu (null = không hỏi)
  dismiss_count int not null default 0,
  next_ask_at timestamptz,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, exam_plan_id)
);
alter table public.subject_feedback enable row level security;
grant select, insert, update, delete on public.subject_feedback to service_role;

-- 2. Tài liệu đóng góp: phần Starly đã soạn (không có tên, Gmail, điểm số, bài làm hay file gốc)
create table if not exists public.community_materials (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  exam_plan_id text not null,
  subject text,
  language text,
  outline jsonb not null default '[]'::jsonb,    -- [{chapter, lessons: [tên bài]}]
  lessons jsonb not null default '[]'::jsonb,    -- [{chapter, name, hierarchy, description, sections}]
  flashcards jsonb not null default '[]'::jsonb, -- [{lesson, front, back}]
  mindmap jsonb not null default '[]'::jsonb,    -- [{chapter, data}] mindmap đã tạo của môn
  stats jsonb not null default '{}'::jsonb,
  status text not null default 'new',            -- new | used (nhóm đã dùng làm gói ôn) | skip
  withdrawn_at timestamptz,                      -- người dùng rút lại: nội dung đã xoá
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, exam_plan_id)
);
alter table public.community_materials enable row level security;
grant select, insert, update, delete on public.community_materials to service_role;

-- 3. Xem nhanh trong Supabase (chỉ chủ dự án)
create or replace view public.admin_subject_nps
with (security_invoker = true) as
select
  count(*) filter (where submitted_at is not null)                      as so_luot_tra_loi,
  round(100.0 * (count(*) filter (where score >= 9) - count(*) filter (where score <= 6))
        / nullif(count(*) filter (where submitted_at is not null), 0), 1) as nps,
  round(avg(csat), 2)                                                   as hai_long_tb_1_5,
  count(*) filter (where first_subject and submitted_at is not null)    as danh_gia_mon_dau_tien,
  count(*) filter (where share)                                         as dong_y_dong_gop
from public.subject_feedback;

create or replace view public.admin_community_materials
with (security_invoker = true) as
select m.created_at, u.email, m.subject, m.status, m.stats, m.withdrawn_at
from public.community_materials m
left join auth.users u on u.id::text = m.user_id
order by m.created_at desc;

revoke all on public.admin_subject_nps, public.admin_community_materials from anon, authenticated;
