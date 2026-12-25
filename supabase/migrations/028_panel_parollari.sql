-- =====================================================================
-- 028: Har do'konda 4 ta panel, har biriga alohida parol. 027 dan keyin
--   PRO      — do'kon egasi (raqami va paroli bilan): hammasi, 7 kunlik tushum, top mahsulotlar, mijoz izohlari
--   admin    — ish vaqti, telefon, yetkazish, jamoa, sotuvchi va kuryer paroli, bugungi hisob
--   sotuvchi — buyurtmalar va mahsulotlar
--   kuryer   — yetkazishlar
-- Admin, sotuvchi va kuryer hisobiga raqam kerak emas: do'kon sahifasida panel tanlanadi va parol yoziladi
-- =====================================================================
alter table profiles add column if not exists panel text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_panel_check') then
    alter table profiles add constraint profiles_panel_check check (panel is null or panel in ('admin', 'sotuvchi', 'kuryer'));
  end if;
end $$;
create unique index if not exists profiles_panel_once on profiles(store_id, panel) where panel is not null;

-- Men boshqaradigan do'kon: egasi yoki shu do'konning admin paneli
create or replace function my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select id from stores where owner_id = auth.uid() limit 1),
                  (select store_id from profiles where id = auth.uid() and panel = 'admin'))
$$;
revoke all on function my_boss_store() from public, anon;
grant execute on function my_boss_store() to authenticated;

drop policy if exists stores_owner_update on stores;
create policy stores_owner_update on stores for update to authenticated
  using (id = (select my_boss_store())) with check (id = (select my_boss_store()));
drop policy if exists courier_applications_store on courier_applications;
create policy courier_applications_store on courier_applications for select to authenticated using (store_id = (select my_boss_store()));
drop policy if exists store_invites_owner on store_invites;
create policy store_invites_owner on store_invites for select to authenticated using (store_id = (select my_boss_store()));
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (
  id = (select auth.uid()) or (select is_admin()) or (store_id is not null and store_id = (select my_boss_store())));

-- Panel hisobining kirish nomi (odamlarga ko'rinmaydi)
create or replace function panel_email(p_store uuid, p_panel text) returns text
language sql immutable set search_path = public as $$ select p_panel || '.' || p_store || '@panel.yetkaz.invalid' $$;

-- Panel parolini qo'yish yoki almashtirish. Eski parol bilan ochiq turgan panellar chiqarib yuboriladi
create or replace function set_panel_password(p_panel text, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; v_owner boolean; v_id uuid; v_mail text; r record; v_name text;
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi yoki admini uchun' using errcode = 'P0001'; end if;
  v_owner := s.owner_id = auth.uid();
  if p_panel is null or p_panel not in ('admin', 'sotuvchi', 'kuryer') then raise exception 'Panel tanlanmagan' using errcode = 'P0001'; end if;
  if p_panel = 'admin' and not v_owner then raise exception 'Admin parolini faqat do''kon egasi o''zgartiradi' using errcode = 'P0001'; end if;
  v_name := case p_panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' else 'Kuryer' end;
  if char_length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 or p_password !~ '[0-9]' or p_password !~ '[^0-9[:space:][:punct:]]' then
    raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', v_name using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('panel' || s.id));
  -- Har panelniki boshqacha bo'lsin. Egasining paroli bilan faqat egasi chaqirganda solishtiriladi (admin uni taxmin qilib topa olmasin)
  for r in select u.encrypted_password as h, p.panel from auth.users u join profiles p on p.id = u.id
            where (p.store_id = s.id and p.panel is not null and p.panel <> p_panel and (v_owner or p.panel <> 'admin' or p.id = auth.uid()))
               or (v_owner and p.id = s.owner_id) loop
    if coalesce(r.h, '') <> '' and extensions.crypt(p_password, r.h) = r.h then
      raise exception '% paroli % paroli bilan bir xil bo''lmasin', v_name, case r.panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' when 'kuryer' then 'Kuryer' else 'PRO' end using errcode = 'P0001';
    end if;
  end loop;

  v_mail := panel_email(s.id, p_panel);
  select id into v_id from profiles where store_id = s.id and panel = p_panel;
  -- shu nomni oldindan egallab olgan begona hisob bo'lsa — o'chiriladi, ruxsat unga o'tmaydi
  delete from auth.users u where u.email = v_mail and u.id is distinct from v_id;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name, 'own_password', '1'), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
    update profiles set role = case when p_panel = 'kuryer' then 'courier'::user_role else 'manager'::user_role end,
           store_id = s.id, region_id = s.region_id, panel = p_panel, full_name = v_name, phone = s.phone, password_set_at = now() where id = v_id;
    if not found then raise exception 'Panel hisobi ochilmadi' using errcode = 'P0001'; end if;
  else
    update auth.users set email = v_mail, encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $$;

-- Do'kon ochilayotganda uchalasi birga (biri xato bo'lsa, hech biri yozilmaydi)
create or replace function set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_panel_password('admin', p_admin);
  perform set_panel_password('sotuvchi', p_sotuvchi);
  perform set_panel_password('kuryer', p_kuryer);
