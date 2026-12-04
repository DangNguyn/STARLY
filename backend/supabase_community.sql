-- Cộng đồng STARLY bản thật (backend/community.py, 04/12/2026).
-- Chạy 1 lần trong Supabase → SQL Editor. Chạy lại nhiều lần cũng được.

-- 1. Hồ sơ người dùng đọc thẳng từ tài khoản đăng nhập (auth.users):
--    đổi tên / ảnh đại diện / ảnh bìa / trường / giới thiệu là tìm kiếm và bài viết thấy ngay, không cần đồng bộ.
--    Chỉ backend (service_role) đọc được view này; Gmail chỉ trả cho người đã đăng nhập qua API.
create or replace view public.community_people as
select
  u.id::text as user_id,
  u.email,
  coalesce(
    nullif(trim(u.raw_user_meta_data->>'sp_name'), ''),
    nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(u.raw_user_meta_data->>'name'), ''),
    split_part(u.email, '@', 1)
  ) as name,
  case
    when u.raw_user_meta_data ? 'sp_avatar' then nullif(trim(u.raw_user_meta_data->>'sp_avatar'), '')
    else coalesce(nullif(u.raw_user_meta_data->>'avatar_url', ''), nullif(u.raw_user_meta_data->>'picture', ''))
  end as avatar,
  nullif(trim(u.raw_user_meta_data->>'sp_banner'), '') as banner,
  nullif(trim(u.raw_user_meta_data->>'sp_bio'), '') as bio,
  nullif(trim(u.raw_user_meta_data->>'sp_school'), '') as school,
  u.created_at
from auth.users u
where u.deleted_at is null;

revoke all on public.community_people from anon, authenticated;
grant select on public.community_people to service_role;

-- 2. Bài viết (type: status | lesson | review | progress | share). Xoá = đặt deleted_at.
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  type text not null default 'status',
  subject text not null default 'Chung',
  text text not null default '',
  item jsonb,        -- bài ôn chia sẻ: flashcard / câu hỏi (không kèm đáp án) / mindmap
  review jsonb,      -- đánh giá gói ôn
  progress jsonb,    -- khoe tiến độ (ví dụ hoàn thành môn)
  orig_id uuid references public.community_posts(id),  -- bài chia sẻ lại
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists community_posts_created_idx on public.community_posts (created_at desc) where deleted_at is null;
create index if not exists community_posts_user_idx on public.community_posts (user_id, created_at desc);
create index if not exists community_posts_orig_idx on public.community_posts (orig_id) where orig_id is not null;

create table if not exists public.community_likes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.community_saves (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists community_saves_user_idx on public.community_saves (user_id);

create table if not exists public.community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id text not null,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists community_comments_post_idx on public.community_comments (post_id, created_at);

create table if not exists public.community_follows (
  follower_id text not null,
  followee_id text not null,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists community_follows_followee_idx on public.community_follows (followee_id);

create table if not exists public.community_reports (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Chỉ backend đọc/ghi (khoá RLS, không có policy cho anon/authenticated)
alter table public.community_posts enable row level security;
alter table public.community_likes enable row level security;
alter table public.community_saves enable row level security;
alter table public.community_comments enable row level security;
alter table public.community_follows enable row level security;
alter table public.community_reports enable row level security;
grant select, insert, update, delete on
  public.community_posts, public.community_likes, public.community_saves,
  public.community_comments, public.community_follows, public.community_reports
to service_role;

-- 3. Xem báo cáo bài viết (chỉ chủ dự án)
create or replace view public.admin_community_reports
with (security_invoker = true) as
select r.created_at, r.reason, p.id as post_id, p.text, p.subject, pa.email as nguoi_dang, rb.email as nguoi_bao_cao
from public.community_reports r
join public.community_posts p on p.id = r.post_id
left join auth.users pa on pa.id::text = p.user_id
left join auth.users rb on rb.id::text = r.user_id
order by r.created_at desc;
revoke all on public.admin_community_reports from anon, authenticated;
