-- YETKAZ: bazani bitta bosishda o'rnatish (telefondan ham). Supabase → SQL Editor → shu matnni qo'yib Run.
-- Katta fayllarni GitHub'dagi aniq nusxadan o'zi oladi, o'zgarmaganini tekshiradi va ishga tushiradi. Qayta bosilsa ham zarar qilmaydi.
create extension if not exists http with schema extensions;
do $yetkaz$
declare
  manba text := 'https://raw.githubusercontent.com/ozodbekvaliyev2310-hue/YETKAZ./c48dac6f7b020f9f7ed1bdf06bdc9e057da8a9a9/supabase/ORNATISH/';
  r record; j record;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '40000');
  for r in select * from (values (1, '1_asosiy.sql', 'e15650b5be3b6fbf0da7c7e862856ab1'), (2, '2_mahallalar.sql', 'd1184991e7b2754188338c4ed0031fc2')) f(n, nom, izi) order by n loop
    select status, content into j from extensions.http_get(manba || r.nom);
    if j.status <> 200 then raise exception '% yuklanmadi (javob %). Yana Run bosing', r.nom, j.status; end if;
    if md5(j.content) <> r.izi then raise exception '% buzilib keldi. Yana Run bosing', r.nom; end if;
    execute j.content;
  end loop;
end $yetkaz$;
drop extension if exists http;

-- =====================================================================
-- YETKAZ: o'rnatish to'g'ri bo'ldimi? Hech narsani o'zgartirmaydi, faqat o'qiydi.
-- Supabase → SQL Editor → shu matnni qo'yib Run. "holat" ustunida hammasi ✅ bo'lishi kerak.
-- ⚠️ — sayt ishlaydi, lekin shu imkoniyat hali yoqilmagan. ❌ — tuzatish kerak.
-- =====================================================================
create or replace function pg_temp.has_ext(p text) returns boolean language sql as $$ select exists (select 1 from pg_extension where extname = p) $$;
create or replace function pg_temp.cron_jobs() returns int language plpgsql as $$
declare n int := 0; begin
  if to_regclass('cron.job') is not null then execute $q$select count(*) from cron.job where jobname like 'yetkaz-%'$q$ into n; end if; return n;
