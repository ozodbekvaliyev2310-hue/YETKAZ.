-- =====================================================================
-- 019: Soxta buyurtmadan himoya. 018 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   1) Yangi raqam: kafe mijoz bilan gaplashmaguncha buyurtma tasdiqlanmaydi (baza tekshiradi)
--   2) Kuzatish sahifasi kafe raqamini ham oladi — mijoz bir bosishda qo'ng'iroq qiladi
--   3) Qora ro'yxat: 1 buyurtma = 1 belgi. Bitta kafe 2 belgi → shu kafeda, 2 xil kafe → hamma kafeda blok
-- =====================================================================
alter table orders add column if not exists call_checked_at timestamptz;
alter table orders add column if not exists call_checked_by uuid references profiles(id) on delete set null;
alter table orders add column if not exists call_checked_name text;

create table if not exists phone_flags (
  id            bigint generated always as identity primary key,
  phone         text not null,
  customer_name text not null default '',
  store_id      uuid not null references stores(id) on delete cascade,
  order_id      bigint not null unique references orders(id) on delete cascade, -- bitta buyurtma 1 marta sanaladi
  flagged_by    uuid references profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists phone_flags_phone_idx on phone_flags(phone, store_id);
create index if not exists phone_flags_store_idx on phone_flags(store_id, created_at desc);
-- Siyosat yo'q: ro'yxat faqat quyidagi funksiyalar orqali ko'rinadi
alter table phone_flags enable row level security;
revoke all on phone_flags from anon, authenticated;
grant all on phone_flags to service_role;

-- Shu buyurtma uchun avval gaplashish shartmi
create or replace function order_needs_call(o orders) returns boolean
language sql stable security definer set search_path = public as $$
  select o.call_checked_at is null
     and not (o.payment_method in ('CLICK', 'PAYME') and o.payment_status = 'PAID')
     and (exists (select 1 from phone_flags f where f.phone = o.customer_phone)
          or not exists (select 1 from orders d where d.customer_phone = o.customer_phone and d.store_id = o.store_id and d.status = 'YETKAZILDI'))
$$;

create or replace function orders_call_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'YANGI' and new.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI') and order_needs_call(new) then
    raise exception 'Yangi raqam: avval mijoz bilan gaplashing, keyin “Gaplashdim, tasdiqlash”ni bosing' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists orders_call_guard_trg on orders;
create trigger orders_call_guard_trg before update of status on orders for each row execute function orders_call_guard();

-- "Gaplashdim, tasdiqlash": kim va qachon — saqlanadi
create or replace function confirm_call(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_staff(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status <> 'YANGI' then raise exception 'Buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update orders set call_checked_at = now(), call_checked_by = auth.uid(), call_checked_name = v_name where id = p_order_id;
  perform log_audit('Do''kon', '#' || p_order_id || ': mijoz bilan gaplashdi — ' || coalesce(v_name, ''));
  perform set_order_status(p_order_id, 'TASDIQLANDI');
end $$;

-- Kafe panelida qaysi yangi buyurtmalarga qo'ng'iroq kerak
create or replace function store_need_calls(p_store uuid) returns bigint[]
language sql stable security definer set search_path = public as $$
  select case when is_store_staff(p_store)
    then array(select o.id from orders o where o.store_id = p_store and o.status = 'YANGI' and order_needs_call(o)) else '{}'::bigint[] end
$$;

-- Qayerda bloklangan: 'all' — hamma kafeda, 'store' — shu kafeda, null — bloklanmagan
create or replace function phone_block(p_phone text, p_store uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when count(distinct store_id) >= 2 then 'all'
              when count(*) filter (where store_id = p_store) >= 2 then 'store' end
    from phone_flags where phone = p_phone
$$;

create or replace function orders_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if phone_block(new.customer_phone, new.store_id) is not null then
    raise exception 'Bu raqamdan buyurtma berib bo''lmaydi. Xato bo''lsa, kafega qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists orders_block_trg on orders;
create trigger orders_block_trg before insert on orders for each row execute function orders_block();

-- "Soxta buyurtma": buyurtma yopiladi, raqam belgilanadi. Ikki marta bosilsa ham 1 ta
create or replace function flag_fake_order(p_order_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_reason text := 'Buyurtma telefon orqali tasdiqlanmadi';
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_staff(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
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
end $$;

-- Qora ro'yxat. Kafe egasi — faqat o'z belgilari; p_all — hamma kafeniki, faqat Super Admin
create or replace function blacklist(p_all boolean default false) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; r json;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    select id into v_store from stores where owner_id = auth.uid();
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
end $$;

-- Blokdan chiqarish: kafe egasi — o'z belgisini, Super Admin (p_all) — hammasini
create or replace function unflag_phone(p_phone text, p_all boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare v_store uuid; n int;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    select id into v_store from stores where owner_id = auth.uid();
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  delete from phone_flags where phone = p_phone and (p_all or store_id = v_store);
  get diagnostics n = row_count;
  if n > 0 then perform log_audit(case when p_all then 'Super Admin' else 'Do''kon' end, 'Qora ro''yxatdan chiqarildi: •••' || right(p_phone, 4) || ' (' || n || ' ta belgi)'); end if;
  return n;
end $$;

-- Kuzatish: kafe raqami ham qaytadi (har safar sozlamadagi hozirgi raqam)
create or replace function track_order(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- kafe kartasi faqat shu buyurtma egasiga (token faqat unda) va faqat o'tkazma tanlanganda
    'payout', case when o.payment_method = 'TRANSFER'
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select nullif(s.phone, '') from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

-- 'stopped' — soxta deb yopilgan buyurtma: faqat uni olgan kuryerga (018 dagi funksiyalarga shu hodisa qo'shildi)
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
     when p_event in ('app_ok', 'app_no') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;
create or replace function order_notify_payload(p_order bigint, p_event text)
returns table(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text,
              total int, payment_method payment_method, payment_status payment_status, items text, chats bigint[],
              token uuid, courier_name text, courier_phone text)
language sql security definer set search_path = public stable as $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where p.role = 'courier' and p.telegram_id is not null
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
                    and (p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager')) or (p_event = 'cancelled' and p.id = o.courier_id)))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id)
    from orders o where o.id = p_order
$$;

revoke all on function order_needs_call(orders), orders_call_guard(), orders_block(), phone_block(text, uuid), push_targets(text, bigint, uuid), order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function push_targets(text, bigint, uuid), order_notify_payload(bigint, text) to service_role;
revoke all on function confirm_call(bigint), store_need_calls(uuid), flag_fake_order(bigint), blacklist(boolean), unflag_phone(text, boolean) from public, anon;
grant execute on function confirm_call(bigint), store_need_calls(uuid), flag_fake_order(bigint), blacklist(boolean), unflag_phone(text, boolean) to authenticated;
