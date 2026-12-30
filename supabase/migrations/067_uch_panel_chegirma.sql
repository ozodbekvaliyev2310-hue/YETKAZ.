-- =====================================================================
-- 067 (30-dekabr, egasi so'radi va tanladi)
-- 1) Zakazni KURYER qabul qiladi va yetkazadi; sotuvchi faqat ko'radi va mahsulot joylaydi. Olib ketish zakazini do'kon o'zi beradi
-- 2) Chegirma: bitta tugma, hamma mahsulot narxi tushadi (20% yoki o'zi yozgan foiz), o'chirilsa asl narx qaytadi
-- 3) Vaqt haqiqiy: yetkazilgan zakazlardan hisoblanadi, taxminiy 25 daqiqa olib tashlandi
-- 4) Yetkazish faqat do'konning o'z viloyati ichida
-- =====================================================================

-- ---------- 1. Kuryer ----------
alter policy orders_read on public.orders using (
  customer_id = (select auth.uid()) or courier_id = (select auth.uid()) or (select is_admin())
  or (status <> 'AWAITING_PAYMENT'::order_status and store_id = any ((select my_store_ids())::uuid[]))
  or (status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') and not pickup and courier_id is null and store_id = any ((select my_courier_store_ids())::uuid[])));

CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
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
  v_mine boolean;
  v_own boolean := false;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  -- 045: ikkinchi telefon yoki ikki marta bosish: holat allaqachon shu — xato emas
  v_mine := coalesce(is_store_seller(o.store_id), false) or (v_role = 'courier' and o.courier_id is not null and o.courier_id = auth.uid());
  if v_mine and o.status = p_status then return; end if;
  -- 067: do'konning o'z kuryeri hali olinmagan yangi zakazni ham rad eta oladi (mahsulot tugagan, soxta)
  v_own := v_role = 'courier' and o.courier_id is null and exists (select 1 from profiles p where p.id = live_uid() and p.store_id = o.store_id and p.role = 'courier');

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
    v_ok := (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') and p_status = 'ON_THE_WAY')
         or (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  if not v_ok and coalesce(v_own, false) and not o.pickup then
    v_ok := o.status = 'YANGI' and p_status = 'RAD_ETILDI';
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok and v_mine then
    raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001';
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

CREATE OR REPLACE FUNCTION public.claim_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if found and o.courier_id = me.id and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then return; end if; -- ikki marta bosildi: allaqachon sizniki
  if not found or o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if not courier_can_take(o.store_id) then
    raise exception 'Bu buyurtma sizga tegishli emas (boshqa do''kon yoki hudud)' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, o.status, 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $function$;

CREATE OR REPLACE FUNCTION public.release_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := auth_role() = 'courier' and o.courier_id = auth.uid();
  if not coalesce(v_me, false) and not coalesce(is_store_seller(o.store_id), false) then
    raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001';
  end if;
  if o.pickup or o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') or (o.status <> 'ON_THE_WAY' and o.courier_id is null) then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set status = 'TAYYOR', courier_id = null, courier_name = null, courier_phone = null, nag = 0 where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', v_note); -- shu vaqtdan boshqa kuryerlarga yana jiringlaydi
  -- 050: do'kon almashtirdi — eski kuryer bilib qolsin, bitta zakazga ikki kuryer bormasin
  if not coalesce(v_me, false) and o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'released', 'order_id', p_order_id, 'user_id', o.courier_id));
  end if;
  -- holat o'zgarmadi (TAYYOR edi): boshqa kuryerlarga darhol xabar (aks holda trigger yuboradi)
  if o.status = 'TAYYOR' then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', 'TAYYOR'));
  end if;
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $function$;

CREATE OR REPLACE FUNCTION public.flag_fake_order(p_order_id bigint)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_reason text := 'Buyurtma telefon orqali tasdiqlanmadi';
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or exists (select 1 from profiles p where p.id = live_uid() and p.role = 'courier' and p.store_id = o.store_id and (o.courier_id is null or o.courier_id = p.id))) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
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
                  where (p_event in ('new', 'waiting', 'nocourier') and not o.pickup and p.role = 'courier'
                         and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
                     or (p_event = 'stuck' and p.id = o.courier_id)
                     or (p_event in ('paid', 'refund', 'nocourier') and p.id = (select s.owner_id from stores s where s.id = o.store_id))
                     or (p.store_id = o.store_id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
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
       (p_event in ('new', 'waiting', 'nocourier') and d.user_id in (select p.id from profiles p join orders o on o.id = p_order
          where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id)))))
       or (p_event = 'stuck' and d.user_id = (select courier_id from orders where id = p_order))
       or (p_event in ('paid', 'refund', 'nocourier') and d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order))
       or d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

