-- Đo nguồn người dùng và số liệu 10 ngày kiểm chứng (07/12/2026)
-- Chạy một lần trong Supabase > SQL Editor. Chạy lại nhiều lần cũng không sao.
--
-- Bảng mới
--   link_visits     mỗi lần ai đó mở web bằng link có đuôi ?src=... hoặc ?ref=... (chưa cần đăng nhập)
--   user_sources    nguồn đầu tiên của mỗi tài khoản (link đầu tiên họ bấm trước khi đăng nhập)
--   report_exclude  Gmail của nhóm / tài khoản test, không tính vào số liệu
-- View báo cáo (Table Editor, chọn view rồi xem)
--   report_people           mỗi người một dòng: nguồn, ngày dùng thử, học xong buổi 1 chưa, trả phí chưa
--   report_nhat_ky          đúng các cột tab "Nhật ký số liệu", mỗi ngày 6 đến 15/12 một dòng
--   report_h1_h5            tử số, mẫu số, tỷ lệ cho H1, H2, H4, H5, R1, R2, R5, R7 và S1 đến S5
--   report_nguon            mỗi link (?src / ?ref) mang về bao nhiêu lượt mở, tài khoản, dùng thử, buổi 1, trả phí
--   report_chua_hoc_buoi_1  danh sách đã dùng thử mà chưa học xong buổi 1 (việc 8/12)
--   report_sap_het_thu      danh sách dùng thử còn dưới 2 ngày, chưa mua gói (việc 11/12)
--   report_quiz_duoi_80     bài quiz gần nhất dưới 80% trong 7 ngày (việc 12/12)
--   report_email_nhac       mỗi thư nhắc: gửi lúc nào, mở chưa, bấm chưa, học lại trong 24h chưa (H4)

create table if not exists public.link_visits (
  id bigserial primary key,
  visitor text,
  src text,
  ref text,
  path text,
  created_at timestamptz not null default now()
);
create index if not exists link_visits_created_idx on public.link_visits (created_at);

