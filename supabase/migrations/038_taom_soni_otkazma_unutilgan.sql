-- =====================================================================
-- YETKAZ 038: taom soni har kuni yangilanadi, kartaga o'tkazma himoyasi, unutilgan zakazlar
-- Qayta ishga tushirsa ham buzilmaydi.
-- =====================================================================

-- 1. TAOM SONI ---------------------------------------------------------
-- KUNLIK — har kuni 05:00 da (Toshkent) daily_stock ga qaytadi; CHEKSIZ — sanalmaydi; QOLDIQ — ombordagi son, o'zi to'lmaydi
alter table products add column if not exists stock_mode text not null default 'KUNLIK' check (stock_mode in ('KUNLIK', 'CHEKSIZ', 'QOLDIQ'));
alter table products add column if not exists daily_stock int check (daily_stock between 1 and 1000000);
alter table products add column if not exists stock_day date;

-- Ish kuni 05:00 da almashadi: tunda ishlaydigan kafe soat 00:00 da "yangilanib" qolmaydi
create or replace function work_day(p timestamptz default now()) returns date
language sql stable set search_path = public as $$ select ((p at time zone 'Asia/Tashkent') - interval '5 hours')::date $$;

create or replace function product_stock_mode() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.stock_mode = 'KUNLIK' then
      if new.daily_stock is not null then new.stock := new.daily_stock;
      elsif new.stock > 0 then new.daily_stock := new.stock;
      else new.stock_mode := 'QOLDIQ'; end if;
    end if;
    new.stock_day := work_day();
  elsif new.stock_mode = 'KUNLIK' then
    if new.daily_stock is null then raise exception 'Har kuni nechta bo''lishini yozing' using errcode = 'P0001'; end if;
    if old.stock_mode <> 'KUNLIK' then
      if new.stock = old.stock then new.stock := new.daily_stock; end if;
      new.stock_day := work_day();
    elsif new.daily_stock is distinct from old.daily_stock and old.daily_stock is not null and new.stock = old.stock then
      -- bugun sotilgani hisobda qoladi
      new.stock := greatest(0, old.stock + new.daily_stock - old.daily_stock);
    end if;
  end if;
  if new.stock_mode <> 'KUNLIK' then new.daily_stock := null; end if;
  -- Cheksiz taomda son hech qachon kamaymaydi: hamma eski tekshiruv (stock > 0) o'zgarishsiz ishlaydi
  if new.stock_mode = 'CHEKSIZ' then new.stock := 9999; end if;
  return new;
end $$;
drop trigger if exists products_mode_trg on products;

-- Oldingi taomlar: do'kon mahsuloti — ombor qoldig'i, taom — shu kungi soni har kuni
update products p set stock_mode = case when p.stock > 0 and s.category <> 'Do‘kon' then 'KUNLIK' else 'QOLDIQ' end,
       daily_stock = case when p.stock > 0 and s.category <> 'Do‘kon' then p.stock end, stock_day = work_day()
  from stores s where s.id = p.store_id and p.stock_mode = 'KUNLIK' and p.daily_stock is null;

create trigger products_mode_trg before insert or update of stock, stock_mode, daily_stock on products
  for each row execute function product_stock_mode();

create or replace function refill_products() returns int
language plpgsql security definer set search_path = public as $$
declare n int; v_day date := work_day();
begin
  perform set_config('yetkaz.skip_stock_log', '1', true);
  update products set stock = coalesce(daily_stock, stock), sold_out = false, stock_day = v_day
   where stock_mode in ('KUNLIK', 'CHEKSIZ') and stock_day < v_day;
  get diagnostics n = row_count;
  perform set_config('yetkaz.skip_stock_log', '0', true);
  return n;
end $$;

-- Kechagi zakaz bugun yopilsa, bugungi yangi songa qo'shilib ketmasin
create or replace function restock_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_store uuid; v_day date;
begin
  select store_id, work_day(created_at) into v_store, v_day from orders where id = p_order_id;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, name, qty from order_items where order_id = p_order_id and product_id is not null order by product_id loop
    update products set stock = stock + r.qty where id = r.product_id and stock_mode <> 'CHEKSIZ' and not (stock_mode = 'KUNLIK' and stock_day > v_day);
    if found then
      insert into inventory_logs(store_id, type, text) values (v_store, 'QAYTIM', r.name || ': +' || r.qty || ' (#' || p_order_id || ')');
    end if;
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
end $$;

