-- Mã dùng thử CHUNG (09/12/2026): một mã cho nhiều người, giới hạn số lượt (vd STARLY · 100 người đầu tiên).
-- Mỗi tài khoản nhập 1 lần; đếm lượt bằng hàm claim_trial_promo nên nhiều người nhập cùng lúc cũng không vượt giới hạn.
-- Mã lưu dạng băm (sha256 của mã viết hoa) giống trial_codes. Tạo mã mới: python tao_ma_chung.py STARLY --so-luot 100

create table if not exists public.trial_promos (
  code_hash   text primary key,
  label       text not null,                 -- tên hiển thị, vd "STARLY"
  max_uses    integer not null check (max_uses > 0),
  used_count  integer not null default 0,
  trial_days  integer not null default 7,
  expires_at  timestamptz,                   -- hạn nhập mã; null: chỉ hết khi đủ lượt
  trial_until timestamptz,                   -- gói dùng thử từ mã này hết hạn muộn nhất lúc này (vd hết 15/12)
  active      boolean not null default true,
  note        text,
  created_at  timestamptz not null default now()
);

create table if not exists public.trial_promo_uses (
  code_hash  text not null references public.trial_promos(code_hash) on delete cascade,
  user_id    text not null,
  email      text,
  rank       integer not null,               -- người thứ mấy nhập mã
  used_at    timestamptz not null default now(),
  primary key (code_hash, user_id)
);

alter table public.trial_promos enable row level security;
alter table public.trial_promo_uses enable row level security;
revoke all on public.trial_promos, public.trial_promo_uses from anon, authenticated;
grant all on public.trial_promos, public.trial_promo_uses to service_role;

-- Nhận 1 lượt: trả {ok, reason, rank, left, max}. reason: missing | inactive | expired | full | already
create or replace function public.claim_trial_promo(p_hash text, p_user text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  promo public.trial_promos%rowtype;
  new_count integer;
begin
  select * into promo from public.trial_promos where code_hash = p_hash;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'missing');
  end if;
  if exists (select 1 from public.trial_promo_uses where code_hash = p_hash and user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'already', 'left', promo.max_uses - promo.used_count, 'max', promo.max_uses);
  end if;
  if not promo.active then
    return jsonb_build_object('ok', false, 'reason', 'inactive');
  end if;
  if (promo.expires_at is not null and promo.expires_at < now()) or (promo.trial_until is not null and promo.trial_until < now()) then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  update public.trial_promos
     set used_count = used_count + 1
   where code_hash = p_hash and used_count < max_uses
  returning used_count into new_count;
  if new_count is null then
    return jsonb_build_object('ok', false, 'reason', 'full', 'left', 0, 'max', promo.max_uses);
  end if;

  begin
    insert into public.trial_promo_uses (code_hash, user_id, email, rank) values (p_hash, p_user, p_email, new_count);
  exception when unique_violation then
    update public.trial_promos set used_count = used_count - 1 where code_hash = p_hash;
    return jsonb_build_object('ok', false, 'reason', 'already');
  end;

  return jsonb_build_object('ok', true, 'rank', new_count, 'left', promo.max_uses - new_count,
                            'max', promo.max_uses, 'trial_days', promo.trial_days, 'trial_until', promo.trial_until);
end;
$$;

-- Trả lượt khi mở dùng thử bị lỗi sau khi đã nhận lượt
create or replace function public.release_trial_promo(p_hash text, p_user text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.trial_promo_uses where code_hash = p_hash and user_id = p_user;
  if found then
    update public.trial_promos set used_count = greatest(used_count - 1, 0) where code_hash = p_hash;
  end if;
end;
$$;

revoke all on function public.claim_trial_promo(text, text, text) from public, anon, authenticated;
revoke all on function public.release_trial_promo(text, text) from public, anon, authenticated;
grant execute on function public.claim_trial_promo(text, text, text) to service_role;
grant execute on function public.release_trial_promo(text, text) to service_role;

-- Báo cáo: mỗi mã chung đã dùng bao nhiêu lượt, ai dùng
create or replace view public.report_ma_chung as
select p.label as ma, p.max_uses as toi_da, p.used_count as da_dung, p.max_uses - p.used_count as con_lai,
       p.active as dang_mo, p.expires_at as het_han,
       u.rank as nguoi_thu, u.email, u.used_at at time zone 'Asia/Ho_Chi_Minh' as nhap_luc
from public.trial_promos p
left join public.trial_promo_uses u on u.code_hash = p.code_hash
order by p.label, u.rank;
revoke all on public.report_ma_chung from anon, authenticated;
grant select on public.report_ma_chung to service_role;

-- Bảng đã tạo từ bản trước: thêm cột
alter table public.trial_promos add column if not exists trial_until timestamptz;

-- Mã STARLY · 100 người · 7 ngày nhưng dùng thử tới hết 15/12/2026, nhập mã đến hết 15/12 (băm của "STARLY")
insert into public.trial_promos (code_hash, label, max_uses, trial_days, expires_at, trial_until, note)
values (encode(sha256(convert_to('STARLY', 'UTF8')), 'hex'), 'STARLY', 100, 7,
        '2026-12-15 23:59:59+07', '2026-12-15 23:59:59+07', 'Mã QR poster 09/12/2026')
on conflict (code_hash) do update set expires_at = excluded.expires_at, trial_until = excluded.trial_until;