end $$;

-- Ariza yuborishdan OLDIN tekshiruv: parollar yaramasa, ariza ham yuborilmaydi
create or replace function check_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void
language plpgsql security definer set search_path = public as $$
declare v text[] := array[p_admin, p_sotuvchi, p_kuryer]; n text[] := array['Admin', 'Sotuvchi', 'Kuryer']; i int; h text;
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select u.encrypted_password into h from auth.users u where u.id = auth.uid();
  for i in 1..3 loop
    if char_length(coalesce(v[i], '')) < 8 or octet_length(v[i]) > 72 or v[i] !~ '[0-9]' or v[i] !~ '[^0-9[:space:][:punct:]]' then
      raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', n[i] using errcode = 'P0001';
    end if;
    if coalesce(h, '') <> '' and extensions.crypt(v[i], h) = h then
      raise exception '% paroli o''zingizning (PRO) parolingiz bilan bir xil bo''lmasin', n[i] using errcode = 'P0001';
    end if;
  end loop;
  if v[1] = v[2] or v[1] = v[3] or v[2] = v[3] then raise exception 'Har panelning paroli boshqacha bo''lsin' using errcode = 'P0001'; end if;
end $$;

-- Tarifi tugagan yoki hali tasdiqlanmagan do'konda ham panelga kirsa bo'lsin: faqat nomi va raqami
create or replace function panel_door(p_slug text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', id, 'name', name) from stores where slug = p_slug
$$;

-- PRO: 7 kunlik tushum, tanlangan kunlar bo'yicha top mahsulotlar va mijoz izohlari. Faqat do'kon egasi
create or replace function store_pro(p_days int default 7) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; v_n int := least(greatest(coalesce(p_days, 7), 1), 7); r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.id, (o.created_at at time zone 'Asia/Tashkent')::date as day, o.subtotal - o.discount as s from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent'))
  select json_build_object(
    'days', (select json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(t.s, 0), 'orders', coalesce(t.n, 0)) order by g.x)
               from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x)
               left join (select day, sum(s)::bigint s, count(*)::int n from d group by day) t on t.day = g.x::date),
    'top', (select coalesce(json_agg(q), '[]'::json) from (
              select i.name, sum(i.qty)::int as qty, sum(i.qty * i.price)::bigint as sum from order_items i join d on d.id = i.order_id
               where d.day > v_today - v_n group by i.name order by sum(i.qty) desc, i.name limit 10) q),
    'reviews', (select coalesce(json_agg(w), '[]'::json) from (
              select o.id, o.rating, o.rating_comment as comment, o.customer_name as name, o.created_at as at from orders o
               where o.store_id = v_store and o.rating is not null order by o.created_at desc limit 30) w)
  ) into r;
  return r;
end $$;