-- 2. KARTAGA O'TKAZMA ---------------------------------------------------
alter table orders add column if not exists transfer_at timestamptz;     -- mijoz "Pulni o'tkazdim" dedi
alter table orders add column if not exists transfer_no_at timestamptz;  -- kafe "Pul tushmagan" dedi
alter table orders add column if not exists transfer_ok_at timestamptz;  -- kafe "Pul tushdi" dedi
alter table orders add column if not exists status_at timestamptz;       -- hozirgi holat qachon boshlangan
alter table orders add column if not exists stuck_nag smallint not null default 0;
alter table orders add column if not exists auto_closed boolean not null default false;
update orders set status_at = updated_at where status_at is null;
alter table orders alter column status_at set default now();

create or replace function orders_state() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now(); new.stuck_nag := 0;
    if new.status in ('BEKOR', 'RAD_ETILDI') and new.payment_method = 'TRANSFER' and new.transfer_at is not null and new.payment_status = 'PENDING' then
      new.payment_status := 'REFUND_NEEDED';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_state_trg on orders;
create trigger orders_state_trg before update of status on orders for each row execute function orders_state();

create or replace function orders_refund_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_call(jsonb_build_object('event', 'refund', 'order_id', new.id, 'status', new.status));
  return new;
end $$;
drop trigger if exists orders_refund_trg on orders;
create trigger orders_refund_trg after update on orders for each row
  when (new.payment_method = 'TRANSFER' and new.payment_status = 'REFUND_NEEDED' and old.payment_status is distinct from new.payment_status)
  execute function orders_refund_notify();

