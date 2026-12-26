-- =====================================================================
-- 035: Uzluksiz qo'ng'iroq va ishga tushirish xavfsizligi. 034 dan keyin ishga tushiring
--   1) Qabul qilinmagan buyurtma har 15 soniyada qayta xabar beradi (sayt yopiq bo'lsa ham): sotuvchiga — yangi, kuryerga — tayyor
--   2) 10 daqiqa javob bo'lmasa sayt adminiga, 30 daqiqada buyurtma o'zi yopiladi: mijoz abadiy kutib qolmaydi, zaxira qaytadi
--   3) Bitta internet manzilidan soxta buyurtma to'foni to'xtatiladi
--   4) Har kuni zaxira nusxa (yopiq papka), eski texnik yozuvlar tozalanadi
--   5) "Sinab ko'rish" va "telefon ulanganmi" uchun funksiyalar
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- ---------- 1. Qo'ng'iroq ----------
-- Telegramdagi takroriy xabar: keyingisi kelganda oldingisi o'chadi, chat to'lib ketmaydi
create table if not exists tg_rings (
  order_id   bigint not null references orders(id) on delete cascade,
  chat_id    bigint not null,
  message_id bigint not null,
  created_at timestamptz not null default now(),
  primary key (order_id, chat_id)
);
alter table tg_rings enable row level security; -- siyosat yo'q: brauzer ko'rmaydi
revoke all on tg_rings from anon, authenticated;
grant all on tg_rings to service_role;

-- Hozir jiringlashi kerak bo'lganlar: har do'kondan eng ko'p kutgani va nechta kutayotgani.
-- Birinchi daqiqalarda har 15 soniyada, keyin daqiqasiga bir marta
create or replace function ring_list() returns table(order_id bigint, kind text, since timestamptz, cnt int)
language sql stable security definer set search_path = public as $$
  with w as (
    select o.id, o.store_id, case o.status when 'YANGI' then 'new' else 'ready' end as kind,
           coalesce((select max(e.created_at) from order_events e where e.order_id = o.id and e.status = o.status), o.created_at) as since
      from orders o
     where o.status = 'YANGI' or (o.status = 'TAYYOR' and not o.pickup and o.courier_id is null))
  select distinct on (w.store_id, w.kind) w.id, w.kind, w.since, (count(*) over (partition by w.store_id, w.kind))::int
    from w
   where w.since < now() - interval '12 seconds'
     and (w.since > now() - case w.kind when 'new' then interval '10 minutes' else interval '5 minutes' end
          or (w.since > now() - case w.kind when 'new' then interval '31 minutes' else interval '20 minutes' end and extract(second from now()) < 15))
   order by w.store_id, w.kind, w.since
$$;

-- Qabul qilingan buyurtmalarning takroriy xabari: chatdan olib tashlanadi
create or replace function ring_stale() returns table(order_id bigint, chat_id bigint, message_id bigint)
language sql stable security definer set search_path = public as $$
  select r.order_id, r.chat_id, r.message_id from tg_rings r join orders o on o.id = r.order_id
   where not (o.status = 'YANGI' or (o.status = 'TAYYOR' and not o.pickup and o.courier_id is null)) limit 200
$$;

create or replace function ring_orders() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ring_list()) or exists (select 1 from ring_stale()) then
    perform notify_call('{"event":"ring"}'::jsonb);
  end if;
end $$;

-- ---------- 2. Javobsiz buyurtma ----------
create or replace function nag_orders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id, status, nag, payment_status from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '10 minutes')
               or (status = 'YANGI' and nag >= 1 and updated_at < now() - interval '20 minutes')
               or (status = 'TAYYOR' and not pickup and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
            order by id limit 100 for update skip locked loop
    if r.status = 'YANGI' and r.nag = 0 then
      perform notify_call(jsonb_build_object('event', 'late', 'order_id', r.id, 'status', r.status));
      update orders set nag = 1 where id = r.id;
    elsif r.status = 'YANGI' then
      -- 30 daqiqa javob yo'q: yopiladi, mijozga xabar boradi, taom zaxiraga qaytadi
      update orders set status = 'RAD_ETILDI', reject_reason = 'Do''kon 30 daqiqa ichida javob bermadi',
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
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

-- ---------- 3. Soxta buyurtma to'foni ----------
create table if not exists order_ips (
  order_id   bigint primary key references orders(id) on delete cascade,
  ip         text not null, -- ochiq manzil emas, faqat izi (hash)
  created_at timestamptz not null default now()
);
create index if not exists order_ips_idx on order_ips(ip, created_at);
alter table order_ips enable row level security;
revoke all on order_ips from anon, authenticated;

create or replace function request_ip() returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare h json := nullif(current_setting('request.headers', true), '')::json; v text;
begin
  v := coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(trim(split_part(h->>'x-forwarded-for', ',', 1)), ''));
  return case when v is null then null else encode(sha256(convert_to('yetkaz:' || v, 'utf8')), 'hex') end;
