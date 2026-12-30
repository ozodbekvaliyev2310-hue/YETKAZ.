-- 062: 3 ta panel — Egasi, Sotuvchi, Kuryer. PRO va Admin birlashdi:
--   do'kon egasi (raqami va paroli bilan) hammasini bitta panelda qiladi: buyurtma, menyu, pul, sozlama.
--   Eski Admin paroli ham ishlayveradi: u egasidan faqat tushum va karta raqamini ko'rmasligi bilan farq qiladi.
--   Sotuvchi va kuryer huquqi o'zgarmadi: pul, sozlama, jamoa va parollar ularga yopiq.

-- Egasi va do'koni: tasdiqlangan, muzlamagan. live_uid — paroli almashgan eski kirish hisobga olinmaydi
create or replace function public.my_own_store() returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from stores s join profiles p on p.id = s.owner_id
   where s.owner_id = live_uid() and p.store_id = s.id and p.role in ('seller', 'super_admin') and not store_frozen(s.id) limit 1
$$;
revoke all on function public.my_own_store() from public, anon;
grant execute on function public.my_own_store() to authenticated;

create or replace function public.my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select store_id from profiles where id = live_uid() and role = 'manager' and panel = 'admin' and not store_frozen(store_id)), my_own_store())
$$;

create or replace function public.my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.id), '{}') from (
    select p.store_id as id from profiles p where p.id = live_uid() and p.store_id is not null and p.role = 'manager' and not store_frozen(p.store_id)
    union select my_own_store()) x where x.id is not null
$$;

create or replace function public.is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager') and not store_frozen(p_store))
      or coalesce(p_store = my_own_store(), false)
$$;

create or replace function public.is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_store_seller(p_store)
$$;

-- Do'konda zakazni eshitadigan sotuvchi telefoni bormi? Bo'lmasa hamma xabar egasiga boradi (egasi o'zi ishlaydigan do'kon)
create or replace function public.store_seller_reached(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin'
                    and (exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id)))
$$;
revoke all on function public.store_seller_reached(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event = 'soon' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order where not o.pickup and p.role = 'courier' and p.store_id = o.store_id)
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

CREATE OR REPLACE FUNCTION public.order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier'
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'soon' then
           -- sotuvchi yoki egasi bilan bitta Telegram bo'lsa ikki marta bormaydi
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier' and p.store_id = o.store_id
                    and not exists (select 1 from tg_links x join profiles y on y.id = x.user_id join stores s on s.id = o.store_id
                                     where x.chat_id = l.chat_id and (y.id = s.owner_id or (y.store_id = s.id and y.role = 'manager'))))
         when p_event = 'customer' then
           array(select l.chat_id from tg_links l where l.user_id = o.customer_id
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select l.chat_id from tg_links l where l.user_id = o.courier_id)
         when p_event = 'late' then
           admin_telegram_chats()
         else
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where (p.store_id = o.store_id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
                     or p.id = (select s.owner_id from stores s where s.id = o.store_id and (p_event = 'new' or not store_seller_reached(s.id)))
                     or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;

CREATE OR REPLACE FUNCTION public.store_alerts()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with p as (select id, role from profiles where store_id = coalesce(my_boss_store(), (select s.id from stores s join profiles me on me.id = s.owner_id and me.role = 'seller' where s.owner_id = auth.uid()))
                and (role = 'courier' or (role = 'manager' and panel is distinct from 'admin'))
             union select s.id, 'manager'::user_role from stores s where s.owner_id = auth.uid()), -- egasining o'z telefoni ham zakazni eshitadi
       ok as (select p.role from p where exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id))
  select json_build_object('seller', (select count(*) from ok where role = 'manager'), 'courier', (select count(*) from ok where role = 'courier'))
$function$;