create or replace function create_invite(p_role user_role, p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare s stores%rowtype; v_code text; v_raw text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat kafe egasi uchun' using errcode = 'P0001'; end if;
  if s.status <> 'APPROVED' then raise exception 'Avval kafe tasdiqlanishi kerak' using errcode = 'P0001'; end if;
  if p_role is null or p_role not in ('manager', 'courier') then raise exception 'Menejer yoki kuryerni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Ismini yozing' using errcode = 'P0001'; end if;
  if (select count(*) from store_invites where store_id = s.id and used_at is null and expires_at > now()) >= 30 then
    raise exception 'Ochiq takliflar ko''p. Keraksizlarini o''chiring' using errcode = 'P0001';
  end if;
  -- gen_random_uuid — kriptografik tasodif; undan 8 belgi (31^8 variant), chalkash belgilarsiz (0/O, 1/I/L)
  loop
    v_raw := replace(gen_random_uuid()::text, '-', '') ;
    select string_agg(substr(a, 1 + (('x' || substr(v_raw || replace(gen_random_uuid()::text, '-', ''), i * 6 + 1, 6))::bit(24)::int % 31), 1), '' order by i)
      into v_code from generate_series(0, 7) i where i * 6 + 6 <= 64;
    exit when not exists (select 1 from store_invites where code = v_code);
  end loop;
  insert into store_invites(store_id, role, name, code) values (s.id, p_role, trim(p_name), v_code);
  return v_code;
end $$;

create or replace function cancel_invite(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
begin
  delete from store_invites i using stores s where i.id = p_id and i.used_at is null and s.id = i.store_id and s.id = my_boss_store();
  if not found then raise exception 'Taklif topilmadi' using errcode = 'P0001'; end if;
end $$;

create or replace function remove_staff(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare s stores%rowtype; p profiles%rowtype;
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user and store_id = s.id and role in ('manager', 'courier') and panel is null for update;
  if not found then raise exception 'Xodim topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where courier_id = p.id and status in ('TAYYOR', 'ON_THE_WAY')) then
    raise exception 'Kuryerda yetkazilmagan buyurtma bor. Avval uni yakunlasin' using errcode = 'P0001';
  end if;
  update profiles set role = 'customer', store_id = null, region_id = null where id = p.id;
  perform log_audit('Sotuvchi', s.name || ': ' || p.full_name || ' jamoadan olindi');
end $$;

create or replace function store_decide_courier(p_id bigint, p_ok boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare a courier_applications%rowtype; s stores%rowtype;
begin
  select * into a from courier_applications where id = p_id for update;
  if found then select * into s from stores where id = a.store_id and id = my_boss_store(); end if;
  if s.id is null then raise exception 'Bu ariza sizning do''koningizga emas' using errcode = 'P0001'; end if;
  if a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  if p_ok is null then raise exception 'Qaror tanlanmagan' using errcode = 'P0001'; end if;
  if p_ok and s.status <> 'APPROVED' then raise exception 'Do''kon hozir faol emas' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Do''kon', s.name || ': ' || a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

create or replace function reset_user_password(p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare p profiles%rowtype; v_code text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.id = auth.uid() or p.role = 'super_admin'
     or not (is_super_admin() or (p.role in ('manager', 'courier') and p.panel is null and p.store_id is not null and coalesce(p.store_id = my_boss_store(), false))) then
    raise exception 'Bu odamning parolini tiklashga ruxsat yo''q' using errcode = 'P0001';
  end if;
  select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '')
    into v_code from generate_series(1, 10);
  v_code := v_code || (floor(random() * 8) + 2)::int; -- kamida bitta raqam
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id;
  delete from auth.sessions where user_id = p.id;
  update profiles set password_set_at = null where id = p.id;
  perform log_audit('Parol', coalesce(nullif(p.full_name, ''), p.phone) || ' uchun vaqtinchalik parol berildi');
  return v_code;
end $$;

create or replace function store_today()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_store uuid;
  v_day date := (now() at time zone 'Asia/Tashkent')::date;
  r json;
begin
  v_store := my_boss_store();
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

-- Davr bo'yicha hisobot endi faqat egasiga (PRO)
create or replace function store_stats(p_from date, p_to date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_store uuid := (select id from stores where owner_id = auth.uid()); r json;
begin
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select json_build_object(
    'revenue', coalesce(sum(o.subtotal - o.discount), 0),
    'cost', coalesce(sum(c.cost_total), 0),
    'orders', count(*)
  ) into r
  from orders o left join order_costs c on c.order_id = o.id
  where o.store_id = v_store and o.status = 'YETKAZILDI'
    and (o.created_at at time zone 'Asia/Tashkent')::date between p_from and p_to;
  return r;
end $$;

create or replace function delete_my_account(p_check boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare me profiles%rowtype; s stores%rowtype; v_had boolean := false;
  live constant order_status[] := array['AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY']::order_status[];
begin
  select * into me from profiles where id = auth.uid() for update;
  if not found then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if me.role in ('super_admin', 'pro_admin') then
    raise exception 'Admin hisobi bu yerdan o''chirilmaydi' using errcode = 'P0001';
  end if;
  if me.panel is not null then raise exception 'Bu do''kon paneli hisobi. Uni do''kon egasi boshqaradi' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where courier_id = me.id and status = any(live)) then
    raise exception 'Yetkazilmagan buyurtmangiz bor. Avval uni yakunlang' using errcode = 'P0001';
  end if;

  select * into s from stores where owner_id = me.id for update;
  if found then
    if exists (select 1 from orders where store_id = s.id and status = any(live)) then
      raise exception 'Kafeda yakunlanmagan buyurtma bor. Avval ularni yakunlang' using errcode = 'P0001';
    end if;
    if p_check then return; end if;
    -- panel hisoblari do'kon bilan birga o'chadi, jamoadagi odamlar oddiy hisobga qaytadi
    update orders set courier_id = null where courier_id in (select id from profiles where store_id = s.id and panel is not null);
    delete from auth.users where id in (select id from profiles where store_id = s.id and panel is not null);
    update profiles set role = 'customer', store_id = null, region_id = null where store_id = s.id and id <> me.id;
    v_had := exists (select 1 from orders where store_id = s.id);
    if v_had then
      delete from store_payout where store_id = s.id;
      delete from store_docs where store_id = s.id;
      delete from store_invites where store_id = s.id;
      delete from favorites where store_id = s.id;
      update products set is_active = false, image_url = null where store_id = s.id;
      update stores set status = 'BLOCKED', is_open = false, phone = '', logo_url = null, banner_url = null, storefront_url = null where id = s.id;
    else
      delete from stores where id = s.id;
    end if;
  end if;

  if p_check then return; end if; -- faqat tekshiruv: o'chirish mumkinmi

  update orders set customer_id = null where customer_id = me.id;
  update orders set courier_id = null, courier_name = null, courier_phone = null where courier_id = me.id;
  delete from courier_applications where user_id = me.id or (me.phone <> '' and phone = me.phone);
  perform log_audit('Hisob', 'Hisob egasi tomonidan o''chirildi (' || me.role || ')');

  if v_had then
    -- kafe tarixi egasi yozuviga bog'langan: yozuv qoladi, lekin ichida shaxsiy ma'lumot yo'q va unga kirib bo'lmaydi
    delete from favorites where user_id = me.id;
    delete from saved_addresses where user_id = me.id;
    update profiles set full_name = 'O‘chirilgan hisob', phone = '', email = null, role = 'customer', store_id = null, region_id = null,
      home_region = null, home_district = null, home_mfy = null, avatar_url = null, telegram_id = null, password_set_at = null where id = me.id;
    delete from auth.sessions where user_id = me.id;
    delete from auth.identities where user_id = me.id;
    update auth.users set email = 'ochirilgan-' || me.id || '@tel.yetkaz.invalid', raw_user_meta_data = '{}'::jsonb, encrypted_password = '' where id = me.id;
  else
    delete from auth.users where id = me.id; -- profil va qolgani o'zi o'chadi
  end if;
end $$;

revoke all on function set_panel_password(text, text), set_panel_passwords(text, text, text), check_panel_passwords(text, text, text), store_pro(int), panel_email(uuid, text), panel_door(text) from public, anon;
grant execute on function set_panel_password(text, text), set_panel_passwords(text, text, text), check_panel_passwords(text, text, text), store_pro(int) to authenticated;
grant execute on function panel_door(text) to anon, authenticated;
