-- 084 (1-yanvar 2027, egasi belgiladi): kuryerda ko'pi bilan 3 ta zakaz, "Yo'lga chiqdim", olinmagan zakaz belgisi, mijoz cheki, raqam faqat faol zakazda, zaxirani oyda 1 marta tiklab ko'rish, Instagram/Telegram havolasi sharti.
alter table orders add column if not exists go_at timestamptz;       -- kuryer do'konga yo'lga chiqdi (holat emas, belgi)
alter table orders add column if not exists go_told_at timestamptz;  -- "5 daqiqada tayyor" xabari ketdi
alter table orders add column if not exists check_path text;         -- mijoz yuborgan chek rasmi (faqat egasi ochadi)
alter table orders add column if not exists check_nag_at timestamptz;
grant select (go_at, check_path) on orders to anon, authenticated;

/* 8. Bitta kuryerda ko'pi bilan 3 ta faol zakaz. Hamma yo'l (panel, bot, almashtirish) shu yerdan o'tadi */
create or replace function courier_load() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.courier_id is null or new.courier_id is not distinct from old.courier_id then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('kuryer:' || new.courier_id::text, 0));
  if (select count(*) from orders where courier_id = new.courier_id and id <> new.id and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')) >= 3 then
    raise exception 'Qo''lingizda 3 ta zakaz bor. Avval bittasini yetkazing' using errcode = 'P0001';
  end if;
  new.go_at := null; new.go_told_at := null;
  return new;
end $$;
create or replace trigger orders_courier_load before update of courier_id on orders for each row execute function courier_load();

/* 9. Tayyor bo'lishiga 5 daqiqa qolganda kuryer do'konga yo'lga chiqadi */
create or replace function order_due(p_accepted timestamptz, p_prep int) returns timestamptz language sql immutable set search_path to 'public' as $$ select p_accepted + make_interval(mins => p_prep) $$;
create or replace function courier_go(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_at timestamptz;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.courier_id is null or o.courier_id is distinct from live_uid() or auth_role() is distinct from 'courier' then raise exception 'Bu zakaz sizga berilmagan' using errcode = 'P0001'; end if;
  if o.go_at is not null then return; end if;
  if o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA') then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  v_at := order_due(o.accepted_at, o.prep_minutes) - interval '5 minutes';
  if v_at > now() then raise exception 'Hali erta: mahsulot tayyor bo''lishiga 5 daqiqa qolganda chiqasiz (%)', to_char(v_at at time zone 'Asia/Tashkent', 'HH24:MI') using errcode = 'P0001'; end if;
  update orders set go_at = now() where id = o.id;
  insert into order_events(order_id, status, note) values (o.id, o.status, 'Kuryer do''konga yo''lga chiqdi');
end $$;

/* 10. Tayyor ovqatni olmagan mijozning raqami belgilanadi (to'lamagan bo'lsa) */
create or replace function flag_noshow(p_order bigint, p_why text) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order;
  if not found or o.payment_status <> 'TOLANMADI' or (o.transfer_at is not null and o.transfer_no_at is null) or exists (select 1 from phone_flags where order_id = p_order) then return false; end if;
  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by, reason) values (o.customer_phone, o.customer_name, o.store_id, o.id, live_uid(), left(p_why, 300));
  return true;
end $$;
do $m$
declare r record; d text; n int;
begin
  for r in select * from (values
    ('set_order_status', '  update orders set status = p_status,
         courier_name', '  if v_noshow then perform flag_noshow(p_order_id, p_reason); end if; -- 084
  update orders set status = p_status,
         courier_name'),
    ('close_fake_order', '  update orders set status = ''RAD_ETILDI'', reject_reason = v_text where id = o.id;', '  if p_why = ''javobsiz'' and (o.status = ''KURYERDA'' or o.ready_at is not null) then perform flag_noshow(o.id, v_text); end if; -- 084
  update orders set status = ''RAD_ETILDI'', reject_reason = v_text where id = o.id;'),
    ('close_fake_order', '|| v_text || '' (raqam belgilanmadi)''', '|| v_text'),
    ('close_fake_order', 'return json_build_object(''blocked'', null, ''already'', false);', 'return json_build_object(''blocked'', phone_block(o.customer_phone, o.store_id), ''already'', false, ''flagged'', exists (select 1 from phone_flags where order_id = o.id));'),
    ('store_qr_done', 'p_key not in (''joy'', ''stol'', ''vizitka'')', 'p_key not in (''joy'', ''stol'', ''vizitka'', ''havola'')'),
    ('nag_stuck', '  perform tell_resting();', '  perform tell_resting();
  perform nag_courier();'),
    ('order_notify_payload', 'when p_event = ''stopped'' then', 'when p_event in (''stopped'', ''go'') then'),
    ('push_targets', 'when p_event = ''stopped'' then', 'when p_event in (''stopped'', ''go'') then')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0 and (r.b <> '|| v_text' or position('raqam belgilanmadi' in d) = 0);
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '084: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

/* Har daqiqada: kuryerga "yo'lga chiqing", egasiga 10 daqiqa tekshirilmagan chek */
create or replace function nag_courier() returns void language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  for r in update orders set go_told_at = now() where status = 'TAYYORLANMOQDA' and not pickup and courier_id is not null and go_at is null and go_told_at is null and prep_minutes > 7
              and order_due(accepted_at, prep_minutes) - interval '5 minutes' <= now() and order_due(accepted_at, prep_minutes) > now() - interval '30 minutes' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'go', 'order_id', r.id, 'status', r.status));
  end loop;
  for r in update orders set check_nag_at = now() where payment_method = 'TRANSFER' and payment_status = 'TOLANMADI' and transfer_at is not null and transfer_no_at is null and check_nag_at is null
              and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA', 'YETKAZILDI') and transfer_at < now() - interval '10 minutes' and transfer_at > now() - interval '1 day' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'paid', 'order_id', r.id, 'status', r.status));
  end loop;
end $$;

/* 11. Mijoz chek rasmini yuklaydi. Joy nomi tasodifiy: kuzatish kaliti fayl nomida turmaydi */
create table if not exists order_checks (id uuid primary key default gen_random_uuid(), order_id bigint not null references orders(id) on delete cascade, path text not null unique, created_at timestamptz not null default now(), sent_at timestamptz);
create index if not exists order_checks_order on order_checks(order_id);
alter table order_checks enable row level security;
revoke all on order_checks from anon, authenticated;
create or replace function order_check_new(p_token uuid, p_ext text default 'webp') returns text language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v text;
begin
  select * into o from orders where tracking_token = p_token or find_token = p_token for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'TOLANMADI' or not (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') or (o.status = 'YETKAZILDI' and o.status_at > now() - interval '7 days')) then
    raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001';
  end if;
  if (select count(*) from order_checks where order_id = o.id) >= 8 then raise exception 'Chek juda ko''p yuborildi. Do''konga qo''ng''iroq qiling' using errcode = 'P0001'; end if;
  v := 'zakaz/' || gen_random_uuid() || '.' || case when p_ext in ('webp', 'jpg', 'jpeg', 'png') then p_ext else 'webp' end;
  insert into order_checks(order_id, path) values (o.id, v);
  return v;
end $$;
create or replace function order_check_open(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from order_checks where path = p_name and sent_at is null and created_at > now() - interval '15 minutes')
$$;
create or replace function order_check_mine(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from order_checks c join orders o on o.id = c.order_id where c.path = p_name and c.sent_at is not null and o.store_id = my_own_store())
$$;
create or replace function order_check_done(p_token uuid, p_path text) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where tracking_token = p_token or find_token = p_token for update;
  if not found or not exists (select 1 from order_checks where order_id = o.id and path = p_path and sent_at is null) then raise exception 'Chek topilmadi. Qayta yuklang' using errcode = 'P0001'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'docs' and name = p_path) then raise exception 'Chek rasmi yetib bormadi. Qayta yuklang' using errcode = 'P0001'; end if;
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'TOLANMADI' then raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001'; end if;
  update order_checks set sent_at = now() where path = p_path;
  update orders set check_path = p_path, check_nag_at = null, transfer_at = null, transfer_no_at = null where id = o.id; -- "tushmagan" deyilgan bo'lsa ham yangi chek qayta tekshiriladi
  perform customer_transferred(p_token);
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'docs_mijoz_chek') then
    create policy docs_mijoz_chek on storage.objects for insert to anon, authenticated with check (bucket_id = 'docs' and public.order_check_open(name));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'docs_egasi_chek') then
    create policy docs_egasi_chek on storage.objects for select to authenticated using (bucket_id = 'docs' and public.order_check_mine(name));
  end if;
end $$;
-- 60 kundan eski cheklar: zaxira funksiyasi har kecha o'chiradi
create or replace function old_order_checks(p_limit int default 200) returns text[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(path), '{}') from (select c.path from order_checks c join orders o on o.id = c.order_id
    where c.created_at < now() - interval '60 days' and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.payment_status <> 'REFUND_NEEDED' order by c.created_at limit p_limit) x
$$;

/* 12. Mijoz raqami: faol zakazda — shu zakaz bilan ishlayotganlarga, tugagach — faqat egasiga */
create or replace function order_phones(p_ids bigint[]) returns table(id bigint, phone text) language sql stable security definer set search_path to 'public' as $$
  with me as (select live_uid() as uid, my_own_store() as own, coalesce(is_admin(), false) as adm, auth_role() as role, my_store_ids() as st, my_courier_store_ids() as kst)
  select o.id, o.customer_phone from orders o, me where o.id = any (p_ids[1:1000]) and me.uid is not null and (
    me.adm or o.store_id = me.own or o.customer_id = me.uid
    or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (
         o.store_id = any (me.st)
      or (me.role = 'courier' and (o.courier_id = me.uid or (o.courier_id is null and not o.pickup and o.store_id = any (me.kst)))))))