-- Parollar: egasi sotuvchi va kuryernikini (eski Admin bo'lsa, uni ham) o'zi qo'yadi
create or replace function public.set_panel_password(p_panel text, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare v_own uuid; v_boss uuid;
begin
  select id into v_own from stores where owner_id = live_uid();
  if v_own is not null then perform panel_password_core(v_own, p_panel, p_password, true); return; end if;
  v_boss := my_boss_store();
  if v_boss is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  perform panel_password_core(v_boss, p_panel, p_password, false);
end $$;

CREATE OR REPLACE FUNCTION public.set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  select id into v from stores where owner_id = auth.uid();
  if v is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if exists (select 1 from profiles where store_id = v and panel is not null) then
    raise exception 'Parollar qo''yilgan. Ularni Egasi panelida o''zgartirasiz' using errcode = 'P0001';
  end if;
  if p_admin is not null then perform panel_password_core(v, 'admin', p_admin, true); end if; -- 062: yangi do'konda Admin paroli yo'q
  perform panel_password_core(v, 'sotuvchi', p_sotuvchi, true);
  perform panel_password_core(v, 'kuryer', p_kuryer, true);
end $function$;

CREATE OR REPLACE FUNCTION public.check_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v text[] := array[p_admin, p_sotuvchi, p_kuryer]; n text[] := array['Admin', 'Sotuvchi', 'Kuryer']; i int; h text;
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select u.encrypted_password into h from auth.users u where u.id = auth.uid();
  for i in 1..3 loop
    continue when i = 1 and v[1] is null; -- 062: Admin paroli endi shart emas
    if char_length(coalesce(v[i], '')) < 8 or octet_length(v[i]) > 72 or v[i] !~ '[0-9]' or v[i] !~ '[^0-9[:space:][:punct:]]' then
      raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', n[i] using errcode = 'P0001';
    end if;
    if coalesce(h, '') <> '' and extensions.crypt(v[i], h) = h then
      raise exception '% paroli o''zingizning parolingiz bilan bir xil bo''lmasin', n[i] using errcode = 'P0001';
    end if;
  end loop;
  if v[1] = v[2] or v[1] = v[3] or v[2] = v[3] then raise exception 'Har panelning paroli boshqacha bo''lsin' using errcode = 'P0001'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean)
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
      raise exception '% paroli % paroli bilan bir xil bo''lmasin', v_name, case r.panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' when 'kuryer' then 'Kuryer' else 'Egasi' end using errcode = 'P0001';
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

CREATE OR REPLACE FUNCTION public.seller_set_open(p_open boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s stores%rowtype;
begin
  select st.* into s from stores st join profiles p on p.store_id = st.id where p.id = auth.uid() for update of st;
  if not found or p_open is null or not coalesce(is_store_seller(s.id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if s.is_open = p_open then return; end if;
  if p_open and s.paused_at is null then raise exception 'Do''konni egasi yopgan. Uni egasi ochadi' using errcode = 'P0001'; end if;
  perform set_config('yetkaz.sotuvchi', '1', true);
  update stores set is_open = p_open where id = s.id;
  perform set_config('yetkaz.sotuvchi', '0', true);
  perform log_audit('Do''kon', s.name || ': sotuvchi buyurtma qabulini ' || case when p_open then 'yoqdi' else 'to''xtatdi' end);
end $function$;

CREATE OR REPLACE FUNCTION public.tg_account(p_user uuid)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'kind', case when p.role = 'super_admin' then 'super' when p.role = 'courier' then 'kuryer' when p.panel = 'admin' then 'admin'
                 when p.role = 'manager' then 'sotuvchi' when p.role = 'seller' then 'pro' when s.id is not null then 'ariza' else 'mijoz' end,
    'store', s.name)
    from profiles p
    left join lateral (select st.id, st.name from stores st where st.id = p.store_id or st.owner_id = p.id order by (st.id = p.store_id) desc nulls last, st.created_at desc limit 1) s on true
   where p.id = p_user
$function$;

-- Kuryer arizasi xabari egasining Telegramiga ham boradi
create or replace function public.store_chats(p_store uuid, p_who text) returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct l.chat_id), '{}')
    from tg_links l join profiles p on p.id = l.user_id join stores s on s.id = p_store
   where case p_who when 'egasi' then p.id = s.owner_id when 'admin' then p.id = s.owner_id or (p.store_id = s.id and p.panel = 'admin') else false end
$$;
