-- 032: porsiya va qo'shimchalar, olib ketish, doimiy mijozga bonus. Qayta ishga tushirsa ham zarar qilmaydi.

-- 1) Porsiya va qo'shimchalar: [{"name": "Katta", "price": 35000}]
alter table products add column if not exists variants jsonb not null default '[]'::jsonb;
alter table products add column if not exists extras   jsonb not null default '[]'::jsonb;
-- order_items.name — to'liq ("Lavash (Katta) + Pishloq"): chek, panel, kuryer va xabarlarda tanlov doim ko'rinadi
alter table order_items add column if not exists base_name text;
alter table order_items add column if not exists variant   text;
alter table order_items add column if not exists extras    jsonb not null default '[]'::jsonb;

-- 2) Olib ketish
alter table stores add column if not exists pickup_enabled boolean not null default false;
alter table orders add column if not exists pickup boolean not null default false;

-- 3) Bonus: har nechanchi buyurtmaga necha foiz (ikkalasi bo'sh — o'chiq)
alter table stores add column if not exists loyalty_every int;
alter table stores add column if not exists loyalty_pct   int;
alter table orders add column if not exists bonus_pct     int;
alter table stores drop constraint if exists stores_loyalty_chk;
alter table stores add constraint stores_loyalty_chk check (
  (loyalty_every is null and loyalty_pct is null)
  or (loyalty_every is not null and loyalty_pct is not null and loyalty_every between 2 and 50 and loyalty_pct between 1 and 50));
grant update (pickup_enabled, loyalty_every, loyalty_pct) on stores to authenticated;
create index if not exists orders_bonus_idx on orders(store_id, customer_phone, id);

-- Ro'yxatni tekshirib, ortiqcha maydonlarsiz qaytaradi
create or replace function clean_options(p jsonb, p_min int, p_max int, p_low int, p_what text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare e jsonb; r jsonb := '[]'::jsonb; v_name text; v_price int; v_seen text[] := '{}';
begin
  if p is null or jsonb_typeof(p) = 'null' then return r; end if;
  if jsonb_typeof(p) <> 'array' then raise exception '% noto''g''ri yuborildi', p_what using errcode = 'P0001'; end if;
  if jsonb_array_length(p) = 0 then return r; end if;
  if jsonb_array_length(p) < p_min then raise exception '% kamida % ta bo''lsin yoki hammasini olib tashlang', p_what, p_min using errcode = 'P0001'; end if;
  if jsonb_array_length(p) > p_max then raise exception '% ko''pi bilan % ta bo''lsin', p_what, p_max using errcode = 'P0001'; end if;
  for e in select * from jsonb_array_elements(p) loop
    v_name := regexp_replace(trim(coalesce(e->>'name', '')), '\s+', ' ', 'g');
    if char_length(v_name) not between 1 and 40 then raise exception '%: nomi 1–40 belgi bo''lsin', p_what using errcode = 'P0001'; end if;
    if lower(v_name) = any (v_seen) then raise exception '%: "%" ikki marta yozilgan', p_what, v_name using errcode = 'P0001'; end if;
    if coalesce(e->>'price', '') !~ '^[0-9]{1,9}$' or (e->>'price')::int not between p_low and 100000000 then
      raise exception '%: "%" narxini to''g''ri yozing', p_what, v_name using errcode = 'P0001';
    end if;
    v_price := (e->>'price')::int;
    v_seen := v_seen || lower(v_name);
    r := r || jsonb_build_array(jsonb_build_object('name', v_name, 'price', v_price));
  end loop;
  return r;
end $$;

-- Porsiyali taomning asosiy narxi — eng arzon porsiya ("25 000 so'mdan"), eski narx qo'llanmaydi
create or replace function product_options() returns trigger
language plpgsql set search_path = public as $$
begin
  new.variants := clean_options(new.variants, 2, 6, 1, 'Porsiya');
  new.extras   := clean_options(new.extras, 1, 15, 0, 'Qo''shimcha');
  if jsonb_array_length(new.variants) > 0 then
    select min((e->>'price')::int) into new.price from jsonb_array_elements(new.variants) e;
    new.old_price := null;
  end if;
  return new;
end $$;
drop trigger if exists products_options_trg on products;
create trigger products_options_trg before insert or update of variants, extras, price, old_price on products
  for each row execute function product_options();

-- Kuryer olib ketish buyurtmasini umuman ko'rmaydi
drop policy if exists orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = (select auth.uid())
  or courier_id = (select auth.uid())
  or (select is_admin())
  or (status <> 'AWAITING_PAYMENT' and store_id = any ((select my_store_ids())::uuid[]))
  or (status = 'TAYYOR' and not pickup and courier_id is null and store_id = any ((select my_courier_store_ids())::uuid[]))
);

