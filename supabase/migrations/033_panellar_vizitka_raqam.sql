-- =====================================================================
-- 033: Panellar ajratildi, QR vizitka sharti, do'kon telefoni. 032 dan keyin ishga tushiring
--   PRO (egasi)  — faqat tushum (oxirgi 7 kun) va o'z kartasi
--   Admin        — sozlamalar, jamoa, parollar (o'ziniki ham), promokod, mijozlar; buyurtmani faqat ko'radi
--   Sotuvchi     — buyurtma va taomlar; yangi buyurtma xabari faqat unga. Kod bilan qo'shilgan menejer ham shu
--   Kuryer       — o'zgarmadi
-- Cheklovlar shu yerda (RLS va funksiyalar), ekranning o'zi yetarli emas. Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- ---------- 1. Kim kim ----------
-- Do'kon xodimi: Admin yoki Sotuvchi (egasi bunga kirmaydi)
create or replace function is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = auth.uid() and p.store_id = p_store and p.role = 'manager')
$$;
-- Sotuvchi: "sotuvchi" paneli yoki taklif kodi bilan qo'shilgan menejer (panel bo'sh)
create or replace function is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = auth.uid() and p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin')
$$;
revoke all on function is_store_seller(uuid) from public;
grant execute on function is_store_seller(uuid) to anon, authenticated;
-- Buyurtma va ombor jurnalini o'qiydigan do'konlar: xodimlar. Egasi tushumni store_pro orqali ko'radi
create or replace function my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.store_id), '{}') from profiles p where p.id = auth.uid() and p.store_id is not null and p.role = 'manager'
$$;
-- Admin paneli boshqaradigan do'kon
create or replace function my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = auth.uid() and role = 'manager' and panel = 'admin'
$$;

-- ---------- 2. Jadval ruxsatlari ----------
drop policy if exists products_staff_insert on products;
create policy products_staff_insert on products for insert with check (is_store_seller(store_id));
drop policy if exists products_staff_update on products;
create policy products_staff_update on products for update using (is_store_seller(store_id)) with check (is_store_seller(store_id));
drop policy if exists products_staff_delete on products;
create policy products_staff_delete on products for delete using (is_store_seller(store_id));

drop policy if exists product_costs_staff on product_costs;
create policy product_costs_staff on product_costs for all
  using (is_admin() or exists (select 1 from products p where p.id = product_costs.product_id and is_store_seller(p.store_id)))
  with check (exists (select 1 from products p where p.id = product_costs.product_id and is_store_seller(p.store_id)));

-- Tannarx va foyda do'kon panellarida ko'rsatilmaydi
drop policy if exists order_costs_read on order_costs;
create policy order_costs_read on order_costs for select using ((select is_admin()));

drop policy if exists promos_owner on promos;
create policy promos_owner on promos for all
  using (is_admin() or store_id = (select my_boss_store())) with check (store_id = (select my_boss_store()));

-- Karta: o'qish — egasi va sayt admini, yozish — faqat egasi
drop policy if exists store_payout_rw on store_payout;
drop policy if exists store_payout_read on store_payout;
create policy store_payout_read on store_payout for select using (is_admin() or exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));
drop policy if exists store_payout_add on store_payout;
create policy store_payout_add on store_payout for insert with check (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));
drop policy if exists store_payout_edit on store_payout;
create policy store_payout_edit on store_payout for update using (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));
drop policy if exists store_payout_off on store_payout;
create policy store_payout_off on store_payout for delete using (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));

do $$ begin
  if to_regclass('storage.objects') is null then return; end if;
  drop policy if exists images_staff_update on storage.objects;
  create policy images_staff_update on storage.objects for update to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = public.auth_store_id()::text and public.is_store_staff(public.auth_store_id()));
  drop policy if exists images_staff_delete on storage.objects;
  create policy images_staff_delete on storage.objects for delete to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = public.auth_store_id()::text and public.is_store_staff(public.auth_store_id()));
end $$;

-- ---------- 3. Buyurtma: faqat sotuvchi ----------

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
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status = 'YETKAZILDI');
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
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

