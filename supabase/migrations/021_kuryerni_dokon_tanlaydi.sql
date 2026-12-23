-- =====================================================================
-- 021: Kuryerni har bir do'kon o'zi tanlaydi. 020 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   Arizachi do'konni tanlaydi → ariza faqat o'sha do'kon egasiga boradi → egasi qabul qiladi → u shu do'kon kuryeri bo'ladi
-- =====================================================================
alter table courier_applications add column if not exists store_id uuid references stores(id) on delete cascade;
create index if not exists courier_applications_store_idx on courier_applications(store_id, status, created_at desc) where store_id is not null;

-- Do'kon egasi faqat o'ziga kelgan arizani ko'radi (menejer va boshqa do'konlar ko'rmaydi)
drop policy if exists courier_applications_store on courier_applications;
create policy courier_applications_store on courier_applications for select using (
  exists (select 1 from stores s where s.id = courier_applications.store_id and s.owner_id = auth.uid())
);

-- Ariza oynasidagi do'konlar: avval kuryer qidirayotganlari, keyin o'z tumanidagilar
create or replace function courier_stores(p_region text, p_district text default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.needs desc, x.near desc, x.name), '[]'::json) from (
    select s.id, s.name, s.district, s.mfy, s.needs_courier as needs, s.district = coalesce(p_district, '') as near
      from stores s where s.region_id = p_region and s.status = 'APPROVED' and s.plan_paid_until >= now()
     order by s.needs_courier desc, (s.district = coalesce(p_district, '')) desc, s.name limit 300) x
$$;