-- Bonus sanog'i: oxirgi (bekor bo'lmagan) bonusdan keyin shu do'konda tugagan buyurtmalar. Tashqaridan chaqirib bo'lmaydi
create or replace function loyalty_count(p_store uuid, p_phone text) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from orders o
   where o.store_id = p_store and o.customer_phone = p_phone and o.status = 'YETKAZILDI'
     and o.id > coalesce((select max(b.id) from orders b where b.store_id = p_store and b.customer_phone = p_phone
                             and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI')), 0)
$$;
revoke all on function loyalty_count(uuid, text) from public, anon, authenticated;

-- Mijozga "yana nechta qoldi". Raqam bo'yicha javob BERILMAYDI: faqat so'ragan odamning o'z qo'lidagi
-- (kuzatish kaliti telefonida turgan yoki o'z hisobidagi) tugagan buyurtmalar sanaladi. Kaliti yo'q odam null oladi.
create or replace function loyalty_status(p_store uuid, p_tokens uuid[] default '{}', p_phone text default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare s record; v_phone text; v_ask text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'); v_from bigint; n int;
begin
  select loyalty_every as every, loyalty_pct as pct into s from stores where id = p_store and status = 'APPROVED';
  if not found or s.every is null then return null; end if;
  if v_ask <> '' then
    v_phone := '+998' || right(v_ask, 9);
  else
    select o.customer_phone into v_phone from orders o
     where o.store_id = p_store and o.status = 'YETKAZILDI' and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid())
     order by o.id desc limit 1;
  end if;
  if v_phone is null or not exists (select 1 from orders o where o.store_id = p_store and o.status = 'YETKAZILDI' and o.customer_phone = v_phone
       and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid())) then
    return json_build_object('every', s.every, 'pct', s.pct, 'left', null);
  end if;
  select coalesce(max(b.id), 0) into v_from from orders b
   where b.store_id = p_store and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
  select count(*) into n from orders o where o.store_id = p_store and o.customer_phone = v_phone and o.status = 'YETKAZILDI' and o.id > v_from
     and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid());
  -- left = 0: hozirgi buyurtma bonusli
  return json_build_object('every', s.every, 'pct', s.pct, 'left', greatest(s.every - 1 - n, 0));
end $$;
revoke all on function loyalty_status(uuid, uuid[], text) from public;
grant execute on function loyalty_status(uuid, uuid[], text) to anon, authenticated;

-- Buyurtma: eski 14 ta kiritmali shakli olib tashlanadi, yangisi eski saytdan kelgan so'rovni ham qabul qiladi
drop function if exists place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text);
create or replace function place_order(p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_uid uuid := auth.uid();
  v_store stores%rowtype;
  v_set settings%rowtype;
  v_km double precision;
  v_dist int;
  v_item jsonb;
  v_prod products%rowtype;
  v_cost int;
  v_qty int;
  v_subtotal int := 0;
  v_cost_total int := 0;
  v_discount int := 0;
  v_delivery int := 0;
  v_service int := 0;
  v_promo promos%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_promo, ''))), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_order_id bigint;
  v_token uuid;
  v_status order_status;
  v_pickup boolean := coalesce(p_pickup, false);
  v_opt jsonb; v_price int; v_name text; v_variant text; v_extras jsonb; v_e text;
  v_bonus int := 0; v_bonus_pct int;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Ismni kiriting' using errcode = 'P0001'; end if;
  -- Olib ketishda manzil so'ralmaydi
  if not v_pickup then
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_mfy, ''))) < 2 then raise exception 'MFY (mahalla) nomini kiriting' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 3 then raise exception 'Manzilni kiriting' using errcode = 'P0001'; end if;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Savat bo''sh' using errcode = 'P0001';
  end if;

  -- Suiiste'moldan himoya: bitta raqamdan ko'p faol / tez-tez buyurtma bo'lmasin
  if (select count(*) from orders where customer_phone = v_phone
        and status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')) >= 3 then
    raise exception 'Bu raqamda 3 ta faol buyurtma bor. Avval ular yetkazilsin.' using errcode = 'P0001';
  end if;
  if (select count(*) from orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Juda ko''p urinish. Birozdan keyin qayta urinib ko''ring.' using errcode = 'P0001';
  end if;

  select * into v_store from stores where id = p_store_id;
  if not found or v_store.status <> 'APPROVED' or coalesce(v_store.plan_paid_until, '-infinity') < now() then
    raise exception 'Do''kon faol emas' using errcode = 'P0001';
  end if;
  if not store_open_at(v_store.schedule, v_store.is_open) then
    raise exception 'Do''kon hozir yopiq' using errcode = 'P0001';
  end if;

  if v_pickup then
    if not v_store.pickup_enabled then raise exception 'Bu kafeda olib ketish yoqilmagan. Yetkazib berishni tanlang' using errcode = 'P0001'; end if;
    -- Buyurtmaga do'konning o'z manzili yoziladi: mijoz shu yerga keladi
    p_lat := v_store.lat; p_lng := v_store.lng; p_region := v_store.region_id; p_district := v_store.district;
    p_mfy := v_store.mfy; p_address := v_store.address; p_landmark := v_store.landmark;
  end if;
  v_km := haversine_km(v_store.lat, v_store.lng, p_lat, p_lng);
  -- Yetkazish narxi faqat shu kafening o'z sozlamasidan olinadi
  if not v_pickup then
  if v_store.delivery_fee is null then
    raise exception 'Bu do''kon yetkazib berishni yoqmagan' using errcode = 'P0001';
  end if;
  select id into v_dist from districts where region_id = p_region and name = trim(p_district);
  if v_dist is null or not exists (select 1 from jsonb_array_elements(v_store.delivery_areas) e where (e->>'district_id')::int = v_dist) then
    raise exception 'Bu kafe %ga yetkazib bermaydi', trim(p_district) using errcode = 'P0001';
  end if;
  if area_fee(v_store.delivery_fee, v_store.delivery_areas, v_dist, p_mfy) is null then
    raise exception 'Bu kafe % mahallasiga yetkazib bermaydi — boshqa kafeni tanlang', trim(p_mfy) using errcode = 'P0001';
  end if;
  end if;

  select * into v_set from settings where id = 1;

  if p_payment = 'TRANSFER' and not exists (select 1 from store_payout where store_id = p_store_id) then
    raise exception 'Bu kafe karta orqali o''tkazmani yoqmagan — naqd pulni tanlang' using errcode = 'P0001';
  end if;
  -- Naqd va kafe kartasiga o'tkazma: buyurtma darhol kafega boradi; Click/Payme — to'lov kutiladi
  v_status := case when p_payment in ('CASH', 'TRANSFER') then 'YANGI'::order_status else 'AWAITING_PAYMENT'::order_status end;

  insert into orders(customer_id, store_id, status, store_name, store_lat, store_lng,
                     customer_name, customer_phone, region_id, district, mfy, address, landmark, comment,
                     cust_lat, cust_lng, distance_km, subtotal, total, payment_method, pickup)
  values (v_uid, v_store.id, v_status, v_store.name, v_store.lat, v_store.lng,
          trim(p_name), v_phone, p_region, trim(p_district), trim(p_mfy), trim(p_address),
          coalesce(trim(p_landmark), ''), coalesce(trim(p_comment), ''),
          p_lat, p_lng, round(v_km::numeric, 2), 0, 0, p_payment, v_pickup)
  returning id, tracking_token into v_order_id, v_token;

  perform set_config('yetkaz.skip_stock_log', '1', true);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
    select * into v_prod from products where id = (v_item->>'product_id')::uuid for update;
    if not found or v_prod.store_id <> v_store.id or not v_prod.is_active then
      raise exception 'Mahsulot topilmadi' using errcode = 'P0001';
    end if;
    if v_prod.stock < v_qty then
      raise exception '"%" uchun zaxirada faqat % ta bor', v_prod.name, v_prod.stock using errcode = 'P0001';
    end if;
    -- Narxni faqat baza hisoblaydi: porsiya va qo'shimchalar nomi bo'yicha taomning o'zidan olinadi
    v_price := v_prod.price; v_name := v_prod.name; v_variant := nullif(trim(coalesce(v_item->>'variant', '')), ''); v_extras := '[]'::jsonb;
    if jsonb_array_length(v_prod.variants) > 0 then
      if v_variant is null then raise exception '"%": porsiyasini tanlang', v_prod.name using errcode = 'P0001'; end if;
      select e into v_opt from jsonb_array_elements(v_prod.variants) e where e->>'name' = v_variant;
      if v_opt is null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001'; end if;
      v_price := (v_opt->>'price')::int;
      v_name := v_name || ' (' || v_variant || ')';
    elsif v_variant is not null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
    end if;
    if coalesce(jsonb_typeof(v_item->'extras'), 'null') = 'array' then
      if jsonb_array_length(v_item->'extras') > 15 then raise exception 'Qo''shimchalar juda ko''p' using errcode = 'P0001'; end if;
      for v_e in select distinct x from jsonb_array_elements_text(v_item->'extras') x loop
        if not exists (select 1 from jsonb_array_elements(v_prod.extras) e where e->>'name' = v_e) then
          raise exception '"%": tanlangan qo''shimcha endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
        end if;
      end loop;
      -- menyudagi tartibda va takrorsiz
      for v_opt in select e from jsonb_array_elements(v_prod.extras) with ordinality t(e, o) where (v_item->'extras') ? (e->>'name') order by o loop
        v_price := v_price + (v_opt->>'price')::int;
        v_name := v_name || ' + ' || (v_opt->>'name');
        v_extras := v_extras || jsonb_build_array(v_opt);
      end loop;
    end if;
    select coalesce(cost_price, 0) into v_cost from product_costs where product_id = v_prod.id;
    v_subtotal := v_subtotal + v_price * v_qty;
    v_cost_total := v_cost_total + coalesce(v_cost, 0) * v_qty;
    insert into order_items(order_id, product_id, name, price, qty, base_name, variant, extras)
    values (v_order_id, v_prod.id, v_name, v_price, v_qty, v_prod.name, v_variant, v_extras);
    update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, 'BAND', v_name || ': -' || v_qty || ' (#' || v_order_id || ')');
  end loop;

  perform set_config('yetkaz.skip_stock_log', '0', true);

  if not v_pickup and v_subtotal < v_store.min_order then
    raise exception 'Bu kafeda eng kam buyurtma % so''m', replace(to_char(v_store.min_order, 'FM999,999,999'), ',', ' ') using errcode = 'P0001';
  end if;

  if v_code is not null then
    select * into v_promo from promos where store_id = v_store.id and code = v_code for update;
    if not found or not v_promo.active or (v_promo.expires_at is not null and v_promo.expires_at < now())
       or (v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses) then
      raise exception 'Promokod yaroqsiz' using errcode = 'P0001';
    end if;
    if v_subtotal < v_promo.min_amount then
      raise exception '% uchun kamida % so''m xarid kerak', v_code, v_promo.min_amount using errcode = 'P0001';
    end if;
    v_discount := round(v_subtotal * v_promo.pct / 100.0);
  end if;

  -- Doimiy mijozga bonus: promokod bilan qo'shilmaydi, kattarog'i olinadi (teng bo'lsa promokod — bonus keyingisiga qoladi)
  if v_store.loyalty_every is not null then
    perform pg_advisory_xact_lock(hashtextextended('bonus:' || v_store.id::text || v_phone, 0));
    if loyalty_count(v_store.id, v_phone) >= v_store.loyalty_every - 1 then
      v_bonus := round(v_subtotal * v_store.loyalty_pct / 100.0);
      if v_bonus > v_discount then v_discount := v_bonus; v_bonus_pct := v_store.loyalty_pct; v_code := null; end if;
    end if;
  end if;
  if v_code is not null then update promos set used_count = used_count + 1 where id = v_promo.id; end if;

  if v_set.service_fee_enabled then v_service := v_set.service_fee_amount; end if;
  -- bepul chegarasi taomlar summasi bo'yicha (chegirmagacha)
  if not v_pickup then v_delivery := store_delivery_fee(v_store.delivery_fee, v_store.free_from, v_store.delivery_areas, v_dist, v_subtotal, p_mfy); end if;

  update orders set subtotal = v_subtotal, discount = v_discount, delivery_fee = v_delivery,
                    service_fee = v_service, total = v_subtotal - v_discount + v_delivery + v_service,
                    promo_code = v_code, bonus_pct = v_bonus_pct
   where id = v_order_id;

  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_events(order_id, status) values (v_order_id, v_status);

  -- Ro'yxatdan o'tgan bo'lsa, ma'lumotlarini profilga saqlab qo'yamiz
  if v_uid is not null then
    update profiles set full_name = trim(p_name), phone = v_phone,
           home_region = case when v_pickup then home_region else p_region end,
           home_district = case when v_pickup then home_district else trim(p_district) end,
           home_mfy = case when v_pickup then home_mfy else trim(p_mfy) end
     where id = v_uid;
  end if;

  perform log_audit(case when v_uid is null then 'Mehmon' else 'Mijoz' end,
                    'Buyurtma #' || v_order_id || ' yaratildi (' || v_store.name || ')');
  return json_build_object('id', v_order_id, 'token', v_token);
end $$;
revoke all on function place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) from public;
grant execute on function place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) to anon, authenticated;