create or replace function confirm_call(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status <> 'YANGI' then raise exception 'Buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update orders set call_checked_at = now(), call_checked_by = auth.uid(), call_checked_name = v_name where id = p_order_id;
  perform log_audit('Do''kon', '#' || p_order_id || ': mijoz bilan gaplashdi — ' || coalesce(v_name, ''));
  perform set_order_status(p_order_id, 'TASDIQLANDI');
end $function$;

create or replace function flag_fake_order(p_order_id bigint)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_reason text := 'Buyurtma telefon orqali tasdiqlanmadi';
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from phone_flags where order_id = p_order_id) then
    return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', true);
  end if;
  if o.payment_status <> 'PENDING' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;

  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by) values (o.customer_phone, o.customer_name, o.store_id, o.id, auth.uid());
  update orders set status = 'RAD_ETILDI', reject_reason = v_reason where id = p_order_id;
  -- taom hali tayyor bo'lmagan: zaxira qaytadi. Tayyor yoki yo'lda — taom pishgan, qaytmaydi
  if o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') then perform restock_order(p_order_id); end if;
  insert into order_events(order_id, status, note) values (p_order_id, 'RAD_ETILDI', v_reason);
  perform log_audit('Do''kon', '#' || p_order_id || ': ' || o.status || ' → soxta buyurtma deb belgilandi');
  if o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI'));
  end if;
  return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', false);
end $function$;

create or replace function store_need_calls(p_store uuid)
 RETURNS bigint[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when is_store_seller(p_store)
    then array(select o.id from orders o where o.store_id = p_store and o.status = 'YANGI' and order_needs_call(o)) else '{}'::bigint[] end
$function$;


-- Yangi buyurtma xabari — faqat sotuvchiga; kuryer arizasi — Adminga; tarif va ariza javobi — egasiga

create or replace function push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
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
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin')
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin')
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

create or replace function order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where not o.pickup and p.role = 'courier' and p.telegram_id is not null
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'customer' then
           array(select p.telegram_id from profiles p where p.id = o.customer_id and p.telegram_id is not null
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select p.telegram_id from profiles p where p.id = o.courier_id and p.telegram_id is not null)
         when p_event = 'late' then
           array(select p.telegram_id from profiles p where p.role = 'super_admin' and p.telegram_id is not null)
         else
           array(select distinct p.telegram_id from profiles p join stores s on s.id = o.store_id
                  where p.telegram_id is not null
                    and ((p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin') or (p_event = 'cancelled' and p.id = o.courier_id)))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;


-- ---------- 4. PRO: faqat oxirgi 7 kun tushumi ----------
drop function if exists store_stats(date, date);
drop function if exists store_today();

create or replace function store_pro(p_days int default 7) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select (o.created_at at time zone 'Asia/Tashkent')::date as day, sum(o.subtotal - o.discount)::bigint as s, count(*)::int as n from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent') group by 1)
  select json_build_object(
    'days', json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(d.s, 0), 'orders', coalesce(d.n, 0)) order by g.x),
    'total', coalesce(sum(d.s), 0), 'orders', coalesce(sum(d.n), 0)) into r
    from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x) left join d on d.day = g.x::date;
  return r;
end $$;

-- ---------- 5. Admin: mijozlar, izohlar, qora ro'yxat ----------

create or replace function store_customers()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; r json;
begin
  v_store := my_boss_store(); -- faqat Admin paneli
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
end $function$;

create or replace function store_reviews() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid := my_boss_store();
begin
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select coalesce(json_agg(w), '[]'::json) from (
    select o.id, o.rating, o.rating_comment as comment, o.customer_name as name, o.created_at as at from orders o
     where o.store_id = v_store and o.rating is not null order by o.created_at desc limit 30) w);
end $$;
revoke all on function store_reviews() from public, anon;
grant execute on function store_reviews() to authenticated;

