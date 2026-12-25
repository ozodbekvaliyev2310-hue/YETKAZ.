-- =====================================================================
-- 034: Telegramni ulash — bitta tugma: saytdagi "Telegramni ulash" → Telegram → Start. 033 dan keyin ishga tushiring
--   1) Domen, BotFather'dagi /setdomain va Vercel sozlamasi kerak emas: saytdagi havolada bir martalik kod bor
--   2) Bitta Telegram bir nechta panelga ulanadi (kichik kafeda bir odam ham egasi, ham sotuvchi, ham kuryer)
--      va bitta panelga bir nechta telefon ulanadi (2 smenadagi 2 sotuvchi) — keyingisi oldingisini uzib qo'ymaydi
--   3) Panel paroli almashsa — unga ulangan Telegramlar uziladi: ishdan ketgan odamga buyurtma bormaydi
--   4) Bot kaliti Supabase'ga qo'yilgach, bot 5 daqiqada o'zi ishga tushadi
-- profiles.telegram_id endi faqat "ulangan" belgisi (sayt shuni o'qiydi); kimga yuborish — tg_links.
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- ---------- 1. Jadvallar ----------
create table if not exists tg_links (
  user_id    uuid not null references profiles(id) on delete cascade,
  chat_id    bigint not null,
  created_at timestamptz not null default now(),
  primary key (user_id, chat_id)
);
create index if not exists tg_links_chat_idx on tg_links(chat_id);
create table if not exists tg_codes (
  code       uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '1 hour',
  used_by    bigint
);
create index if not exists tg_codes_user_idx on tg_codes(user_id);
-- Siyosat yo'q: brauzer bu jadvallarni ko'rmaydi, faqat quyidagi funksiyalar
alter table tg_links enable row level security;
alter table tg_codes enable row level security;
revoke all on tg_links, tg_codes from anon, authenticated;
grant all on tg_links, tg_codes to service_role;

-- Bitta Telegram — bir nechta panel
alter table profiles drop constraint if exists profiles_telegram_id_key;
insert into tg_links(user_id, chat_id) select id, telegram_id from profiles where telegram_id is not null on conflict do nothing;

-- ---------- 2. Uzish ----------
-- Belgi olib tashlansa (saytdagi "O'chirish", hisob o'chirilishi) yoki panel paroli almashsa — hamma ulanish uziladi
create or replace function tg_links_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_reset boolean := new.password_set_at is distinct from old.password_set_at and (old.panel is not null or new.password_set_at is null);
begin
  if v_reset then new.telegram_id := null; end if;
  if new.telegram_id is null and (v_reset or old.telegram_id is not null) then
    delete from tg_links where user_id = new.id;
    delete from tg_codes where user_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists profiles_tg_guard on profiles;
create trigger profiles_tg_guard before update of telegram_id, password_set_at on profiles for each row execute function tg_links_guard();

-- Botdagi /stop yoki odam botni bloklagan: shu Telegram hamma paneldan uziladi
create or replace function bot_unlink_chat(p_chat bigint) returns int
language plpgsql security definer set search_path = public as $$
declare v uuid[]; u uuid;
begin
  with d as (delete from tg_links where chat_id = p_chat returning user_id) select coalesce(array_agg(user_id), '{}') into v from d;
  foreach u in array v loop
    update profiles set telegram_id = (select l.chat_id from tg_links l where l.user_id = u order by l.created_at desc limit 1) where id = u;
  end loop;
  delete from order_chats where chat_id = p_chat;
  return cardinality(v);
end $$;

-- ---------- 3. Ulash ----------
-- Saytdagi tugma uchun kod: 1 soat yashaydi, bitta Telegramga yaraydi. Bot hali yo'q bo'lsa — null (tugma chiqmaydi)
create or replace function tg_link_code() returns text
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if not exists (select 1 from notify_config where id = 1 and coalesce(bot, '') <> '') then return null; end if;
  delete from tg_codes where expires_at < now() - interval '1 day';
  select code into v from tg_codes where user_id = auth.uid() and used_by is null and expires_at > now() + interval '20 minutes' order by expires_at desc limit 1;
  if v is null then insert into tg_codes(user_id) values (auth.uid()) returning code into v; end if;
  return 'u' || replace(v::text, '-', '');
end $$;

-- Shu hisob nima ekanini odam tilida: bot xabarida ko'rinadi
create or replace function tg_account(p_user uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'kind', case when p.role = 'super_admin' then 'super' when p.role = 'courier' then 'kuryer' when p.panel = 'admin' then 'admin'
                 when p.role = 'manager' then 'sotuvchi' when p.role = 'seller' then 'pro' when s.id is not null then 'ariza' else 'mijoz' end,
    'store', s.name)
    from profiles p
    left join lateral (select st.id, st.name from stores st where st.id = p.store_id or st.owner_id = p.id order by (st.id = p.store_id) desc nulls last, st.created_at desc limit 1) s on true
   where p.id = p_user
$$;

-- Bot: /start u<kod>. Telegram bitta xabarni ikki marta yuborsa ham natija bir xil
create or replace function bot_link_account(p_code uuid, p_chat bigint) returns json
language plpgsql security definer set search_path = public as $$
declare c tg_codes%rowtype;
begin
  select * into c from tg_codes where code = p_code for update;
  if not found or c.expires_at < now() or c.used_by <> p_chat then
    return json_build_object('ok', false, 'why', 'old');
  end if;
  if not exists (select 1 from tg_links where user_id = c.user_id and chat_id = p_chat)
     and (select count(*) from tg_links where user_id = c.user_id) >= 5 then
    return json_build_object('ok', false, 'why', 'many');
  end if;
  insert into tg_links(user_id, chat_id) values (c.user_id, p_chat) on conflict do nothing;
  update tg_codes set used_by = p_chat where code = p_code;
  update profiles set telegram_id = p_chat where id = c.user_id;
  return json_build_object('ok', true, 'account', tg_account(c.user_id));
end $$;

-- Bot: /holat — shu Telegram qaysi panellarga ulangan
create or replace function bot_chat_accounts(p_chat bigint) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(tg_account(l.user_id) order by l.created_at), '[]'::json) from tg_links l where l.chat_id = p_chat
$$;

-- ---------- 4. Kimga yuborish ----------
create or replace function admin_telegram_chats() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct l.chat_id), '{}') from tg_links l join profiles p on p.id = l.user_id where p.role = 'super_admin'
$$;

