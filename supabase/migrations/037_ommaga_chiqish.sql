-- =====================================================================
-- 037. Ommaga chiqish oldidan tekshiruvda topilgan kamchiliklar
--  1) Kuryer yo'q / javob bermayapti: zakaz osilib qolmaydi (do'kon o'zi yetkazadi, kuryer almashadi)
--  2) Mijoz eshikda olmasa: kuryer ham, do'kon ham "olmadi" deb yopadi
--  3) Panel paroli almashsa: eski telefon darhol yopiladi, zakaz xabari ham bormaydi
--  4) Mobil internet: bitta manzildan chiqadigan ko'p mijoz to'silib qolmaydi
--  5) Telefon soati noto'g'ri bo'lsa ham kafe "yopiq" ko'rinmaydi (server vaqti)
--  6) Saytdagi xatolar jurnali
--  7) Tezlik: indekslar va ruxsat qoidalari
-- Qayta ishga tushirsa ham xavfsiz.
-- =====================================================================

-- ---------- 1–2. Buyurtma holati ----------
create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

create or replace function notify_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed then return new; end if;
  if new.status = 'YANGI' then
    perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status));
  elsif new.status = 'TAYYOR' and new.courier_id is null and not new.pickup then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and (new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR') or (new.pickup and new.status = 'TAYYOR'))
     -- eshikda olmagan mijozga "kafe qabul qila olmadi" degan xabar ketmasin
     and not (new.status = 'RAD_ETILDI' and old.status = 'ON_THE_WAY')
     -- mijozning o'zi bekor qilsa, unga xabar kerak emas
     and not (new.status = 'BEKOR' and (v_uid is null or v_uid = new.customer_id or old.status = 'AWAITING_PAYMENT'))
     and (exists (select 1 from push_orders where order_id = new.id) or exists (select 1 from order_chats where order_id = new.id)
          or exists (select 1 from profiles p where p.id = new.customer_id)) then
    perform notify_call(jsonb_build_object('event', 'customer', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and new.status = 'BEKOR' and old.status <> 'AWAITING_PAYMENT' and not coalesce(is_store_staff(new.store_id), false) then
    perform notify_call(jsonb_build_object('event', 'cancelled', 'order_id', new.id, 'status', new.status));
  end if;
  return new;
end $$;

create or replace function release_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := auth_role() = 'courier' and o.courier_id = auth.uid();
  if not coalesce(v_me, false) and not coalesce(is_store_seller(o.store_id), false) then
    raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001';
  end if;
  if o.pickup or o.status not in ('TAYYOR', 'ON_THE_WAY') or (o.status = 'TAYYOR' and o.courier_id is null) then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set status = 'TAYYOR', courier_id = null, courier_name = null, courier_phone = null, nag = 0 where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', v_note); -- shu vaqtdan boshqa kuryerlarga yana jiringlaydi
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $$;
revoke all on function release_order(bigint) from public, anon;
grant execute on function release_order(bigint) to authenticated;

-- ---------- 3. Parol almashsa eski kirish darhol yopiladi ----------
-- Panel hisobining kirish belgisi parol almashishidan oldin olingan bo'lsa — hech narsa ko'rmaydi (avval 1 soatgacha ishlab turardi)
create or replace function live_uid() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := auth.uid(); v_iat numeric;
begin
  if v is null then return null; end if;
  begin v_iat := (nullif(current_setting('request.jwt.claims', true), '')::json->>'iat')::numeric; exception when others then return v; end;
  if v_iat is not null and exists (select 1 from profiles where id = v and panel is not null and password_set_at is not null and v_iat < floor(extract(epoch from password_set_at)) - 2) then return null; end if;
  return v;
end $$;

create or replace function auth_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = live_uid()
$$;

create or replace function auth_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select p.store_id from profiles p
   where p.id = live_uid()
     and (p.role in ('seller', 'manager')
          or (p.role = 'super_admin' and exists (select 1 from stores s where s.id = p.store_id and s.owner_id = p.id)))
$$;

create or replace function is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin')
$$;

create or replace function is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager')
$$;

create or replace function my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.store_id), '{}') from profiles p where p.id = live_uid() and p.store_id is not null and p.role = 'manager'
$$;

create or replace function my_courier_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id), '{}') from profiles me join stores s
      on s.id = me.store_id or (me.store_id is null and s.region_id = me.region_id and store_needs_platform_courier(s.id))
   where me.id = live_uid() and me.role = 'courier'
$$;

create or replace function my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = live_uid() and role = 'manager' and panel = 'admin'
$$;

create or replace function courier_can_take(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles me where me.id = live_uid() and me.role = 'courier' and (
    me.store_id = p_store
    or (me.store_id is null and me.region_id = store_region(p_store) and store_needs_platform_courier(p_store))))
$$;

