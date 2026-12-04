-- Kho kết quả AI đọc tài liệu dùng chung (04/12/2026): cùng nội dung tài liệu thì AI chỉ đọc một lần.
-- Chạy một lần trong Supabase > SQL Editor.
create table if not exists public.doc_library (
  key text primary key,          -- loại + mã băm nội dung (không chứa tên file, không chứa người tải)
  kind text not null,            -- outline (mục lục) | analysis (chia buổi, soạn bài)
  data jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.doc_library enable row level security;
revoke all on public.doc_library from anon, authenticated;
grant all on public.doc_library to service_role;