-- p_who: 'egasi' — do'kon egasi, 'admin' — do'konning Admin paneli
create or replace function store_chats(p_store uuid, p_who text) returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct l.chat_id), '{}')
    from tg_links l join profiles p on p.id = l.user_id join stores s on s.id = p_store
   where case p_who when 'egasi' then p.id = s.owner_id when 'admin' then p.store_id = s.id and p.panel = 'admin' else false end
$$;

create or replace function order_notify_payload(p_order bigint, p_event text)
returns table(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total int,
              payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text,
              pickup boolean, missed boolean)
language sql stable security definer set search_path = public as $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier'
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'customer' then
           array(select l.chat_id from tg_links l where l.user_id = o.customer_id
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select l.chat_id from tg_links l where l.user_id = o.courier_id)
         when p_event = 'late' then
           admin_telegram_chats()
         else
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where (p.store_id = o.store_id and p.role = 'manager' and p.panel is distinct from 'admin') or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$$;

drop function if exists store_app_payload(uuid);
create function store_app_payload(p_store uuid)
returns table(id uuid, name text, category text, status store_status, plan_name text, amount int, is_trial boolean, period_days int,
              phone text, owner_name text, address text, plan_paid_until timestamptz, created_at timestamptz,
              admin_chats bigint[], owner_chats bigint[])
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.category, s.status, pl.name,
         case when pl.is_custom then s.custom_price else coalesce(s.custom_price, pl.price) end,
         pl.is_trial, pl.period_days,
         s.phone, coalesce(o.full_name, ''),
         concat_ws(', ', r.name, s.district, nullif(s.mfy, ''), s.address),
         s.plan_paid_until, s.created_at, admin_telegram_chats(), store_chats(s.id, 'egasi')
    from stores s
    join plans pl on pl.id = s.plan_id
    left join regions r on r.id = s.region_id
    left join profiles o on o.id = s.owner_id
   where s.id = p_store
$$;

create or replace function bot_set_store_status(p_admin_tg bigint, p_store uuid, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare v_admin uuid; v_status store_status;
begin
  select p.id into v_admin from tg_links l join profiles p on p.id = l.user_id where l.chat_id = p_admin_tg and p.role = 'super_admin' limit 1;
  if v_admin is null then return 'forbidden'; end if;
  select status into v_status from stores where id = p_store for update; -- ikki marta tez bosilsa ham bir marta bajariladi
  if v_status is null then return 'not_found'; end if;
  if v_status <> 'PENDING' then return 'already_' || lower(v_status::text); end if;

  -- auth.uid() shu tranzaksiyada admin bo'ladi (is_super_admin va audit uchun)
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  if p_action = 'approve' then
    perform admin_set_store_status(p_store, 'APPROVED', 1);
    return 'approved';
  elsif p_action = 'reject' then
    perform admin_set_store_status(p_store, 'BLOCKED', 0);
    return 'rejected';
  end if;
  return 'bad_action';
end $$;

-- Kunlik hisobot: qabul qiluvchilar tg_links'dan (qolgani 032 dagidek)
do $do$
declare d text; n text;
begin
  select pg_get_functiondef('daily_report_payload(date)'::regprocedure) into d;
  if d not like '%tg_links%' then
    n := regexp_replace(d, 'array\(select distinct pr\.telegram_id from profiles pr\s+where pr\.telegram_id is not null\s+and \(',
                        'array(select distinct l.chat_id from tg_links l join profiles pr on pr.id = l.user_id where (');
    if n = d then raise exception 'daily_report_payload kutilganidek emas'; end if;
    execute n;
  end if;
end $do$;

-- ---------- 5. Bot o'zi ishga tushadi ----------
-- Kalit qo'yilgach 5 daqiqa ichida ulanadi; keyin kuniga bir marta (04:00) ulanish tekshirilib, tiklanadi
create or replace function bot_ensure() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from notify_config where id = 1 and coalesce(bot, '') = '')
     or (extract(hour from now() at time zone 'utc') = 23 and extract(minute from now()) < 5) then
    perform notify_call('{"event":"setup"}'::jsonb, 'admin-bot');
  end if;
end $$;
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-bot', '*/5 * * * *', $c$select public.bot_ensure()$c$);
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;

revoke all on function tg_links_guard(), bot_unlink_chat(bigint), tg_link_code(), tg_account(uuid), bot_link_account(uuid, bigint), bot_chat_accounts(bigint),
  admin_telegram_chats(), store_chats(uuid, text), order_notify_payload(bigint, text), store_app_payload(uuid), bot_set_store_status(bigint, uuid, text), bot_ensure()
  from public, anon, authenticated;
grant execute on function tg_link_code() to authenticated;
grant execute on function bot_unlink_chat(bigint), bot_link_account(uuid, bigint), bot_chat_accounts(bigint), admin_telegram_chats(), store_chats(uuid, text),
  order_notify_payload(bigint, text), store_app_payload(uuid), bot_set_store_status(bigint, uuid, text) to service_role;
