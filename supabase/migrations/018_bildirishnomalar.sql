-- =====================================================================
-- 018: Har bosqichda kerakli odamga xabar — sayt YOPIQ bo'lsa ham. 017 dan keyin ishga tushiring
--   Yangi buyurtma        → kafe egasi va menejer (3 daqiqada qabul qilinmasa — yana, 10 daqiqada — admin ham biladi)
--   Buyurtma tayyor       → shu buyurtmani ola oladigan kuryerlar (5 daqiqada olinmasa — yana, kafe ham biladi)
--   Qabul / yo'lda / yetkazildi / rad / bekor → mijoz (hisobsiz, shu buyurtma uchun yoqqan bo'lsa)
--   Mijoz yoki admin bekor qildi → kafe va buyurtmani olgan kuryer
--   Yangi kafe / kuryer arizasi → admin;   tasdiqlandi / rad etildi → kafe egasi
-- Yo'llar: telefon bildirishnomasi (Web Push) va Telegram bot. Yuboradigan — Edge Function "notify".
-- =====================================================================
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net yoqilmadi: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron yoqilmadi: %', sqlerrm; end $$;

-- Push kalitlari va bot nomi: funksiya birinchi ishlaganda o'zi yozadi (qo'lda hech narsa kerak emas)
alter table notify_config add column if not exists vapid_public text;
alter table notify_config add column if not exists vapid_private text;
alter table notify_config add column if not exists bot text;

create table if not exists push_devices (
  endpoint   text primary key check (char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) between 80 and 100),
  auth       text not null check (char_length(auth) between 20 and 30),
  user_id    uuid references profiles(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on push_devices(user_id);
create table if not exists push_orders (
  order_id bigint not null references orders(id) on delete cascade,
  endpoint text not null references push_devices(endpoint) on delete cascade,
  primary key (order_id, endpoint)
);
create index if not exists push_orders_endpoint_idx on push_orders(endpoint);
create table if not exists order_chats (
  order_id bigint not null references orders(id) on delete cascade,
  chat_id  bigint not null,
  primary key (order_id, chat_id)
);
-- Siyosat yo'q: brauzerdan to'g'ridan-to'g'ri o'qib ham, yozib ham bo'lmaydi — faqat quyidagi funksiyalar orqali
alter table push_devices enable row level security;
alter table push_orders enable row level security;
alter table order_chats enable row level security;
revoke all on push_devices, push_orders, order_chats from anon, authenticated;
grant all on push_devices, push_orders, order_chats to service_role;
grant select, update on notify_config to service_role;

alter table orders add column if not exists nag smallint not null default 0;

-- Saytga kerakli ochiq ma'lumot (maxfiy kalit va so'z qaytarilmaydi)
create or replace function notify_info() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('key', (select vapid_public from notify_config where id = 1), 'bot', (select bot from notify_config where id = 1))
$$;

-- Qurilmani yozish. p_token — mijozning buyurtma kaliti (hisobsiz); p_token yo'q — kirgan xodim
create or replace function push_save(p_endpoint text, p_p256dh text, p_auth text, p_token uuid default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_order bigint; v_uid uuid := auth.uid();
begin
  -- faqat brauzerlarning rasmiy push xizmatlari: boshqa manzilga so'rov yubortirib bo'lmaydi
  if p_endpoint !~ '^https://([a-z0-9-]+\.)*(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' and p_endpoint !~ '^https://[a-z0-9-]+\.google\.com/fcm/' then
    raise exception 'Bu brauzer bildirishnomasi qo''llanmaydi' using errcode = 'P0001';
  end if;
  if p_token is not null then
    select id into v_order from orders where tracking_token = p_token and status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI');
    if v_order is null then return false; end if;
    insert into push_devices(endpoint, p256dh, auth) values (p_endpoint, p_p256dh, p_auth)
      on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now();
    if (select count(*) from push_orders where order_id = v_order) < 5 then
      insert into push_orders values (v_order, p_endpoint) on conflict do nothing;
    end if;
    return true;
  end if;
  if v_uid is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  insert into push_devices(endpoint, p256dh, auth, user_id) values (p_endpoint, p_p256dh, p_auth, v_uid)
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = v_uid, updated_at = now();
  delete from push_devices where user_id = v_uid and endpoint not in (select endpoint from push_devices where user_id = v_uid order by updated_at desc limit 10);
  return true;
end $$;

-- Hisobdan chiqdi: shu qurilmaga xodim xabarlari kelmaydi (mijoz sifatidagi buyurtmalari qoladi)
create or replace function push_off(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  update push_devices set user_id = null where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Mijoz botda "Start" bosdi: buyurtma kaliti bilan chatni bog'lash (faqat server)
create or replace function bot_link_order(p_token uuid, p_chat bigint) returns json
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  if o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and (select count(*) from order_chats where order_id = o.id) < 5 then
    insert into order_chats values (o.id, p_chat) on conflict do nothing;
  end if;
  return json_build_object('id', o.id, 'store', o.store_name, 'status', o.status, 'token', o.tracking_token);
end $$;

-- Hodisa bo'yicha telefonlar (faqat server)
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

-- "notify" (yoki shu manzildagi boshqa) funksiyani kutmasdan chaqirish. Sozlanmagan bo'lsa — jim; asosiy ishga xalaqit bermaydi
create or replace function notify_call(p_body jsonb, p_fn text default 'notify') returns void
language plpgsql security definer set search_path = public as $$
declare c notify_config%rowtype;
begin
  select * into c from notify_config where id = 1;
  if found and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 8000)'
      using regexp_replace(c.url, '/[^/]+/?$', '/' || p_fn), p_body, jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
  end if;
exception when others then null;
end $$;

create or replace function notify_order_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed then return new; end if;
  if new.status = 'YANGI' then
    perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status));
  elsif new.status = 'TAYYOR' and new.courier_id is null then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR')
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

