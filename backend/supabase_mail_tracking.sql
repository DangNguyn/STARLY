-- Đo thư (07/12/2026): ai mở thư, ai bấm link trong thư. Chạy một lần trong Supabase > SQL Editor.
create table if not exists public.mail_sends (
  token text primary key,
  email text not null,
  campaign text not null default 'dung-thu',
  sent_at timestamptz not null default now()
);
create table if not exists public.mail_events (
  id bigint generated always as identity primary key,
  token text not null,
  kind text not null,              -- open | click
  target text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists mail_events_token on public.mail_events (token);
alter table public.mail_sends enable row level security;
alter table public.mail_events enable row level security;
revoke all on public.mail_sends, public.mail_events from anon, authenticated;
grant all on public.mail_sends, public.mail_events to service_role;

-- Mỗi đợt gửi: đã gửi, đã mở, đã bấm link, đã nhập mã dùng thử
create or replace view public.report_mail as
select s.campaign as dot_gui,
       count(distinct s.token) as da_gui,
       count(distinct s.token) filter (where o.token is not null) as da_mo,
       count(distinct s.token) filter (where c.token is not null) as da_bam_link,
       count(distinct s.email) filter (where t.used_at is not null) as da_nhap_ma,
       round(100.0 * count(distinct s.token) filter (where o.token is not null) / nullif(count(distinct s.token), 0), 1) as ti_le_mo,
       round(100.0 * count(distinct s.token) filter (where c.token is not null) / nullif(count(distinct s.token), 0), 1) as ti_le_bam
from public.mail_sends s
left join (select distinct token from public.mail_events where kind = 'open') o on o.token = s.token
left join (select distinct token from public.mail_events where kind = 'click') c on c.token = s.token
left join public.trial_codes t on lower(t.email) = s.email and t.used_at is not null
group by s.campaign;

-- Từng người: gửi lúc nào, mở lúc nào, bấm link nào, đã nhập mã chưa
create or replace view public.report_mail_people as
select s.email, s.campaign as dot_gui,
       s.sent_at at time zone 'Asia/Ho_Chi_Minh' as gui_luc,
       min(e.created_at) filter (where e.kind = 'open') at time zone 'Asia/Ho_Chi_Minh' as mo_luc,
       count(*) filter (where e.kind = 'open') as so_lan_mo,
       min(e.created_at) filter (where e.kind = 'click') at time zone 'Asia/Ho_Chi_Minh' as bam_luc,
       count(*) filter (where e.kind = 'click') as so_lan_bam,
       string_agg(distinct e.target, ' | ') filter (where e.kind = 'click') as link_da_bam,
       bool_or(t.used_at is not null) as da_nhap_ma
from public.mail_sends s
left join public.mail_events e on e.token = s.token
left join public.trial_codes t on lower(t.email) = s.email
group by s.email, s.campaign, s.sent_at
order by s.sent_at desc;

revoke all on public.report_mail, public.report_mail_people from anon, authenticated;
grant select on public.report_mail, public.report_mail_people to service_role;