$$;
create or replace function order_find_phone(p_digits text, p_store uuid default null) returns bigint[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(x.id), '{}') from (
    select o.id from orders o where live_uid() is not null and length(regexp_replace(coalesce(p_digits, ''), '\D', '', 'g')) between 4 and 12
       and o.customer_phone like '%' || regexp_replace(p_digits, '\D', '', 'g') || '%'
       and (p_store is null or o.store_id = p_store)
       and (coalesce(is_admin(), false) or o.store_id = my_own_store() or (o.store_id = any (my_store_ids()) and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')))
     order by o.id desc limit 200) x
$$;

/* 14. Zaxirani tiklab ko'rish: alohida sxemaga, jonli jadvallarga tegmasdan */
create table if not exists backup_tests (id bigserial primary key, at timestamptz not null default now(), file text not null, ok boolean not null, tables int not null, rows int not null, note text not null default '');
alter table backup_tests enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'backup_tests' and policyname = 'backup_tests_read') then
    create policy backup_tests_read on backup_tests for select to authenticated using ((select is_super_admin()));
  end if;
end $$;
revoke all on backup_tests from anon, authenticated; grant select on backup_tests to authenticated;
create or replace function backup_test_start() returns void language plpgsql security definer set search_path to 'public' as $$
declare t text;
begin
  execute 'drop schema if exists zaxira_sinov cascade'; execute 'create schema zaxira_sinov';
  foreach t in array backup_tables() loop execute format('create table zaxira_sinov.%I (like public.%I including defaults including constraints including indexes)', t, t); end loop;
end $$;
create or replace function backup_test_load(p_table text, p_rows jsonb) returns int language plpgsql security definer set search_path to 'public' as $$
declare c text; n int;
begin
  if not (p_table = any (backup_tables())) then raise exception 'jadval yo''q: %', p_table; end if;
  if jsonb_array_length(p_rows) = 0 then return 0; end if;
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into c from pg_attribute a
   where a.attrelid = format('public.%I', p_table)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and p_rows->0 ? a.attname;
  execute format('insert into zaxira_sinov.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)', p_table, c, c, p_table) using p_rows;
  get diagnostics n = row_count; return n;
end $$;
-- p_want: fayldagi qatorlar soni; p_users: hisoblar faylidagi id lar
create or replace function backup_test_finish(p_file text, p_want jsonb, p_users uuid[]) returns json language plpgsql security definer set search_path to 'public' as $$
declare r record; n bigint; bad text := ''; v_rows int := 0; v_tables int := 0; v_ok boolean;
begin
  if p_want = '{}'::jsonb or to_regclass('zaxira_sinov.profiles') is null then -- nusxa ochilmadi: shu ham yoziladi
    perform backup_test_start(); bad := p_file || '; ';
  end if;
  for r in select key as t, value::int as want from jsonb_each_text(p_want) loop
    execute format('select count(*) from zaxira_sinov.%I', r.t) into n;
    v_tables := v_tables + 1; v_rows := v_rows + n::int;
    if n <> r.want then bad := bad || r.t || ': ' || r.want || ' o''rniga ' || n || '; '; end if;
  end loop;
  -- bog'lanishlar: har zakazning do'koni, har mahsulotning do'koni va h.k. joyidami
  for r in select c.conrelid::regclass::text as t, c.confrelid::regclass::text as p, a.attname as col, b.attname as pcol from pg_constraint c
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
            where c.contype = 'f' and c.connamespace = 'public'::regnamespace and cardinality(c.conkey) = 1 and c.conrelid::regclass::text = any (backup_tables()) and c.confrelid::regclass::text = any (backup_tables()) loop
    execute format('select count(*) from zaxira_sinov.%I x where x.%I is not null and not exists (select 1 from zaxira_sinov.%I y where y.%I = x.%I)', r.t, r.col, r.p, r.pcol, r.col) into n;
    if n > 0 then bad := bad || r.t || '.' || r.col || ': ' || n || ' tasi egasiz; '; end if;
  end loop;
  execute 'select count(*) from zaxira_sinov.profiles where not (id = any ($1))' into n using p_users;
  if n > 0 then bad := bad || 'kirish hisobi yo''q: ' || n || '; '; end if;
  v_ok := bad = '' and v_tables > 0 and cardinality(p_users) > 0;
  insert into backup_tests(file, ok, tables, rows, note) values (p_file, v_ok, v_tables, v_rows, left(bad, 500));
  execute 'drop schema if exists zaxira_sinov cascade';
  if not v_ok then perform notify_call(jsonb_build_object('event', 'site_error', 'msg', 'Zaxira tiklash sinovi o''tmadi: ' || left(bad, 180), 'page', '/admin/', 'device', ''), 'admin-bot'); end if;
  return json_build_object('ok', v_ok, 'file', p_file, 'tables', v_tables, 'rows', v_rows, 'note', bad);
end $$;
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-zaxira-sinov', '0 22 1 * *', $c$select public.notify_call('{"event":"check"}'::jsonb, 'zaxira')$c$); -- har oyning 2-kuni 03:00 Toshkent
  end if;
end $$;

revoke all on function courier_load(), order_due(timestamptz, int), courier_go(bigint), flag_noshow(bigint, text), nag_courier(), order_check_new(uuid, text), order_check_open(text), order_check_mine(text), order_check_done(uuid, text), old_order_checks(int),
  order_phones(bigint[]), order_find_phone(text, uuid), backup_test_start(), backup_test_load(text, jsonb), backup_test_finish(text, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function courier_go(bigint), order_phones(bigint[]), order_find_phone(text, uuid), order_check_mine(text) to authenticated;
grant execute on function order_check_new(uuid, text), order_check_open(text), order_check_done(uuid, text) to anon, authenticated;
grant execute on function old_order_checks(int), backup_test_start(), backup_test_load(text, jsonb), backup_test_finish(text, jsonb, uuid[]) to service_role;
grant select, delete on order_checks to service_role;