-- Mijoz: "Pulni o'tkazdim". Yopilgan zakazda ham (3 kun) aytishi mumkin: qaytarish kerak bo'lib turadi
create or replace function customer_transferred(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_closed boolean;
begin
  select * into o from orders where tracking_token = p_token for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.transfer_at is not null and o.transfer_no_at is null then return; end if; -- ikki marta bosildi
  v_closed := o.status in ('BEKOR', 'RAD_ETILDI');
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'PENDING' or o.transfer_no_at is not null
     or not (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
             or (v_closed and o.status_at > now() - interval '3 days' and exists (select 1 from order_events where order_id = o.id and status = 'TASDIQLANDI'))) then
    raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001';
  end if;
  update orders set transfer_at = now(), payment_status = case when v_closed then 'REFUND_NEEDED'::payment_status else payment_status end where id = o.id;
  perform log_audit('Mijoz', '#' || o.id || ': pulni o''tkazdim dedi');
  if not v_closed then perform notify_call(jsonb_build_object('event', 'paid', 'order_id', o.id, 'status', o.status)); end if;
end $$;

-- Sotuvchi: pul tushdi / tushmagan / mijozga qaytardim
create or replace function store_transfer(p_order_id bigint, p_act text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.payment_method = 'TRANSFER' and p_act = 'keldi' and o.payment_status = 'PENDING' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then
    update orders set payment_status = 'PAID', transfer_at = coalesce(transfer_at, now()), transfer_no_at = null, transfer_ok_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'kelmadi' and o.transfer_at is not null and o.transfer_no_at is null and o.transfer_ok_at is null and o.payment_status in ('PENDING', 'REFUND_NEEDED') then
    update orders set payment_status = 'PENDING', transfer_no_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'qaytardi' and o.payment_status = 'REFUND_NEEDED' then
    update orders set payment_status = 'REFUNDED' where id = o.id;
  else
    raise exception 'Bu buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001';
  end if;
  perform log_audit('Do''kon', '#' || o.id || ': ' || case p_act when 'keldi' then 'pul kartaga tushdi' when 'kelmadi' then 'pul tushmagan dedi' else 'pul mijozga qaytarildi' end);
end $$;

create or replace function track_order(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- kafe kartasi faqat shu buyurtma egasiga va faqat kafe qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select nullif(s.phone, '') from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

-- 3. UNUTILGAN ZAKAZ -----------------------------------------------------
-- Shu holatda qancha tursa "unutilgan" hisoblanadi (daqiqa). Sayt ham shu qoidani ko'rsatadi: lib/stuck.ts
create or replace function stuck_minutes(p_status order_status, p_pickup boolean, p_courier uuid, p_prep int) returns int
language sql immutable set search_path = public as $$
  select case p_status when 'TASDIQLANDI' then 10
                       when 'TAYYORLANMOQDA' then coalesce(p_prep, 30) + 10
                       when 'TAYYOR' then case when p_pickup then 60 when p_courier is null then 15 else 20 end
                       when 'ON_THE_WAY' then 60 end
$$;

-- Har daqiqada: 3 martagacha eslatma (15 daqiqada bir), 12 soatda natijasiz zakaz yopiladi
create or replace function nag_stuck() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  for r in select id, status, status_at from orders
            where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
              and (status_at < now() - interval '12 hours'
                   or (stuck_nag < 3 and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes) + 15 * stuck_nag)))
            order by status_at limit 100 for update skip locked loop
    if r.status_at < now() - interval '12 hours' then
      -- Taom berilgan-berilmagani noma'lum: mijozga "rad etildi" xabari ketmaydi, taom soni qaytmaydi. Sotuvchi 7 kun ichida "yetkazilgan edi" deya oladi
      perform set_config('yetkaz.quiet', '1', true);
      update orders set status = 'RAD_ETILDI', reject_reason = v_why, auto_closed = true,
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform set_config('yetkaz.quiet', '0', true);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', v_why);
      perform log_audit('YETKAZ', '#' || r.id || ': ' || r.status || ' — 12 soat natijasiz, yopildi');
    else
      update orders set stuck_nag = stuck_nag + 1 where id = r.id;
      perform notify_call(jsonb_build_object('event', 'stuck', 'order_id', r.id, 'status', r.status));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function fix_auto_closed(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if not o.auto_closed or o.status <> 'RAD_ETILDI' or o.status_at < now() - interval '7 days' or o.payment_status = 'REFUNDED' then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  perform set_config('yetkaz.quiet', '1', true);
  update orders set status = 'YETKAZILDI', reject_reason = null, auto_closed = false, payment_status = 'PAID' where id = o.id;
  perform set_config('yetkaz.quiet', '0', true);
  insert into order_events(order_id, status, note) values (o.id, 'YETKAZILDI', 'Keyin belgilandi');
  perform log_audit('Do''kon', '#' || o.id || ': yetkazilgan edi deb belgilandi');
end $$;

create or replace function notify_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed or current_setting('yetkaz.quiet', true) = '1' then return new; end if;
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
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin')
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin')
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

create or replace function order_counts(p_store uuid default null) returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')),
    'done',   count(*) filter (where status in ('YETKAZILDI','BEKOR','RAD_ETILDI')),
    'unpaid', count(*) filter (where status = 'AWAITING_PAYMENT'),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'stuck',  count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes))),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date)
  )
  from orders where p_store is null or store_id = p_store
$$;

create index if not exists orders_stuck_idx on orders(status_at) where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY');

revoke all on function refill_products(), nag_stuck(), orders_refund_notify(), customer_transferred(uuid), store_transfer(bigint, text), fix_auto_closed(bigint), restock_order(bigint) from public, anon, authenticated;
grant execute on function customer_transferred(uuid) to anon, authenticated;
grant execute on function store_transfer(bigint, text), fix_auto_closed(bigint) to authenticated;
grant execute on function stuck_minutes(order_status, boolean, uuid, int), work_day(timestamptz) to anon, authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-taom-soni', '0,10,20 0 * * *', 'select public.refill_products()'); -- 05:00, 05:10, 05:20 Toshkent
    perform cron.schedule('yetkaz-unutilgan', '* * * * *', 'select public.nag_stuck()');
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;