-- Kuryer yangi zakazni qabul qiladi: bir bosishda qabul + tayyorlanmoqda. p_called — mijoz bilan gaplashdi (yangi raqam)
create or replace function public.courier_accept(p_order_id bigint, p_called boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = live_uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.courier_id = me.id and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then return; end if;
  if not courier_can_take(o.store_id) then raise exception 'Bu buyurtma sizga tegishli emas (boshqa do''kon yoki hudud)' using errcode = 'P0001'; end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if o.courier_id is not null or o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki u yopilgan' using errcode = 'P0001';
  end if;
  if o.status <> 'YANGI' then perform claim_order(p_order_id); return; end if;
  if order_needs_call(o) and not coalesce(p_called, false) then
    raise exception 'Yangi raqam: avval mijoz bilan gaplashing' using errcode = 'P0001';
  end if;
  update orders set status = 'TASDIQLANDI', courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone,
         call_checked_at = case when p_called then now() else call_checked_at end,
         call_checked_by = case when p_called then me.id else call_checked_by end,
         call_checked_name = case when p_called then coalesce(nullif(me.full_name, ''), me.phone) else call_checked_name end
   where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TASDIQLANDI', 'Kuryer qabul qildi: ' || coalesce(me.full_name, ''));
  update orders set status = 'TAYYORLANMOQDA' where id = p_order_id;
  insert into order_events(order_id, status) values (p_order_id, 'TAYYORLANMOQDA');
  perform log_audit('Kuryer', coalesce(me.full_name, '') || ' #' || p_order_id || ' ni qabul qildi');
end $$;
revoke all on function public.courier_accept(bigint, boolean) from public, anon;
grant execute on function public.courier_accept(bigint, boolean) to authenticated;

-- Kuryer avval qo'ng'iroq qilishi kerak bo'lgan yangi zakazlar
create or replace function public.courier_need_calls() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(o.id), '{}') from orders o
   where o.status = 'YANGI' and not o.pickup and o.courier_id is null and o.store_id = any (my_courier_store_ids()) and order_needs_call(o)
$$;
revoke all on function public.courier_need_calls() from public, anon;
grant execute on function public.courier_need_calls() to authenticated;

-- ---------- 2. Chegirma ----------
alter table public.stores add column if not exists sale_pct int;
alter table public.stores add column if not exists real_minutes int;
alter table public.products add column if not exists full_price int;
alter table public.products add column if not exists full_old int;
alter table public.products add column if not exists full_variants jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stores_sale_chk') then
    alter table public.stores add constraint stores_sale_chk check (sale_pct is null or sale_pct between 1 and 90);
  end if;
end $$;

-- Chegirmali narx: pastga, 100 so'mga yaxlitlanadi (arzon narsada 1 so'mgacha). Mijoz va'da qilingan foizdan kam olmaydi
create or replace function public.sale_price(p int, pct int) returns int language sql immutable set search_path = public as $$
  select case when p >= 1000 then greatest(100, (p::bigint * (100 - pct) / 100 / 100)::int * 100) else greatest(1, (p::bigint * (100 - pct) / 100)::int) end
$$;

-- full_* — asl narx (faqat chegirma yoniq paytda). Narxni sotuvchi o'zgartirsa, yozgani asl narx deb olinadi
create or replace function public.product_sale() returns trigger language plpgsql set search_path = public as $$
declare v_pct int; v_var boolean := jsonb_array_length(coalesce(new.variants, '[]'::jsonb)) > 0; v_new boolean;
begin
  select sale_pct into v_pct from stores where id = new.store_id;
  if v_pct is null then
    if new.full_price is not null then
      new.price := new.full_price; new.old_price := new.full_old; new.variants := coalesce(new.full_variants, new.variants);
    end if;
    new.full_price := null; new.full_old := null; new.full_variants := null;
    return new;
  end if;
  if tg_op = 'INSERT' then v_new := true;
  elsif new.full_price is null then v_new := true;
  elsif new.full_price is distinct from old.full_price or new.full_old is distinct from old.full_old or new.full_variants is distinct from old.full_variants then
    v_new := false; -- yangi asl narx to'g'ridan yozildi
    if v_var and new.variants is distinct from old.variants then new.full_variants := new.variants; end if;
    if not v_var then new.full_variants := '[]'::jsonb; end if;
  elsif v_var then v_new := new.variants is distinct from old.variants;
  else v_new := new.price is distinct from old.price or new.old_price is distinct from old.old_price or new.variants is distinct from old.variants; end if;
  if v_new then
    -- faqat narx yozilgan bo'lsa, eski narx katagidagi chegirma soni asl eski narx deb olinmaydi
    if tg_op = 'UPDATE' and old.full_price is not null and new.old_price is not distinct from old.old_price then new.full_old := old.full_old; else new.full_old := new.old_price; end if;
    new.full_price := new.price; new.full_variants := coalesce(new.variants, '[]'::jsonb);
  end if;
  if new.full_old <= new.full_price then new.full_old := null; end if;
  if v_var then
    select jsonb_agg(jsonb_set(e, '{price}', to_jsonb(sale_price((e->>'price')::int, v_pct))) order by n) into new.variants
      from jsonb_array_elements(new.full_variants) with ordinality x(e, n);
    select min((e->>'price')::int) into new.price from jsonb_array_elements(new.variants) e;
    select min((e->>'price')::int) into new.old_price from jsonb_array_elements(new.full_variants) e;
  else
    new.price := sale_price(new.full_price, v_pct);
    new.old_price := case when new.full_price > new.price then new.full_price end;
  end if;
  return new;
