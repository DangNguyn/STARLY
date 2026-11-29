-- Cài đặt thông báo email (backend/email_notifications.py).
-- Trước đây lưu trong file notification_settings.json: trên Render free file bị xoá mỗi lần
-- máy chủ ngủ dậy hoặc deploy, nên chuyển lên Supabase. Chạy 1 lần trong SQL Editor.
create table if not exists public.notification_settings (
  user_id text primary key,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Chỉ backend (service_role) đọc/ghi; trình duyệt không đọc được email người khác
alter table public.notification_settings enable row level security;

grant select, insert, update, delete
on table public.notification_settings
to service_role;
