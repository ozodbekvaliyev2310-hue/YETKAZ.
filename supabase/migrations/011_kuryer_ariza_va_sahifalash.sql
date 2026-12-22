-- =====================================================================
-- YETKAZ — 011
--   1) Bosh sahifa bo'lib-bo'lib yuklanadi: kafelar 10 tadan, saralash serverda
--   2) Kuryerlikka ariza: odam to'ldiradi → admin tanlaydi → kuryer paneli ochiladi
--   3) Kafe "kuryer kerak" deb belgilashi mumkin
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

alter table stores add column if not exists needs_courier boolean not null default false;
grant update (needs_courier) on stores to authenticated;

-- Manzilga yetkazish narxi. Mahalla hali tanlanmagan bo'lsa — tuman narxi (sayt ham shunday ko'rsatadi). NULL — yetkazmaydi
create or replace function store_fee_at(p_fee int, p_areas jsonb, p_district int, p_mfy text)
returns int language sql immutable as $$
  select case when p_fee is null then null
    when mfy_key(p_mfy) = '' then (select coalesce(nullif(e->>'fee', '')::int, p_fee) from jsonb_array_elements(p_areas) e where (e->>'district_id')::int = p_district limit 1)
    else area_fee(p_fee, p_areas, p_district, p_mfy) end
$$;

-- 1a) Kafelar ro'yxati: avval ochiq va sizga yetkazadiganlar. RLS amal qiladi (security invoker)
create or replace function home_stores(
  p_region text, p_district text, p_mfy text default '', p_category text default null, p_q text default null,
  p_sort text default 'near', p_ids jsonb default null, p_offset int default 0, p_limit int default 10
) returns json language sql stable security invoker set search_path = public as $$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  v as materialized (
    select s.id, s.category, s.name, s.rating_sum, s.rating_count,
           store_open_at(s.schedule, s.is_open) as o,
           store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now()
  ),
  l as materialized (
    select v.*, case when rating_count > 0 then rating_sum::numeric / rating_count else 0 end as r
      from v
     where (p_category is null or category = p_category)
       and (p_ids is null or id::text in (select jsonb_array_elements_text(p_ids)))
       and (p_sort is distinct from 'open' or o)
       and (coalesce(trim(p_q), '') = '' or position(lower(trim(p_q)) in lower(name)) > 0 or position(lower(trim(p_q)) in lower(category)) > 0)
  ),
  pg as (
    select id, row_number() over (order by
             (case when f is not null then 2 else 0 end + case when o then 1 else 0 end) desc,
             case when p_sort = 'rating' then r end desc nulls last,
             case when p_sort = 'popular' then rating_count end desc nulls last,
             coalesce(f, 1000000000), r desc, id) as n
      from l
     order by n offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 10), 1), 30)
  )
  select json_build_object(
    'items', (select coalesce(json_agg(to_jsonb(s) order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(c), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) c)
  )
$$;

-- 1b) Bosh sahifadagi taomlar: p_q bo'sh — aksiyalar (ochiq va yetkazadigan kafelardan), aks holda qidiruv
create or replace function home_products(
  p_region text, p_district text, p_mfy text default '', p_category text default null, p_q text default null, p_limit int default 10
) returns json language sql stable security invoker set search_path = public as $$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select lower(trim(coalesce(p_q, ''))) as t),
  x as (
    select p.*, s.name as store_name, s.slug as store_slug,
           store_open_at(s.schedule, s.is_open) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from products p join stores s on s.id = p.store_id cross join d cross join q
     where p.is_active and not p.sold_out and p.stock > 0 and s.status = 'APPROVED' and s.plan_paid_until >= now()
       and (p_category is null or s.category = p_category)
       and case when q.t = '' then p.old_price > p.price else position(q.t in lower(p.name)) > 0 end
  )
  select coalesce(json_agg(to_jsonb(y) - 'o' - 'f'), '[]'::json) from (
    select x.* from x cross join q where q.t <> '' or (x.o and x.f)
     order by (x.f and x.o) desc, case when q.t = '' then (x.old_price - x.price)::numeric / x.old_price end desc nulls last, x.popular desc, x.id
     limit least(greatest(coalesce(p_limit, 10), 1), 20)) y
$$;
revoke all on function home_stores(text, text, text, text, text, text, jsonb, int, int), home_products(text, text, text, text, text, int) from public;
grant execute on function home_stores(text, text, text, text, text, text, jsonb, int, int), home_products(text, text, text, text, text, int) to anon, authenticated;

create index if not exists stores_live_idx on stores(plan_paid_until) where status = 'APPROVED';
create index if not exists products_store_menu_idx on products(store_id, popular desc, name, id) where is_active;

