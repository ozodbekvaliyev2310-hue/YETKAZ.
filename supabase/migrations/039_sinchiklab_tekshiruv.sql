-- =====================================================================
-- YETKAZ 039: birma-bir tekshiruvda topilgan xatolar
-- Qayta ishga tushirsa ham buzilmaydi.
-- =====================================================================

-- 1. Kartaga o'tkazma: taom yetkazildi degani pul tushdi degani emas. "Pul tushdi" bosilmaguncha to'lanmagan bo'lib turadi
-- 2. Kuryer olgan yoki almashgan paytdan "unutilgan" muddati qaytadan sanaladi
create or replace function orders_state() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now(); new.stuck_nag := 0;
    if new.payment_method = 'TRANSFER' and new.transfer_ok_at is null then
      if new.status = 'YETKAZILDI' then new.payment_status := 'PENDING';
      elsif new.status in ('BEKOR', 'RAD_ETILDI') and new.transfer_at is not null and new.transfer_no_at is null and new.payment_status = 'PENDING' then new.payment_status := 'REFUND_NEEDED';
      end if;
    end if;
  elsif new.courier_id is distinct from old.courier_id then
    new.status_at := now(); new.stuck_nag := 0;
  end if;
  return new;
end $$;
drop trigger if exists orders_state_trg on orders;
create trigger orders_state_trg before update of status, courier_id on orders for each row execute function orders_state();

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
             or (o.status = 'YETKAZILDI' and o.status_at > now() - interval '7 days')
             or (v_closed and o.status_at > now() - interval '3 days' and exists (select 1 from order_events where order_id = o.id and status = 'TASDIQLANDI'))) then
    raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001';
  end if;
  update orders set transfer_at = now(), payment_status = case when v_closed then 'REFUND_NEEDED'::payment_status else payment_status end where id = o.id;
  perform log_audit('Mijoz', '#' || o.id || ': pulni o''tkazdim dedi');
  if not v_closed then perform notify_call(jsonb_build_object('event', 'paid', 'order_id', o.id, 'status', o.status)); end if;
end $$;

create or replace function store_transfer(p_order_id bigint, p_act text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.payment_method = 'TRANSFER' and p_act = 'keldi' and o.payment_status = 'PENDING' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI') then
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
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select nullif(s.phone, '') from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

create or replace function order_counts(p_store uuid default null) returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')),
    'done',   count(*) filter (where status in ('YETKAZILDI','BEKOR','RAD_ETILDI')),
    'unpaid', count(*) filter (where status = 'AWAITING_PAYMENT'),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'owed',   count(*) filter (where status = 'YETKAZILDI' and payment_method = 'TRANSFER' and payment_status = 'PENDING' and status_at > now() - interval '7 days'),
    'stuck',  count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes))),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date)
  )
  from orders where p_store is null or store_id = p_store
$$;

-- 3. Kuryer tugmani ikki marta bossa, o'ziga "boshqa kuryer olgan" chiqmasin
create or replace function claim_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if found and o.courier_id = me.id and o.status in ('TAYYOR', 'ON_THE_WAY') then return; end if; -- ikki marta bosildi: allaqachon sizniki
  if not found or o.status <> 'TAYYOR' or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if not courier_can_take(o.store_id) then
    raise exception 'Bu buyurtma sizga tegishli emas (boshqa kafe yoki hudud)' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $$;
