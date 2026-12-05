-- Đo lượt dùng web (06/12/2026). Chạy một lần trong Supabase > SQL Editor.
create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  user_id text not null,
  name text not null,          -- page_view (mở trang) | click (bấm nút / liên kết)
  path text not null,          -- trang, mã riêng đã thay bằng :id
  label text not null default '', -- nhãn nút hoặc địa chỉ liên kết
  session text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists analytics_events_time on public.analytics_events (created_at desc);
create index if not exists analytics_events_name_path on public.analytics_events (name, path);
alter table public.analytics_events enable row level security;
revoke all on public.analytics_events from anon, authenticated;
grant all on public.analytics_events to service_role;

-- Lượt xem mỗi trang theo ngày (giờ Việt Nam)
create or replace view public.report_page_views as
select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as day, path,
       count(*) as views, count(distinct user_id) as users
from public.analytics_events where name = 'page_view'
group by 1, 2 order by 1 desc, 3 desc;

-- Nút / tính năng được bấm nhiều nhất (30 ngày gần nhất)
create or replace view public.report_top_clicks as
select path, label, count(*) as clicks, count(distinct user_id) as users
from public.analytics_events
where name = 'click' and created_at > now() - interval '30 days'
group by 1, 2 order by 3 desc;

-- Tổng quan mỗi ngày: số người dùng, lượt xem trang, lượt bấm
create or replace view public.report_daily as
select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as day,
       count(distinct user_id) as active_users,
       count(*) filter (where name = 'page_view') as page_views,
       count(*) filter (where name = 'click') as clicks,
       count(distinct session) as sessions
from public.analytics_events
group by 1 order by 1 desc;

revoke all on public.report_page_views, public.report_top_clicks, public.report_daily from anon, authenticated;
grant select on public.report_page_views, public.report_top_clicks, public.report_daily to service_role;