create or replace function blacklist(p_all boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; r json;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    v_store := my_boss_store(); -- faqat Admin paneli
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  select coalesce(json_agg(x order by x.last_at desc), '[]'::json) into r from (
    select f.phone, (array_agg(f.customer_name order by f.created_at desc))[1] as name,
           count(*)::int as marks, max(f.created_at) as last_at,
           case when (select count(distinct a.store_id) from phone_flags a where a.phone = f.phone) >= 2 then 'all'
                when exists (select 1 from phone_flags b where b.phone = f.phone and (p_all or b.store_id = v_store) group by b.store_id having count(*) >= 2) then 'store' end as blocked,
           case when p_all then (select string_agg(t.n, ', ' order by t.n) from (select s.name || ' × ' || count(*) as n from phone_flags c join stores s on s.id = c.store_id where c.phone = f.phone group by s.id, s.name) t) end as stores
      from phone_flags f where p_all or f.store_id = v_store
     group by f.phone order by max(f.created_at) desc limit 500) x;
  return r;
end $function$;

create or replace function unflag_phone(p_phone text, p_all boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; n int;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    v_store := my_boss_store(); -- faqat Admin paneli
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  delete from phone_flags where phone = p_phone and (p_all or store_id = v_store);
  get diagnostics n = row_count;
  if n > 0 then perform log_audit(case when p_all then 'Super Admin' else 'Do''kon' end, 'Qora ro''yxatdan chiqarildi: •••' || right(p_phone, 4) || ' (' || n || ' ta belgi)'); end if;
  return n;
end $function$;


-- ---------- 6. Parollar ----------
-- Ichki funksiya: kim chaqirishi pastdagi ikkitasida tekshiriladi, tashqaridan chaqirib bo'lmaydi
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
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $function$;

revoke all on function panel_password_core(uuid, text, text, boolean) from public, anon, authenticated;

-- Admin — uchala panel (o'ziniki ham). Egasi — faqat Admin parolini tiklaydi (admin unutsa do'kon qulflanib qolmasin)
create or replace function set_panel_password(p_panel text, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare v_store uuid := my_boss_store(); v_own uuid;
begin
  if v_store is not null then perform panel_password_core(v_store, p_panel, p_password, false); return; end if;
  select id into v_own from stores where owner_id = auth.uid();
  if v_own is null then raise exception 'Faqat Admin paneli uchun' using errcode = 'P0001'; end if;
  if p_panel is distinct from 'admin' then raise exception 'Bu parolni Admin paneli o''zgartiradi' using errcode = 'P0001'; end if;
  perform panel_password_core(v_own, 'admin', p_password, true);
end $$;

-- Ariza bilan birga: egasi uchala parolni bir marta, panel hisoblari hali yo'q paytda qo'yadi
create or replace function set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from stores where owner_id = auth.uid();
  if v is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if exists (select 1 from profiles where store_id = v and panel is not null) then
    raise exception 'Parollar qo''yilgan. Ularni Admin paneli o''zgartiradi' using errcode = 'P0001';
  end if;
  perform panel_password_core(v, 'admin', p_admin, true);
  perform panel_password_core(v, 'sotuvchi', p_sotuvchi, true);
  perform panel_password_core(v, 'kuryer', p_kuryer, true);
end $$;

-- ---------- 7. Ariza: QR vizitka sharti (faqat bepul sinovda) ----------
alter table stores add column if not exists card_agreed_at timestamptz; -- "har zakazga vizitka qo'shaman" roziligi vaqti
drop function if exists register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text);

create or replace function register_store(p_name text, p_category text, p_description text, p_plan text, p_region text, p_district text, p_address text, p_landmark text, p_phone text, p_lat double precision, p_lng double precision, p_schedule jsonb, p_delivery_fee integer, p_free_from integer, p_areas jsonb, p_min_order integer, p_prep integer, p_logo text, p_banner text, p_storefront text, p_license text, p_mfy text default '', p_card_agreed boolean default false, p_need_courier boolean default false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_trial boolean; v_id uuid; v_slug text; v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from stores where owner_id = auth.uid()) then
    raise exception 'Sizda allaqachon kafe arizasi bor' using errcode = 'P0001';
  end if;
  -- panel yoki xodim hisobidan ochilsa, u bir vaqtda ham xodim, ham ega bo'lib qolardi
  if exists (select 1 from profiles where id = auth.uid() and role in ('manager', 'courier')) then
    raise exception 'Siz do''kon xodimi hisobidasiz. Do''kon ochish uchun chiqib, o''z raqamingiz bilan kiring' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Kafe nomini kiriting (2–80 belgi)' using errcode = 'P0001'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from plans where id = p_plan and is_custom) then
    raise exception 'Individual tarif uchun Telegramda @ozodbekvaliyevv ga yozing' using errcode = 'P0001';
  end if;
  select is_trial into v_trial from plans where id = p_plan;
  if v_trial and not coalesce(p_card_agreed, false) then
    raise exception 'Bepul sinov uchun QR vizitka shartini belgilang' using errcode = 'P0001';
  end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman yoki shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = trim(p_district)) then
    raise exception 'Tuman yoki shaharni ro''yxatdan tanlang' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_mfy, ''))) not between 2 and 120 then raise exception 'Mahallani (MFY) tanlang' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 5 then raise exception 'Ko''cha va uy raqamini aniq yozing' using errcode = 'P0001'; end if;
  -- O'zbekiston chegarasi (taxminiy to'rtburchak) — noto'g'ri nuqtani to'xtatadi
  if p_lat is null or p_lng is null or p_lat not between 37.1 and 45.6 or p_lng not between 55.9 and 73.2 then
    raise exception 'Kafe joyini xaritada belgilang (O''zbekiston hududida)' using errcode = 'P0001';
  end if;
  if p_min_order is null or p_min_order not between 0 and 1000000 then raise exception 'Eng kam buyurtma 0–1 000 000 so''m' using errcode = 'P0001'; end if;
  if p_prep is not null and p_prep not between 5 and 180 then raise exception 'Tayyorlash vaqti 5–180 daqiqa' using errcode = 'P0001'; end if;
  if p_delivery_fee is not null and p_delivery_fee not between 0 and 200000 then raise exception 'Yetkazish narxi 0–200 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_free_from, 0) <> 0 and p_free_from not between 1000 and 10000000 then raise exception 'Bepul yetkazish summasi kamida 1 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_banner, '') = '' then raise exception 'Muqova suratini yuklang' using errcode = 'P0001'; end if;
  if coalesce(p_storefront, '') = '' then raise exception 'Kafe kirish suratini yuklang — mijozlar va kuryer shu bilan topadi' using errcode = 'P0001'; end if;
  -- Guvohnoma endi talab qilinmaydi; eski ilova yuborsa — faqat o'z papkasidagi fayl qabul qilinadi
  if coalesce(p_license, '') <> '' and p_license not like auth.uid()::text || '/%' then
    raise exception 'Hujjat fayli noto''g''ri' using errcode = 'P0001';
  end if;

  v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe');
  while exists (select 1 from stores where slug = v_slug) loop
    v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe') || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into stores(owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone,
                     lat, lng, schedule, delivery_fee, free_from, delivery_areas, min_order, prep_minutes,
                     logo_url, banner_url, storefront_url, plan_id, status, card_agreed_at, needs_courier)
  values (auth.uid(), v_slug, trim(p_name), p_category, left(trim(coalesce(p_description, '')), 300), p_region, trim(p_district), trim(p_mfy),
          trim(p_address), coalesce(trim(p_landmark), ''), v_phone, p_lat, p_lng, p_schedule, p_delivery_fee, nullif(p_free_from, 0), coalesce(p_areas, '[]'::jsonb), p_min_order, p_prep,
          nullif(p_logo, ''), p_banner, p_storefront, p_plan, 'PENDING', case when v_trial then now() end, coalesce(p_need_courier, false))
  returning id into v_id;
  if coalesce(p_license, '') <> '' then
    insert into store_docs(store_id, license_path) values (v_id, p_license);
  end if;

  perform log_audit('Ariza', 'Yangi kafe arizasi: ' || trim(p_name));
  return v_id;
end $function$;

revoke all on function register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text, boolean, boolean) to authenticated;

-- ---------- 8. Do'kon telefoni bo'sh yoki chala qolmasin (mijoz shunga qo'ng'iroq qiladi) ----------
create or replace function store_phone_check() returns trigger
language plpgsql set search_path = public as $$
begin
  -- hisob o'chirilganda do'kon yopiladi va raqami tozalanadi (016)
  if new.phone is distinct from old.phone and new.phone !~ '^\+998[0-9]{9}$' and not (new.phone = '' and new.status = 'BLOCKED') then
    raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists stores_phone_trg on stores;
create trigger stores_phone_trg before update of phone on stores for each row execute function store_phone_check();
