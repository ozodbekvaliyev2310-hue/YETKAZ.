-- 087 (1-yanvar 2027): mijoz joylashuvi xaritada. Do'konma-do'kon: admin yoqadi, standart holat — o'chirilgan.
-- Nuqta alohida ustunda turadi (point_lat/point_lng), uni to'g'ridan-to'g'ri hech kim o'qiy olmaydi: order_points() faqat zakaz faol paytda beradi.
alter table stores add column if not exists geo_enabled boolean not null default false;
grant select (geo_enabled) on stores to anon, authenticated;
alter table settings add column if not exists yandex_key text; -- brauzerda ochiq turadigan JavaScript API kaliti (sayt nomi bilan cheklanadi)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'settings_yandex_key_chk') then
    alter table settings add constraint settings_yandex_key_chk check (yandex_key is null or yandex_key ~ '^[0-9A-Za-z-]{20,80}$');
  end if;
end $$;
grant select (yandex_key), update (yandex_key) on settings to authenticated;
grant select (yandex_key) on settings to anon;
alter table orders add column if not exists point_lat double precision, add column if not exists point_lng double precision; -- bo'sh: nuqta qo'yilmagan
revoke select (point_lat, point_lng) on orders from anon, authenticated; -- oldingi fayllar qayta yurgizilsa ham yopiq qoladi

/* Yangi zakaz: nuqta faqat lokatsiya yoqilgan do'konda saqlanadi. cust_lat/cust_lng hozirgidek tuman markazi bo'lib qoladi */
create or replace function order_point_set() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare d record;
begin
  new.point_lat := null; new.point_lng := null;
  if new.pickup then return new; end if;
  select lat, lng into d from districts where region_id = new.region_id and name = new.district;
  if not found then return new; end if;
  if (select geo_enabled from stores where id = new.store_id)
     and new.cust_lat between 37 and 46 and new.cust_lng between 55.5 and 73.5
     and not (abs(new.cust_lat - d.lat) < 0.00001 and abs(new.cust_lng - d.lng) < 0.00001)
     and not (abs(new.cust_lat - 40.3842) < 0.00001 and abs(new.cust_lng - 71.7843) < 0.00001) then
    new.point_lat := new.cust_lat; new.point_lng := new.cust_lng;
  end if;
  new.cust_lat := d.lat; new.cust_lng := d.lng;
  new.distance_km := round(haversine_km(new.store_lat, new.store_lng, d.lat, d.lng)::numeric, 2);
  return new;
end $$;
create or replace trigger orders_a_point_trg before insert on orders for each row execute function order_point_set();

/* Nuqta: zakaz faol paytda shu zakaz bilan ishlayotganlarga. Yetkazilgach yoki yopilgach — faqat admin */
create or replace function order_points(p_ids bigint[]) returns table(id bigint, lat double precision, lng double precision) language sql stable security definer set search_path to 'public' as $$
  with me as (select live_uid() as uid, my_own_store() as own, coalesce(is_admin(), false) as adm, auth_role() as role, my_store_ids() as st, my_courier_store_ids() as kst)
  select o.id, o.point_lat, o.point_lng from orders o, me where o.id = any (p_ids[1:1000]) and o.point_lat is not null and me.uid is not null and (
    me.adm or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (
         o.store_id = me.own or o.store_id = any (me.st)
      or (me.role = 'courier' and (o.courier_id = me.uid or (o.courier_id is null and not o.pickup and o.store_id = any (me.kst)))))))
$$;

/* Faqat super admin yoqadi */
create or replace function admin_set_geo(p_store uuid, p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_name text;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_on and not exists (select 1 from settings where id = 1 and yandex_key is not null) then raise exception 'Avval Yandex xarita kalitini saqlang' using errcode = 'P0001'; end if;
  update stores set geo_enabled = coalesce(p_on, false) where id = p_store returning name into v_name;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', v_name || ': lokatsiya ' || case when p_on then 'yoqildi' else 'o''chirildi' end);
end $$;

do $m$
declare r record; d text; n int;
begin
  for r in select * from (values
    -- lokatsiya yoqilgan do'konda mo'ljal majburiy emas
    ('address_guard', 'if new.pickup then return new; end if;', 'if new.pickup then return new; end if;
    if new.address ~* ''uy raqamsiz'' and char_length(trim(new.address)) >= 3 and (select geo_enabled from stores where id = new.store_id) then return new; end if; -- 087'),
    ('clean_old_logs', 'cust_lng = store_lng, distance_km = 0', 'cust_lng = store_lng, distance_km = 0, point_lat = null, point_lng = null'),
    ('track_order', '- ''held'' - ''find_token''', '- ''held'' - ''point_lat'' - ''point_lng'' - ''find_token'''),
    ('track_order', '    ''view'', v_view,', '    -- 087: mijoz o''z nuqtasini zakaz faol paytda ko''radi
    ''point'', case when not v_view and o.point_lat is not null and o.status in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'', ''KURYERDA'') and (auth.uid() is null or o.courier_id is distinct from auth.uid())
      then json_build_object(''lat'', o.point_lat, ''lng'', o.point_lng) end,
    ''view'', v_view,')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '087: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;
revoke all on function order_point_set(), order_points(bigint[]), admin_set_geo(uuid, boolean) from public, anon, authenticated;
grant execute on function order_points(bigint[]), admin_set_geo(uuid, boolean) to authenticated;
