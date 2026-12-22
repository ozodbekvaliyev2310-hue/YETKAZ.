-- =====================================================================
-- 013: Xavfsizlik — bitta odam ketma-ket buyurtma bera olmaydi (2 daqiqa). 012 dan keyin ishga tushiring
-- Tekshiruv bazada: telefon raqami yoki hisob bo'yicha. Oraliqni o'zgartirish: update settings set order_gap_seconds = 120;
-- =====================================================================
alter table settings add column if not exists order_gap_seconds int not null default 120 check (order_gap_seconds between 0 and 3600);
create index if not exists orders_phone_time_idx on orders(customer_phone, created_at desc);
create index if not exists orders_customer_time_idx on orders(customer_id, created_at desc) where customer_id is not null;

create or replace function orders_gap() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gap int; v_last timestamptz; v_left int;
begin
  select order_gap_seconds into v_gap from settings where id = 1;
  if coalesce(v_gap, 0) = 0 then return new; end if;
  -- Bir vaqtda ikki marta bosilsa ham bittasi o'tadi
  perform pg_advisory_xact_lock(hashtextextended('order:' || new.customer_phone, 0));
  if new.customer_id is not null then perform pg_advisory_xact_lock(hashtextextended('order:' || new.customer_id::text, 0)); end if;
  select max(t) into v_last from (
    select max(created_at) t from orders where customer_phone = new.customer_phone
    union all select max(created_at) from orders where new.customer_id is not null and customer_id = new.customer_id) x;
  v_left := ceil(extract(epoch from v_last + make_interval(secs => v_gap) - clock_timestamp()));
  if v_left > 0 then
    raise exception 'Xavfsizlik uchun keyingi buyurtmani % dan keyin bera olasiz', (v_left / 60) || ':' || lpad((v_left % 60)::text, 2, '0') using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function orders_gap() from public, anon, authenticated;
drop trigger if exists orders_gap_trg on orders;
create trigger orders_gap_trg before insert on orders for each row execute function orders_gap();
