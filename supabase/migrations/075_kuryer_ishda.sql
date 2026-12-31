-- 075 (31-dekabr): kuryer "Ishdaman / Dam olaman", "Men ololmayman" (zakaz boshqalarda qoladi), kodsiz topshirish egasiga aytiladi,
-- yo'ldagi zakazni sotuvchi yopa olmaydi, qo'ng'iroq faqat isbotlangan telefonga shart emas, bonusni do'kon tiklaydi

/* 1. Kuryer ishda yoki dam olyapti. Hisob bitta, telefon ko'p bo'lishi mumkin: botda har telefon o'zi, panelda hisobning hammasi */
alter table profiles add column if not exists resting_at timestamptz;
alter table tg_links add column if not exists off_at timestamptz;
alter table stores add column if not exists courier_rest boolean not null default false; -- ulangan, lekin hammasi dam olyapti
alter table orders add column if not exists phone_ok boolean not null default false;
alter table orders add column if not exists bonus_ok boolean not null default false;
create table if not exists order_declines (order_id bigint not null references orders(id) on delete cascade, who text not null, at timestamptz not null default now(), primary key (order_id, who));
create table if not exists rest_told (store_id uuid primary key references stores(id) on delete cascade, at timestamptz not null default now());
alter table order_declines enable row level security; alter table rest_told enable row level security;
revoke all on order_declines, rest_told from anon, authenticated;
grant all on order_declines, rest_told to service_role;

create or replace function store_couriers(p_store uuid) returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select p.id from stores s join profiles p on p.role = 'courier'
     and (p.store_id = s.id or (p.store_id is null and p.region_id = s.region_id and store_needs_platform_courier(s.id)))
   where s.id = p_store
$$;
create or replace function store_courier_ok(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from store_couriers(p_store) c(id) join profiles p on p.id = c.id
                  where p.resting_at is null
                    and (exists (select 1 from tg_links l where l.user_id = p.id and l.off_at is null) or exists (select 1 from push_devices d where d.user_id = p.id)))
$$;
create or replace function store_courier_linked(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from store_couriers(p_store) c(id) where exists (select 1 from tg_links l where l.user_id = c.id) or exists (select 1 from push_devices d where d.user_id = c.id))
$$;
create or replace function refresh_couriers(p_store uuid default null) returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int; r record;
begin
  n := 0;
  for r in select x.id, x.ok, not x.ok and store_courier_linked(x.id) as rest, x.courier_ready, x.courier_rest
             from (select s.id, s.courier_ready, s.courier_rest, store_courier_ok(s.id) as ok from stores s where case when p_store is null then s.status = 'APPROVED' else s.id = p_store end) x loop
    if r.ok is distinct from r.courier_ready or r.rest is distinct from r.courier_rest then
      update stores set courier_ready = r.ok, courier_rest = r.rest where id = r.id;
      n := n + 1;
    end if;
    if r.ok then delete from rest_told where store_id = r.id; end if;
  end loop;
  return n;
end $$;
create or replace function courier_link_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid; u uuid[] := '{}';
begin
  if tg_table_name = 'profiles' then
    if tg_op <> 'INSERT' then u := u || old.store_id; end if;
    if tg_op <> 'DELETE' then u := u || new.store_id; end if;
  else
    -- Telegramini ulagan kuryer ishga tayyor
    if tg_table_name = 'tg_links' and tg_op = 'INSERT' then update profiles set resting_at = null where id = new.user_id and role = 'courier' and resting_at is not null; end if;
    if tg_op <> 'INSERT' then u := u || (select store_id from profiles where id = old.user_id and role = 'courier'); end if;
    if tg_op <> 'DELETE' then u := u || (select store_id from profiles where id = new.user_id and role = 'courier'); end if;
  end if;
  foreach v in array array(select distinct x from unnest(u) x where x is not null) loop perform refresh_couriers(v); end loop;
  return null;
end $$;
create or replace trigger profiles_courier_trg after insert or delete or update of role, store_id, resting_at on profiles for each row execute function courier_link_changed();

create or replace function set_duty(p_user uuid, p_on boolean, p_chat bigint default null) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ish:' || p_user::text, 0));
  if p_on then
    if p_chat is not null then update tg_links set off_at = null where user_id = p_user and chat_id = p_chat and off_at is not null;
    elsif not exists (select 1 from tg_links where user_id = p_user and off_at is null) then update tg_links set off_at = null where user_id = p_user; end if;
    update profiles set resting_at = null where id = p_user and resting_at is not null;
  elsif p_chat is not null and exists (select 1 from tg_links where user_id = p_user and chat_id <> p_chat and off_at is null) then
    update tg_links set off_at = now() where user_id = p_user and chat_id = p_chat and off_at is null; -- hamkasbi ishda: faqat shu telefon jim
  else
    update tg_links set off_at = now() where user_id = p_user and off_at is null;
    update profiles set resting_at = now() where id = p_user and resting_at is null;
  end if;