end $$;
revoke all on function public.product_sale() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'products_sale_trg') then
    create trigger products_sale_trg before insert or update of price, old_price, variants, full_price, full_old, full_variants, store_id on public.products
      for each row execute function product_sale();
  end if;
end $$;

-- Yoqish: 1–90. O'chirish: null yoki 0. Egasi va sotuvchi
create or replace function public.set_sale(p_store uuid, p_pct int) returns int
language plpgsql security definer set search_path = public as $$
declare v int := nullif(p_pct, 0);
begin
  if not coalesce(is_store_seller(p_store), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if v is not null and v not between 1 and 90 then raise exception 'Chegirma 1%% dan 90%% gacha bo''ladi' using errcode = 'P0001'; end if;
  update stores set sale_pct = v where id = p_store and sale_pct is distinct from v;
  if found then
    update products set full_price = full_price where store_id = p_store;
    perform log_audit('Do''kon', case when v is null then 'chegirma o''chirildi' else 'hamma mahsulotga ' || v || '% chegirma yoqildi' end);
  end if;
  return v;
end $$;
revoke all on function public.set_sale(uuid, int) from public, anon;
grant execute on function public.set_sale(uuid, int) to authenticated;

-- ---------- 3. Haqiqiy vaqt ----------
-- Oxirgi 20 ta yetkazilgan zakazning o'rtasi (buyurtmadan eshikkacha). 3 tadan kam bo'lsa vaqt ko'rsatilmaydi
create or replace function public.store_real_time() returns trigger language plpgsql security definer set search_path = public as $$
declare v int; n int;
begin
  select count(*), round(percentile_cont(0.5) within group (order by m)) into n, v from (
    select extract(epoch from (case when o.id = new.id then now() else o.status_at end) - o.created_at) / 60 as m from orders o
     where o.store_id = new.store_id and o.status = 'YETKAZILDI' and not o.pickup and not o.auto_closed and o.created_at > now() - interval '60 days'
       and (case when o.id = new.id then now() else o.status_at end) - o.created_at between interval '2 minutes' and interval '3 hours'
     order by o.id desc limit 20) x;
  update stores set real_minutes = case when n >= 3 then greatest(5, v) end where id = new.store_id and real_minutes is distinct from (case when n >= 3 then greatest(5, v) end);
  return null;
end $$;
revoke all on function public.store_real_time() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'orders_real_time_trg') then
    create trigger orders_real_time_trg after update of status on public.orders for each row
      when (new.status = 'YETKAZILDI' and old.status is distinct from new.status) execute function store_real_time();
  end if;
end $$;
-- Sayt o'zi qo'ygan 25 daqiqa hech kim o'lchamagan son edi
update public.stores set prep_minutes = null where prep_minutes = 25;

-- ---------- 4. Yetkazish faqat o'z viloyatida ----------
create or replace function public.store_own_region() returns trigger language plpgsql set search_path = public as $$
begin
  if (tg_op = 'INSERT' or new.delivery_areas is distinct from old.delivery_areas) and jsonb_typeof(new.delivery_areas) = 'array'
     and exists (select 1 from jsonb_array_elements(new.delivery_areas) a join districts d on d.id = (a->>'district_id')::int where d.region_id <> new.region_id) then
    raise exception 'Faqat o''z viloyatingiz ichida yetkazish mumkin' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.store_own_region() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'stores_own_region_trg') then
    create trigger stores_own_region_trg before insert or update of delivery_areas on public.stores for each row execute function store_own_region();
  end if;
end $$;