create table if not exists public.user_sources (
  user_id text primary key,
  src text,
  ref text,
  visitor text,
  landed_at timestamptz,
  first_path text,
  trial_from_link boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.report_exclude (
  email text primary key,
  note text
);
insert into public.report_exclude (email, note) values ('studywithstarly@gmail.com', 'tài khoản test của nhóm')
on conflict (email) do nothing;

alter table public.link_visits enable row level security;
alter table public.user_sources enable row level security;
alter table public.report_exclude enable row level security;
revoke all on public.link_visits, public.user_sources, public.report_exclude from anon, authenticated;
grant all on public.link_visits, public.user_sources, public.report_exclude to service_role;
grant usage, select on sequence public.link_visits_id_seq to service_role;

-- Ai đang học: nộp quiz, mở / xong buổi học, ôn phần yếu (dùng cho H4 và R1)
create or replace view public.report_activity as
select user_id::text as user_id, submitted_at as at from public.quiz_attempts where status = 'submitted' and submitted_at is not null
union all select user_id::text, started_at from public.study_sessions where started_at is not null
union all select user_id::text, completed_at from public.study_sessions where completed_at is not null
union all select user_id::text, last_activity_at from public.study_sessions where last_activity_at is not null
union all select user_id::text, review_study_started_at from public.review_plans where review_study_started_at is not null
union all select user_id::text, review_study_last_activity_at from public.review_plans where review_study_last_activity_at is not null;

create or replace view public.report_people as
with u as (
  select au.id::text as user_id, lower(au.email) as email, au.created_at as signed_up_at
  from auth.users au
  where lower(coalesce(au.email, '')) not in (select lower(email) from public.report_exclude)
),
tr as (select user_id, trial_used_at, expires_at, trial, purchases from public.billing_accounts),
fc as (select used_by as user_id, min(note) as note from public.trial_codes where used_by is not null group by used_by),
first_done as (
  select a.user_id::text as user_id, min(a.submitted_at) as done_at
  from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id
  where a.status = 'submitted' and q.study_session_id is not null
  group by 1
),
paid as (
  select user_id, min(paid_at) as first_paid_at, sum(coalesce(paid_amount, amount)) as paid_total
  from public.billing_orders where status = 'paid' group by user_id
)
select
  u.user_id, u.email, u.signed_up_at,
  s.src, s.ref, s.landed_at, coalesce(s.trial_from_link, false) as trial_from_link, fc.note as trial_code_note,
  case
    when s.ref is not null then 'gioi_thieu'
    when s.src = 'gap' then 'truc_tiep'
    when s.src ~ '^(qc|ads)' then 'quang_cao'
    when s.src is not null or fc.user_id is not null then 'email_page_nhom'
    else 'khong_ro'
  end as nguon,
  tr.trial_used_at,
  (tr.trial_used_at at time zone 'Asia/Ho_Chi_Minh')::date as trial_day,
  tr.expires_at as trial_expires_at,
  coalesce(tr.purchases, 0) as purchases,
  fd.done_at as buoi1_xong_at,
  (tr.trial_used_at is not null and fd.done_at is not null and fd.done_at <= tr.trial_used_at + interval '48 hours') as buoi1_trong_48h,
  p.first_paid_at,
  coalesce(p.paid_total, 0) as paid_total
from u
left join public.user_sources s on s.user_id = u.user_id
left join tr on tr.user_id = u.user_id
left join fc on fc.user_id = u.user_id
left join first_done fd on fd.user_id = u.user_id
left join paid p on p.user_id = u.user_id;

create or replace view public.report_email_nhac as
select
  ms.token, ms.email, ms.campaign, ms.sent_at,
  (ms.sent_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
  exists (select 1 from public.mail_events e where e.token = ms.token and e.kind = 'open') as da_mo,
  exists (select 1 from public.mail_events e where e.token = ms.token and e.kind = 'click') as da_bam,
  (ms.sent_at + interval '24 hours' <= now()) as du_24h,
  exists (
    select 1 from public.report_people p join public.report_activity a on a.user_id = p.user_id
    where p.email = lower(ms.email) and a.at > ms.sent_at and a.at <= ms.sent_at + interval '24 hours'
  ) as hoc_trong_24h
from public.mail_sends ms
where ms.campaign like 'nhac%'
  and lower(ms.email) not in (select lower(email) from public.report_exclude);

create or replace view public.report_nhat_ky as
with days as (
  select d::date as ngay from generate_series('2026-12-06'::date, '2026-12-15'::date, interval '1 day') d
),
p as (select * from public.report_people),
vis as (
  select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
         count(distinct coalesce(visitor, id::text)) filter (where src ~ '^(qc|ads)') as nhap_qc
  from public.link_visits group by 1
),
due as (
  select (ss.scheduled_start at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
         count(*) as den_han,
         count(*) filter (where exists (
           select 1 from public.quizzes q join public.quiz_attempts a on a.quiz_id = q.id and a.status = 'submitted'
           where q.study_session_id = ss.id)) as xong_co_quiz
  from public.study_sessions ss
  where ss.user_id::text in (select user_id from p)
  group by 1
),
mail as (
  select ngay, count(*) as email_nhac, count(*) filter (where hoc_trong_24h) as hoc_sau_email
  from public.report_email_nhac group by 1
),
pay as (
  select (first_paid_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay, count(*) as khach_moi
  from p where first_paid_at is not null group by 1
),
rev as (
  select (o.paid_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay, sum(coalesce(o.paid_amount, o.amount)) as doanh_thu
  from public.billing_orders o
  where o.status = 'paid' and o.user_id in (select user_id from p)
  group by 1
),
ai as (
  select (au.created_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
         round(sum(au.cost_usd) * 26000) as chi_phi_ai,
         round(sum(au.cost_usd) filter (where pp.trial_used_at is not null and pp.purchases = 0) * 26000) as chi_phi_ai_thu
  from public.ai_usage au join p pp on pp.user_id = au.user_id::text
  group by 1
)
select
  d.ngay,
  coalesce(v.nhap_qc, 0) as "D luot nhap link qc",
  count(p.user_id) filter (where p.nguon = 'quang_cao') as "E dung thu tu qc",
  count(p.user_id) filter (where p.nguon in ('email_page_nhom', 'khong_ro')) as "F dung thu email page nhom",
  count(p.user_id) filter (where p.nguon = 'khong_ro') as "trong F chua ro nguon",
  count(p.user_id) filter (where p.nguon = 'truc_tiep') as "G dung thu gap truc tiep",
  count(p.user_id) filter (where p.nguon = 'gioi_thieu') as "H dung thu gioi thieu",
  count(p.user_id) as "I tong dung thu moi",
  count(p.user_id) filter (where p.nguon <> 'truc_tiep' and p.buoi1_trong_48h) as "K tu hoc xong buoi 1 trong 48h",
  count(p.user_id) filter (where p.nguon <> 'truc_tiep') as "mau so K",
  coalesce(du.den_han, 0) as "L buoi den han",
  coalesce(du.xong_co_quiz, 0) as "M buoi xong co quiz",
  coalesce(m.email_nhac, 0) as "N email nhac da gui",
  coalesce(m.hoc_sau_email, 0) as "O hoc trong 24h sau email",
  coalesce(pa.khach_moi, 0) as "P khach tra phi moi",
  coalesce(r.doanh_thu, 0) as "R doanh thu",
  coalesce(a.chi_phi_ai, 0) as "chi phi AI (d)",
  coalesce(a.chi_phi_ai_thu, 0) as "V chi phi AI dung thu (d)"
from days d
left join p on p.trial_day = d.ngay
left join vis v on v.ngay = d.ngay
left join due du on du.ngay = d.ngay
left join mail m on m.ngay = d.ngay
left join pay pa on pa.ngay = d.ngay
left join rev r on r.ngay = d.ngay
left join ai a on a.ngay = d.ngay
group by d.ngay, v.nhap_qc, du.den_han, du.xong_co_quiz, m.email_nhac, m.hoc_sau_email, pa.khach_moi, r.doanh_thu, a.chi_phi_ai, a.chi_phi_ai_thu
order by d.ngay;

create or replace view public.report_h1_h5 as
with p as (select * from public.report_people),
ky as (select timestamptz '2026-12-06 00:00+07' as bd, timestamptz '2026-12-16 00:00+07' as kt),
h1 as (
  select count(*) filter (where buoi1_trong_48h) as tu, count(*) as mau from p
  where nguon <> 'truc_tiep' and trial_day between '2026-12-06' and '2026-12-13'
    and trial_used_at + interval '48 hours' <= now()
),
h2 as (
  select count(*) filter (where exists (
           select 1 from public.quizzes q join public.quiz_attempts a on a.quiz_id = q.id and a.status = 'submitted'
           where q.study_session_id = ss.id)) as tu,
         count(*) as mau
  from public.study_sessions ss, ky
  where ss.user_id::text in (select user_id from p)
    and ss.scheduled_start >= ky.bd and ss.scheduled_start < ky.kt and ss.scheduled_start <= now()
),
h4 as (
  select count(*) filter (where hoc_trong_24h) as tu, count(*) as mau from public.report_email_nhac
  where du_24h and sent_at < timestamptz '2026-12-15 00:00+07'
),
active as (
  select distinct a.user_id::text as user_id
  from public.quiz_attempts a, ky
  where a.status = 'submitted' and a.submitted_at >= ky.bd and a.submitted_at < ky.kt
    and a.user_id::text in (select user_id from p)
),
h5 as (
  select count(*) filter (where p.paid_total > 0) as tu, count(*) as mau
  from active join p on p.user_id = active.user_id
),
som as (select * from p where trial_day between '2026-12-06' and '2026-12-08'),
som_days as (
  select s.user_id, count(distinct (x.at at time zone 'Asia/Ho_Chi_Minh')::date) as so_ngay
  from som s join (
    select user_id, at from public.report_activity
    union all select user_id, (day::timestamp at time zone 'Asia/Ho_Chi_Minh') from public.study_days where seconds > 0
  ) x on x.user_id = s.user_id and x.at >= s.trial_used_at and x.at < s.trial_used_at + interval '7 days'
  group by s.user_id
),
r1 as (select (select count(*) from som_days where so_ngay >= 2) as tu, (select count(*) from som) as mau),
r2 as (select count(*) filter (where first_paid_at is not null and first_paid_at < trial_used_at + interval '7 days') as tu, count(*) as mau from som),
all_trial as (select p.* from p, ky where p.trial_used_at >= ky.bd and p.trial_used_at < ky.kt),
r5 as (select count(*) filter (where nguon = 'gioi_thieu') as tu, count(*) as mau from all_trial),
r7 as (
  select (select count(*) from p, ky where p.first_paid_at >= ky.bd and p.first_paid_at < ky.kt) as tu,
         (select count(*) from all_trial) as mau
),
rws as (
  select 1 as thu_tu, 'H1' as ma, 'Tự học xong buổi 1 trong 48h / dùng thử 6-13/12 đã đủ 48h (không tính gặp trực tiếp)' as chi_so, tu, mau from h1
  union all select 2, 'H2', 'Buổi xong có nộp quiz / buổi đến hạn theo lịch', tu, mau from h2
  union all select 3, 'H4', 'Học trong 24h sau thư nhắc / thư nhắc đã đủ 24h (gửi đến hết 14/12)', tu, mau from h4
  union all select 4, 'H5', 'Người hoạt động đã trả tiền / người có ít nhất 1 lần nộp quiz trong kỳ', tu, mau from h5
  union all select 5, 'R1', 'Ôn ít nhất 2 ngày khác nhau trong 7 ngày đầu / dùng thử 6-8/12', tu, mau from r1
  union all select 6, 'R2', 'Trả phí trong 7 ngày đầu / dùng thử 6-8/12', tu, mau from r2
  union all select 7, 'R5', 'Dùng thử từ giới thiệu / tổng dùng thử', tu, mau from r5
  union all select 8, 'R7', 'Khách trả phí mới / tổng dùng thử, cả kỳ', tu, mau from r7
  union all select 9, 'S1', 'Người dùng hoạt động duy nhất trong kỳ (có nộp quiz)', mau, null from h5
  union all select 10, 'S2', 'Trong đó đã trả tiền', tu, null from h5
  union all select 11, 'S3', 'Nhóm đo sớm: dùng thử 6-8/12', mau, null from r1
  union all select 12, 'S4', 'Nhóm đo sớm: ôn ít nhất 2 ngày khác nhau trong 7 ngày đầu', tu, null from r1
  union all select 13, 'S5', 'Nhóm đo sớm: trả phí trong 7 ngày đầu', tu, null from r2
)
select ma, chi_so, tu as tu_so, mau as mau_so_n,
       case when mau > 0 then round(100.0 * tu / mau, 1) end as ty_le_phan_tram
from rws order by thu_tu;

create or replace view public.report_nguon as
with v as (
  select coalesce('ref=' || ref, 'src=' || src) as link, count(*) as luot_mo, count(distinct visitor) as nguoi_mo,
         min(created_at) as lan_dau
  from public.link_visits group by 1
),
p as (
  select coalesce('ref=' || ref, 'src=' || src) as link,
         count(*) as tai_khoan,
         count(*) filter (where trial_used_at is not null) as dung_thu,
         count(*) filter (where buoi1_xong_at is not null) as hoc_xong_buoi_1,
         count(*) filter (where paid_total > 0) as tra_phi
  from public.report_people where src is not null or ref is not null group by 1
)
select coalesce(v.link, p.link) as link, coalesce(v.nguoi_mo, 0) as nguoi_mo, coalesce(v.luot_mo, 0) as luot_mo,
       coalesce(p.tai_khoan, 0) as tai_khoan, coalesce(p.dung_thu, 0) as dung_thu,
       coalesce(p.hoc_xong_buoi_1, 0) as hoc_xong_buoi_1, coalesce(p.tra_phi, 0) as tra_phi, v.lan_dau
from v full join p on p.link = v.link
order by nguoi_mo desc;

create or replace view public.report_chua_hoc_buoi_1 as
select p.email, p.nguon, coalesce(p.ref, p.src) as link, p.trial_day,
       (select count(*) from public.exam_plans e where e.user_id::text = p.user_id) as so_mon,
       (select count(*) from public.study_materials m where m.user_id::text = p.user_id) as so_file,
       round(extract(epoch from now() - p.trial_used_at) / 3600) as so_gio_tu_luc_nhan
from public.report_people p
where p.trial_used_at is not null and p.buoi1_xong_at is null
order by p.trial_used_at;

create or replace view public.report_sap_het_thu as
select p.email, p.nguon, p.trial_day, p.trial_expires_at,
       round(extract(epoch from p.trial_expires_at - now()) / 3600) as con_lai_gio,
       p.buoi1_xong_at is not null as da_hoc_buoi_1,
       (select count(*) from public.quiz_attempts a where a.user_id::text = p.user_id and a.status = 'submitted') as so_lan_nop_quiz
from public.report_people p
where p.trial_used_at is not null and p.purchases = 0
  and p.trial_expires_at > now() and p.trial_expires_at <= now() + interval '2 days'
order by p.trial_expires_at;

create or replace view public.report_quiz_duoi_80 as
with last_attempt as (
  select distinct on (a.user_id) a.user_id::text as user_id, a.submitted_at, a.score, q.title, q.exam_plan_id
  from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id
  where a.status = 'submitted' and a.submitted_at >= now() - interval '7 days'
  order by a.user_id, a.submitted_at desc
)
select p.email, l.title as bai_quiz, round(l.score, 0) as diem_phan_tram, l.submitted_at, e.title as mon
from last_attempt l
join public.report_people p on p.user_id = l.user_id
left join public.exam_plans e on e.id = l.exam_plan_id
where l.score < 80
order by l.submitted_at desc;

revoke all on public.report_activity, public.report_people, public.report_email_nhac, public.report_nhat_ky,
  public.report_h1_h5, public.report_nguon, public.report_chua_hoc_buoi_1, public.report_sap_het_thu,
  public.report_quiz_duoi_80 from anon, authenticated;
grant select on public.report_activity, public.report_people, public.report_email_nhac, public.report_nhat_ky,
  public.report_h1_h5, public.report_nguon, public.report_chua_hoc_buoi_1, public.report_sap_het_thu,
  public.report_quiz_duoi_80 to service_role;

-- Chi phí AI theo ngày, hiện đủ phép tính: chi_phi_usd × ty_gia = chi_phi_vnd (07/12/2026)
create or replace view public.report_chi_phi_ai as
with ty_gia as (select 26000::numeric as ty_gia_vnd_moi_usd),
u as (
  select au.*, (au.created_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
         (p.trial_used_at is not null and coalesce(p.purchases, 0) = 0) as la_dung_thu
  from public.ai_usage au
  join public.report_people p on p.user_id = au.user_id::text
)
select
  u.ngay,
  count(*) as so_lan_goi_ai,
  sum(u.input_tokens) as token_vao,
  sum(u.output_tokens) as token_ra,
  round(sum(u.cost_usd), 6) as chi_phi_usd,
  t.ty_gia_vnd_moi_usd,
  round(sum(u.cost_usd) * t.ty_gia_vnd_moi_usd) as "chi_phi_vnd = chi_phi_usd x ty_gia",
  round(sum(u.cost_usd) filter (where u.la_dung_thu), 6) as chi_phi_dung_thu_usd,
  round(coalesce(sum(u.cost_usd) filter (where u.la_dung_thu), 0) * t.ty_gia_vnd_moi_usd) as "chi_phi_dung_thu_vnd = chi_phi_dung_thu_usd x ty_gia"
from u cross join ty_gia t
group by u.ngay, t.ty_gia_vnd_moi_usd
order by u.ngay desc;
revoke all on public.report_chi_phi_ai from anon, authenticated;
grant select on public.report_chi_phi_ai to service_role;