end $$;
/* Panel: null — faqat holatini so'raydi */
create or replace function courier_duty(p_on boolean default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare v uuid := live_uid();
begin
  if not exists (select 1 from profiles where id = v and role = 'courier') then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  if p_on is not null then
    perform set_duty(v, p_on);
    perform log_audit('Kuryer', (select coalesce(full_name, '') from profiles where id = v) || case when p_on then ': ishda' else ': dam olyapti' end);
  end if;
  return (select json_build_object('on', p.resting_at is null, 'chats', (select count(*) from tg_links l where l.user_id = p.id),
            'open', coalesce((select courier_ready from stores s where s.id = p.store_id), true)) from profiles p where p.id = v);
end $$;
/* Bot: shu chat ulangan kuryer hisoblari */
create or replace function bot_duty(p_chat bigint, p_on boolean default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  if p_on is not null then
    for r in select p.id from tg_links l join profiles p on p.id = l.user_id where l.chat_id = p_chat and p.role = 'courier' order by p.id loop perform set_duty(r.id, p_on, p_chat); end loop;
  end if;
  return (select json_build_object('courier', count(*) > 0, 'on', coalesce(bool_or(p.resting_at is null and l.off_at is null), false),
            'closed', coalesce(array_agg(s.name order by s.name) filter (where s.id is not null and s.status = 'APPROVED' and not s.courier_ready), '{}'))
            from tg_links l join profiles p on p.id = l.user_id and p.role = 'courier' left join stores s on s.id = p.store_id where l.chat_id = p_chat);
end $$;
/* Do'kon ochiq, kuryeri esa dam olyapti: egasiga va kuryerga 8 soatda bir marta aytiladi */
create or replace function tell_resting() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  for r in select s.id from stores s left join rest_told t on t.store_id = s.id
            where s.status = 'APPROVED' and s.courier_rest and not s.courier_ready and s.delivery_fee is not null and coalesce(s.plan_paid_until, '-infinity') > now()
              and store_open_at(s.schedule, s.is_open) and (t.at is null or t.at < now() - interval '8 hours') limit 200 loop
    insert into rest_told(store_id) values (r.id) on conflict (store_id) do update set at = now();
    perform notify_call(jsonb_build_object('event', 'rest', 'store_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;
create or replace function rest_chats(p_store uuid) returns bigint[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct l.chat_id), '{}') from store_couriers(p_store) c(id) join profiles p on p.id = c.id join tg_links l on l.user_id = p.id where p.resting_at < now() - interval '5 minutes'
$$;

/* 2. "Men ololmayman": u: hisob, c: Telegram, p: telefon. Hisobda bitta odam bo'lsa hammasi jim bo'ladi */
create or replace function courier_quiet(p_user uuid, p_order bigint, p_chat bigint, p_endpoint text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from profiles where id = p_user and resting_at is not null)
      or exists (select 1 from tg_links where user_id = p_user and chat_id = p_chat and off_at is not null)
      or exists (select 1 from order_declines where order_id = p_order and who in ('u:' || p_user, coalesce('c:' || p_chat, '-'), coalesce('p:' || md5(p_endpoint), '-')))
$$;
create or replace function store_seller_chats(p_store uuid) returns bigint[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct l.chat_id), '{}') from tg_links l join profiles p on p.id = l.user_id where p.store_id = p_store and p.role = 'manager'
$$;
/* Zakazni hali ola oladigan kuryerlar soni */
create or replace function couriers_left(p_order bigint) returns integer language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from (
    select 'c' || l.chat_id from orders o cross join lateral store_couriers(o.store_id) c(id) join tg_links l on l.user_id = c.id where o.id = p_order and not courier_quiet(c.id, o.id, l.chat_id, null)
    union select 'p' || d.endpoint from orders o cross join lateral store_couriers(o.store_id) c(id) join push_devices d on d.user_id = c.id where o.id = p_order and not courier_quiet(c.id, o.id, null, d.endpoint)) x
$$;
create or replace function decline_core(p_order bigint, p_user uuid, p_chat bigint, p_endpoint text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; n int; v_left int;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.pickup or o.courier_id is not null or o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki u yopilgan' using errcode = 'P0001';
  end if;
  insert into order_declines(order_id, who)
    select o.id, w from unnest(array['c:' || p_chat, 'p:' || md5(p_endpoint), case when (select count(*) from tg_links where user_id = p_user) <= 1 then 'u:' || p_user end]) w where w is not null
    on conflict do nothing;
  get diagnostics n = row_count;
  v_left := couriers_left(o.id);
  if n > 0 then
    perform log_audit('Kuryer', coalesce((select full_name from profiles where id = p_user), '') || ' #' || o.id || ' ni ololmasligini aytdi');
    perform notify_call(jsonb_build_object('event', 'declined', 'order_id', o.id, 'status', o.status));
  end if;
  return json_build_object('ok', true, 'left', v_left);
end $$;
create or replace function courier_decline(p_order_id bigint, p_endpoint text default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare v uuid := live_uid(); v_store uuid;
begin
  select store_id into v_store from orders where id = p_order_id;
  if v is null or v_store is null or not coalesce(courier_can_take(v_store), false) then raise exception 'Bu buyurtma sizga tegishli emas (boshqa do''kon yoki hudud)' using errcode = 'P0001'; end if;
  return decline_core(p_order_id, v, null, (select endpoint from push_devices where endpoint = p_endpoint and user_id = v));
end $$;
create or replace function bot_decline(p_chat bigint, p_order bigint) returns json language plpgsql security definer set search_path to 'public' as $$
declare v uuid; r json;
begin
  select p.id into v from orders o join profiles p on p.role = 'courier' and p.store_id = o.store_id join tg_links l on l.user_id = p.id and l.chat_id = p_chat where o.id = p_order limit 1;
  if v is null then return json_build_object('ok', false, 'why', 'begona'); end if;
  begin r := decline_core(p_order, v, p_chat, null);
  exception when sqlstate 'P0001' then return json_build_object('ok', false, 'why', 'xato', 'text', sqlerrm); end;
  delete from tg_rings where order_id = p_order and chat_id = p_chat; -- javob yozilgan xabar o'chib ketmasin
  return r;
end $$;

/* 4. Bonusni tiklash: do'kon mijozning yangi telefonidan kelgan zakazni tasdiqlaydi, eski zakazlari shu telefonga sanaladi */
create or replace function bonus_vouched(p_store uuid, p_phone text, p_tokens uuid[]) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from orders o where o.store_id = p_store and o.customer_phone = p_phone and o.bonus_ok and (o.tracking_token = any (p_tokens) or (auth.uid() is not null and o.customer_id = auth.uid())))
$$;
create or replace function bonus_lost(p_ids bigint[]) returns json language sql stable security definer set search_path to 'public' as $$
  select coalesce(json_object_agg(o.id, x.n), '{}'::json) from orders o join stores s on s.id = o.store_id and s.loyalty_every is not null
    cross join lateral (select loyalty_count(o.store_id, o.customer_phone) - (case when o.status = 'YETKAZILDI' then 1 else 0 end) as n) x
   where o.id = any (p_ids[1:200]) and not o.phone_ok and not o.bonus_ok and o.bonus_pct is null and o.status not in ('BEKOR', 'RAD_ETILDI', 'AWAITING_PAYMENT') and x.n > 0 and is_store_seller(o.store_id)
$$;
create or replace function restore_bonus(p_order_id bigint) returns integer language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR', 'RAD_ETILDI', 'AWAITING_PAYMENT') then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  update orders set bonus_ok = true where id = o.id;
  perform log_audit('Do''kon', '#' || o.id || ': mijozning bonus hisobi yangi telefoniga tiklandi');
  return loyalty_count(o.store_id, o.customer_phone);
end $$;

/* 3. O'zgargan funksiyalar */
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

  v_proof := coalesce(nullif(current_setting('yetkaz.proof', true), ''), '{}')::uuid[];
  -- Doimiy mijozga bonus: promokod bilan qo'shilmaydi, kattarog'i olinadi (teng bo'lsa promokod — bonus keyingisiga qoladi)
  if v_store.loyalty_every is not null then
    perform pg_advisory_xact_lock(hashtextextended('bonus:' || v_store.id::text || v_phone, 0));
    -- 074: faqat shu telefondan (kaliti bor) yoki shu hisobdan berilgan zakazlar sanaladi: begona raqam bonusini ishlatib bo'lmaydi
    select coalesce(max(b.id), 0) into v_from from orders b where b.store_id = v_store.id and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
    if (select count(*) from orders c where c.store_id = v_store.id and c.customer_phone = v_phone and c.status = 'YETKAZILDI' and c.id > v_from
          and (c.tracking_token = any (v_proof) or (v_uid is not null and c.customer_id = v_uid) or bonus_vouched(v_store.id, v_phone, v_proof))) >= v_store.loyalty_every - 1 then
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
                    promo_code = v_code, bonus_pct = v_bonus_pct,
                    -- 075: raqam shu telefonniki: shu telefondan (yoki hisobdan) berilgan zakazi yetkazilgan
                    phone_ok = exists (select 1 from orders d where d.customer_phone = v_phone and d.status = 'YETKAZILDI' and (d.tracking_token = any (v_proof) or (v_uid is not null and d.customer_id = v_uid)))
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
         or (not o.pickup and o.status = 'ON_THE_WAY' and (p_status = 'RAD_ETILDI' or (p_status = 'YETKAZILDI' and o.courier_id is null)));
    -- 075: zakaz kuryerda bo'lsa, uni faqat kuryer kod bilan topshiradi
    if not o.pickup and o.status = 'ON_THE_WAY' and p_status = 'YETKAZILDI' and o.courier_id is not null and o.courier_id is distinct from auth.uid() then
      raise exception 'Zakaz kuryerda: uni kuryer mijozdagi kod bilan topshiradi. Kuryer topshirmasa, avval “Kuryerni almashtirish”ni bosing' using errcode = 'P0001';
    end if;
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

  -- 075: kuryerdan olingan zakazni do'kon kodsiz yopdi: egasi bilib turadi
  if v_label = 'Do''kon' and not o.pickup and p_status = 'YETKAZILDI' and exists (select 1 from order_events e where e.order_id = o.id and e.note ~ '^Kuryer (almashtirildi|voz kechdi)')
     and exists (select 1 from order_codes where order_id = o.id and how is null) then
    update order_codes set how = 'kodsiz' where order_id = o.id;
    update orders set no_code = true where id = o.id;
    if auth.uid() is distinct from (select owner_id from stores where id = o.store_id) then perform notify_call(jsonb_build_object('event', 'nocode', 'order_id', o.id, 'status', 'YETKAZILDI')); end if;
  end if;
  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;
create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; c order_codes%rowtype; v_no boolean := false;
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
    if coalesce(p_nocode, false) then update orders set no_code = true where id = o.id; v_no := true; end if;
  end if;
  perform set_config('yetkaz.code', o.id::text, true);
  perform set_order_status(o.id, 'YETKAZILDI');
  -- 075: har kodsiz topshirish egasiga xabar bo'lib boradi
  if v_no then perform notify_call(jsonb_build_object('event', 'nocode', 'order_id', o.id, 'status', 'YETKAZILDI')); end if;
  return json_build_object('ok', true);
end $$;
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
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' - 'wait_told_at' - 'no_code' - 'phone_ok' - 'bonus_ok' from orders x where x.id = o.id),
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
    -- 075: holat xabari biror joyga boradimi (telefon yoki Telegram)
    'told', exists (select 1 from push_orders po where po.order_id = o.id) or exists (select 1 from order_chats oc where oc.order_id = o.id)
         or (o.customer_id is not null and (exists (select 1 from tg_links l where l.user_id = o.customer_id) or exists (select 1 from push_devices d where d.user_id = o.customer_id))),
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $function$;
CREATE OR REPLACE FUNCTION public.nag_stuck()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  perform refresh_couriers(); -- 074: ulangan-uzilgan kuryerlar daqiqada bir tekshiriladi
  perform tell_resting(); -- 075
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
CREATE OR REPLACE FUNCTION public.order_needs_call(o orders)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.call_checked_at is null
     and not (o.payment_method in ('CLICK', 'PAYME') and o.payment_status = 'PAID')
     -- 075: qo'ng'iroq faqat raqam shu telefonniki ekani isbotlangan bo'lsa shart emas (phone_ok). Raqamni bilgan begona odam o'ta olmaydi
     and (not o.phone_ok or exists (select 1 from phone_flags f where f.phone = o.customer_phone))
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
                  where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, l.chat_id, null)
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'soon' then
           -- sotuvchi yoki egasi bilan bitta Telegram bo'lsa ikki marta bormaydi
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier' and p.store_id = o.store_id and not courier_quiet(p.id, o.id, l.chat_id, null)
                    and not exists (select 1 from tg_links x join profiles y on y.id = x.user_id join stores s on s.id = o.store_id
                                     where x.chat_id = l.chat_id and (y.id = s.owner_id or (y.store_id = s.id and y.role = 'manager'))))
         when p_event = 'customer' then
           array(select l.chat_id from tg_links l where l.user_id = o.customer_id
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select l.chat_id from tg_links l where l.user_id = o.courier_id)
         when p_event = 'nocode' then
           coalesce((select nullif(store_chats(o.store_id, 'admin'), '{}')), store_seller_chats(o.store_id))
         when p_event = 'declined' then
           array(select x from unnest(store_chats(o.store_id, 'admin') || store_seller_chats(o.store_id)) x
                  where not exists (select 1 from order_declines d where d.order_id = o.id and d.who = 'c:' || x) group by x)
         when p_event = 'late' then
           -- 074: avval do'kon egasi; u ulanmagan bo'lsagina saytning admini
           coalesce((select nullif(store_chats(o.store_id, 'admin'), '{}')), admin_telegram_chats())
         else
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where (p_event in ('new', 'waiting', 'nocourier') and not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, l.chat_id, null)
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
       where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, null, d.endpoint) and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event = 'soon' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, null, d.endpoint) and p.store_id = o.store_id)
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       (p_event in ('new', 'waiting', 'nocourier') and d.user_id in (select p.id from profiles p join orders o on o.id = p_order
          where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, null, d.endpoint) and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id)))))
       or (p_event = 'stuck' and d.user_id = (select courier_id from orders where id = p_order))
       or (p_event in ('paid', 'refund', 'nocourier') and d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order))
       or d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event = 'nocode' then d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order)
     when p_event = 'declined' then d.user_id in (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order
         union select p.id from orders o join profiles p on p.store_id = o.store_id and p.role = 'manager' where o.id = p_order)
     when p_event = 'rest' then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'wake' then d.user_id in (select p.id from store_couriers(p_store) c(id) join profiles p on p.id = c.id where p.resting_at < now() - interval '5 minutes')
     when p_event = 'late' then case when exists (select 1 from orders o join stores s on s.id = o.store_id join tg_links l on l.user_id = s.owner_id where o.id = p_order)
            or exists (select 1 from orders o join stores s on s.id = o.store_id join push_devices x on x.user_id = s.owner_id where o.id = p_order)
       then d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order) else d.user_id in (select id from profiles where role = 'super_admin') end
     when p_event in ('app_new', 'courier_new') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;