drop function if exists apply_courier(text, text, int, text, text, text, text, text); -- do'konsiz ariza endi yo'q
create or replace function apply_courier(p_store uuid, p_name text, p_phone text, p_age int, p_region text, p_district text, p_transport text, p_hours text, p_comment text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 5 and 80 then raise exception 'Ism va familiyangizni to''liq yozing' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if p_age is null or p_age not between 18 and 70 then raise exception 'Kuryer yoshi 18 dan 70 gacha bo''lsin' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = p_district) then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from stores where id = p_store and region_id = p_region and status = 'APPROVED' and plan_paid_until >= now()) then
    raise exception 'Qaysi do''konda ishlashni tanlang' using errcode = 'P0001';
  end if;
  if coalesce(p_transport, '') not in ('PIYODA', 'VELOSIPED', 'SKUTER', 'MASHINA') then raise exception 'Nimada yetkazishingizni tanlang' using errcode = 'P0001'; end if;
  if coalesce(p_hours, '') not in ('2-4', '4-8', 'TOLIQ', 'DAM') then raise exception 'Bo''sh vaqtingizni tanlang' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_comment, '')) > 300 then raise exception 'Izoh 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  if auth.uid() is not null and auth_role() <> 'customer' then raise exception 'Bu hisobda boshqa rol bor. Ariza uchun oddiy mijoz hisobidan foydalaning' using errcode = 'P0001'; end if;
  if exists (select 1 from courier_applications where status = 'NEW' and (phone = v_phone or user_id = auth.uid())) then
    raise exception 'Arizangiz allaqachon ko''rib chiqilmoqda' using errcode = 'P0001';
  end if;
  -- Suiiste'moldan himoya
  if (select count(*) from courier_applications where phone = v_phone and created_at > now() - interval '30 days') >= 5
     or (select count(*) from courier_applications where store_id = p_store and created_at > now() - interval '1 hour') >= 50
     or (select count(*) from courier_applications where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Hozir ariza yuborib bo''lmaydi. Keyinroq urinib ko''ring' using errcode = 'P0001';
  end if;
  insert into courier_applications(store_id, user_id, full_name, phone, age, region_id, district, transport, hours, comment)
  values (p_store, auth.uid(), trim(p_name), v_phone, p_age, p_region, p_district, p_transport, p_hours, trim(coalesce(p_comment, '')))
  returning token into v_token;
  return v_token;
end $$;

-- Holat: qaysi do'konga yuborilgani va do'kon raqami ham. Jamoadan olingan kuryerda eski ariza chiqmaydi
create or replace function my_courier_application(p_token uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', a.status, 'claimed', a.claimed_at is not null, 'created_at', a.created_at,
                           'store', (select json_build_object('name', s.name, 'phone', nullif(s.phone, '')) from stores s where s.id = a.store_id))
    from courier_applications a
   where (a.token = p_token or (auth.uid() is not null and a.user_id = auth.uid()))
     and not (a.claimed_at is not null and not exists (select 1 from profiles p where p.id = a.user_id and p.role = 'courier'))
   order by a.created_at desc limit 1
$$;

-- Do'kon javob bermasa — arizani qaytarib olib, boshqasiga yuborish
create or replace function cancel_courier_application(p_token uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update courier_applications set status = 'REJECTED', decided_at = now()
   where status = 'NEW' and (token = p_token or (auth.uid() is not null and user_id = auth.uid()));
  if not found then raise exception 'Kutilayotgan ariza topilmadi' using errcode = 'P0001'; end if;
end $$;

create or replace function make_courier(p_app bigint, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  select * into a from courier_applications where id = p_app;
  if (select role from profiles where id = p_user) is distinct from 'customer' or exists (select 1 from stores where owner_id = p_user) then
    raise exception 'Bu hisobda boshqa rol yoki kafe bor. Kuryerlik uchun alohida hisob oching' using errcode = 'P0001';
  end if;
  update profiles set role = 'courier', store_id = a.store_id, region_id = coalesce(store_region(a.store_id), a.region_id), full_name = a.full_name, phone = a.phone where id = p_user;
  update courier_applications set claimed_at = now(), user_id = p_user where id = p_app;
end $$;

-- Qaror faqat o'sha do'kon egasida
create or replace function store_decide_courier(p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype; s stores%rowtype;
begin
  select * into a from courier_applications where id = p_id for update;
  if found then select * into s from stores where id = a.store_id and owner_id = auth.uid(); end if;
  if s.id is null then raise exception 'Bu ariza sizning do''koningizga emas' using errcode = 'P0001'; end if;
  if a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  if p_ok is null then raise exception 'Qaror tanlanmagan' using errcode = 'P0001'; end if;
  if p_ok and s.status <> 'APPROVED' then raise exception 'Do''kon hozir faol emas' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Do''kon', s.name || ': ' || a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

-- Super Admin: faqat do'konsiz qolgan eski arizalar
create or replace function admin_decide_courier(p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into a from courier_applications where id = p_id for update;
  if not found or a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  if a.store_id is not null then raise exception 'Bu arizani do''kon egasi ko''rib chiqadi' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Super Admin', a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

-- Xabar endi do'kon egasiga boradi
create or replace function notify_courier_app() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_call(jsonb_build_object('event', case when new.store_id is null then 'courier_new' else 'courier_app' end, 'name', new.full_name, 'district', new.district, 'store_id', new.store_id));
  return new;
end $$;
create or replace function push_targets(p_event text, p_order bigint default null, p_store uuid default null)
returns table(endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager')))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event in ('app_ok', 'app_no', 'courier_app') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;

revoke all on function make_courier(bigint, uuid), notify_courier_app(), push_targets(text, bigint, uuid) from public, anon, authenticated;
grant execute on function push_targets(text, bigint, uuid) to service_role;
revoke all on function courier_stores(text, text), apply_courier(uuid, text, text, int, text, text, text, text, text), my_courier_application(uuid), cancel_courier_application(uuid) from public;
grant execute on function courier_stores(text, text), apply_courier(uuid, text, text, int, text, text, text, text, text), my_courier_application(uuid), cancel_courier_application(uuid) to anon, authenticated;
revoke all on function store_decide_courier(bigint, boolean), admin_decide_courier(bigint, boolean) from public, anon;
grant execute on function store_decide_courier(bigint, boolean), admin_decide_courier(bigint, boolean) to authenticated;
