-- =====================================================================
-- Chi phí AI theo từng MÔN của từng người dùng (1/12/2026). Chạy 1 lần trong Supabase → SQL Editor.
-- Backend mới tự gắn môn (exam_plan_id) cho mỗi lần gọi AI; đoạn "Gắn môn cho dữ liệu cũ" gắn cho các dòng trước đó.
-- Xem:  select * from admin_usage_by_subject;
--       select * from admin_usage_by_subject_feature where nguoi_dung = 'gmail@gmail.com';
-- =====================================================================

alter table public.ai_usage add column if not exists exam_plan_id uuid;
create index if not exists ai_usage_plan_idx on public.ai_usage(exam_plan_id);
grant update on table public.ai_usage to service_role;

-- Gắn môn cho dữ liệu cũ (chạy lại nhiều lần cũng không sao)
update public.ai_usage a
set exam_plan_id = substring(a.request_path from '/api/exam-plans/([0-9a-fA-F-]{36})')::uuid
where a.exam_plan_id is null and a.request_path ~ '/api/exam-plans/[0-9a-fA-F-]{36}';

update public.ai_usage a
set exam_plan_id = s.exam_plan_id::uuid
from public.study_sessions s
where a.exam_plan_id is null and s.exam_plan_id is not null
  and s.id::text = substring(a.request_path from '/api/study-sessions/([0-9a-fA-F-]{36})');

update public.ai_usage a
set exam_plan_id = q.exam_plan_id::uuid
from public.quizzes q
where a.exam_plan_id is null and q.exam_plan_id is not null
  and q.id::text = substring(a.request_path from '/api/quizzes/([0-9a-fA-F-]{36})');

update public.ai_usage a
set exam_plan_id = q.exam_plan_id::uuid
from public.review_plans r
join public.quizzes q on q.id::text = coalesce(r.retake_quiz_id, r.final_quiz_id)::text
where a.exam_plan_id is null and q.exam_plan_id is not null
  and r.id::text = substring(a.request_path from '/api/review-plans/([0-9a-fA-F-]{36})');

update public.ai_usage a
set exam_plan_id = m.exam_plan_id::uuid
from public.study_materials m
where a.exam_plan_id is null and m.exam_plan_id is not null
  and m.id::text = coalesce(substring(a.request_path from '/api/study-materials/([0-9a-fA-F-]{36})'), a.material_id::text);

-- 1. Mỗi người dùng × mỗi môn: tốn bao nhiêu token và tiền
create or replace view public.admin_usage_by_subject
with (security_invoker = true) as
select
  coalesce(max(a.user_email), a.user_id::text) as nguoi_dung,
  coalesce(max(sub.name), case when a.exam_plan_id is null then '(chưa gắn môn)' else '(môn đã xoá)' end) as ten_mon,
  a.exam_plan_id as ma_mon,
  count(*) filter (where a.provider = 'document') as so_tai_lieu,
  coalesce(sum(a.pages), 0) as tong_so_trang,
  count(*) filter (where a.provider <> 'document') as so_lan_goi_ai,
  coalesce(sum(a.input_tokens), 0) as token_dau_vao,
  coalesce(sum(a.output_tokens), 0) as token_dau_ra,
  round(coalesce(sum(a.cost_usd), 0), 4) as chi_phi_usd,
  round(coalesce(sum(a.cost_usd), 0) * 25000) as chi_phi_vnd_uoc_tinh,
  min(a.created_at) as lan_dau,
  max(a.created_at) as gan_nhat
from public.ai_usage a
left join public.exam_plans p on p.id::text = a.exam_plan_id::text
left join public.subjects sub on sub.id::text = p.subject_id::text
group by a.user_id, a.exam_plan_id
order by chi_phi_usd desc;

-- 2. Mỗi môn × chức năng: tiền tốn vào việc gì (đọc tài liệu, soạn bài, quiz, chấm bài...)
create or replace view public.admin_usage_by_subject_feature
with (security_invoker = true) as
select
  coalesce(max(a.user_email), a.user_id::text) as nguoi_dung,
  coalesce(max(sub.name), case when a.exam_plan_id is null then '(chưa gắn môn)' else '(môn đã xoá)' end) as ten_mon,
  a.feature as chuc_nang,
  count(*) as so_lan_goi,
  coalesce(sum(a.input_tokens), 0) as token_dau_vao,
  coalesce(sum(a.output_tokens), 0) as token_dau_ra,
  round(coalesce(sum(a.cost_usd), 0), 4) as chi_phi_usd,
  round(coalesce(sum(a.cost_usd), 0) * 25000) as chi_phi_vnd_uoc_tinh
from public.ai_usage a
left join public.exam_plans p on p.id::text = a.exam_plan_id::text
left join public.subjects sub on sub.id::text = p.subject_id::text
where a.provider <> 'document'
group by a.user_id, a.exam_plan_id, a.feature
order by nguoi_dung, ten_mon, chi_phi_usd desc;

revoke all on public.admin_usage_by_subject, public.admin_usage_by_subject_feature from anon, authenticated;
