-- 081 (1-yanvar 2027, egasi belgiladi): alohida hisoblar, bitta zakaz zanjiri, topshirish kodi, to'lov belgisi, soxta zakaz va bepul tarifni aldashdan himoya, tarif chekini tekshirish, referal.
alter type payment_status add value if not exists 'NAQD_OLINDI';

/* 0. Nomlar: YANGI → TASDIQLANDI → TAYYORLANMOQDA → KURYERDA → YETKAZILDI; to'lov: TOLANMADI / NAQD_OLINDI / KARTA_KELDI */
do $$
begin
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'order_status' and e.enumlabel = 'ON_THE_WAY') then
    alter type order_status rename value 'ON_THE_WAY' to 'KURYERDA';
  end if;
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'payment_status' and e.enumlabel = 'PENDING') then
    alter type payment_status rename value 'PENDING' to 'TOLANMADI';
    alter type payment_status rename value 'PAID' to 'KARTA_KELDI';
  end if;
end $$;

alter table orders add column if not exists ready_at timestamptz;      -- olib ketish: do'kon "Tayyor" dedi
alter table orders add column if not exists seek_at timestamptz;       -- kuryer qaytardi yoki almashtirildi: boshqa kuryer kutilyapti
alter table orders add column if not exists held boolean not null default true; -- mahsulot soni band qilinganmi (yangi raqamda qabul qilinganda)
alter table orders add column if not exists find_token uuid not null default gen_random_uuid(); -- "telefon va raqam bilan topish" kaliti: kod ko'rinmaydi
alter table orders add column if not exists accepted_at timestamptz;
alter table orders add column if not exists accepted_by uuid;
alter table orders add column if not exists accepted_name text;
alter table orders add column if not exists delivered_at timestamptz;
alter table orders add column if not exists delivered_by uuid;
alter table orders add column if not exists delivered_name text;
alter table orders add column if not exists paid_at timestamptz;
alter table orders add column if not exists paid_name text;
create unique index if not exists orders_find_token on orders(find_token);
alter table order_codes add column if not exists try_at timestamptz;
alter table phone_flags add column if not exists reason text;
alter table profiles add column if not exists made_by uuid;            -- hisobni do'kon egasi ochgan
alter table stores add column if not exists owner_rides boolean not null default false; -- egasi o'zi yetkazadi

/* Umumiy matn almashtirish: hamma funksiyada bir xil nom */
do $m$
declare r record; d text; o text;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
             and p.prosrc ~ '''(ON_THE_WAY|TAYYOR|AWAITING_PAYMENT|PAID)''|payment_status\s*(=|<>|:=)\s*''PENDING''|''PENDING''::payment_status' loop
    d := pg_get_functiondef(r.oid); o := d;
    if r.proname = 'place_order' then
      d := replace(d, 'v_status := case when p_payment in (''CASH'', ''TRANSFER'') then ''YANGI''::order_status else ''AWAITING_PAYMENT''::order_status end;',
        'if p_payment not in (''CASH'', ''TRANSFER'') then raise exception ''Bu to''''lov turi yoqilmagan. Naqd yoki kartani tanlang'' using errcode = ''P0001''; end if;
  v_status := ''YANGI'';');
    end if;
    d := regexp_replace(d, '(\w+\.)?status <> ''AWAITING_PAYMENT'' and not', 'not', 'g');
    d := regexp_replace(d, '(\w+\.)?status <> ''AWAITING_PAYMENT''', 'true', 'g');
    d := replace(d, '''ON_THE_WAY''', '''KURYERDA''');
    d := regexp_replace(d, ',\s*''(TAYYOR|AWAITING_PAYMENT)''', '', 'g');
    d := regexp_replace(d, '''(TAYYOR|AWAITING_PAYMENT)'',\s*', '', 'g');
    d := replace(d, '''PAID''', '''KARTA_KELDI''');
    d := regexp_replace(d, '(payment_status\s*(?:=|<>|:=)\s*)''PENDING''', '\1''TOLANMADI''', 'g');
    d := replace(d, '''PENDING''::payment_status', '''TOLANMADI''::payment_status');
    if r.proname = 'bot_open_orders' then d := replace(d, 'not x.pickup and x.status in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'')', 'not x.pickup and (x.seek_at is not null or x.status in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA''))'); end if;
    if r.proname = 'bot_open_orders' then d := replace(d, 'q.payment_status = ''KARTA_KELDI''', 'q.payment_status::text in (''KARTA_KELDI'', ''NAQD_OLINDI'')'); end if;
    if d <> o then execute d; end if;
  end loop;
end $m$;

/* Eski yozuvlar */
do $$
begin
  perform set_config('yetkaz.quiet', '1', true);
  update orders set ready_at = coalesce(ready_at, status_at, now()), status = 'TAYYORLANMOQDA' where status::text = 'TAYYOR' and pickup;
  update orders set seek_at = case when courier_id is null then coalesce(status_at, now()) end, status = 'TAYYORLANMOQDA' where status::text = 'TAYYOR';
  update orders set status = 'TAYYORLANMOQDA' where status = 'TASDIQLANDI' and courier_id is not null;
  update orders set status = 'BEKOR' where status::text = 'AWAITING_PAYMENT';
  if exists (select 1 from orders where payment_method = 'CASH' and payment_status::text = 'KARTA_KELDI') then
    begin
      execute 'update orders set payment_status = ''NAQD_OLINDI'' where payment_method = ''CASH'' and payment_status::text = ''KARTA_KELDI''';
    exception when unsafe_new_enum_value_usage then null; -- yangi nom shu bosishning o'zida qo'shilgan: fayl ikkinchi marta bosilganda yangilanadi
    end;
  end if;
  perform set_config('yetkaz.quiet', '0', true);
  if not exists (select 1 from pg_constraint where conname = 'orders_bitta_zanjir') then
    alter table orders add constraint orders_bitta_zanjir check (status::text not in ('AWAITING_PAYMENT', 'TAYYOR'));
  end if;
end $$;

insert into order_codes(order_id, code)
  select o.id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int) % 10000)::text, 4, '0') from orders o
   where o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and not exists (select 1 from order_codes c where c.order_id = o.id);

/* ============ 1. HISOB VA ROLLAR ============ */
-- Umumiy panel parollari yopildi: har kim o'z telefoni va paroli bilan kiradi
do $$
begin
  delete from auth.sessions where user_id in (select id from profiles where panel is not null);
  delete from push_devices where user_id in (select id from profiles where panel is not null);
  delete from tg_links where user_id in (select id from profiles where panel is not null);
  update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf', 10)) where id in (select id from profiles where panel is not null and role <> 'customer');
  update profiles set role = 'customer', store_id = null, region_id = null where panel is not null and role <> 'customer';
end $$;
create or replace function panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin raise exception 'Umumiy parol endi yo''q. “Jamoa”da har bir odamga alohida hisob oching' using errcode = 'P0001'; end $$;
create or replace function check_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void language sql security definer set search_path to 'public' as $$ select $$;
create or replace function set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void language sql security definer set search_path to 'public' as $$ select $$;

-- Bosh odam — faqat egasining o'zi
create or replace function my_boss_store() returns uuid language sql stable security definer set search_path to 'public' as $$ select my_own_store() $$;

create or replace function temp_password() returns text language plpgsql volatile security definer set search_path to 'public' as $$
declare a constant text := 'abcdefghjkmnpqrstuvwxyz23456789'; v text;
begin
  loop
    select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '') into v from generate_series(1, 10) i where i > 0;
    exit when v ~ '[0-9]' and v ~ '[a-z]';
  end loop;
  return v;
end $$;