drop function if exists place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text);
create or replace function place_order_once(p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare r json; v_id bigint;
begin
  if p_key is null then raise exception 'Buyurtma kaliti yo''q' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('key:' || p_key::text, 0));
  select id into v_id from orders where tracking_token = p_key;
  if v_id is not null then return json_build_object('id', v_id, 'token', p_key); end if;

  if jsonb_typeof(p_items) = 'array' then
    if jsonb_array_length(p_items) > 200 then raise exception 'Savatda juda ko''p taom' using errcode = 'P0001'; end if;
    perform 1 from products
      where id in (select (e->>'product_id')::uuid from jsonb_array_elements(p_items) e) and store_id = p_store_id
      order by id for update;
  end if;
  r := place_order(p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup);
  v_id := (r->>'id')::bigint;
  update orders set tracking_token = p_key where id = v_id;
  return json_build_object('id', v_id, 'token', p_key);
end $$;
revoke all on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) from public;
grant execute on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) to anon, authenticated;

-- Holatlar: olib ketishda Tayyor → Olib ketildi (YETKAZILDI) yoki Kelmadi (RAD_ETILDI, taom pishgan — zaxira qaytmaydi)
create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;

  if is_store_staff(o.store_id) then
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
end $$;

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

-- Xabarlar: olib ketish buyurtmasi kuryerga bormaydi, tayyor bo'lsa mijozga boradi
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

