-- 074 (31-dekabr): 34 ta muammo. Kuryersiz do'kon zakaz olmaydi, 10 daqiqada bekor qilish, topshirish kodi, tasdiqlangan bonus,
-- do'konning tarifi yashirin, o'xshash qidiruv, uzoq zaxira, keraksiz rasmlar, 1 yildan keyin shaxsiy ma'lumot o'chadi
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

/* 1. Kuryeri ulangan do'kon. Ulangan: botga bog'langan yoki telefon bildirishnomasi yoqilgan */
alter table stores add column if not exists courier_ready boolean not null default false;
create or replace function store_courier_ok(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from stores s join profiles p on p.role = 'courier'
                   and (p.store_id = s.id or (p.store_id is null and p.region_id = s.region_id and store_needs_platform_courier(s.id)))
                  where s.id = p_store
                    and (exists (select 1 from tg_links l where l.user_id = p.id) or exists (select 1 from push_devices d where d.user_id = p.id)))
$$;
create or replace function refresh_couriers(p_store uuid default null) returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if p_store is not null then
    update stores set courier_ready = not courier_ready where id = p_store and courier_ready is distinct from store_courier_ok(id);
  else
    update stores set courier_ready = not courier_ready where status = 'APPROVED' and courier_ready is distinct from store_courier_ok(id);
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function courier_link_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid; u uuid[] := '{}';
begin
  if tg_table_name = 'profiles' then
    if tg_op <> 'INSERT' then u := u || old.store_id; end if;
    if tg_op <> 'DELETE' then u := u || new.store_id; end if;
  else
    if tg_op <> 'INSERT' then u := u || (select store_id from profiles where id = old.user_id and role = 'courier'); end if;
    if tg_op <> 'DELETE' then u := u || (select store_id from profiles where id = new.user_id and role = 'courier'); end if;
  end if;
  foreach v in array array(select distinct x from unnest(u) x where x is not null) loop perform refresh_couriers(v); end loop;
  return null;
end $$;
create or replace trigger tg_links_courier_trg after insert or update or delete on tg_links for each row execute function courier_link_changed();
create or replace trigger push_courier_trg after insert or delete or update of user_id on push_devices for each row execute function courier_link_changed();
create or replace trigger profiles_courier_trg after insert or delete or update of role, store_id on profiles for each row execute function courier_link_changed();
create or replace function store_courier_need() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin perform refresh_couriers(new.id); return null; end $$;
create or replace trigger stores_courier_trg after update of needs_courier, status on stores for each row execute function store_courier_need();

/* 2. Yopilishiga necha daqiqa qoldi; null — bugun yopilmaydi */
create or replace function store_minutes_left(p_schedule jsonb, p_at timestamptz default now()) returns integer language plpgsql stable set search_path to 'public' as $$
declare loc timestamp := p_at at time zone 'Asia/Tashkent'; t text := to_char(loc, 'HH24:MI'); i int := extract(isodow from loc)::int - 1;
  d jsonb := p_schedule->i; y jsonb := p_schedule->((i + 6) % 7); x jsonb := p_schedule->((i + 1) % 7); m int := extract(hour from loc)::int * 60 + extract(minute from loc)::int; c int;
begin
  if not (y->>'off')::boolean and y->>'close' < y->>'open' and t < y->>'close' then
    return split_part(y->>'close', ':', 1)::int * 60 + split_part(y->>'close', ':', 2)::int - m;
  end if;
  if (d->>'off')::boolean or d->>'open' = d->>'close' then return null; end if;
  c := split_part(d->>'close', ':', 1)::int * 60 + split_part(d->>'close', ':', 2)::int;
  if d->>'open' < d->>'close' then
    if d->>'close' >= '23:55' and not (x->>'off')::boolean and x->>'open' <= '00:05' then return null; end if; -- kechayu kunduz
    return c - m;
  end if;
  return 1440 - m + c;
end $$;

/* 3. Topshirish kodi: mijozda turadi, kuryer so'rab yozadi */
create table if not exists order_codes (order_id bigint primary key references orders(id) on delete cascade, code text not null, tries integer not null default 0, how text);
alter table order_codes enable row level security;
revoke all on order_codes from anon, authenticated;
alter table orders add column if not exists no_code boolean not null default false;
alter table orders add column if not exists wait_told_at timestamptz;

