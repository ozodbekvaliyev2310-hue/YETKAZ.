-- 088 (2-yanvar 2027): Yandex o'rniga o'z xaritamiz (Leaflet + OpenStreetMap). Mijoz uyini belgilaydi yoki zakazni manzilsiz yuboradi,
-- kuryer yetib borgach nuqtani tasdiqlaydi yoki to'g'rilaydi, keyingi zakazda o'sha aniq joy chiqadi.
alter table orders add column if not exists point_name text,   -- xaritadagi manzil nomi (topilmasa bo'sh)
  add column if not exists point_src text,                     -- gps: ruxsat bilan topildi, qol: qo'lda belgilandi, kuryer: kuryer qo'ydi, oldin: avvalgi tasdiqlangan joy
  add column if not exists point_ok_at timestamptz,            -- kuryer tasdiqlagan vaqt
  add column if not exists no_address boolean not null default false; -- mijoz "do'kon qo'ng'iroq qilsin" dedi
revoke select (point_lat, point_lng, point_name, point_src, point_ok_at) on orders from anon, authenticated;
grant select (no_address) on orders to anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_point_src_chk') then
    alter table orders add constraint orders_point_src_chk check (point_src is null or point_src in ('gps', 'qol', 'kuryer', 'oldin'));
  end if;
end $$;

/* Kuryer tasdiqlagan joylar: raqam + mahalla bo'yicha. To'g'ridan hech kim o'qimaydi; raqamni bilgan begona odamga ham ko'rsatilmaydi */
create table if not exists customer_points (
  phone text not null, region_id text not null, district text not null, mfy text not null,
  lat double precision not null, lng double precision not null, name text, order_id bigint, updated_at timestamptz not null default now(),
  primary key (phone, region_id, district, mfy));
alter table customer_points enable row level security;
revoke all on customer_points from public, anon, authenticated;

/* Zakaz: sayt avval nuqtani aytadi, keyin odatdagi place_order_proof ishlaydi */
create or replace function place_order_map(p_point jsonb, p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false, p_tokens uuid[] default '{}')
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  perform set_config('yetkaz.point', coalesce(p_point::text, ''), true);
  return place_order_proof(p_key, p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup, p_tokens);
end $$;

create or replace function order_point_set() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare d record; v jsonb; v_name text;
begin
  new.point_lat := null; new.point_lng := null; new.point_name := null; new.point_src := null; new.point_ok_at := null; new.no_address := false;
  if new.pickup then return new; end if;
  select lat, lng into d from districts where region_id = new.region_id and name = new.district;
  if not found then return new; end if;
  if (select geo_enabled from stores where id = new.store_id) then
    begin v := nullif(current_setting('yetkaz.point', true), '')::jsonb; exception when others then v := null; end;
    if coalesce(v->>'src', '') <> 'yoq' and new.cust_lat between 37 and 46 and new.cust_lng between 55.5 and 73.5
       and not (abs(new.cust_lat - d.lat) < 0.00001 and abs(new.cust_lng - d.lng) < 0.00001)
       and not (abs(new.cust_lat - 40.3842) < 0.00001 and abs(new.cust_lng - 71.7843) < 0.00001) then
      new.point_lat := new.cust_lat; new.point_lng := new.cust_lng;
      if v is not null then
        v_name := nullif(left(trim(regexp_replace(coalesce(v->>'name', ''), '\s+', ' ', 'g')), 200), '');
        new.point_name := v_name;
        new.point_src := case when v->>'src' in ('gps', 'qol', 'oldin') then v->>'src' else 'qol' end;
        new.address := coalesce(v_name, 'Xaritada belgilangan');
      end if;
    elsif v is not null then
      new.no_address := true; new.address := 'Manzil aytilmagan';
    end if;
  end if;
  new.cust_lat := d.lat; new.cust_lng := d.lng;
  new.distance_km := round(haversine_km(new.store_lat, new.store_lng, d.lat, d.lng)::numeric, 2);
  return new;
end $$;

/* Shu zakazni ko'rishga haqqi bormi: do'kon, sotuvchi, zakaz kuryeri (olinmagan bo'lsa do'kon kuryerlari). Faqat faol zakaz; admin doim */
create or replace function order_map(p_ids bigint[]) returns table(id bigint, lat double precision, lng double precision, name text, src text, sure boolean) language sql stable security definer set search_path to 'public' as $$
  with me as (select live_uid() as uid, my_own_store() as own, coalesce(is_admin(), false) as adm, auth_role() as role, my_store_ids() as st, my_courier_store_ids() as kst)
  select o.id, coalesce(c.lat, o.point_lat), coalesce(c.lng, o.point_lng), case when c.lat is null then o.point_name else coalesce(c.name, o.point_name) end,
         case when o.point_lat is null then 'kuryer' else o.point_src end, o.point_ok_at is not null or c.lat is not null
    from me, orders o join stores s on s.id = o.store_id
    -- shu raqamning shu mahalladagi tasdiqlangan joyi: nuqta qo'yilmagan bo'lsa yoki 150 metr ichida bo'lsa, tasdiqlangani aniqroq
    left join lateral (select p.lat, p.lng, p.name from customer_points p
       where s.geo_enabled and not o.pickup and o.point_ok_at is null and p.phone = o.customer_phone and p.region_id = o.region_id and p.district = o.district and p.mfy = o.mfy
         and (o.point_lat is null or haversine_km(p.lat, p.lng, o.point_lat, o.point_lng) < 0.15)) c on true
   where o.id = any (p_ids[1:1000]) and (o.point_lat is not null or c.lat is not null) and me.uid is not null and (
    me.adm or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (
         o.store_id = me.own or o.store_id = any (me.st)
      or (me.role = 'courier' and (o.courier_id = me.uid or (o.courier_id is null and not o.pickup and o.store_id = any (me.kst)))))))