-- 2) Kuryerlikka ariza ------------------------------------------------
create table if not exists courier_applications (
  id         bigint generated always as identity primary key,
  token      uuid not null default gen_random_uuid() unique,
  user_id    uuid references profiles(id) on delete set null,
  full_name  text not null check (char_length(full_name) between 5 and 80),
  phone      text not null check (phone ~ '^\+998[0-9]{9}$'),
  age        int  not null check (age between 18 and 70),
  region_id  text not null references regions(id),
  district   text not null,
  transport  text not null check (transport in ('PIYODA', 'VELOSIPED', 'SKUTER', 'MASHINA')),
  hours      text not null check (hours in ('2-4', '4-8', 'TOLIQ', 'DAM')),
  comment    text not null default '' check (char_length(comment) <= 300),
  status     text not null default 'NEW' check (status in ('NEW', 'APPROVED', 'REJECTED')),
  claimed_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists courier_applications_idx on courier_applications(status, created_at desc);
create unique index if not exists courier_applications_one_new on courier_applications(phone) where status = 'NEW';
alter table courier_applications enable row level security;
drop policy if exists courier_applications_admin on courier_applications;
create policy courier_applications_admin on courier_applications for select using (is_super_admin());
revoke all on courier_applications from anon, authenticated;
grant select on courier_applications to authenticated;

create or replace function apply_courier(p_name text, p_phone text, p_age int, p_region text, p_district text, p_transport text, p_hours text, p_comment text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 5 and 80 then raise exception 'Ism va familiyangizni to''liq yozing' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if p_age is null or p_age not between 18 and 70 then raise exception 'Kuryer yoshi 18 dan 70 gacha bo''lsin' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = p_district) then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if coalesce(p_transport, '') not in ('PIYODA', 'VELOSIPED', 'SKUTER', 'MASHINA') then raise exception 'Nimada yetkazishingizni tanlang' using errcode = 'P0001'; end if;
  if coalesce(p_hours, '') not in ('2-4', '4-8', 'TOLIQ', 'DAM') then raise exception 'Bo''sh vaqtingizni tanlang' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_comment, '')) > 300 then raise exception 'Izoh 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  if auth.uid() is not null and auth_role() <> 'customer' then raise exception 'Bu hisobda boshqa rol bor. Ariza uchun oddiy mijoz hisobidan foydalaning' using errcode = 'P0001'; end if;
  if exists (select 1 from courier_applications where status = 'NEW' and (phone = v_phone or user_id = auth.uid())) then
    raise exception 'Arizangiz allaqachon ko''rib chiqilmoqda' using errcode = 'P0001';
  end if;
  -- Suiiste'moldan himoya
  if (select count(*) from courier_applications where phone = v_phone and created_at > now() - interval '30 days') >= 3
     or (select count(*) from courier_applications where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Hozir ariza yuborib bo''lmaydi. Keyinroq urinib ko''ring' using errcode = 'P0001';
  end if;
  insert into courier_applications(user_id, full_name, phone, age, region_id, district, transport, hours, comment)
  values (auth.uid(), trim(p_name), v_phone, p_age, p_region, p_district, p_transport, p_hours, trim(coalesce(p_comment, '')))
  returning token into v_token;
  return v_token;
end $$;

-- Arizachi o'z holatini ko'radi: maxfiy token (telefonida) yoki kirgan hisobi bo'yicha. Shaxsiy ma'lumot qaytmaydi
create or replace function my_courier_application(p_token uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', a.status, 'claimed', a.claimed_at is not null, 'created_at', a.created_at)
    from courier_applications a
   where a.token = p_token or (auth.uid() is not null and a.user_id = auth.uid())
   order by a.created_at desc limit 1
$$;

create or replace function make_courier(p_app bigint, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  select * into a from courier_applications where id = p_app;
  if (select role from profiles where id = p_user) is distinct from 'customer' or exists (select 1 from stores where owner_id = p_user) then
    raise exception 'Bu hisobda boshqa rol yoki kafe bor. Kuryerlik uchun alohida hisob oching' using errcode = 'P0001';
  end if;
  update profiles set role = 'courier', region_id = a.region_id, full_name = a.full_name, phone = a.phone where id = p_user;
  update courier_applications set claimed_at = now(), user_id = p_user where id = p_app;
end $$;

-- Mehmon bo'lib yuborgan odam tasdiqlangach hisobiga kirib panelini ochadi
create or replace function claim_courier(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into a from courier_applications where token = p_token for update;
  if not found or a.status <> 'APPROVED' or a.claimed_at is not null or (a.user_id is not null and a.user_id <> auth.uid()) then
    raise exception 'Tasdiqlangan ariza topilmadi' using errcode = 'P0001';
  end if;
  perform make_courier(a.id, auth.uid());
  perform log_audit('Kuryer', a.full_name || ' kuryer panelini ochdi');
end $$;

create or replace function admin_decide_courier(p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into a from courier_applications where id = p_id for update;
  if not found or a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Super Admin', a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

-- Hududda nechta kafe kuryer qidiryapti
create or replace function couriers_wanted(p_region text) returns int
language sql stable security invoker set search_path = public as $$
  select count(*)::int from stores where needs_courier and region_id = p_region and status = 'APPROVED' and plan_paid_until >= now()
$$;

revoke all on function make_courier(bigint, uuid) from public, anon, authenticated;
revoke all on function apply_courier(text, text, int, text, text, text, text, text), my_courier_application(uuid), couriers_wanted(text), claim_courier(uuid), admin_decide_courier(bigint, boolean) from public, anon;
grant execute on function apply_courier(text, text, int, text, text, text, text, text), my_courier_application(uuid), couriers_wanted(text) to anon, authenticated;
grant execute on function claim_courier(uuid), admin_decide_courier(bigint, boolean) to authenticated;
