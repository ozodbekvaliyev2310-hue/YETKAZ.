-- =====================================================================
-- YETKAZ — 009: Qulayliklar
--   1) Taomni bir bosishda "Tugadi" qilish (zaxira soni o'zgarmaydi)
--   2) Sevimli kafelar      3) Saqlangan manzillar
--   4) Bugungi hisob        5) Mijozlar ro'yxati (faqat kafe egasiga)
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- 1) "Tugadi" ---------------------------------------------------------
alter table products add column if not exists sold_out boolean not null default false;

-- Tugagan taomga buyurtma server tomonida ham rad etiladi (mijoz sahifasi eskirib qolgan bo'lsa ham)
create or replace function order_item_sold_out() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from products where id = new.product_id and sold_out) then
    raise exception '"%" hozir tugagan', new.name using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function order_item_sold_out() from public, anon, authenticated;
drop trigger if exists order_items_sold_out on order_items;
create trigger order_items_sold_out before insert on order_items
  for each row execute function order_item_sold_out();

-- Bosh sahifadagi "Aksiyalar" tez chiqishi uchun
create index if not exists products_sale_idx on products(created_at desc) where old_price is not null and is_active;

-- 2) Sevimli kafelar --------------------------------------------------
create table if not exists favorites (
  user_id    uuid not null references profiles(id) on delete cascade,
  store_id   uuid not null references stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
alter table favorites enable row level security;
drop policy if exists favorites_own on favorites;
create policy favorites_own on favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on favorites from anon;
grant select, insert, update, delete on favorites to authenticated;

-- 3) Saqlangan manzillar ----------------------------------------------
create table if not exists saved_addresses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  label      text not null check (char_length(trim(label)) between 1 and 20),
  region_id  text not null references regions(id),
  district   text not null check (char_length(trim(district)) between 2 and 80),
  mfy        text not null check (char_length(trim(mfy)) between 2 and 80),
  address    text not null check (char_length(trim(address)) between 3 and 200),
  landmark   text not null default '' check (char_length(landmark) <= 200),
  created_at timestamptz not null default now(),
  unique (user_id, label)
);
alter table saved_addresses enable row level security;
drop policy if exists saved_addresses_own on saved_addresses;
create policy saved_addresses_own on saved_addresses for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on saved_addresses from anon;
grant select, insert, update, delete on saved_addresses to authenticated;

create or replace function saved_addresses_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from saved_addresses where user_id = new.user_id and label <> new.label) >= 5 then
    raise exception 'Ko''pi bilan 5 ta manzil saqlash mumkin' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function saved_addresses_limit() from public, anon, authenticated;
drop trigger if exists saved_addresses_max on saved_addresses;
create trigger saved_addresses_max before insert on saved_addresses
  for each row execute function saved_addresses_limit();

-- 4) Bugungi hisob (Toshkent vaqti, faqat kafe egasi) -------------------
--    Tushum — faqat YETKAZILDI buyurtmalar, chegirmadan keyingi taom summasi ("Hisobot" bilan bir xil qoida)
create or replace function store_today() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid;
  v_day date := (now() at time zone 'Asia/Tashkent')::date;
  r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.*, (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o
     where o.store_id = v_store and o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= ((v_day - 1)::timestamp at time zone 'Asia/Tashkent')
  )
  select json_build_object(
    'revenue',   coalesce(sum(subtotal - discount) filter (where day = v_day and status = 'YETKAZILDI'), 0),
    'yesterday', coalesce(sum(subtotal - discount) filter (where day = v_day - 1 and status = 'YETKAZILDI'), 0),
    'orders',    count(*) filter (where day = v_day and status not in ('BEKOR','RAD_ETILDI')),
    'delivered', count(*) filter (where day = v_day and status = 'YETKAZILDI'),
    'cancelled', count(*) filter (where day = v_day and status in ('BEKOR','RAD_ETILDI')),
    'top', (select coalesce(json_agg(t), '[]'::json) from (
              select i.name, sum(i.qty)::int as qty
                from order_items i join d on d.id = i.order_id
               where d.day = v_day and d.status not in ('BEKOR','RAD_ETILDI')
               group by i.name order by sum(i.qty) desc, i.name limit 3) t)
  ) into r from d;
  return r;
end $$;
revoke all on function store_today() from public, anon;
grant execute on function store_today() to authenticated;

-- 5) Mijozlar: telefon bo'yicha, faqat yetkazilgan buyurtmalar, faqat kafe egasiga --------
create or replace function store_customers() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select coalesce(json_agg(c order by c.orders desc, c.last_at desc), '[]'::json) into r
    from (select o.customer_phone as phone,
                 (array_agg(o.customer_name order by o.created_at desc))[1] as name,
                 count(*)::int as orders, sum(o.subtotal - o.discount)::bigint as total, max(o.created_at) as last_at
            from orders o
           where o.store_id = v_store and o.status = 'YETKAZILDI'
           group by o.customer_phone
           order by count(*) desc, max(o.created_at) desc
           limit 200) c;
  return r;
end $$;
revoke all on function store_customers() from public, anon;
grant execute on function store_customers() to authenticated;