create or replace function panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s stores%rowtype; v_owner boolean := p_owner; v_id uuid; v_mail text; r record; v_name text;
begin
  select * into s from stores where id = p_store;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if p_panel is null or p_panel not in ('admin', 'sotuvchi', 'kuryer') then raise exception 'Panel tanlanmagan' using errcode = 'P0001'; end if;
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
    -- eski xodimning telefoniga va Telegramiga endi zakaz (mijoz raqami, manzili) bormaydi
    delete from push_devices where user_id = v_id;
    delete from tg_links where user_id = v_id;
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $function$;

-- ---------- 4. Soxta zakaz to'foni ----------
create or replace function order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    -- bitta do'konda 8 ta, hamma do'konda 25 ta hali qabul qilinmagan zakaz; qabul qilingani haqiqiy hisoblanadi
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI' and o.store_id = new.store_id) >= 8
       or (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status in ('YANGI', 'AWAITING_PAYMENT')) >= 25
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;

-- ---------- 5. Server vaqti ----------
create or replace function app_boot() returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'now',       floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'settings',  (select to_jsonb(s) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;

-- ---------- 6. Saytdagi xatolar ----------
create table if not exists client_errors (
  id bigint generated always as identity primary key,
  day date not null default (now() at time zone 'Asia/Tashkent')::date,
  hash text not null,
  msg text not null,
  stack text not null default '',
  page text not null default '',
  device text not null default '',
  n int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (day, hash)
);
alter table client_errors enable row level security;
revoke all on client_errors from anon, authenticated;
grant select, delete on client_errors to authenticated;
drop policy if exists client_errors_admin on client_errors;
create policy client_errors_admin on client_errors for all to authenticated using ((select is_super_admin())) with check ((select is_super_admin()));

-- Mehmon ham yubora oladi, lekin: qisqa matn, raqamlar yashiriladi, kuniga ko'pi bilan 200 xil xato
create or replace function log_client_error(p_msg text, p_stack text default '', p_page text default '', p_device text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_msg text := regexp_replace(left(coalesce(p_msg, ''), 300), '[0-9]{7,}', '#', 'g'); v_page text := left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 60);
        v_day date := (now() at time zone 'Asia/Tashkent')::date; v_hash text;
begin
  if char_length(trim(v_msg)) < 3 then return; end if;
  v_hash := md5(v_msg || '|' || v_page);
  update client_errors set n = least(n + 1, 1000000), last_at = now() where day = v_day and hash = v_hash;
  if found then return; end if;
  if (select count(*) from client_errors where day = v_day) >= 200 then return; end if;
  insert into client_errors(day, hash, msg, stack, page, device)
  values (v_day, v_hash, v_msg, regexp_replace(left(coalesce(p_stack, ''), 1200), '[0-9]{7,}', '#', 'g'), v_page, left(coalesce(p_device, ''), 160))
  on conflict (day, hash) do update set n = client_errors.n + 1, last_at = now();
end $$;
revoke all on function log_client_error(text, text, text, text) from public;
grant execute on function log_client_error(text, text, text, text) to anon, authenticated;

create or replace function clean_old_logs() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from client_errors where last_at < now() - interval '30 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $$;

-- ---------- 7. Tezlik ----------
drop index if exists orders_phone_idx; -- orders_phone_time_idx bilan bir xil
create index if not exists courier_applications_user_idx on courier_applications(user_id);
create index if not exists courier_applications_region_idx on courier_applications(region_id);
create index if not exists favorites_store_idx on favorites(store_id);
create index if not exists orders_region_idx on orders(region_id);
create index if not exists orders_call_by_idx on orders(call_checked_by) where call_checked_by is not null;
create index if not exists phone_flags_by_idx on phone_flags(flagged_by);
create index if not exists profiles_region_idx on profiles(region_id) where region_id is not null;
create index if not exists profiles_home_region_idx on profiles(home_region) where home_region is not null;
create index if not exists saved_addresses_region_idx on saved_addresses(region_id);
create index if not exists store_invites_used_idx on store_invites(used_by) where used_by is not null;
create index if not exists stores_plan_idx on stores(plan_id);

-- Qoidada "kim kirgan" har qatorda emas, so'rovda bir marta hisoblanadi
do $$
declare r record; q text; c text; f constant text := '(select auth.uid())';
begin
  for r in select * from pg_policies where schemaname = 'public' and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'auth\.uid\(\)' loop
    -- eskisi o'ralgan bo'lsa tegilmaydi
    q := case when r.qual ~* 'select auth\.uid\(\)' then r.qual else replace(r.qual, 'auth.uid()', f) end;
    c := case when r.with_check ~* 'select auth\.uid\(\)' then r.with_check else replace(r.with_check, 'auth.uid()', f) end;
    if q is distinct from r.qual or c is distinct from r.with_check then
      execute format('alter policy %I on public.%I', r.policyname, r.tablename) || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || c || ')', '');
    end if;
  end loop;
end $$;

-- Xodim funksiyalari tashqariga (hisobsiz odamga) yopiq
do $$ begin
  revoke all on function live_uid() from public;
  grant execute on function live_uid() to anon, authenticated, service_role;
end $$;
notify pgrst, 'reload schema';