/* Egasi odam qo'shadi: ism, telefon, rol. Yangi raqamga hisob ochiladi (vaqtinchalik parol bir marta ko'rinadi), hisobi borga taklif kodi beriladi */
create or replace function staff_add(p_name text, p_phone text, p_role user_role) returns json language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_phone text := uz_phone(p_phone); v_mail text; v_id uuid; p profiles%rowtype; v_pass text; v_name text := trim(coalesce(p_name, ''));
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if s.status <> 'APPROVED' then raise exception 'Avval do''kon tasdiqlanishi kerak' using errcode = 'P0001'; end if;
  if p_role is null or p_role not in ('manager', 'courier') then raise exception 'Sotuvchi yoki kuryerni tanlang' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 2 and 80 then raise exception 'Ismini yozing' using errcode = 'P0001'; end if;
  if v_phone is null then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('jamoa' || v_phone));
  if (select count(*) from profiles where store_id = s.id and role in ('manager', 'courier')) >= 50 then raise exception 'Jamoada odam ko''p. Keraksizini o''chiring' using errcode = 'P0001'; end if;
  v_mail := substr(v_phone, 2) || '@tel.yetkaz.invalid';
  select u.id into v_id from auth.users u where u.email = v_mail;
  v_pass := temp_password();
  if v_id is not null then
    select * into p from profiles where id = v_id for update;
    if p.store_id = s.id and p.role in ('manager', 'courier') then raise exception 'Bu raqam jamoangizda bor: %', p.full_name using errcode = 'P0001'; end if;
    if v_id = s.owner_id then raise exception 'Bu sizning raqamingiz. Odamning o''z raqamini yozing' using errcode = 'P0001'; end if;
    if p.role <> 'customer' or exists (select 1 from stores where owner_id = v_id) then raise exception 'Bu raqam boshqa do''konda ishlaydi. Boshqa raqam yozing' using errcode = 'P0001'; end if;
    -- odam hisobini o'zi ochgan: parolini biz almashtirmaymiz, roziligini taklif kodi bilan beradi
    if p.made_by is null then return json_build_object('have', true, 'code', create_invite(p_role, v_name)); end if;
    update auth.users set encrypted_password = extensions.crypt(v_pass, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
  else
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(v_pass, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
  end if;
  update profiles set role = p_role, store_id = s.id, region_id = s.region_id, full_name = v_name, phone = v_phone, made_by = s.id, panel = null, resting_at = null, password_set_at = null where id = v_id;
  if not found then raise exception 'Hisob ochilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Jamoa', s.name || ': ' || v_name || case when p_role = 'courier' then ' kuryer' else ' sotuvchi' end || ' qilib qo''shildi');
  return json_build_object('id', v_id, 'phone', v_phone, 'pass', v_pass);
end $$;

/* Egasi o'chirdi: shu zahoti chiqib ketadi, parol ishlamaydi, qo'lidagi zakaz boshqa kuryerga o'tadi */
create or replace function remove_staff(p_user uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p profiles%rowtype; r record;
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user and store_id = s.id and role in ('manager', 'courier') for update;
  if not found then raise exception 'Xodim topilmadi' using errcode = 'P0001'; end if;
  for r in select id, status from orders where courier_id = p.id and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') for update loop
    update orders set courier_id = null, courier_name = null, courier_phone = null, seek_at = now(), nag = 0 where id = r.id;
    insert into order_events(order_id, status, note) values (r.id, r.status, 'Kuryer almashtirildi: ' || p.full_name);
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', r.id, 'status', r.status));
  end loop;
  update profiles set role = 'customer', store_id = null, region_id = null where id = p.id;
  delete from auth.sessions where user_id = p.id;
  delete from push_devices where user_id = p.id;
  delete from tg_links where user_id = p.id;
  if p.made_by is not null then update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id; end if;
  perform log_audit('Jamoa', s.name || ': ' || p.full_name || ' jamoadan o''chirildi');
end $$;

/* Egasi o'zi yetkazsa: zakaz uning telefoniga keladi, "O'zim yetkazaman"da bajaradi */
create or replace function set_owner_rides(p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare v uuid := my_own_store();
begin
  if v is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  update stores set owner_rides = coalesce(p_on, false) where id = v;
  perform refresh_couriers(v);
end $$;
create or replace function store_courier_ok(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from (select p.id from store_couriers(p_store) c(id) join profiles p on p.id = c.id where p.resting_at is null
                                union select s.owner_id from stores s where s.id = p_store and s.owner_rides) w
                  where exists (select 1 from tg_links l where l.user_id = w.id and l.off_at is null) or exists (select 1 from push_devices d where d.user_id = w.id))
$$;
create or replace function store_courier_linked(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from (select c.id from store_couriers(p_store) c(id) union select s.owner_id from stores s where s.id = p_store and s.owner_rides) w
                  where exists (select 1 from tg_links l where l.user_id = w.id) or exists (select 1 from push_devices d where d.user_id = w.id))
$$;

/* ============ 2–3. ZANJIR, KOD, TO'LOV ============ */
create or replace function orders_state() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid := live_uid(); v_name text;
begin
  if new.status is distinct from old.status then
    -- zanjir faqat oldinga yuradi
    if old.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') or (new.status not in ('BEKOR', 'RAD_ETILDI')
       and array_position(array['YANGI','TASDIQLANDI','TAYYORLANMOQDA','KURYERDA','YETKAZILDI'], new.status::text) < array_position(array['YANGI','TASDIQLANDI','TAYYORLANMOQDA','KURYERDA','YETKAZILDI'], old.status::text)) then
      raise exception 'Zakaz holati orqaga qaytmaydi' using errcode = 'P0001';
    end if;
    new.status_at := now(); new.stuck_nag := 0;
    if new.status in ('TASDIQLANDI', 'YETKAZILDI') then
      select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = v;
      if new.status = 'TASDIQLANDI' then new.accepted_at := now(); new.accepted_by := v; new.accepted_name := v_name;
      else new.delivered_at := now(); new.delivered_by := v; new.delivered_name := v_name; end if;
    end if;
    if new.status in ('KURYERDA', 'YETKAZILDI', 'BEKOR', 'RAD_ETILDI') then new.seek_at := null; end if;
    if new.payment_method = 'TRANSFER' and new.transfer_ok_at is null then
      if new.status in ('BEKOR', 'RAD_ETILDI') and new.transfer_at is not null and new.transfer_no_at is null and new.payment_status = 'TOLANMADI' then new.payment_status := 'REFUND_NEEDED'; end if;
    end if;
  elsif new.courier_id is distinct from old.courier_id or (new.ready_at is distinct from old.ready_at) then
    new.status_at := now(); new.stuck_nag := 0;
  end if;
  return new;
end $$;
create or replace trigger orders_state_trg before update of status, courier_id, ready_at on orders for each row execute function orders_state();

-- Yangi raqam: mahsulot soni do'kon qo'ng'iroq qilib tasdiqlagandagina kamayadi
create or replace function orders_hold() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  if old.status <> 'YANGI' or new.status <> 'TASDIQLANDI' or new.held then return new; end if;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, max(name) as name, sum(qty)::int as qty from order_items where order_id = new.id and product_id is not null group by product_id order by product_id loop
    update products set stock = stock - r.qty where id = r.product_id and stock >= r.qty;
    if not found then raise exception '"%" endi yetarli emas. Mijozga ayting yoki zakazni rad eting', r.name using errcode = 'P0001'; end if;
    insert into inventory_logs(store_id, type, text) values (new.store_id, 'BAND', r.name || ': -' || r.qty || ' (#' || new.id || ')');
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
  new.held := true;
  return new;
end $$;
create or replace trigger orders_hold_trg before update of status on orders for each row execute function orders_hold();

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('place_order', 'v_bonus int := 0;', 'v_hold boolean := false; v_bonus int := 0;'),
    ('place_order', '  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);
', '  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);
  -- 081: yangi raqamda son band qilinmaydi, do''kon tasdiqlaganda kamayadi
  v_hold := not exists (select 1 from phone_flags f where f.phone = v_phone) and exists (select 1 from orders h where h.customer_phone = v_phone and h.status = ''YETKAZILDI''
    and (h.tracking_token = any (coalesce(nullif(current_setting(''yetkaz.proof'', true), ''''), ''{}'')::uuid[]) or (v_uid is not null and h.customer_id = v_uid)));
'),
    ('place_order', 'update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, ''BAND'', v_name || '': -'' || v_qty || '' (#'' || v_order_id || '')'');', 'if v_hold then
      update products set stock = stock - v_qty where id = v_prod.id;
      insert into inventory_logs(store_id, type, text) values (v_store.id, ''BAND'', v_name || '': -'' || v_qty || '' (#'' || v_order_id || '')'');
    end if;'),
    ('place_order', 'if v_prod.stock < v_qty then', 'if v_prod.stock < v_qty + (case when v_hold then 0 else (select coalesce(sum(i.qty), 0) from order_items i where i.order_id = v_order_id and i.product_id = v_prod.id) end) then'),
    ('place_order', 'promo_code = v_code, bonus_pct = v_bonus_pct,', 'promo_code = v_code, bonus_pct = v_bonus_pct, held = v_hold,'),
    ('place_order', '  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);', '  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_codes(order_id, code) values (v_order_id, lpad((((''x'' || substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, 7))::bit(28)::int) % 10000)::text, 4, ''0''));'),
    ('restock_order', '  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);', '  if not (select held from orders where id = p_order_id) then return; end if; -- 081: son band qilinmagan edi
  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);'),
    ('cash_open', 'o.payment_method = ''CASH'' and not o.pickup', 'o.payment_method = ''CASH'' and o.payment_status::text = ''NAQD_OLINDI'' and not o.pickup'),
    ('find_order', 'select tracking_token into v_token', 'select find_token into v_token'),
    ('cancel_order_by_token', 'where tracking_token = p_token', 'where tracking_token = p_token or find_token = p_token'),
    ('rate_order_by_token', 'where tracking_token = p_token', 'where tracking_token = p_token or find_token = p_token'),
    ('customer_transferred', 'where tracking_token = p_token', 'where (tracking_token = p_token or find_token = p_token)'),
    ('claim_order', 'not in (''TASDIQLANDI'', ''TAYYORLANMOQDA'') or', 'not in (''TASDIQLANDI'', ''TAYYORLANMOQDA'') and not (o.status = ''KURYERDA'' and o.seek_at is not null) or'),
    ('claim_order', 'courier_phone = me.phone where', 'courier_phone = me.phone, seek_at = null where'),
    ('claim_order', '  perform log_audit(''Kuryer'', me.full_name', '  if o.status = ''TASDIQLANDI'' then -- do''kon qo''ng''iroq qilib tasdiqlagan zakaz
    update orders set status = ''TAYYORLANMOQDA'' where id = p_order_id;
    insert into order_events(order_id, status) values (p_order_id, ''TAYYORLANMOQDA'');
  end if;
  perform log_audit(''Kuryer'', me.full_name'),
    ('push_targets', '(p_event = ''new'' or not store_seller_reached(s.id))', '(p_event = ''new'' or s.owner_rides or not store_seller_reached(s.id))'),
    ('order_notify_payload', '(p_event = ''new'' or not store_seller_reached(s.id))', '(p_event = ''new'' or s.owner_rides or not store_seller_reached(s.id))'),
    ('order_courier_reached', 'select o.pickup or exists', 'select o.pickup or store_courier_ok(o.store_id) or exists'),
    ('blacklist', '           count(*)::int as marks,', '           (array_agg(f.reason order by f.created_at desc) filter (where f.reason is not null))[1] as reason, count(*)::int as marks,'),
    ('courier_accept', 'or o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') then', 'or (o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') and not (o.status = ''KURYERDA'' and o.seek_at is not null)) then'),
    ('decline_core', 'or o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') then', 'or (o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') and not (o.status = ''KURYERDA'' and o.seek_at is not null)) then')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '081: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

/* Kim nimani bosadi:
   YANGI → TASDIQLANDI: kuryer (olib ketishda va o'zi yetkazsa — do'kon); TASDIQLANDI → TAYYORLANMOQDA: kuryer olsa o'zi o'tadi, aks holda do'kon;
   TAYYORLANMOQDA → KURYERDA: zakazni olgan kuryer (kuryersiz — do'kon); KURYERDA → YETKAZILDI: o'sha odam, mijozning kodi bilan. Orqaga yo'l yo'q */
create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_role user_role := auth_role(); v_ok boolean := false; v_label text; v_mine boolean; v_store boolean; v_self boolean; v_noshow boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_store := coalesce(is_store_seller(o.store_id), false);
  v_mine := v_store or (v_role = 'courier' and o.courier_id is not null and o.courier_id = live_uid());
  if v_mine and o.status = p_status then return; end if; -- ikki marta bosildi
  v_self := not o.pickup and o.courier_id is null and o.seek_at is null; -- do'kon o'zi yetkazyapti
  if v_store then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (not o.pickup and o.status = 'TAYYORLANMOQDA' and o.courier_id is null and p_status = 'KURYERDA')
         or (o.pickup and o.status = 'TAYYORLANMOQDA' and p_status = 'YETKAZILDI')
         or (not o.pickup and o.status = 'KURYERDA' and (p_status = 'RAD_ETILDI' or (p_status = 'YETKAZILDI' and v_self)));
    if not o.pickup and o.status = 'KURYERDA' and p_status = 'YETKAZILDI' and not v_self and o.courier_id is distinct from live_uid() then
      raise exception 'Zakaz kuryerda: uni kuryer mijozning kodi bilan topshiradi' using errcode = 'P0001';
    end if;
    v_label := 'Do''kon';
  end if;
  if not v_ok and v_role = 'courier' and o.courier_id = live_uid() then
    v_ok := (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI') or (o.status = 'TAYYORLANMOQDA' and p_status = 'KURYERDA')
         or (o.status = 'KURYERDA' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;
  -- do'konning o'z kuryeri hali olinmagan yangi zakazni ham rad eta oladi (mahsulot tugagan)
  if not v_ok and v_role = 'courier' and not o.pickup and o.courier_id is null and o.status = 'YANGI' and p_status = 'RAD_ETILDI'
     and exists (select 1 from profiles p where p.id = live_uid() and p.store_id = o.store_id and p.role = 'courier') then
    v_ok := true; v_label := 'Kuryer';
  end if;
  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;
  if not v_ok and v_mine then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  if not v_ok then raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001'; end if;
  -- kodsiz topshirib bo'lmaydi (courier_deliver tekshiradi)
  if p_status = 'YETKAZILDI' and coalesce(current_setting('yetkaz.code', true), '') <> o.id::text then
    raise exception 'Mijozdan 4 xonali kodni so''rab, yozing' using errcode = 'P0001';
  end if;
  v_noshow := p_status = 'RAD_ETILDI' and (o.status = 'KURYERDA' or (o.pickup and o.ready_at is not null)); -- mahsulot tayyor edi: son qaytmaydi
  if v_noshow then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), case when o.pickup then 'Mijoz buyurtmani olib ketmadi' else 'Mijoz buyurtmani olmadi' end); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Rad etish sababini yozing' using errcode = 'P0001'; end if;
  update orders set status = p_status,
         courier_name = case when p_status = 'KURYERDA' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'KURYERDA' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case when p_status in ('RAD_ETILDI', 'BEKOR') and payment_status = 'KARTA_KELDI' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  if p_status in ('RAD_ETILDI', 'BEKOR') and not v_noshow then perform restock_order(p_order_id); end if;
  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and v_noshow then 'Mijoz kelmadi' else p_status::text end);
end $$;

/* Topshirish: faqat mijozdagi kod bilan. Zakazni olgan kuryer; olib ketish va o'zi yetkazganda — do'kon */
create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; c order_codes%rowtype; v_store boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_store := coalesce(is_store_seller(o.store_id), false) and (o.pickup or (o.courier_id is null and o.seek_at is null));
  if not v_store and (o.courier_id is null or o.courier_id is distinct from live_uid() or auth_role() is distinct from 'courier') then raise exception 'Bu zakaz sizga berilmagan' using errcode = 'P0001'; end if;
  if o.status = 'YETKAZILDI' then return json_build_object('ok', true); end if;
  if o.status <> (case when o.pickup then 'TAYYORLANMOQDA' else 'KURYERDA' end)::order_status then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  select * into c from order_codes where order_id = o.id for update;
  if not found then -- 081 gacha berilgan zakaz
    insert into order_codes(order_id, code) values (o.id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int) % 10000)::text, 4, '0')) returning * into c;
  end if;
  if c.tries >= 5 and c.try_at > now() - interval '30 minutes' then
    return json_build_object('ok', false, 'left', 0, 'wait', ceil(extract(epoch from c.try_at + interval '30 minutes' - now()) / 60)::int);
  end if;
  if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.code then
    update order_codes set tries = case when c.tries >= 5 then 1 else c.tries + 1 end, try_at = now() where order_id = o.id returning * into c;
    if c.tries = 5 then perform log_audit('Kod', '#' || o.id || ': topshirish kodi 5 marta xato yozildi'); end if;
    return json_build_object('ok', false, 'left', 5 - c.tries);
  end if;
  update order_codes set how = 'kod' where order_id = o.id;
  perform set_config('yetkaz.code', o.id::text, true);
  perform set_order_status(o.id, 'YETKAZILDI');
  perform set_config('yetkaz.code', '', true);
  return json_build_object('ok', true);
end $$;

/* To'lov — holat emas, alohida belgi. Naqdni olgan odam belgilaydi; kartani egasi tasdiqlaydi */
create or replace function courier_paid(p_order_id bigint, p_how text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_name text; v_store boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_store := coalesce(is_store_seller(o.store_id), false) and (o.pickup or o.courier_id is null);
  if not v_store and (o.courier_id is null or o.courier_id is distinct from live_uid()) then raise exception 'Bu zakaz sizga berilmagan' using errcode = 'P0001'; end if;
  if not (o.status in ('KURYERDA', 'YETKAZILDI') or (o.pickup and o.status = 'TAYYORLANMOQDA')) then raise exception 'To''lov topshirishda belgilanadi' using errcode = 'P0001'; end if;
  if o.payment_status <> 'TOLANMADI' then return json_build_object('ok', true, 'pay', o.payment_status); end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = live_uid();
  if p_how = 'NAQD_OLINDI' then
    update orders set payment_method = 'CASH', payment_status = 'NAQD_OLINDI', paid_at = now(), paid_name = v_name, transfer_at = null, transfer_no_at = null where id = o.id;
  elsif p_how = 'KARTA_KELDI' then
    if not exists (select 1 from store_payout where store_id = o.store_id) then raise exception 'Do''kon kartasi yozilmagan. Naqd oling yoki egasiga ayting' using errcode = 'P0001'; end if;
    -- kuryer "kartaga o'tkazdi" dedi: pul tushganini egasi tasdiqlaguncha TOLANMADI turadi
    update orders set payment_method = 'TRANSFER', transfer_at = now(), transfer_no_at = null, paid_name = v_name where id = o.id;
    perform notify_call(jsonb_build_object('event', 'paid', 'order_id', o.id, 'status', o.status));
  else raise exception 'To''lov turini tanlang' using errcode = 'P0001'; end if;
  perform log_audit(case when v_store then 'Do''kon' else 'Kuryer' end, '#' || o.id || ': ' || case p_how when 'NAQD_OLINDI' then 'naqd olindi' else 'mijoz kartaga o''tkazdi, egasi tekshiradi' end || ' — ' || coalesce(v_name, ''));
  return json_build_object('ok', true, 'pay', case p_how when 'NAQD_OLINDI' then 'NAQD_OLINDI' else 'TOLANMADI' end);
end $$;
create or replace function store_transfer(p_order_id bigint, p_act text) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.store_id is distinct from my_own_store() then raise exception 'Karta to''lovini faqat do''kon egasi tasdiqlaydi' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = live_uid();
  if o.payment_method = 'TRANSFER' and p_act = 'keldi' and o.payment_status = 'TOLANMADI' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA', 'YETKAZILDI') then
    update orders set payment_status = 'KARTA_KELDI', transfer_at = coalesce(transfer_at, now()), transfer_no_at = null, transfer_ok_at = now(), paid_at = now(), paid_name = v_name where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'kelmadi' and o.transfer_at is not null and o.transfer_no_at is null and o.transfer_ok_at is null and o.payment_status in ('TOLANMADI', 'REFUND_NEEDED') then
    update orders set payment_status = 'TOLANMADI', transfer_no_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'qaytardi' and o.payment_status = 'REFUND_NEEDED' then
    update orders set payment_status = 'REFUNDED' where id = o.id;
  else
    raise exception 'Bu buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001';
  end if;
  perform log_audit('Egasi', '#' || o.id || ': ' || case p_act when 'keldi' then 'pul kartaga tushdi' when 'kelmadi' then 'pul tushmagan dedi' else 'pul mijozga qaytarildi' end);
end $$;

/* Olib ketish: tayyor — holat emas, belgi. Mijozga xabar ketadi */
create or replace function order_ready(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.ready_at is not null then return; end if;
  if not o.pickup or o.status <> 'TAYYORLANMOQDA' then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  update orders set ready_at = now() where id = o.id;
  insert into order_events(order_id, status, note) values (o.id, 'TAYYORLANMOQDA', 'Tayyor');
  perform notify_call(jsonb_build_object('event', 'customer', 'order_id', o.id, 'status', 'TAYYOR'));
  perform log_audit('Do''kon', '#' || o.id || ': tayyor');
end $$;

/* Yangi raqam: do'kon (egasi yoki sotuvchi) qo'ng'iroq qilib tasdiqladi — son kamayadi, zakaz kuryerlarga jiringlaydi */
create or replace function store_confirm(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_pickup boolean;
begin
  perform confirm_call(p_order_id); -- huquqni o'zi tekshiradi
  select pickup into v_pickup from orders where id = p_order_id;
  if v_pickup then return; end if;
  update orders set seek_at = now() where id = p_order_id;
  perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', 'TASDIQLANDI'));
end $$;

/* Kuryer almashadi: holat o'zgarmaydi, zakaz boshqa kuryerlarga jiringlaydi */
create or replace function release_order(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := coalesce(auth_role() = 'courier' and o.courier_id = live_uid(), false);
  if not v_me and not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.pickup or o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') or (o.status <> 'KURYERDA' and o.courier_id is null) then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set courier_id = null, courier_name = null, courier_phone = null, nag = 0, seek_at = now() where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, o.status, v_note);
  if not v_me and o.courier_id is not null then perform notify_call(jsonb_build_object('event', 'released', 'order_id', p_order_id, 'user_id', o.courier_id)); end if;
  perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', o.status));
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $$;

-- "Yetkazilgan edi" deb orqaga qaytarish yo'q
create or replace function fix_auto_closed(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
begin raise exception 'Yopilgan zakaz holati orqaga qaytmaydi' using errcode = 'P0001'; end $$;
create or replace function drop_unpaid() returns integer language sql security definer set search_path to 'public' as $$ select 0 $$;
create or replace function payment_mark_paid(p_order bigint) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update orders set payment_status = 'KARTA_KELDI', paid_at = now() where id = p_order and payment_status = 'TOLANMADI';
  if found then insert into audit_logs(role, text) values ('To''lov', '#' || p_order || ' to''landi'); end if;
end $$;

create or replace function notify_order_event() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed or current_setting('yetkaz.quiet', true) = '1' then return new; end if;
  if new.status = 'YANGI' then perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status)); end if;
  if tg_op = 'UPDATE' and new.status in ('TASDIQLANDI', 'KURYERDA', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR')
     -- eshikda olmagan mijozga "do'kon qabul qila olmadi" degan xabar ketmasin
     and not (new.status = 'RAD_ETILDI' and old.status = 'KURYERDA')
     -- mijozning o'zi bekor qilsa, unga xabar kerak emas
     and not (new.status = 'BEKOR' and (v_uid is null or v_uid = new.customer_id))
     and (exists (select 1 from push_orders where order_id = new.id) or exists (select 1 from order_chats where order_id = new.id)
          or exists (select 1 from profiles p where p.id = new.customer_id)) then
    perform notify_call(jsonb_build_object('event', 'customer', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and new.status = 'BEKOR' and not coalesce(is_store_staff(new.store_id), false) then
    perform notify_call(jsonb_build_object('event', 'cancelled', 'order_id', new.id, 'status', new.status));
  end if;
  return new;
end $$;

/* Jiringlash: 'ready' endi "kuryer kutilyapti" degani (seek_at) */
create or replace function order_seeks(o orders) returns boolean language sql immutable set search_path to 'public' as $$
  select o.seek_at is not null and o.courier_id is null and not o.pickup and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')
$$;
create or replace function ring_claim(p_order bigint, p_kind text) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v uuid;
begin
  select store_id into v from orders where id = p_order;
  perform pg_advisory_xact_lock(hashtext('ring' || v::text || p_kind));
  if exists (select 1 from order_rings where order_id = p_order and kind = p_kind and at > now() - interval '10 seconds') then return false; end if;
  insert into order_rings(order_id, kind, sent, tries)
  select o.id, p_kind, 0, 0 from orders o where o.store_id = v and case p_kind when 'new' then o.status = 'YANGI' else order_seeks(o) end
  on conflict (order_id, kind) do update set at = now(), sent = 0;
  return true;
end $$;
create or replace function ring_list() returns table(order_id bigint, kind text, since timestamptz, cnt integer) language sql stable security definer set search_path to 'public' as $$
  with w as (
    select o.id, o.store_id, case o.status when 'YANGI' then 'new' else 'ready' end as kind,
           case when o.status = 'YANGI' then coalesce((select max(e.created_at) from order_events e where e.order_id = o.id and e.status = o.status), o.created_at) else o.seek_at end as since
      from orders o where o.status = 'YANGI' or order_seeks(o)),
  d as (
    select w.*, (count(*) over (partition by w.store_id, w.kind))::int as cnt,
           case when r.order_id is null or r.at < w.since then w.since < now() - interval '12 seconds'
                when r.sent = 0 and r.tries < 4 then r.at < now() - interval '14 seconds'
                else r.at < now() - interval '172 seconds' end as due
      from w left join order_rings r on r.order_id = w.id and r.kind = w.kind
     where w.since > now() - interval '31 minutes')
  select distinct on (d.store_id, d.kind) d.id, d.kind, d.since, d.cnt from d where d.due order by d.store_id, d.kind, d.since
$$;
create or replace function ring_stale() returns table(order_id bigint, chat_id bigint, message_id bigint) language sql stable security definer set search_path to 'public' as $$
  select r.order_id, r.chat_id, r.message_id from tg_rings r join orders o on o.id = r.order_id where not (o.status = 'YANGI' or order_seeks(o)) limit 200
$$;
create or replace function ring_mark(p_order bigint, p_kind text, p_sent integer, p_all boolean default false) returns void language sql security definer set search_path to 'public' as $$
  insert into order_rings(order_id, kind, sent)
  select o.id, p_kind, greatest(p_sent, 0) from orders o, orders me
   where me.id = p_order and p_kind in ('new', 'ready')
     and (o.id = me.id or (p_all and o.store_id = me.store_id and case p_kind when 'new' then o.status = 'YANGI' else order_seeks(o) end))
  on conflict (order_id, kind) do update set at = now(), sent = excluded.sent, tries = order_rings.tries + 1
$$;
create or replace function outbox_take(p_limit integer default 100) returns table(id bigint, chat_id bigint, body jsonb, order_id bigint, need text) language plpgsql security definer set search_path to 'public' as $$
begin
  delete from tg_outbox x where x.expires_at < now() or x.tries >= 60 or (x.need is not null and not exists (select 1 from orders o where o.id = x.order_id and case when x.need = 'KUTADI' then order_seeks(o) else o.status::text = x.need end));
  return query
    update tg_outbox t set tries = t.tries + 1, try_at = now() + least(60, 8 * power(2, t.tries)) * interval '1 second'
     where t.id in (select x.id from tg_outbox x where x.try_at <= now() order by (x.order_id is null), x.id limit p_limit for update skip locked) returning t.id, t.chat_id, t.body, t.order_id, t.need;
end $$;

create or replace function stuck_minutes(p_status order_status, p_pickup boolean, p_courier uuid, p_prep integer) returns integer language sql immutable set search_path to 'public' as $$
  select case p_status when 'TASDIQLANDI' then 10 when 'TAYYORLANMOQDA' then coalesce(p_prep, 30) + 10 when 'KURYERDA' then 60 end
$$;
-- zakazning o'zi emas, ustunlari beriladi: butun qatorni o'qishga xodimda ruxsat yo'q (mijoz kaliti yashirin)
create or replace function order_stuck_after(p_status order_status, p_pickup boolean, p_courier uuid, p_prep integer, p_ready timestamptz, p_seek timestamptz) returns integer language sql immutable set search_path to 'public' as $$
  select case when p_ready is not null then 60 when p_seek is not null and p_courier is null then 15 else stuck_minutes(p_status, p_pickup, p_courier, p_prep) end
$$;
create or replace function order_counts(p_store uuid default null) returns json language sql stable set search_path to 'public' as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')),
    'done',   count(*) filter (where status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI')),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'owed',   count(*) filter (where status = 'YETKAZILDI' and payment_status = 'TOLANMADI' and status_at > now() - interval '7 days'),
    'stuck',  count(*) filter (where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and status_at < now() - make_interval(mins => order_stuck_after(o.status, o.pickup, o.courier_id, o.prep_minutes, o.ready_at, o.seek_at))),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date))
  from orders o where p_store is null or store_id = p_store
$$;
create or replace function nag_orders() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  -- 5 daqiqa javob yo'q: mijozga do'kon raqami bir marta yuboriladi
  for r in update order_rings g set slow_at = now() from orders o
            where o.id = g.order_id and g.kind = 'new' and g.slow_at is null and o.status = 'YANGI'
              and coalesce(o.status_at, o.created_at) < now() - interval '5 minutes' returning o.id loop
    perform notify_call(jsonb_build_object('event', 'slow', 'order_id', r.id));
  end loop;
  for r in select o.id, o.status, o.nag from orders o
            where (o.status = 'YANGI' and o.nag = 0 and o.updated_at < now() - interval '10 minutes')
               or (o.status = 'YANGI' and o.nag >= 1 and o.updated_at < now() - interval '20 minutes')
               or (order_seeks(o) and o.nag < 10 and o.updated_at < now() - interval '5 minutes')
            order by o.id limit 100 for update skip locked loop
    if r.status = 'YANGI' and r.nag = 0 then
      perform notify_call(jsonb_build_object('event', 'late', 'order_id', r.id, 'status', r.status));
      update orders set nag = 1 where id = r.id;
    elsif r.status = 'YANGI' then
      -- 30 daqiqa javob yo'q: yopiladi, mijozga xabar boradi, mahsulot soni qaytadi
      update orders set status = 'RAD_ETILDI', reject_reason = 'Do''kon 30 daqiqa ichida javob bermadi',
             payment_status = case when payment_status = 'KARTA_KELDI' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform restock_order(r.id);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', 'Do''kon 30 daqiqa ichida javob bermadi');
      perform log_audit('YETKAZ', '#' || r.id || ': 30 daqiqa javobsiz qoldi — yopildi');
    else
      perform notify_call(jsonb_build_object('event', 'nocourier', 'order_id', r.id, 'status', r.status));
      update orders set nag = 10 where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
create or replace function nag_stuck() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  perform refresh_couriers();
  perform tell_resting();
  for r in update orders set wait_told_at = now()
            where not pickup and wait_told_at is null and status in ('TASDIQLANDI', 'TAYYORLANMOQDA')
              and status_at < now() - make_interval(mins => case when seek_at is not null then 30 else coalesce(prep_minutes, 30) + 30 end)
              and status_at > now() - interval '12 hours' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'wait', 'order_id', r.id, 'status', r.status));
  end loop;
  for r in select o.id, o.status, o.status_at from orders o
            where o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')
              and (o.status_at < now() - interval '12 hours' or (o.stuck_nag < 3 and o.status_at < now() - make_interval(mins => order_stuck_after(o.status, o.pickup, o.courier_id, o.prep_minutes, o.ready_at, o.seek_at) + 15 * o.stuck_nag)))
            order by o.status_at limit 100 for update skip locked loop
    if r.status_at < now() - interval '12 hours' then
      -- berilgan-berilmagani noma'lum: mahsulot soni qaytmaydi
      perform set_config('yetkaz.quiet', '1', true);
      update orders set status = 'RAD_ETILDI', reject_reason = v_why, auto_closed = true,
             payment_status = case when payment_status = 'KARTA_KELDI' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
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
end $$;

/* Kuryer: yangi (hali hech kim olmagan) zakazlar va faqat o'zi olgan zakazlar */
alter policy orders_read on orders using (
  customer_id = (select auth.uid()) or (courier_id = (select auth.uid()) and (select auth_role()) = 'courier') or (select is_admin())
  or store_id = any ((select my_store_ids())::uuid[])
  or (not pickup and courier_id is null and (status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') or seek_at is not null) and status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI')
      and store_id = any ((select my_courier_store_ids())::uuid[])));
-- Mijozning kaliti xodimlarga ko'rinmaydi: u bilan kodni ko'rib bo'lardi
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_cols from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name not in ('tracking_token', 'find_token');
  execute 'revoke select on public.orders from anon, authenticated';
  execute 'revoke select (tracking_token, find_token) on public.orders from anon, authenticated';
  execute 'grant select (' || v_cols || ') on public.orders to anon, authenticated';
end $$;
create or replace function my_order_tokens(p_ids bigint[]) returns table(id bigint, token uuid) language sql stable security definer set search_path to 'public' as $$
  select o.id, o.tracking_token from orders o where o.customer_id = auth.uid() and o.id = any (p_ids[1:200]) and not coalesce(is_store_staff(o.store_id), false) and o.courier_id is distinct from auth.uid()
$$;

create or replace function track_order(p_token uuid) returns json language plpgsql stable security definer set search_path to 'public' as $$
declare o orders%rowtype; r json; v_view boolean;
begin
  select * into o from orders where tracking_token = p_token;
  v_view := not found; -- telefon va raqam bilan topilgan: kod ko'rsatilmaydi
  if v_view then select * into o from orders where find_token = p_token; end if;
  if o.id is null then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' - 'wait_told_at' - 'no_code' - 'phone_ok' - 'bonus_ok'
                - 'held' - 'find_token' - 'accepted_by' - 'accepted_name' - 'delivered_by' - 'delivered_name' - 'paid_name' || jsonb_build_object('tracking_token', p_token) from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'TOLANMADI' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder) from store_payout p where p.store_id = o.store_id) end,
    -- topshirish kodi faqat mijozga; do'kon xodimi va kuryer hisobidan ochilsa ko'rinmaydi
    'code', case when not v_view and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (auth.uid() is null or o.courier_id is distinct from auth.uid()) and not coalesce(is_store_staff(o.store_id), false)
                  and not exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'courier' and p.store_id = o.store_id)
      then (select c.code from order_codes c where c.order_id = o.id and c.how is null) end,
    'view', v_view,
    'need_call', o.status = 'YANGI' and order_needs_call(o),
    'courier', case when o.courier_id is not null and o.status = 'KURYERDA'
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at) from courier_locations c where c.courier_id = o.courier_id) end,
    'told', exists (select 1 from push_orders po where po.order_id = o.id) or exists (select 1 from order_chats oc where oc.order_id = o.id)
         or (o.customer_id is not null and (exists (select 1 from tg_links l where l.user_id = o.customer_id) or exists (select 1 from push_devices d where d.user_id = o.customer_id))),
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

/* ============ 4. SOXTA ZAKAZ ============ */
create or replace function flag_fake_order(p_order_id bigint) returns json language plpgsql security definer set search_path to 'public' as $$
begin raise exception 'Soxta belgisi kuryer borgandan keyin, sababi bilan qo''yiladi' using errcode = 'P0001'; end $$;
create or replace function fake_order(p_order_id bigint, p_reason text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_why text := trim(coalesce(p_reason, '')); v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or (o.courier_id is not null and o.courier_id = live_uid() and auth_role() = 'courier')) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from phone_flags where order_id = p_order_id) then return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', true); end if;
  if o.status <> 'KURYERDA' then raise exception 'Soxta belgisi faqat kuryer borgandan keyin qo''yiladi' using errcode = 'P0001'; end if;
  if char_length(v_why) < 5 then raise exception 'Sababini yozing' using errcode = 'P0001'; end if;
  if o.payment_status <> 'TOLANMADI' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = live_uid();
  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by, reason) values (o.customer_phone, o.customer_name, o.store_id, o.id, live_uid(), left(v_why, 300));
  update orders set status = 'RAD_ETILDI', reject_reason = 'Soxta zakaz: ' || left(v_why, 200) where id = o.id; -- mahsulot tayyor edi: son qaytmaydi
  insert into order_events(order_id, status, note) values (o.id, 'RAD_ETILDI', 'Soxta zakaz');
  perform log_audit(case when o.courier_id = live_uid() then 'Kuryer' else 'Do''kon' end, '#' || o.id || ': soxta deb belgilandi — ' || coalesce(v_name, '') || '. Sabab: ' || left(v_why, 200));
  return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', false);
end $$;
create or replace function close_fake_order(p_order_id bigint, p_why text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_text text;
begin
  if p_why = 'soxta' then return flag_fake_order(p_order_id); end if;
  v_text := case p_why when 'begona' then 'Raqam egasi buyurtma bermagan' when 'javobsiz' then 'Mijoz telefonni olmadi' end;
  if v_text is null then raise exception 'Sababini tanlang' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or exists (select 1 from profiles p where p.id = live_uid() and p.role = 'courier' and p.store_id = o.store_id and (o.courier_id is null or o.courier_id = p.id))) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  if o.payment_status <> 'TOLANMADI' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  update orders set status = 'RAD_ETILDI', reject_reason = v_text where id = o.id;
  if o.status <> 'KURYERDA' and o.ready_at is null then perform restock_order(o.id); end if;
  insert into order_events(order_id, status, note) values (o.id, 'RAD_ETILDI', v_text);
  perform log_audit('Do''kon', '#' || o.id || ': ' || o.status || ' → ' || v_text || ' (raqam belgilanmadi)');
  if o.courier_id is not null and o.courier_id is distinct from auth.uid() and o.status <> 'KURYERDA' then perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI')); end if;
  return json_build_object('blocked', null, 'already', false);
end $$;

/* ============ 5–6. TARIF VA BEPULNI ALDASHDAN HIMOYA ============ */
create table if not exists card_salt (id int primary key default 1 check (id = 1), salt uuid not null default gen_random_uuid());
insert into card_salt default values on conflict do nothing;
create table if not exists trial_places (id bigserial primary key, store_id uuid not null, free boolean not null, addr text not null, lat double precision, lng double precision, card text, at timestamptz not null default now());
alter table card_salt enable row level security; alter table trial_places enable row level security;
revoke all on card_salt, trial_places from anon, authenticated;
create index if not exists trial_places_addr on trial_places(addr); create index if not exists trial_places_card on trial_places(card);
alter table store_payout add column if not exists card_key text;

-- Karta raqamining o'zi emas, qaytarib bo'lmaydigan izi solishtiriladi
create or replace function card_key(p text) returns text language sql stable security definer set search_path to 'public' as $$
  select case when regexp_replace(coalesce(p, ''), '\D', '', 'g') ~ '^[0-9]{16}$' then encode(sha256(convert_to((select salt::text from card_salt where id = 1) || regexp_replace(p, '\D', '', 'g'), 'UTF8')), 'hex') end
$$;
-- lotin-kirill, "ko'chasi", "k.", "uy", tinish belgisi va katta-kichik harf farqi yo'qoladi
create or replace function place_key(p_region text, p_district text, p_mfy text, p_address text) returns text language sql immutable set search_path to 'public' as $$
  select coalesce(p_region, '') || '|' || slugify(coalesce(p_district, '')) || '|' || regexp_replace(slugify(coalesce(p_mfy, '')), '-mfy$', '') || '|'
      || coalesce((select string_agg(w, '' order by o) from regexp_split_to_table(slugify(coalesce(p_address, '')), '-') with ordinality t(w, o)
                    where w not in ('kochasi', 'kocha', 'kochada', 'k', 'uy', 'ul', 'ulitsa', 'dom', 'd', 'street')), '')
$$;
/* Shu joyda kirish tarifi ishlatilganmi: manzil, joylashuv (30 metr) yoki karta bo'yicha. Joylashuv faqat bepulga qaraydi (bitta binoda ikki do'kon bo'lishi mumkin) */
create or replace function place_used(p_store uuid, p_free boolean, p_region text, p_district text, p_mfy text, p_address text, p_lat double precision, p_lng double precision, p_card text) returns text language sql stable security definer set search_path to 'public' as $$
  select case
    when exists (select 1 from trial_places t where t.store_id is distinct from p_store and t.addr = place_key(p_region, p_district, p_mfy, p_address)) then 'Bu manzilda'
    when p_card is not null and exists (select 1 from trial_places t where t.store_id is distinct from p_store and t.card = p_card) then 'Bu karta raqami bilan'
    when p_free and p_lat is not null and not exists (select 1 from districts d where d.region_id = p_region and d.name = p_district and abs(d.lat - p_lat) < 0.00001 and abs(d.lng - p_lng) < 0.00001)
         and exists (select 1 from trial_places t where t.store_id is distinct from p_store and t.lat is not null and abs(t.lat - p_lat) < 0.001 and haversine_km(t.lat, t.lng, p_lat, p_lng) < 0.03) then 'Bu joylashuvda' end
$$;
insert into trial_places(store_id, free, addr, lat, lng, card)
  select s.id, not s.used15, place_key(s.region_id, s.district, s.mfy, s.address), null, null, (select card_key from store_payout where store_id = s.id)
    from stores s where s.trial_used and not exists (select 1 from trial_places t where t.store_id = s.id);
-- Ariza oynasi: 2-bosqichdayoq aytadi
create or replace function trial_place_ok(p_plan text, p_region text, p_district text, p_mfy text, p_address text, p_lat double precision, p_lng double precision) returns text language sql stable security definer set search_path to 'public' as $$
  select case when auth.uid() is null then null else (select place_used(null, p.price = 0, p_region, p_district, p_mfy, p_address, p_lat, p_lng, null) || ' kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang' from plans p where p.id = p_plan and p.is_trial) end
$$;
create or replace function trial_mark_place(p_store uuid) returns void language sql security definer set search_path to 'public' as $$
  insert into trial_places(store_id, free, addr, lat, lng, card)
  select s.id, p.price = 0, place_key(s.region_id, s.district, s.mfy, s.address),
         case when exists (select 1 from districts d where d.region_id = s.region_id and d.name = s.district and abs(d.lat - s.lat) < 0.00001 and abs(d.lng - s.lng) < 0.00001) then null else s.lat end,
         case when exists (select 1 from districts d where d.region_id = s.region_id and d.name = s.district and abs(d.lat - s.lat) < 0.00001 and abs(d.lng - s.lng) < 0.00001) then null else s.lng end,
         (select card_key from store_payout where store_id = s.id)
    from stores s join plans p on p.id = s.plan_id where s.id = p_store
$$;
create or replace function payout_card_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  new.card_key := card_key(new.card_number);
  select * into s from stores where id = new.store_id; select * into p from plans where id = s.plan_id;
  if p.is_trial and exists (select 1 from trial_places t where t.store_id <> new.store_id and t.card = new.card_key) then
    raise exception 'Bu karta boshqa do''konning kirish tarifida ishlatilgan. Boshqa karta yozing yoki 30/90 kunlik tarifga o''ting' using errcode = 'P0001';
  end if;
  update trial_places set card = new.card_key where store_id = new.store_id;
  return new;
end $$;
create or replace trigger payout_card_trg before insert or update of card_number on store_payout for each row execute function payout_card_guard();
update store_payout set card_key = card_key(card_number) where card_key is null;
update trial_places t set card = p.card_key from store_payout p where p.store_id = t.store_id and t.card is null;
-- Tasdiqdan keyin manzilni almashtirib aldab bo'lmaydi
create or replace function stores_place_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare p plans%rowtype; v text;
begin
  if (new.region_id, new.district, new.mfy, new.address, new.lat, new.lng) is not distinct from (old.region_id, old.district, old.mfy, old.address, old.lat, old.lng) then return new; end if;
  select * into p from plans where id = new.plan_id;
  if not p.is_trial or not (new.status = 'PENDING' or new.plan_paid_until > now()) then return new; end if;
  v := place_used(new.id, p.price = 0, new.region_id, new.district, new.mfy, new.address, new.lat, new.lng, null);
  if v is not null then raise exception '% kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifga o''ting', v using errcode = 'P0001'; end if;
  return new;
end $$;
create or replace trigger stores_place_trg before update of region_id, district, mfy, address, lat, lng on stores for each row execute function stores_place_guard();

-- Muddat tasdiqdan keyin ko'pi bilan 3 kunda boshlanadi: mahsulot joylasa darrov, joylamasa 3 kundan keyin o'zi
create or replace function trial_start(p_store uuid) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype;
begin
  select * into s from stores where id = p_store for update;
  if s.trial_wait_until is null or s.status <> 'APPROVED' then return false; end if;
  if s.trial_wait_until > now() and not exists (select 1 from products where store_id = p_store and is_active) then return false; end if;
  update stores set plan_paid_until = plan_paid_until - greatest(s.trial_wait_until - now(), interval '0'), trial_wait_until = null where id = p_store returning * into s;
  insert into store_notices(store_id, kind, body, until) values (p_store, 'admin', left('«' || s.name || '»: sinov boshlandi. ' || uz_when(s.plan_paid_until) || ' gacha ishlaydi.', 400), s.plan_paid_until);
  perform notify_call(jsonb_build_object('event', 'plan', 'store_id', p_store));
  perform log_audit('YETKAZ', s.name || ': sinov boshlandi');
  return true;
end $$;

/* ============ 7. TARIF TO'LOVINI TEKSHIRISH ============ */
create table if not exists plan_payments (
  id bigserial primary key, store_id uuid references stores(id) on delete set null, store_name text not null, plan_id text, amount int not null check (amount between 1000 and 1000000000),
  paid_at timestamptz not null, card_mask text not null, card_key text not null, check_path text, state text not null default 'YANGI' check (state in ('YANGI', 'TASDIQLANDI', 'RAD_ETILDI', 'ALMASHDI')),
  months int, created_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid, decided_name text, note text);
create index if not exists plan_payments_store on plan_payments(store_id, id desc);
alter table plan_payments enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'plan_payments' and policyname = 'plan_payments_read') then
    create policy plan_payments_read on plan_payments for select to authenticated using ((select is_super_admin()) or exists (select 1 from stores s where s.id = plan_payments.store_id and s.owner_id = (select auth.uid())));
  end if;
end $$;
revoke all on plan_payments from anon, authenticated;
grant select (id, store_id, store_name, plan_id, amount, paid_at, card_mask, check_path, state, months, created_at, decided_at, decided_name, note) on plan_payments to authenticated;

create or replace function plan_pay_row(p_store uuid, p_amount int, p_at timestamptz, p_card text, p_check text) returns bigint language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_card text := regexp_replace(coalesce(p_card, ''), '\D', '', 'g'); v_id bigint; p plans%rowtype;
begin
  select * into s from stores where id = p_store for update;
  if p_amount is null or p_amount < 1000 then raise exception 'O''tkazgan summangizni yozing' using errcode = 'P0001'; end if;
  if p_at is null or p_at > now() + interval '10 minutes' or p_at < now() - interval '30 days' then raise exception 'To''lov vaqtini chekdagidek yozing' using errcode = 'P0001'; end if;
  if v_card !~ '^[0-9]{16}$' then raise exception 'Karta raqami 16 ta raqam bo''lsin' using errcode = 'P0001'; end if;
  select * into p from plans where id = coalesce(s.next_plan, s.plan_id);
  if p.is_trial and s.status = 'PENDING' and exists (select 1 from trial_places t where t.store_id <> s.id and t.card = card_key(v_card)) then
    raise exception 'Bu karta raqami bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang' using errcode = 'P0001';
  end if;
  update plan_payments set state = 'ALMASHDI' where store_id = s.id and state = 'YANGI';
  insert into plan_payments(store_id, store_name, plan_id, amount, paid_at, card_mask, card_key, check_path)
    values (s.id, s.name, p.id, p_amount, p_at, substr(v_card, 1, 4) || ' •••• •••• ' || right(v_card, 4), card_key(v_card), nullif(p_check, '')) returning id into v_id;
  return v_id;
end $$;
/* Egasi chekni yuboradi */
create or replace function plan_pay_send(p_amount int, p_at timestamptz, p_card text, p_check text) returns bigint language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_id bigint;
begin
  select * into s from stores where owner_id = auth.uid();
  if not found or s.status = 'BLOCKED' then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if coalesce(p_check, '') !~ ('^' || auth.uid()::text || '/chek-[A-Za-z0-9-]+\.(webp|jpg|jpeg|png)$') then raise exception 'Chek rasmini yuklang' using errcode = 'P0001'; end if;
  if (select count(*) from plan_payments where store_id = s.id and created_at > now() - interval '1 day') >= 10 then raise exception 'Bugun juda ko''p chek yuborildi. Adminga yozing' using errcode = 'P0001'; end if;
  v_id := plan_pay_row(s.id, p_amount, p_at, p_card, p_check);
  perform log_audit('Egasi', s.name || ': tarif to''lovi chekini yubordi — ' || p_amount || ' so''m');
  perform notify_call(jsonb_build_object('event', 'plan_check', 'store_id', s.id), 'admin-bot');
  return v_id;
end $$;
/* Admin summa, vaqt va kartani solishtirib tasdiqlaydi. Chek bo'lmasa (naqd berdi yoki Telegramda yubordi) uchalasini o'zi yozadi */
create or replace function admin_confirm_pay(p_store uuid, p_plan text, p_months int, p_payment bigint default null, p_amount int default null, p_at timestamptz default null, p_card text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare y plan_payments%rowtype; v_id bigint := p_payment; v_name text; v_trial boolean; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if v_id is null then v_id := plan_pay_row(p_store, p_amount, p_at, p_card, null); end if;
  select * into y from plan_payments where id = v_id and store_id = p_store for update;
  if not found or y.state <> 'YANGI' then raise exception 'Bu chek allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  select is_trial into v_trial from plans where id = coalesce(p_plan, s.next_plan, s.plan_id);
  perform set_config('yetkaz.pay', '1', true);
  if coalesce(v_trial, false) then perform admin_set_store_status(p_store, 'APPROVED', 1); else perform admin_pay(p_store, p_plan, p_months); end if;
  perform set_config('yetkaz.pay', '', true);
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update plan_payments set state = 'TASDIQLANDI', months = p_months, plan_id = (select plan_id from stores where id = p_store), decided_at = now(), decided_by = auth.uid(), decided_name = v_name where id = v_id;
  perform log_audit('Super Admin', s.name || ': to''lov tasdiqlandi — ' || y.amount || ' so''m, ' || y.card_mask || ', ' || to_char(y.paid_at at time zone 'Asia/Tashkent', 'DD.MM.YYYY HH24:MI') || '. Tasdiqladi: ' || coalesce(v_name, ''));
end $$;
create or replace function admin_reject_pay(p_payment bigint, p_reason text) returns void language plpgsql security definer set search_path to 'public' as $$
declare y plan_payments%rowtype; v_name text; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Sababini yozing' using errcode = 'P0001'; end if;
  select * into y from plan_payments where id = p_payment for update;
  if not found or y.state <> 'YANGI' then raise exception 'Bu chek allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update plan_payments set state = 'RAD_ETILDI', note = left(trim(p_reason), 200), decided_at = now(), decided_by = auth.uid(), decided_name = v_name where id = y.id;
  select * into s from stores where id = y.store_id;
  if found then
    insert into store_notices(store_id, kind, body, until) values (s.id, 'admin', left('«' || s.name || '»: to''lov tasdiqlanmadi. Sabab: ' || trim(p_reason) || '. Chekni qayta yuboring.', 400), s.plan_paid_until);
    perform notify_call(jsonb_build_object('event', 'plan', 'store_id', s.id));
  end if;
  perform log_audit('Super Admin', y.store_name || ': to''lov rad etildi — ' || trim(p_reason) || '. ' || coalesce(v_name, ''));
end $$;
create or replace function bot_set_store_status(p_admin_tg bigint, p_store uuid, p_action text) returns text language plpgsql security definer set search_path to 'public' as $$
declare v_admin uuid; s stores%rowtype; p plans%rowtype; v_pay bigint;
begin
  select pr.id into v_admin from tg_links l join profiles pr on pr.id = l.user_id where l.chat_id = p_admin_tg and pr.role = 'super_admin' limit 1;
  if v_admin is null then return 'forbidden'; end if;
  select * into s from stores where id = p_store for update;
  if not found then return 'not_found'; end if;
  if s.status <> 'PENDING' then return 'already_' || lower(s.status::text); end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  if p_action = 'approve' then
    select * into p from plans where id = s.plan_id;
    if p.is_trial and p.price = 0 then perform admin_set_store_status(p_store, 'APPROVED', 1); return 'approved'; end if;
    select id into v_pay from plan_payments where store_id = p_store and state = 'YANGI' order by id desc limit 1;
    if v_pay is null then raise exception 'Chek hali kelmagan: egasi saytda chek, summa, vaqt va kartani yuboradi' using errcode = 'P0001'; end if;
    perform admin_confirm_pay(p_store, p.id, p.months, v_pay);
    return 'approved';
  elsif p_action = 'reject' then
    perform admin_set_store_status(p_store, 'BLOCKED', 0);
    return 'rejected';
  end if;
  return 'bad_action';
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('admin_set_store_status', 'v_wait constant interval := interval ''7 days'';', 'v_wait constant interval := interval ''3 days''; v_used text;'),
    ('admin_set_store_status', '  if p_months > 0 then
    v_from :=', '  if p_months > 0 and (v_plan.price > 0 or v_plan.is_custom) and coalesce(current_setting(''yetkaz.pay'', true), '''') <> ''1'' then
    raise exception ''Avval to''''lovni tekshiring: summa, vaqt va karta raqami'' using errcode = ''P0001'';
  end if;
  if p_months > 0 then
    v_from :='),
    ('admin_set_store_status', '      v_phones := trial_phones(s.owner_id, s.phone);', '      v_used := place_used(s.id, v_plan.price = 0, s.region_id, s.district, s.mfy, s.address, s.lat, s.lng, (select card_key from store_payout where store_id = s.id));
      if v_used is not null then raise exception ''% kirish tarifi ishlatilgan. 30 yoki 90 kunlik to''''lov kerak'', v_used using errcode = ''P0001''; end if;
      perform trial_mark_place(s.id);
      v_phones := trial_phones(s.owner_id, s.phone);'),
    ('store_trial_guard', '  if tg_op = ''INSERT'' then', '  if place_used(new.id, v_price = 0, new.region_id, new.district, new.mfy, new.address, new.lat, new.lng, null) is not null then
    raise exception ''% kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang'', place_used(new.id, v_price = 0, new.region_id, new.district, new.mfy, new.address, new.lat, new.lng, null) using errcode = ''P0001'';
  end if;
  if tg_op = ''INSERT'' then'),
    ('admin_trial_free', '     and not exists (select 1 from free_trials', '     and place_used(s.id, coalesce(v_price, 0) = 0, s.region_id, s.district, s.mfy, s.address, s.lat, s.lng, (select card_key from store_payout where store_id = s.id)) is null
     and not exists (select 1 from free_trials')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '081: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

/* ============ 8. REFERAL ============ */
-- Bir odamning ikki do'koni: telefon, manzil yoki karta bir xil
create or replace function same_shop(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from stores a join stores b on b.id = p_b where a.id = p_a and (
    a.owner_id = b.owner_id
    or trial_phones(a.owner_id, a.phone) && trial_phones(b.owner_id, b.phone)
    or place_key(a.region_id, a.district, a.mfy, a.address) = place_key(b.region_id, b.district, b.mfy, b.address)
    or exists (select 1 from (select card_key k from store_payout where store_id = a.id union select card_key from plan_payments where store_id = a.id) x
                 join (select card_key k from store_payout where store_id = b.id union select card_key from plan_payments where store_id = b.id) y on y.k = x.k and x.k is not null)))
$$;
create or replace function set_referrer(p_slug text) returns text language plpgsql security definer set search_path to 'public' as $$
declare n stores%rowtype; b stores%rowtype;
begin
  select * into n from stores where owner_id = live_uid();
  if not found or n.status <> 'PENDING' then return null; end if;
  select * into b from stores where slug = lower(trim(coalesce(p_slug, ''))) and status = 'APPROVED';
  if not found or b.id = n.id or same_shop(n.id, b.id) then return null; end if;
  insert into store_referrals(new_store, by_store, by_name, new_name) values (n.id, b.id, b.name, n.name) on conflict (new_store) do nothing;
  return (select by_name from store_referrals where new_store = n.id);
end $$;
-- Olib kelingan do'kon jami 2 oy to'lagach hisobga kiradi; to'lov payti yana bir marta tekshiriladi
create or replace function referral_on_pay() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_by uuid;
begin
  if pg_trigger_depth() <> 1 or new.status <> 'APPROVED' or new.paid_months < 2 or new.paid_months = old.paid_months then return null; end if;
  select by_store into v_by from store_referrals where new_store = new.id and paid_at is null;
  if v_by is null or same_shop(new.id, v_by) then return null; end if;
  perform pay_referral(new.id);
  return null;
end $$;
create or replace trigger stores_referral after update of plan_paid_until, paid_months on stores for each row execute function referral_on_pay();
do $m$
declare d text;
begin
  select pg_get_functiondef('pay_referral(uuid)'::regprocedure) into d;
  d := replace(replace(d, '2 ta do''''kon tarifni to''''ladi', '2 ta do''''kon 2 oydan to''''ladi'), '» tarifni to''''ladi. Yana 1 ta do''''kon to''''lasa', '» 2 oy to''''ladi. Yana 1 ta do''''kon 2 oy to''''lasa');
  execute d;
end $m$;

/* ============ Ruxsatlar ============ */
revoke all on function temp_password(), staff_add(text, text, user_role), set_owner_rides(boolean), orders_hold(), courier_paid(bigint, text), order_ready(bigint), store_confirm(bigint), order_seeks(orders), order_stuck_after(order_status, boolean, uuid, integer, timestamptz, timestamptz), my_order_tokens(bigint[]),
  fake_order(bigint, text), card_key(text), place_key(text, text, text, text), place_used(uuid, boolean, text, text, text, text, double precision, double precision, text), trial_place_ok(text, text, text, text, text, double precision, double precision),
  trial_mark_place(uuid), payout_card_guard(), stores_place_guard(), plan_pay_row(uuid, int, timestamptz, text, text), plan_pay_send(int, timestamptz, text, text), admin_confirm_pay(uuid, text, int, bigint, int, timestamptz, text), admin_reject_pay(bigint, text), same_shop(uuid, uuid)
  from public, anon, authenticated;
grant execute on function staff_add(text, text, user_role), set_owner_rides(boolean), courier_paid(bigint, text), order_ready(bigint), store_confirm(bigint), order_stuck_after(order_status, boolean, uuid, integer, timestamptz, timestamptz), my_order_tokens(bigint[]), fake_order(bigint, text),
  trial_place_ok(text, text, text, text, text, double precision, double precision), plan_pay_send(int, timestamptz, text, text), admin_confirm_pay(uuid, text, int, bigint, int, timestamptz, text), admin_reject_pay(bigint, text) to authenticated;
revoke select (owner_rides) on stores from anon, authenticated;

/* Eski nom qolmaganini tekshirish */
do $$
declare v text;
begin
  select string_agg(proname, ', ') into v from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ '''(ON_THE_WAY|AWAITING_PAYMENT|PAID)''|status\s*=\s*''TAYYOR''' and proname not in ('orders_bitta_zanjir');
  if v is not null then raise exception '081: eski holat nomi qoldi: %', v; end if;
end $$;