create or replace function nag_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare r record; n int := 0;
begin
  for r in select id, status, nag from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '3 minutes')
               or (status = 'YANGI' and nag = 1 and updated_at < now() - interval '7 minutes')
               or (status = 'TAYYOR' and not pickup and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
            order by id limit 100 for update skip locked loop
    if r.status = 'YANGI' then
      perform notify_call(jsonb_build_object('event', case r.nag when 0 then 'waiting' else 'late' end, 'order_id', r.id, 'status', r.status));
      update orders set nag = r.nag + 1 where id = r.id;
    else
      perform notify_call(jsonb_build_object('event', 'ready', 'order_id', r.id, 'status', r.status));
      perform notify_call(jsonb_build_object('event', 'nocourier', 'order_id', r.id, 'status', r.status));
      update orders set nag = 10 where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager')))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event in ('app_ok', 'app_no', 'courier_app', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;

drop function if exists order_notify_payload(bigint, text);
create or replace function order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
                    and (p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager')) or (p_event = 'cancelled' and p.id = o.courier_id)))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$$;
revoke all on function order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function order_notify_payload(bigint, text) to service_role;

-- Hisobotda bitta taomning porsiyalari birga sanaladi
create or replace function daily_report_payload(p_day date)
 RETURNS TABLE(store_id uuid, store_name text, delivered integer, cancelled integer, in_progress integer, sales bigint, prev_sales bigint, top_name text, top_qty integer, chats bigint[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  with st as (
    select s.id, s.name,
           array(select distinct pr.telegram_id from profiles pr
                  where pr.telegram_id is not null
                    and (pr.id = s.owner_id or (pr.store_id = s.id and pr.role = 'seller'))) as chats
      from stores s
     where s.status = 'APPROVED' and s.daily_report
       and s.plan_paid_until > now()
       and s.report_sent_on is distinct from p_day
  ),
  o as (
    select o.id, o.store_id, o.status, (o.subtotal - o.discount)::bigint as net,
           (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o join st on st.id = o.store_id
     where o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= (p_day - 1)::timestamp at time zone 'Asia/Tashkent'
       and o.created_at <  (p_day + 1)::timestamp at time zone 'Asia/Tashkent'
  )
  select st.id, st.name,
         count(*) filter (where o.day = p_day and o.status = 'YETKAZILDI')::int,
         count(*) filter (where o.day = p_day and o.status in ('BEKOR', 'RAD_ETILDI'))::int,
         count(*) filter (where o.day = p_day and o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI'))::int,
         coalesce(sum(o.net) filter (where o.day = p_day and o.status = 'YETKAZILDI'), 0)::bigint,
         coalesce(sum(o.net) filter (where o.day = p_day - 1 and o.status = 'YETKAZILDI'), 0)::bigint,
         t.name, t.qty,
         st.chats
    from st
    join o on o.store_id = st.id
    left join lateral (
      select coalesce(i.base_name, i.name) as name, sum(i.qty)::int as qty
        from order_items i join orders x on x.id = i.order_id
       where x.store_id = st.id and x.status = 'YETKAZILDI'
         and (x.created_at at time zone 'Asia/Tashkent')::date = p_day
       group by coalesce(i.base_name, i.name) order by 2 desc, 1 limit 1
    ) t on true
   where cardinality(st.chats) > 0
   group by st.id, st.name, st.chats, t.name, t.qty
  having count(*) filter (where o.day = p_day) > 0
   order by st.name
   limit 2000
$$;

create or replace function store_pro(p_days integer DEFAULT 7)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
              select coalesce(i.base_name, i.name) as name, sum(i.qty)::int as qty, sum(i.qty * i.price)::bigint as sum from order_items i join d on d.id = i.order_id
               where d.day > v_today - v_n group by coalesce(i.base_name, i.name) order by sum(i.qty) desc, 1 limit 10) q),
    'reviews', (select coalesce(json_agg(w), '[]'::json) from (
              select o.id, o.rating, o.rating_comment as comment, o.customer_name as name, o.created_at as at from orders o
               where o.store_id = v_store and o.rating is not null order by o.created_at desc limit 30) w)
  ) into r;
  return r;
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
              select coalesce(i.base_name, i.name) as name, sum(i.qty)::int as qty
                from order_items i join d on d.id = i.order_id
               where d.day = v_day and d.status not in ('BEKOR','RAD_ETILDI')
               group by coalesce(i.base_name, i.name) order by sum(i.qty) desc, 1 limit 3) t)
  ) into r from d;
  return r;
end $$;