$$;

/* Kuryer yetib bordi: nuqta tasdiqlanadi yoki to'g'rilangani saqlanadi */
create or replace function courier_point_ok(p_order bigint, p_lat double precision, p_lng double precision, p_name text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; d record; v_uid uuid := live_uid(); v_km double precision; v_name text := nullif(left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 200), '');
begin
  if v_uid is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.courier_id is distinct from v_uid or o.pickup then raise exception 'Bu buyurtma sizda emas' using errcode = 'P0001'; end if;
  if o.status <> 'KURYERDA' then raise exception 'Joyni yetib borganda tasdiqlaysiz' using errcode = 'P0001'; end if;
  if not exists (select 1 from stores where id = o.store_id and geo_enabled) and o.point_lat is null then raise exception 'Bu do''konda xarita yoqilmagan' using errcode = 'P0001'; end if;
  select lat, lng into d from districts where region_id = o.region_id and name = o.district;
  if p_lat is null or p_lng is null or p_lat <> p_lat or p_lng <> p_lng or haversine_km(d.lat, d.lng, p_lat, p_lng) > 120 then raise exception 'Nuqta mijozning tumanidan juda uzoqda' using errcode = 'P0001'; end if;
  v_km := case when o.point_lat is null then null else haversine_km(o.point_lat, o.point_lng, p_lat, p_lng) end;
  v_name := coalesce(v_name, case when v_km < 0.03 then o.point_name end);
  update orders set point_lat = p_lat, point_lng = p_lng, point_name = v_name, point_src = coalesce(point_src, 'kuryer'), point_ok_at = now() where id = o.id;
  if o.customer_phone <> '' then
    insert into customer_points(phone, region_id, district, mfy, lat, lng, name, order_id) values (o.customer_phone, o.region_id, o.district, o.mfy, p_lat, p_lng, v_name, o.id)
      on conflict (phone, region_id, district, mfy) do update set lat = excluded.lat, lng = excluded.lng, name = excluded.name, order_id = excluded.order_id, updated_at = now();
  end if;
  perform log_audit('Kuryer', '#' || o.id || ': joy tasdiqlandi' || case when v_km >= 0.01 then ' (' || round(v_km * 1000) || ' m to''g''rilandi)' else '' end);
end $$;