create or replace function notify_store_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status = 'PENDING' then
    perform notify_call(jsonb_build_object('event', 'new_app', 'store_id', new.id), 'admin-bot');
    perform notify_call(jsonb_build_object('event', 'app_new', 'store_id', new.id));
  elsif tg_op = 'UPDATE' and new.status = 'APPROVED' and old.status is distinct from 'APPROVED' then
    perform notify_call(jsonb_build_object('event', 'approved', 'store_id', new.id), 'admin-bot');
    perform notify_call(jsonb_build_object('event', 'app_ok', 'store_id', new.id));
  elsif tg_op = 'UPDATE' and new.status = 'BLOCKED' and old.status = 'PENDING' then
    perform notify_call(jsonb_build_object('event', 'app_no', 'store_id', new.id));
  end if;
  return new;
end $$;

create or replace function notify_courier_app() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_call(jsonb_build_object('event', 'courier_new', 'name', new.full_name, 'district', new.district));
  return new;
end $$;
drop trigger if exists courier_app_notify on courier_applications;
create trigger courier_app_notify after insert on courier_applications for each row execute function notify_courier_app();

-- Manzil yozilishi bilan funksiyalar o'zini sozlaydi: push kalitlari, bot nomi, bot webhook'i
create or replace function notify_config_ready() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_call('{"event":"setup"}'::jsonb);
  perform notify_call('{"event":"setup"}'::jsonb, 'admin-bot');
  return new;
end $$;
drop trigger if exists notify_config_ready_trg on notify_config;
create trigger notify_config_ready_trg after insert or update of url, secret on notify_config for each row execute function notify_config_ready();

-- Har daqiqada: e'tiborsiz qolgan buyurtmani eslatish (har bosqichda bir marta)
create or replace function nag_orders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id, status, nag from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '3 minutes')
               or (status = 'YANGI' and nag = 1 and updated_at < now() - interval '7 minutes')
               or (status = 'TAYYOR' and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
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

-- Jadval o'zi qo'yiladi (pg_cron bo'lsa): eslatma, obuna, kunlik hisobot (23:50 Toshkent)
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-navbat', '* * * * *', 'select public.nag_orders()');
    perform cron.schedule('yetkaz-obuna-eslatma', '*/10 * * * *', $c$select public.notify_call('{}'::jsonb, 'plan-reminders')$c$);
    perform cron.schedule('yetkaz-kunlik-hisobot', '50 18 * * *', $c$select public.notify_call('{}'::jsonb, 'daily-report')$c$);
  end if;
exception when others then raise notice 'Jadval qo''yilmadi: %', sqlerrm;
end $$;

revoke all on function notify_info(), push_save(text, text, text, uuid), push_off(text) from public;
grant execute on function notify_info(), push_save(text, text, text, uuid) to anon, authenticated;
grant execute on function push_off(text) to authenticated;
revoke all on function bot_link_order(uuid, bigint), push_targets(text, bigint, uuid), order_notify_payload(bigint, text), notify_call(jsonb, text),
  nag_orders(), notify_order_event(), notify_store_event(), notify_courier_app(), notify_config_ready() from public, anon, authenticated;
grant execute on function bot_link_order(uuid, bigint), push_targets(text, bigint, uuid), order_notify_payload(bigint, text) to service_role;
