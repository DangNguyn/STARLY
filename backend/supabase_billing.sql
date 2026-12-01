-- Gói môn và gói nạp thêm (backend/billing.py). Chạy 1 lần trong Supabase SQL Editor.

-- Đơn mua gói: mỗi đơn một mã chuyển khoản SPxxxxxxxx
create table if not exists public.billing_orders (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  email text,
  code text not null unique,
  product text not null,                 -- course_1 | course_3 | course_5 | addon_100
  exam_plan_id text,                     -- môn được nạp (chỉ với addon_100)
  quantity int not null default 1,
  amount int not null,                   -- VNĐ, do máy chủ tính
  status text not null default 'pending',-- pending | paid | expired | review
  note text,
  sepay_transaction_id bigint unique,    -- SePay gửi trùng thì không cấp quyền 2 lần
  paid_amount int,
  paid_at timestamptz,
  email_sent_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists billing_orders_user_idx on public.billing_orders (user_id, created_at desc);

-- Số lượt tạo môn và hạn dùng của mỗi tài khoản
create table if not exists public.billing_accounts (
  user_id text primary key,
  credits int not null default 0,
  expires_at timestamptz,
  purchases int not null default 0,
  updated_at timestamptz not null default now()
);

-- Số gói nạp đã mua của từng môn (tối đa 2)
create table if not exists public.plan_addons (
  exam_plan_id text primary key,
  user_id text not null,
  addons int not null default 0 check (addons between 0 and 2),
  updated_at timestamptz not null default now()
);

-- Chỉ backend (service_role) đọc/ghi; trình duyệt không tự cộng lượt được
alter table public.billing_orders enable row level security;
alter table public.billing_accounts enable row level security;
alter table public.plan_addons enable row level security;
grant select, insert, update, delete on public.billing_orders, public.billing_accounts, public.plan_addons to service_role;

-- Bản dùng thử (30/11/2026): mỗi tài khoản dùng thử 1 lần, mã dùng một lần
alter table public.billing_accounts add column if not exists trial boolean not null default false;
alter table public.billing_accounts add column if not exists trial_used_at timestamptz;

create table if not exists public.trial_codes (
  code_hash text primary key,            -- sha256 của mã dùng thử 6 ký tự, không lưu mã gốc
  note text,
  expires_at timestamptz,
  used_by text,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.trial_codes enable row level security;
grant select, insert, update, delete on public.trial_codes to service_role;

-- Trừ lượt khi tạo môn (30/11/2026): mỗi môn trừ 1 lượt một lần; xoá môn lỗi (abandon) thì hoàn
create table if not exists public.plan_credits (
  exam_plan_id text primary key,
  user_id text not null,
  trial boolean not null default false,   -- môn tạo bằng lượt dùng thử: hạn mức 30 trang / 1 file / 5 buổi
  created_at timestamptz not null default now()
);
alter table public.plan_credits enable row level security;
grant select, insert, update, delete on public.plan_credits to service_role;

-- Mã kích hoạt (30/11/2026): thanh toán gói môn xong gửi mã 6 ký tự qua Gmail, nhập mã mới cộng lượt
create table if not exists public.activation_codes (
  code text primary key,                  -- 6 ký tự, không có 0/O/1/I
  user_id text not null,                  -- chỉ tài khoản đã mua mới nhập được
  product text not null,                  -- course_1 | course_3 | course_5
  credits int not null,
  order_code text not null unique,        -- mỗi đơn đúng một mã
  expires_at timestamptz,                 -- hạn nhập: 6 tháng kể từ ngày mua
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists activation_codes_user_idx on public.activation_codes (user_id, created_at desc);
alter table public.activation_codes enable row level security;
grant select, insert, update, delete on public.activation_codes to service_role;

-- Mã dùng thử gửi riêng từng người (1/12/2026, send_trial_codes.py): gắn với Gmail người đăng ký form.
-- Mã có email thì chỉ tài khoản StudyPilot đăng nhập đúng Gmail đó mới nhập được.
alter table public.trial_codes add column if not exists email text;
alter table public.trial_codes add column if not exists name text;
alter table public.trial_codes add column if not exists sent_at timestamptz;
create index if not exists trial_codes_email_idx on public.trial_codes (lower(email));