/* Mijozning o'z telefoni: shu telefondan berilgan (kaliti bor) zakazlarda kuryer tasdiqlagan joylar */
create or replace function my_sure_points(p_tokens uuid[]) returns table(region_id text, district text, mfy text, lat double precision, lng double precision, name text) language sql stable security definer set search_path to 'public' as $$
  select distinct on (o.region_id, o.district, o.mfy) o.region_id, o.district, o.mfy, o.point_lat, o.point_lng, o.point_name
    from orders o where o.tracking_token = any (p_tokens[1:60]) and o.point_ok_at is not null and o.point_lat is not null and o.status = 'YETKAZILDI'
   order by o.region_id, o.district, o.mfy, o.point_ok_at desc
$$;

/* Manzilsiz zakaz: qo'ng'iroqda aytilgan manzil yoziladi */
create or replace function order_address_add(p_order bigint, p_address text) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_uid uuid := live_uid(); v text := trim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g'));
begin
  select * into o from orders where id = p_order for update;
  if not found or v_uid is null or not (coalesce(is_admin(), false) or o.store_id = my_own_store() or o.store_id = any (my_store_ids())
       or (auth_role() = 'courier' and (o.courier_id = v_uid or (o.courier_id is null and o.store_id = any (my_courier_store_ids()))))) then
    raise exception 'Bu buyurtma sizga tegishli emas' using errcode = 'P0001'; end if;
  if not o.no_address or o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') then raise exception 'Bu zakazda manzil bor' using errcode = 'P0001'; end if;
  if char_length(v) < 3 then raise exception 'Mijoz aytgan manzilni yozing' using errcode = 'P0001'; end if;
  update orders set address = left(v, 200), no_address = false where id = o.id;
  perform log_audit('Xodim', '#' || o.id || ': manzil yozildi');
end $$;

create or replace function admin_set_geo(p_store uuid, p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_name text;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  update stores set geo_enabled = coalesce(p_on, false) where id = p_store returning name into v_name;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', v_name || ': lokatsiya ' || case when p_on then 'yoqildi' else 'o''chirildi' end);
end $$;

do $m$
declare r record; d text; n int;
begin
  for r in select * from (values
    ('address_guard', 'if new.address ~* ''uy raqamsiz'' and', 'if new.no_address or new.point_src is not null then return new; end if; -- 088: xaritadan yoki qo''ng''iroq bilan
    if new.address ~* ''uy raqamsiz'' and'),
    ('order_needs_call', 'and (not o.phone_ok or', 'and (o.no_address or not o.phone_ok or'),
    ('orders_gap', 'or (not new.pickup and not o.pickup and', 'or (not new.pickup and not o.pickup and new.address not in (''Xaritada belgilangan'', ''Manzil aytilmagan'') and'),
    ('clean_old_logs', 'point_lat = null, point_lng = null', 'point_lat = null, point_lng = null, point_name = null, point_src = null, point_ok_at = null'),
    ('clean_old_logs', '  delete from phone_flags where', '  delete from customer_points where updated_at < now() - interval ''1 year'';
  delete from phone_flags where'),
    ('delete_my_account', '  delete from courier_applications where user_id', '  delete from customer_points where me.phone <> '''' and phone = me.phone;
  delete from courier_applications where user_id'),
    ('track_order', '- ''point_lat'' - ''point_lng'' -', '- ''point_lat'' - ''point_lng'' - ''point_name'' - ''point_src'' - ''point_ok_at'' -')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '088: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

revoke all on function order_map(bigint[]), courier_point_ok(bigint, double precision, double precision, text), my_sure_points(uuid[]), order_address_add(bigint, text), order_point_set(), admin_set_geo(uuid, boolean),
  place_order_map(jsonb, uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean, uuid[]) from public, anon, authenticated;
grant execute on function order_map(bigint[]), courier_point_ok(bigint, double precision, double precision, text), order_address_add(bigint, text), admin_set_geo(uuid, boolean) to authenticated;
grant execute on function my_sure_points(uuid[]), place_order_map(jsonb, uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean, uuid[]) to anon, authenticated;

-- Yandex kaliti endi kerak emas (hech qachon yozilmagan)
alter table settings drop column if exists yandex_key;