CREATE OR REPLACE FUNCTION public.loyalty_status(p_store uuid, p_tokens uuid[] DEFAULT '{}'::uuid[], p_phone text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if v_phone is null or not (bonus_vouched(p_store, v_phone, p_tokens[1:60]) or exists (select 1 from orders o where o.store_id = p_store and o.status = 'YETKAZILDI' and o.customer_phone = v_phone
       and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid()))) then
    return json_build_object('every', s.every, 'pct', s.pct, 'left', null);
  end if;
  select coalesce(max(b.id), 0) into v_from from orders b
   where b.store_id = p_store and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
  select count(*) into n from orders o where o.store_id = p_store and o.customer_phone = v_phone and o.status = 'YETKAZILDI' and o.id > v_from
     and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid() or bonus_vouched(p_store, v_phone, p_tokens[1:60]));
  -- left = 0: hozirgi buyurtma bonusli
  return json_build_object('every', s.every, 'pct', s.pct, 'left', greatest(s.every - 1 - n, 0));
end $function$
;
CREATE OR REPLACE FUNCTION public.order_courier_chats(p_order bigint)
 RETURNS bigint[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(distinct l.chat_id), '{}') from orders o join profiles p on p.role = 'courier' and p.store_id = o.store_id join tg_links l on l.user_id = p.id where o.id = p_order and not o.pickup and not courier_quiet(p.id, o.id, l.chat_id, null)
$function$
;

/* 4. Ruxsatlar */
revoke execute on function store_couriers(uuid), store_courier_linked(uuid), set_duty(uuid, boolean, bigint), bot_duty(bigint, boolean), tell_resting(), rest_chats(uuid), courier_quiet(uuid, bigint, bigint, text), store_seller_chats(uuid),
  couriers_left(bigint), decline_core(bigint, uuid, bigint, text), bot_decline(bigint, bigint), bonus_vouched(uuid, text, uuid[]), courier_duty(boolean), courier_decline(bigint, text), bonus_lost(bigint[]), restore_bonus(bigint) from public, anon, authenticated;
grant execute on function courier_duty(boolean), courier_decline(bigint, text), bonus_lost(bigint[]), restore_bonus(bigint) to authenticated;
grant execute on function bot_duty(bigint, boolean), rest_chats(uuid), couriers_left(bigint), bot_decline(bigint, bigint), store_seller_chats(uuid) to service_role;

/* 5. So'zlar: do'konda faqat taom emas */
update plans set description = replace(replace(description, 'Ko‘proq taom', 'Ko‘proq mahsulot'), 'tagacha taom', 'tagacha mahsulot') where description ~ 'taom';

select refresh_couriers();