CREATE OR REPLACE FUNCTION public.place_order(p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_bonus int := 0; v_bonus_pct int; v_proof uuid[]; v_from bigint; v_need int; v_left int;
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
        and status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and created_at > now() - interval '12 hours') >= 3 then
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
    if not v_store.pickup_enabled then raise exception 'Bu do''konda olib ketish yoqilmagan. Yetkazib berishni tanlang' using errcode = 'P0001'; end if;
    -- Buyurtmaga do'konning o'z manzili yoziladi: mijoz shu yerga keladi
    p_lat := v_store.lat; p_lng := v_store.lng; p_region := v_store.region_id; p_district := v_store.district;
    p_mfy := v_store.mfy; p_address := v_store.address; p_landmark := v_store.landmark;
  end if;
  v_km := haversine_km(v_store.lat, v_store.lng, p_lat, p_lng);
  -- Yetkazish narxi faqat shu do''konning o'z sozlamasidan olinadi
  if not v_pickup then
  if v_store.delivery_fee is null then
    raise exception 'Bu do''kon yetkazib berishni yoqmagan' using errcode = 'P0001';
  end if;
  -- 074: kuryeriga xabar bormaydigan do'kon zakaz olmaydi
  if not store_courier_ok(v_store.id) then
    raise exception 'Do''konda hozir kuryer yo''q. Birozdan keyin urinib ko''ring' using errcode = 'P0001';
  end if;
  select id into v_dist from districts where region_id = p_region and name = trim(p_district);
  if v_dist is null or not exists (select 1 from jsonb_array_elements(v_store.delivery_areas) e where (e->>'district_id')::int = v_dist) then
    raise exception 'Bu do''kon %ga yetkazib bermaydi', trim(p_district) using errcode = 'P0001';
  end if;
  if area_fee(v_store.delivery_fee, v_store.delivery_areas, v_dist, p_mfy) is null then
    raise exception 'Bu do''kon % mahallasiga yetkazib bermaydi — boshqa do''konni tanlang', trim(p_mfy) using errcode = 'P0001';
  end if;
  end if;

  select * into v_set from settings where id = 1;

  if p_payment = 'TRANSFER' and not exists (select 1 from store_payout where store_id = p_store_id) then
    raise exception 'Bu do''kon karta orqali o''tkazmani yoqmagan — naqd pulni tanlang' using errcode = 'P0001';
  end if;
  -- Naqd va do''kon kartasiga o'tkazma: buyurtma darhol do''konga boradi; Click/Payme — to'lov kutiladi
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

  -- 074: yopilguncha tayyorlab ulgurmaydigan zakaz olinmaydi (vaqti yozilmagan bo'lsa kamida 10 daqiqa qolsin)
  v_left := store_minutes_left(v_store.schedule);
  if v_left is not null then
    select greatest(10, coalesce(max(coalesce(p.prep_minutes, v_store.prep_minutes)), 0)) into v_need from order_items i join products p on p.id = i.product_id where i.order_id = v_order_id;
    if v_left < v_need then raise exception 'Do''kon % daqiqadan keyin yopiladi, tayyorlashga % daqiqa kerak. Do''kon ochilganda buyurtma bering', v_left, v_need using errcode = 'P0001'; end if;
  end if;

  if not v_pickup and v_subtotal < v_store.min_order then
    raise exception 'Bu do''konda eng kam buyurtma % so''m', replace(to_char(v_store.min_order, 'FM999,999,999'), ',', ' ') using errcode = 'P0001';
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
    -- 074: faqat shu telefondan (kaliti bor) yoki shu hisobdan berilgan zakazlar sanaladi: begona raqam bonusini ishlatib bo'lmaydi
    v_proof := coalesce(nullif(current_setting('yetkaz.proof', true), ''), '{}')::uuid[];
    select coalesce(max(b.id), 0) into v_from from orders b where b.store_id = v_store.id and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
    if (select count(*) from orders c where c.store_id = v_store.id and c.customer_phone = v_phone and c.status = 'YETKAZILDI' and c.id > v_from
          and (c.tracking_token = any (v_proof) or (v_uid is not null and c.customer_id = v_uid))) >= v_store.loyalty_every - 1 then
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
  if not v_pickup then insert into order_codes(order_id, code) values (v_order_id, lpad((floor(random() * 10000))::int::text, 4, '0')); end if;

  -- Ro'yxatdan o'tgan bo'lsa, ma'lumotlarini profilga saqlab qo'yamiz
  if v_uid is not null then
    -- 036: boshqa odamga buyurtma berilsa, o'z ismi va raqami almashmaydi; sotuvchi va egasiniki umuman tegilmaydi
    update profiles set full_name = coalesce(nullif(trim(full_name), ''), trim(p_name)), phone = coalesce(nullif(phone, ''), v_phone),
           home_region = case when v_pickup then home_region else p_region end,
           home_district = case when v_pickup then home_district else trim(p_district) end,
           home_mfy = case when v_pickup then home_mfy else trim(p_mfy) end
     where id = v_uid and role = 'customer';
  end if;

  perform log_audit(case when v_uid is null then 'Mehmon' else 'Mijoz' end,
                    'Buyurtma #' || v_order_id || ' yaratildi (' || v_store.name || ')');
  return json_build_object('id', v_order_id, 'token', v_token);
end $function$;

/* 4. Bonus isboti bilan zakaz: shu telefondagi oldingi zakaz kalitlari */
create or replace function place_order_proof(p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false, p_tokens uuid[] default '{}')
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  perform set_config('yetkaz.proof', coalesce(p_tokens[1:60], '{}')::text, true);
  return place_order_once(p_key, p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup);
end $$;
grant execute on function place_order_proof(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean, uuid[]) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.cancel_order_core(p_order_id bigint, p_who text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR','RAD_ETILDI') then raise exception 'Buyurtma allaqachon bekor qilingan' using errcode = 'P0001'; end if;
  -- 074: do'kon 10 daqiqa ichida javob bermasa mijoz bekor qila oladi. Qabul qilingani bekor bo'lmaydi (072)
  if o.status <> 'AWAITING_PAYMENT' and not (o.status = 'YANGI' and coalesce(o.status_at, o.created_at) <= now() - interval '10 minutes') then
    raise exception '%', case when o.status = 'YANGI' then 'Do''kon javobini kuting: 10 daqiqadan keyin bekor qila olasiz' else 'Qabul qilingan buyurtma bekor qilinmaydi. Do''konga qo''ng''iroq qiling' end using errcode = 'P0001';
  end if;
  update orders set status = 'BEKOR',
         payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  perform restock_order(p_order_id);
  insert into order_events(order_id, status, note) values (p_order_id, 'BEKOR', 'Mijoz bekor qildi');
  perform log_audit(p_who, 'Buyurtma #' || p_order_id || ' bekor qilindi');
end $function$;
CREATE OR REPLACE FUNCTION public.track_order(p_token uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' - 'wait_told_at' - 'no_code' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- do''kon kartasi faqat shu buyurtma egasiga va faqat do''kon qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    -- 074: topshirish kodi faqat mijozga; do'kon xodimi va kuryer hisobidan ochilsa ko'rinmaydi
    'code', case when not o.pickup and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') and o.courier_id is distinct from auth.uid() and not coalesce(is_store_staff(o.store_id), false)
      then (select c.code from order_codes c where c.order_id = o.id and c.how is null) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $function$;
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

  -- 074: kuryer mijozdagi kodni yozib topshiradi (courier_deliver)
  if v_ok and v_label = 'Kuryer' and p_status = 'YETKAZILDI' and coalesce(current_setting('yetkaz.code', true), '') <> o.id::text
     and exists (select 1 from order_codes where order_id = o.id and how is null) then
    raise exception 'Mijozdan 4 xonali kodni so''rang. Oyna chiqmasa, sahifani yangilang' using errcode = 'P0001';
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

create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; c order_codes%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.courier_id is distinct from live_uid() then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status = 'YETKAZILDI' then return json_build_object('ok', true); end if;
  if o.status <> 'ON_THE_WAY' then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  select * into c from order_codes where order_id = o.id for update;
  if found and c.how is null then
    if not coalesce(p_nocode, false) then
      if c.tries >= 5 then return json_build_object('ok', false, 'left', 0); end if;
      if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.code then
        update order_codes set tries = tries + 1 where order_id = o.id;
        return json_build_object('ok', false, 'left', 4 - c.tries);
      end if;
    end if;
    update order_codes set how = case when coalesce(p_nocode, false) then 'kodsiz' else 'kod' end where order_id = o.id;
    if coalesce(p_nocode, false) then update orders set no_code = true where id = o.id; end if;
  end if;
  perform set_config('yetkaz.code', o.id::text, true);
  perform set_order_status(o.id, 'YETKAZILDI');
  return json_build_object('ok', true);
end $$;
revoke execute on function courier_deliver(bigint, text, boolean) from public, anon;
grant execute on function courier_deliver(bigint, text, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.order_needs_call(o orders)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.call_checked_at is null
     and not (o.payment_method in ('CLICK', 'PAYME') and o.payment_status = 'PAID')
     and (exists (select 1 from phone_flags f where f.phone = o.customer_phone)
          or not exists (select 1 from orders d where d.customer_phone = o.customer_phone and d.status = 'YETKAZILDI'))
$function$;

create index if not exists orders_phone_done_idx on orders (customer_phone) where status = 'YETKAZILDI';

/* 5. Soxta zakaz: avval qo'ng'iroq natijasi. "begona" — raqam egasi zakaz bermagan: raqami belgilanmaydi */
create or replace function close_fake_order(p_order_id bigint, p_why text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_text text;
begin
  if p_why = 'soxta' then return flag_fake_order(p_order_id); end if;
  v_text := case p_why when 'begona' then 'Raqam egasi buyurtma bermagan' when 'javobsiz' then 'Mijoz telefonni olmadi' end;
  if v_text is null then raise exception 'Sababini tanlang' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or exists (select 1 from profiles p where p.id = live_uid() and p.role = 'courier' and p.store_id = o.store_id and (o.courier_id is null or o.courier_id = p.id))) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  if o.payment_status <> 'PENDING' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  update orders set status = 'RAD_ETILDI', reject_reason = v_text where id = o.id;
  if o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') then perform restock_order(o.id); end if;
  insert into order_events(order_id, status, note) values (o.id, 'RAD_ETILDI', v_text);
  perform log_audit('Do''kon', '#' || o.id || ': ' || o.status || ' → ' || v_text || ' (raqam belgilanmadi)');
  if o.courier_id is not null and o.courier_id is distinct from auth.uid() and o.status <> 'ON_THE_WAY' then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI'));
  end if;
  return json_build_object('blocked', null, 'already', false);
end $$;
revoke execute on function close_fake_order(bigint, text) from public, anon;
grant execute on function close_fake_order(bigint, text) to authenticated;

/* 6. Kuryer olmagan yoki natijasi belgilanmagan zakaz: mijozga ham aytiladi */
CREATE OR REPLACE FUNCTION public.nag_stuck()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  perform refresh_couriers(); -- 074: ulangan-uzilgan kuryerlar daqiqada bir tekshiriladi
  for r in update orders set wait_told_at = now()
            where not pickup and wait_told_at is null and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR')
              and status_at < now() - make_interval(mins => case when status = 'TAYYOR' then 30 else coalesce(prep_minutes, 30) + 30 end)
              and status_at > now() - interval '12 hours' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'wait', 'order_id', r.id, 'status', r.status));
  end loop;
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
      perform notify_call(jsonb_build_object('event', 'closed', 'order_id', r.id, 'status', 'RAD_ETILDI'));
      perform log_audit('YETKAZ', '#' || r.id || ': ' || r.status || ' — 12 soat natijasiz, yopildi');
    else
      update orders set stuck_nag = stuck_nag + 1 where id = r.id;
      perform notify_call(jsonb_build_object('event', 'stuck', 'order_id', r.id, 'status', r.status));
    end if;
    n := n + 1;
  end loop;
  return n;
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
           -- 074: avval do'kon egasi; u ulanmagan bo'lsagina saytning admini
           coalesce((select nullif(store_chats(o.store_id, 'admin'), '{}')), admin_telegram_chats())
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
     when p_event = 'late' then case when exists (select 1 from orders o join stores s on s.id = o.store_id join tg_links l on l.user_id = s.owner_id where o.id = p_order)
            or exists (select 1 from orders o join stores s on s.id = o.store_id join push_devices x on x.user_id = s.owner_id where o.id = p_order)
       then d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order) else d.user_id in (select id from profiles where role = 'super_admin') end
     when p_event in ('app_new', 'courier_new') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

/* 7. Do'konning tarifi, muddati va maxsus narxi begonaga ko'rinmaydi. To'liq qator: egasi, xodimi va sayt admini uchun */
/* 1 — aynan o'xshaydi, 0 — o'xshamaydi. Bitta harf xato yozilsa ham topiladi */
create or replace function search_near(p_q text, p_name text) returns real language sql immutable parallel safe set search_path to 'public' as $$
  select case when char_length(search_key(p_q)) >= 4 and extensions.word_similarity(search_key(p_q), search_key(p_name)) >= 0.5 then extensions.word_similarity(search_key(p_q), search_key(p_name)) else 0 end
$$;
CREATE OR REPLACE FUNCTION public.home_stores(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_sort text DEFAULT 'near'::text, p_ids jsonb DEFAULT NULL::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  v as materialized (
    select s.id, s.category, s.name, s.rating_sum, s.rating_count,
           store_open_at(s.schedule, s.is_open) and (s.courier_ready or s.pickup_enabled) as o,
           store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now()
       and (p_ids is not null or coalesce(p_region, '') = '' or s.region_id = p_region) -- 074: faqat mijozning viloyati
  ),
  hit as (select exists (select 1 from v where position(search_key(p_q) in search_key(name)) > 0 or position(search_key(p_q) in search_key(category)) > 0) as h), -- aynan topilmasagina o'xshashi
  l as materialized (
    select v.*, case when rating_count > 0 then rating_sum::numeric / rating_count else 0 end as r
      from v
     where (p_category is null or category = p_category)
       and (p_ids is null or id::text in (select jsonb_array_elements_text(p_ids)))
       and (p_sort is distinct from 'open' or o)
       and (coalesce(trim(p_q), '') = '' or (search_key(p_q) <> '' and (position(search_key(p_q) in search_key(name)) > 0 or position(search_key(p_q) in search_key(category)) > 0 or (not (select h from hit) and search_near(p_q, name) > 0))))
  ),
  pg as (
    select id, row_number() over (order by
             (case when f is not null then 2 else 0 end + case when o then 1 else 0 end) desc,
             case when p_sort = 'rating' then r end desc nulls last,
             case when p_sort = 'popular' then rating_count end desc nulls last,
             coalesce(f, 1000000000), r desc, id) as n
      from l
     order by n offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 10), 1), 30)
  )
  select json_build_object(
    'items', (select coalesce(json_agg(to_jsonb(s) - array['plan_id', 'plan_paid_until', 'trial_used', 'trial_moved', 'custom_price', 'custom_max_products', 'custom_max_staff', 'launch_price', 'reminded_for', 'approved_at', 'daily_report', 'report_sent_on', 'app_no', 'card_agreed_at', 'qr_done'] order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$function$;
CREATE OR REPLACE FUNCTION public.home_products(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select search_key(p_q) as t),
  st as materialized (
    select s.id, s.name, s.slug, store_open_at(s.schedule, s.is_open) and (s.courier_ready or s.pickup_enabled) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now() and (p_category is null or s.category = p_category) and (coalesce(p_region, '') = '' or s.region_id = p_region)
  ),
  hit as (select exists (select 1 from products p join st on st.id = p.store_id cross join q where p.is_active and q.t <> '' and position(q.t in search_key(p.name)) > 0) as h),
  best as (
    select p.id, (st.f and st.o) as ok, case when q.t = '' then (p.old_price - p.price)::numeric / p.old_price when position(q.t in search_key(p.name)) > 0 then 1 else search_near(q.t, p.name) / 2 end as sale, p.popular
      from products p join st on st.id = p.store_id cross join q
     where p.is_active and not p.sold_out and p.stock > 0
       and ((q.t = '' and p.old_price is not null and p.old_price > p.price and st.o and st.f) or (q.t <> '' and (position(q.t in search_key(p.name)) > 0 or (not (select h from hit) and search_near(q.t, p.name) > 0))))
     order by 2 desc, 3 desc nulls last, 4 desc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select coalesce(json_agg(to_jsonb(p) || jsonb_build_object('store_name', st.name, 'store_slug', st.slug)
           order by b.ok desc, b.sale desc nulls last, b.popular desc, b.id), '[]'::json)
    from best b join products p on p.id = b.id join st on st.id = p.store_id
$function$;
CREATE OR REPLACE FUNCTION public.store_page(p_slug text, p_limit integer DEFAULT 120)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with s as materialized (select * from stores where slug = p_slug and ((status = 'APPROVED' and plan_paid_until >= now()) or owner_id = auth.uid() or is_admin() or id = auth_store_id() or id = any (my_courier_work_stores())) limit 1),
  p as materialized (select x.* from products x where x.store_id = (select id from s) and x.is_active)
  select json_build_object(
    'store', (select to_jsonb(s) - array['plan_id', 'plan_paid_until', 'trial_used', 'trial_moved', 'custom_price', 'custom_max_products', 'custom_max_staff', 'launch_price', 'reminded_for', 'approved_at', 'daily_report', 'report_sent_on', 'app_no', 'card_agreed_at', 'qr_done'] from s),
    'total', (select count(*) from p),
    'cats',  (select coalesce(json_object_agg(category, n), '{}'::json) from (select category, count(*)::int as n from p group by category) g),
    'products', (select coalesce(json_agg(to_jsonb(y) order by y.popular desc, y.name, y.id), '[]'::json)
                   from (select * from p order by popular desc, name, id limit least(greatest(coalesce(p_limit, 120), 1), 200)) y))
$function$;
CREATE OR REPLACE FUNCTION public.couriers_wanted(p_region text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select count(*)::int from stores where needs_courier and region_id = p_region and status = 'APPROVED' and plan_paid_until >= now()
$function$;

create or replace function store_live(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from stores s where s.id = p_store and s.status = 'APPROVED' and s.plan_paid_until >= now())
$$;
alter policy products_read on products using ((is_active and store_live(store_id)) or store_id = any ((select my_store_ids())::uuid[]) or (select is_admin()));
create or replace function stores_full() returns setof stores language sql stable security definer set search_path to 'public' as $$
  select * from stores where (select is_admin()) or owner_id = (select auth.uid()) or id = (select auth_store_id())
$$;
revoke execute on function stores_full() from public, anon;
grant execute on function stores_full() to authenticated;
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'stores' and column_name <> all (array['plan_id', 'plan_paid_until', 'trial_used', 'trial_moved', 'custom_price', 'custom_max_products', 'custom_max_staff', 'launch_price', 'reminded_for', 'approved_at', 'daily_report', 'report_sent_on', 'app_no', 'card_agreed_at', 'qr_done']);
  execute 'revoke select on public.stores from anon, authenticated';
  execute 'grant select (' || v_cols || ') on public.stores to anon, authenticated';
end $$;

/* 8. Tushum: karta o'tkazmasi tasdiqlanmagani alohida */
CREATE OR REPLACE FUNCTION public.store_pro(p_days integer DEFAULT 7)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select (o.created_at at time zone 'Asia/Tashkent')::date as day, sum(o.subtotal - o.discount)::bigint as s, count(*)::int as n from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent') group by 1)
  select json_build_object(
    'days', json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(d.s, 0), 'orders', coalesce(d.n, 0)) order by g.x),
    'total', coalesce(sum(d.s), 0), 'orders', coalesce(sum(d.n), 0),
    'wait', (select coalesce(sum(o.total), 0) from orders o where o.store_id = v_store and o.status = 'YETKAZILDI' and o.payment_method = 'TRANSFER' and o.payment_status = 'PENDING' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent'))) into r
    from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x) left join d on d.day = g.x::date;
  return r;
end $function$;

/* 9. YaTT yoki MChJ nomi va STIR: admin yozsa, Shartlar va Maxfiylikda chiqadi */
alter table settings add column if not exists legal_name text;
alter table settings add column if not exists legal_stir text;
do $$ begin
  alter table settings add constraint settings_legal_check check ((legal_stir is null or legal_stir ~ '^[0-9]{9}$') and char_length(coalesce(legal_name, '')) <= 120);
exception when duplicate_object then null; end $$;

/* 10. Zaxira: Supabase'dan tashqarida ham (Cloudflare). Chipta — 10 daqiqalik bir martalik ruxsat */
create table if not exists backup_tickets (id uuid primary key default gen_random_uuid(), at timestamptz not null default now());
create table if not exists backup_files (name text primary key, at timestamptz not null default now());
create table if not exists backup_log (at timestamptz primary key default now(), ok boolean not null, note text);
alter table backup_tickets enable row level security; alter table backup_files enable row level security; alter table backup_log enable row level security;
revoke all on backup_tickets, backup_files, backup_log from anon, authenticated;
create or replace function backup_ticket_ok(p_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from backup_tickets where id = p_id and at > now() - interval '10 minutes')
$$;
grant execute on function backup_ticket_ok(uuid) to anon, authenticated;
/* Rasmlar: hali tashqariga ko'chirilmagani */
create or replace function backup_images(p_limit integer default 200) returns setof text language plpgsql stable security definer set search_path to 'public' as $$
begin
  return query execute 'select o.name::text from storage.objects o left join backup_files b on b.name = o.name where o.bucket_id = ''images'' and b.name is null order by o.name limit $1' using p_limit;
end $$;
/* Hech qayerda ishlatilmayotgan rasm: 7 kundan eski, tashqi nusxasi bor */
create or replace function unused_images(p_limit integer default 200) returns setof text language plpgsql stable security definer set search_path to 'public' as $$
begin
  return query execute $q$
    with used as materialized (
      select distinct regexp_replace(m[1], '(-t)?(-s)?$', '') as b from (
        select regexp_matches(concat_ws(' ', logo_url, banner_url, storefront_url), '/([^/ "?]+)\.(?:webp|jpe?g|png)', 'g') m from stores
        union all select regexp_matches(coalesce(image_url, '') || ' ' || coalesce(extra_images::text, ''), '/([^/ "?,}]+)\.(?:webp|jpe?g|png)', 'g') from products
        union all select regexp_matches(image_url, '/([^/ "?]+)\.(?:webp|jpe?g|png)', 'g') from order_items where image_url is not null
        union all select regexp_matches(avatar_url, '/([^/ "?]+)\.(?:webp|jpe?g|png)', 'g') from profiles where avatar_url is not null) x)
    select o.name::text from storage.objects o join backup_files f on f.name = o.name
     where o.bucket_id = 'images' and o.created_at < now() - interval '7 days'
       and not exists (select 1 from used u where u.b = regexp_replace(regexp_replace(o.name, '^.*/', ''), '(-t)?(-s)?\.[a-z0-9]+$', ''))
     order by o.name limit $1 $q$ using p_limit;
end $$;
revoke execute on function backup_images(integer), unused_images(integer), refresh_couriers(uuid), store_courier_ok(uuid) from public, anon, authenticated;
grant execute on function backup_images(integer), unused_images(integer) to service_role;
grant all on backup_tickets, backup_files, backup_log to service_role;

CREATE OR REPLACE FUNCTION public.backup_tables()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select array_agg(c.relname::text order by c.relname) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname not in ('districts', 'mahallas', 'regions', 'notify_config', 'tg_codes', 'tg_rings', 'order_ips', 'push_devices', 'push_orders', 'find_attempts', 'backup_tickets')
$function$;
CREATE OR REPLACE FUNCTION public.clean_old_logs()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from client_errors where last_at < now() - interval '30 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  delete from inventory_logs where created_at < now() - interval '60 days';
  delete from audit_logs where created_at < now() - interval '1 year';
  delete from alert_tests where at < now() - interval '7 days';
  delete from find_attempts where at < now() - interval '1 day';
  delete from push_orders p using orders o where o.id = p.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from order_chats c using orders o where o.id = c.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from push_devices d where d.user_id is null and d.updated_at < now() - interval '60 days' and not exists (select 1 from push_orders p where p.endpoint = d.endpoint);
  -- 074: shaxsiy ma'lumot 1 yil saqlanadi. Zakaz va summasi hisobot uchun qoladi, ismi, telefoni va manzili o'chadi
  update orders set customer_name = '—', customer_phone = '', address = '—', landmark = '', comment = '', mfy = '', cust_lat = store_lat, cust_lng = store_lng, distance_km = 0
   where status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and customer_phone <> '' and created_at < now() - interval '1 year';
  delete from courier_applications where status <> 'NEW' and created_at < now() - interval '1 year';
  delete from phone_flags where created_at < now() - interval '1 year';
  delete from order_codes c using orders o where o.id = c.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '30 days';
  delete from backup_tickets where at < now() - interval '1 day';
  delete from backup_log where at < now() - interval '60 days';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $function$;
CREATE OR REPLACE FUNCTION public.place_order_once(p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r json; v_id bigint;
begin
  if p_key is null then raise exception 'Buyurtma kaliti yo''q' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('key:' || p_key::text, 0));
  select id into v_id from orders where tracking_token = p_key;
  if v_id is not null then return json_build_object('id', v_id, 'token', p_key); end if;

  if jsonb_typeof(p_items) = 'array' then
    if jsonb_array_length(p_items) > 200 then raise exception 'Savatda juda ko''p mahsulot' using errcode = 'P0001'; end if;
    perform 1 from products
      where id in (select (e->>'product_id')::uuid from jsonb_array_elements(p_items) e) and store_id = p_store_id
      order by id for update;
  end if;
  r := place_order(p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup);
  v_id := (r->>'id')::bigint;
  update orders set tracking_token = p_key where id = v_id;
  return json_build_object('id', v_id, 'token', p_key);
end $function$;
CREATE OR REPLACE FUNCTION public.text_limits()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_table_name = 'orders' then
    if char_length(new.customer_name) > 80 then raise exception 'Ism 80 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.address) > 300 or char_length(coalesce(new.landmark, '')) > 300 or char_length(coalesce(new.mfy, '')) > 120 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.comment, '')) > 500 then raise exception 'Izoh 500 belgidan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'products' then
    if char_length(new.description) > 1000 then raise exception 'Mahsulot tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.unit) > 40 or char_length(new.category) > 60 then raise exception 'O''lchov yoki bo''lim nomi juda uzun' using errcode = 'P0001'; end if;
    if new.price > 100000000 or coalesce(new.old_price, 0) > 100000000 then raise exception 'Narx 100 000 000 so''mdan oshmasin' using errcode = 'P0001'; end if;
    if new.stock > 1000000 then raise exception 'Zaxira 1 000 000 dan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'stores' then
    if char_length(coalesce(new.description, '')) > 1000 then raise exception 'Do''kon tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.address, '')) > 300 or char_length(coalesce(new.landmark, '')) > 300 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.product_extras()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.prep_minutes is not null and new.prep_minutes not between 0 and 180 then
    raise exception 'Tayyor bo''lish vaqti 1 dan 180 daqiqagacha bo''lsin' using errcode = 'P0001';
  end if;
  new.extra_images := coalesce(new.extra_images, '[]'::jsonb);
  if jsonb_typeof(new.extra_images) <> 'array' then raise exception 'Rasmlar noto''g''ri yuborildi' using errcode = 'P0001'; end if;
  if jsonb_array_length(new.extra_images) > 2 then raise exception 'Bitta mahsulotga ko''pi bilan 3 ta rasm qo''yiladi' using errcode = 'P0001'; end if;
  if coalesce(new.image_url, '') = '' and jsonb_array_length(new.extra_images) > 0 then
    new.image_url := new.extra_images->>0;
    new.extra_images := new.extra_images - 0;
  end if;
  return new;
end $function$;

select refresh_couriers();