exception when others then return 0; end $$;
select tekshiruv, case when ok then '✅' when shart then '❌' else '⚠️' end as holat, case when ok then '' else izoh end as nima_qilish from (values
  (1, 'Viloyatlar (14 ta)',              (select count(*) from regions) = 14, true, '1_asosiy.sql ni ishga tushiring'),
  (2, 'Mahallalar yuklangan',            (select count(*) from mahallas) > 9000 and exists (select 1 from mahallas where name = 'Qumtepa MFY') and not exists (select 1 from districts d where not exists (select 1 from mahallas m where m.district_id = d.id)), true, '2_mahallalar.sql ni ishga tushiring'),
  (3, 'Eng oxirgi baza (079)',           to_regprocedure('admin_pay(uuid,text,integer)') is not null and to_regprocedure('choose_plan(text)') is not null and to_regprocedure('chat_open_orders(bigint)') is not null and exists (select 1 from pg_proc where proname = 'place_order' and prosrc !~ 'order_codes') and to_regprocedure('bot_decline(bigint,bigint)') is not null and to_regclass('public.sound_checks_user_idx') is not null and (select bool_and(prosrc !~ 'kirish suratini') from pg_proc where proname = 'register_store') and to_regprocedure('courier_deliver(bigint,text,boolean)') is not null and to_regclass('public.backup_log') is not null and (select launch_closed_at is not null from settings where id = 1) and to_regprocedure('launch_left()') is not null and to_regprocedure('courier_cash()') is not null and to_regprocedure('help_send(uuid,text,text,text)') is not null and to_regprocedure('my_own_store()') is not null and to_regprocedure('store_set_pairs(jsonb)') is not null and to_regclass('public.tg_gate') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stores' and column_name = 'delivery_phone') and to_regprocedure('store_set_layout(text)') is not null and to_regprocedure('ring_mark(bigint,text,integer,boolean)') is not null and to_regprocedure('slug_reserved(text)') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'saved_addresses' and column_name = 'lat') and to_regprocedure('store_month()') is not null and to_regprocedure('store_frozen(uuid)') is not null and exists (select 1 from pg_proc where proname = 'log_client_error' and prosrc like '%site_error%') and exists (select 1 from pg_proc where proname = 'my_courier_work_stores') and exists (select 1 from pg_proc where proname = 'store_alerts' and prosrc like '%owner_id%') and exists (select 1 from pg_trigger where tgname = 'orders_stop_courier_trg') and exists (select 1 from pg_proc where proname = 'trial_move_pending' and prosrc like '%notify_call%') and (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'settings' and column_name = 'service_fee_enabled') = 'false' and to_regprocedure('stock_add(uuid,integer)') is not null and slugify('Шашлычная') = 'shashlychnaya' and to_regprocedure('order_just_new(bigint)') is not null and to_regclass('store_slugs') is not null and to_regprocedure('trial_left(uuid)') is not null and to_regprocedure('seller_set_open(boolean)') is not null and to_regprocedure('nag_stuck()') is not null and exists (select 1 from pg_proc where proname = 'orders_state' and prosrc like '%courier_id%') and to_regprocedure('release_order(bigint)') is not null and to_regprocedure('drop_unpaid()') is not null and to_regprocedure('ring_list()') is not null and to_regprocedure('is_store_seller(uuid)') is not null and to_regprocedure('loyalty_status(uuid,uuid[],text)') is not null and to_regprocedure('admin_paid_months(uuid,integer)') is not null and to_regprocedure('order_item_photo()') is not null and to_regprocedure('admin_delete_store(uuid)') is not null and to_regprocedure('my_store_ids()') is not null and to_regprocedure('place_order_once(uuid,uuid,jsonb,double precision,double precision,text,text,text,text,text,text,text,text,payment_method,text,boolean)') is not null, true, 'Yangi 1_asosiy.sql ni ishga tushiring'),
  (4, 'Himoya hamma jadvalda yoqilgan',  not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity), true, 'Himoyasiz jadval bor: menga ayting'),
  (5, 'Ro''yxatdan o''tish ulangan',     exists (select 1 from pg_trigger where tgname = 'on_auth_user_created'), true, '1_asosiy.sql ni qayta ishga tushiring'),
  (6, 'Rasm ombori',                     (select count(*) from storage.buckets where id in ('images', 'docs')) = 2, true, '1_asosiy.sql ni qayta ishga tushiring'),
  (7, 'Super Admin tayinlangan',         exists (select 1 from profiles where role = 'super_admin'), true, 'Admin hisobini oching va rolini super_admin qiling (README, 2-bo''lim)'),
  (8, 'Emailsiz ro''yxat (Confirm email)', not exists (select 1 from auth.users where email like '%@tel.yetkaz.invalid' and email_confirmed_at is null), true, 'Authentication → Providers → Email → Confirm email ni o''chiring'),
  (9, 'Jonli yangilanish',               exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'orders'), false, 'Bo''lmasa ham panel 20 soniyada yangilanadi'),
  (10, 'Xabarlar yoqilgan',              exists (select 1 from notify_config), false, 'README, 27-bo''lim, 3-qadam'),
  (11, 'Telefon xabarlari kaliti',       exists (select 1 from notify_config where vapid_public is not null), false, 'notify funksiyasini joylang (README, 27-bo''lim)'),
  (12, 'Telegram bot',                   exists (select 1 from notify_config where coalesce(bot, '') <> ''), false, 'TELEGRAM_BOT_TOKEN ni qo''ying (README, 27-bo''lim)'),
  (13, 'Avtomatik eslatmalar (cron)',    pg_temp.has_ext('pg_net') and pg_temp.cron_jobs() >= 3, false, 'Database → Extensions: pg_net va pg_cron ni yoqib, 1_asosiy.sql ni qayta ishga tushiring')
) t(n, tekshiruv, ok, shart, izoh) order by n;
