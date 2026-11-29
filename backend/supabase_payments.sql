-- Thanh toán gói Pro qua SePay (backend/payments.py).
-- Mỗi đơn một mã chuyển khoản riêng (SP + 8 ký tự). sepay_transaction_id UNIQUE để
-- SePay gửi lại webhook cũng không ghi nhận hai lần.
create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  code text not null unique,
  amount integer not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  sepay_transaction_id bigint unique,
  paid_amount integer,
  paid_at timestamptz,
  pro_until timestamptz,          -- null = dùng vĩnh viễn
  created_at timestamptz not null default now()
);
create index if not exists payment_orders_user_idx on public.payment_orders(user_id, status);

-- Bật RLS: chỉ backend (service_role) đọc/ghi được, khoá anon/authenticated đọc bảng đơn hàng
alter table public.payment_orders enable row level security;

grant select, insert, update
on table public.payment_orders
to service_role;