exception when others then return null;
end $$;

-- Mobil internetda ko'p odam bitta manzildan chiqadi: chegara oddiy mijozga tegmaydigan qilib qo'yilgan
create or replace function order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI') >= 8
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 40 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists orders_flood_trg on orders;
create trigger orders_flood_trg after insert on orders for each row execute function order_flood_guard();

-- ---------- 4. Zaxira va tozalash ----------
do $$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets(id, name, public) values ('zaxira', 'zaxira', false) on conflict (id) do nothing;
  drop policy if exists zaxira_admin_read on storage.objects;
  create policy zaxira_admin_read on storage.objects for select to authenticated
    using (bucket_id = 'zaxira' and (storage.foldername(name))[1] = 'malumot' and (select public.is_super_admin()));
end $$;

-- Zaxiraga kiradigan jadvallar (o'zgarmas ro'yxatlar va maxfiy kalitlar kirmaydi)
create or replace function backup_tables() returns text[]
language sql stable security definer set search_path = public as $$
  select array_agg(c.relname::text order by c.relname) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname not in ('districts', 'mahallas', 'regions', 'notify_config', 'tg_codes', 'tg_rings', 'order_ips', 'push_devices', 'push_orders', 'find_attempts')
$$;
create or replace function backup_rows(p_table text, p_from int, p_size int) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not (p_table = any (backup_tables())) then raise exception 'jadval yo''q'; end if;
  execute format('select coalesce(json_agg(t), ''[]'') from (select * from public.%I order by 1, 2 limit $1 offset $2) t', p_table) into r using p_size, p_from;
  return r;
end $$;
-- Kirish hisoblari (parol emas, uning izi): do'konlar tiklangach o'z paroli bilan kira oladi. Faqat server papkasiga
create or replace function backup_users() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  return (select coalesce(json_agg(json_build_object('id', u.id, 'email', u.email, 'encrypted_password', u.encrypted_password, 'raw_user_meta_data', u.raw_user_meta_data, 'created_at', u.created_at)), '[]') from auth.users u);
end $$;

create or replace function clean_old_logs() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $$;

-- ---------- 5. Xodim: "eshitiladimi?" ----------
create or replace function alert_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('push', (select count(*) from push_devices where user_id = auth.uid()), 'tg', (select count(*) from tg_links where user_id = auth.uid()))
$$;

-- Admin paneli: nechta sotuvchi va kuryerga xabar yetadi
create or replace function store_alerts() returns json
language sql stable security definer set search_path = public as $$
  with p as (select id, role from profiles where store_id = my_boss_store() and (role = 'courier' or (role = 'manager' and panel is distinct from 'admin'))),
       ok as (select p.role from p where exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id))
  select json_build_object('seller', (select count(*) from ok where role = 'manager'), 'courier', (select count(*) from ok where role = 'courier'))
$$;

create table if not exists alert_tests (user_id uuid primary key references profiles(id) on delete cascade, at timestamptz not null default now());
alter table alert_tests enable row level security;
revoke all on alert_tests from anon, authenticated;
create or replace function alert_test() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and role in ('manager', 'courier', 'seller', 'super_admin')) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from alert_tests where user_id = auth.uid() and at > now() - interval '20 seconds') then raise exception 'Sinov yuborildi. Yana sinash uchun 20 soniya kuting' using errcode = 'P0001'; end if;
  insert into alert_tests(user_id) values (auth.uid()) on conflict (user_id) do update set at = now();
  perform notify_call(jsonb_build_object('event', 'test', 'user_id', auth.uid()));
end $$;

-- ---------- Ruxsatlar va jadval ----------
revoke all on function ring_list(), ring_stale(), ring_orders(), nag_orders(), request_ip(), order_flood_guard(), backup_tables(), backup_rows(text, int, int), backup_users(), clean_old_logs()
  from public, anon, authenticated;
grant execute on function ring_list(), ring_stale(), backup_tables(), backup_rows(text, int, int), backup_users() to service_role;
revoke all on function alert_state(), store_alerts(), alert_test() from public, anon;
grant execute on function alert_state(), store_alerts(), alert_test() to authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-qongiroq', '15 seconds', 'select public.ring_orders()');
    perform cron.schedule('yetkaz-tozalash', '20 22 * * *', 'select public.clean_old_logs()');
    perform cron.schedule('yetkaz-zaxira', '30 21 * * *', $c$select public.notify_call('{"event":"backup"}'::jsonb, 'zaxira')$c$);
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;
