-- 070 (31-dekabr): bot bo'limli bo'ldi va xabar yo'qolmaydi
-- 1) Telegram "sekinlash" desa yoki javob bermasa xabar navbatda kutadi va o'zi qayta ketadi
create table if not exists public.tg_outbox (
  id bigint generated always as identity primary key, chat_id bigint not null, body jsonb not null,
  order_id bigint references public.orders(id) on delete cascade, need text, -- need: zakaz shu holatda bo'lsagina yuboriladi
  tries int not null default 0, try_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '2 hours');
create index if not exists tg_outbox_try_idx on public.tg_outbox(try_at);
create index if not exists tg_outbox_order_idx on public.tg_outbox(order_id);
create index if not exists order_chats_chat_idx on public.order_chats(chat_id);
-- 2) Bazadan yuborilgan chaqiruv: funksiya bir lahza ishlamay qolsa qayta chaqiriladi
create table if not exists public.notify_calls (
  id bigint generated always as identity primary key, req bigint not null, fn text not null, body jsonb not null, tries int not null default 0, at timestamptz not null default now());
create index if not exists notify_calls_at_idx on public.notify_calls(at);
alter table public.tg_outbox enable row level security; alter table public.notify_calls enable row level security;
revoke all on public.tg_outbox, public.notify_calls from anon, authenticated;
grant select, insert, update, delete on public.tg_outbox, public.notify_calls to service_role;

create or replace function public.notify_call(p_body jsonb, p_fn text default 'notify') returns void
language plpgsql security definer set search_path = public as $$
declare c notify_config%rowtype; v_req bigint;
begin
  select * into c from notify_config where id = 1;
  if found and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 25000)' into v_req
      using regexp_replace(c.url, '/[^/]+/?$', '/' || p_fn), p_body, jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
    -- ring va outbox baribir har 15 soniyada qaytadi; sinov va sozlash takrorlanmaydi
    if v_req is not null and coalesce(p_body->>'event', '') not in ('', 'ring', 'outbox', 'test', 'setup', 'backup') then
      insert into notify_calls(req, fn, body) values (v_req, p_fn, p_body);
    end if;
  end if;
exception when others then null;
end $$;

/* Javobi kelgan chaqiruv o'chadi; 5xx yoki ulanmagan bo'lsa ko'pi bilan 5 marta qayta. Vaqti tugagani (timeout) takrorlanmaydi: u bajarilgan bo'lishi mumkin */
create or replace function public.notify_retry() returns int
language plpgsql security definer set search_path = public as $$
declare r record; c notify_config%rowtype; v_req bigint; n int := 0;
begin
  if to_regclass('net._http_response') is null or not exists (select 1 from notify_calls where at < now() - interval '5 seconds') then return 0; end if;
  select * into c from notify_config where id = 1;
  if not found then return 0; end if;
  for r in execute $q$ select q.id, q.fn, q.body, q.tries, q.at, h.id as got, h.status_code as code, h.error_msg as err, h.timed_out as late
             from notify_calls q left join net._http_response h on h.id = q.req
            where q.at < now() - interval '5 seconds' order by q.id limit 300 for update of q skip locked $q$ loop
    if r.got is null and r.at > now() - interval '90 seconds' then continue; end if; -- hali javob kutilyapti
    if r.tries >= 5 or r.at < now() - interval '30 minutes' or (r.got is not null and (coalesce(r.code, 0) between 200 and 499 or coalesce(r.late, false))) then
      delete from notify_calls where id = r.id;
    else
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 25000)' into v_req
        using regexp_replace(c.url, '/[^/]+/?$', '/' || r.fn), r.body, jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
      update notify_calls set req = v_req, tries = r.tries + 1, at = now() where id = r.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;

/* Navbatdagi xabarlar: keyingi urinish har safar uzoqroq. Zakaz holati o'zgargan bo'lsa eskirgan xabar ketmaydi */
create or replace function public.outbox_take(p_limit int default 100) returns table(id bigint, chat_id bigint, body jsonb, order_id bigint, need text)
language plpgsql security definer set search_path = public as $$
begin
  delete from tg_outbox x where x.expires_at < now() or x.tries >= 60 or (x.need is not null and not exists (select 1 from orders o where o.id = x.order_id and o.status::text = x.need
    and (x.need <> 'TAYYOR' or o.pickup or o.courier_id is null)));
  return query
    update tg_outbox t set tries = t.tries + 1, try_at = now() + least(60, 8 * power(2, t.tries)) * interval '1 second'
     where t.id in (select x.id from tg_outbox x where x.try_at <= now() order by (x.order_id is null), x.id limit p_limit for update skip locked) returning t.id, t.chat_id, t.body, t.order_id, t.need;
end $$;

/* Bitta ish bir vaqtda bitta joyda: yuzlab do'kon jiringlayotganda ikki chaqiruv ustma-ust tushib, xabar ikkitalashmasin */
create table if not exists public.tg_lease (name text primary key, until timestamptz not null);
alter table public.tg_lease enable row level security; revoke all on public.tg_lease from anon, authenticated;
create or replace function public.bot_lease(p_name text, p_sec int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_sec <= 0 then delete from tg_lease where name = p_name; return true; end if;
  insert into tg_lease as l values (p_name, now() + p_sec * interval '1 second') on conflict (name) do update set until = excluded.until where l.until < now();
  return found;
end $$;

/* Telegram butun botga sekundiga 30 ta xabar ruxsat beradi. Navbat bitta: har yuborishdan oldin "necha ms kutay" deb so'raladi.
   p_hold > 0 — Telegram "shuncha soniya to'xta" dedi */
create unlogged table if not exists public.tg_rate (id int primary key default 1 check (id = 1), next_at timestamptz not null default now(), gap numeric not null default 40); -- gap: ikki xabar orasi (ms). Telegram to'xtatsa uzayadi, keyin asta qaytadi
alter table public.tg_rate enable row level security; revoke all on public.tg_rate from anon, authenticated;
create or replace function public.tg_turn(p_hold int default 0) returns int
language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if p_hold > 0 then
    update tg_rate set gap = case when next_at < clock_timestamp() + interval '1 second' * (p_hold - 1) then least(150, gap * 1.25) else gap end, next_at = greatest(next_at, clock_timestamp() + p_hold * interval '1 second') where id = 1; return 0;
  end if;
  insert into tg_rate as r values (1, clock_timestamp() + interval '40 ms') on conflict (id) do update
    set next_at = greatest(r.next_at, clock_timestamp()) + case when r.next_at > clock_timestamp() + interval '15 seconds' then interval '0' else r.gap * interval '1 ms' end, gap = greatest(40, r.gap - 0.1) returning next_at - gap * interval '1 ms' into v;
  return greatest(0, ceil(extract(epoch from v - clock_timestamp()) * 1000))::int;
end $$;

/* Do'kon uchun jiringlash hozirgina boshlangan bo'lsa — false. Aks holda vaqtini yozib qo'yadi */
create or replace function public.ring_claim(p_order bigint, p_kind text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select store_id into v from orders where id = p_order;
  perform pg_advisory_xact_lock(hashtext('ring' || v::text || p_kind));
  if exists (select 1 from order_rings where order_id = p_order and kind = p_kind and at > now() - interval '10 seconds') then return false; end if;
  insert into order_rings(order_id, kind, sent, tries)
  select o.id, p_kind, 0, 0 from orders o where o.store_id = v and case p_kind when 'new' then o.status = 'YANGI' else o.status = 'TAYYOR' and not o.pickup and o.courier_id is null end
  on conflict (order_id, kind) do update set at = now(), sent = 0;
  return true;
end $$;

create or replace function public.ring_orders() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ring_list()) or exists (select 1 from ring_stale()) then perform notify_call('{"event":"ring"}'::jsonb); end if;
  if exists (select 1 from tg_outbox where try_at <= now()) then perform notify_call('{"event":"outbox"}'::jsonb); end if;
  perform notify_retry();
end $$;

/* 3) Ulanganda: ism, do'kon va (xodim bo'lsa) egasining Telegrami — egasi ham biladi */
create or replace function public.store_tg_state(p_store uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('store', s.name, 'slug', s.slug, 'status', s.status,
    'egasi', (select count(*) from tg_links l where l.user_id = s.owner_id),
    'sotuvchi', (select count(*) from tg_links l join profiles p on p.id = l.user_id where p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin'),
    'kuryer', (select count(*) from tg_links l join profiles p on p.id = l.user_id where p.store_id = s.id and p.role = 'courier'))
    from stores s where s.id = p_store
$$;
create or replace function public.staff_news(p_user uuid, p_chat bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('kind', case when p.role = 'courier' then 'kuryer' else 'sotuvchi' end, 'name', p.full_name, 'state', store_tg_state(s.id),
    'chats', (select coalesce(json_agg(distinct l.chat_id), '[]'::json) from tg_links l where l.user_id = s.owner_id and l.chat_id <> p_chat))
    from profiles p join stores s on s.id = p.store_id
   where p.id = p_user and p.id <> s.owner_id and p.role in ('courier', 'manager')
$$;
create or replace function public.bot_link_account(p_code uuid, p_chat bigint) returns json
language plpgsql security definer set search_path = public as $$
declare c tg_codes%rowtype; v_new boolean;
begin
  select * into c from tg_codes where code = p_code for update;
  if not found or c.expires_at < now() or c.used_by <> p_chat then return json_build_object('ok', false, 'why', 'old'); end if;
  v_new := not exists (select 1 from tg_links where user_id = c.user_id and chat_id = p_chat);
  if v_new and (select count(*) from tg_links where user_id = c.user_id) >= 5 then return json_build_object('ok', false, 'why', 'many'); end if;
  insert into tg_links(user_id, chat_id) values (c.user_id, p_chat) on conflict do nothing;
  update tg_codes set used_by = p_chat where code = p_code;
  update profiles set telegram_id = p_chat where id = c.user_id;
  return json_build_object('ok', true, 'account', tg_account(c.user_id), 'name', (select full_name from profiles where id = c.user_id), 'fresh', v_new,
    'news', case when v_new then staff_news(c.user_id, p_chat) end);
end $$;
/* Botni bloklagan yoki /stop bosgan: ulanish uziladi, xodim bo'lsa egasiga aytiladi */
create or replace function public.bot_lost(p_chat bigint) returns json
language plpgsql security definer set search_path = public as $$
declare v json; n int; v_who uuid[];
begin
  select coalesce(array_agg(user_id), '{}') into v_who from tg_links where chat_id = p_chat;
  n := bot_unlink_chat(p_chat); -- avval uziladi: egasiga jamoaning hozirgi holati boradi
  select coalesce(json_agg(x.j), '[]'::json) into v from (select staff_news(u, p_chat) as j from unnest(v_who) u) x where x.j is not null;
  delete from tg_outbox where chat_id = p_chat;
  return json_build_object('n', n, 'news', v);
end $$;

/* 4) Bo'limlar. Har kim faqat o'z panelidagini ko'radi: Telegram qaysi profilga ulangan bo'lsa, huquqi ham o'sha */
create or replace function public.bot_open_orders(p_chat bigint) returns json
language sql stable security definer set search_path = public as $$
  with me as (select p.id, p.role, p.store_id, p.region_id, (select s.id from stores s where s.owner_id = p.id limit 1) as own from tg_links l join profiles p on p.id = l.user_id where l.chat_id = p_chat),
  mine as (select unnest(array_remove(array_agg(own), null) || array_remove(array_agg(store_id) filter (where role in ('manager', 'seller')), null)) as id from me),
  o as (select x.*, case when x.store_id in (select id from mine) then 'dokon' when x.courier_id in (select id from me) then 'menda' when x.courier_id is null and not x.pickup and x.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR')
                 and exists (select 1 from me where role = 'courier' and store_id = x.store_id) then 'yangi' else 'mijoz' end as who
          from orders x where x.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
           and (x.store_id in (select id from mine) or x.courier_id in (select id from me) or x.customer_id in (select id from me where role = 'customer')
                or (x.courier_id is null and not x.pickup and x.store_id in (select store_id from me where role = 'courier'))
                or x.id in (select order_id from order_chats where chat_id = p_chat)))
  select json_build_object('total', (select count(*) from o), 'list', coalesce((select json_agg(json_build_object('id', q.id, 'who', q.who, 'status', q.status, 'store', q.store_name, 'total', q.total, 'pickup', q.pickup, 'pay', q.payment_method, 'paid', q.payment_status = 'PAID',
      'courier', q.courier_name, 'at', q.created_at, 'place', concat_ws(', ', nullif(q.district, ''), nullif(q.mfy, ''), nullif(q.address, '')), 'token', case when q.who = 'mijoz' then q.tracking_token end,
      'items', (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = q.id)) order by q.created_at)
    from (select * from o order by created_at limit 8) q), '[]'::json))
$$;
create or replace function public.bot_today(p_chat bigint) returns json
language sql stable security definer set search_path = public as $$
  with t as (select ((now() at time zone 'Asia/Tashkent')::date)::timestamp at time zone 'Asia/Tashkent' as d),
  me as (select p.id, p.role, p.panel, p.store_id from tg_links l join profiles p on p.id = l.user_id where l.chat_id = p_chat)
  select json_build_object(
    'owner', coalesce((select json_agg(json_build_object('store', s.name, 'sum', x.sum, 'n', x.n, 'was', x.was, 'open', (select count(*) from orders o where o.store_id = s.id and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')), 'until', s.plan_paid_until))
       from me join stores s on s.owner_id = me.id cross join t cross join lateral (select coalesce(sum(o.subtotal - o.discount) filter (where o.created_at >= t.d), 0)::bigint as sum, count(*) filter (where o.created_at >= t.d) as n,
         coalesce(sum(o.subtotal - o.discount) filter (where o.created_at < t.d), 0)::bigint as was from orders o where o.store_id = s.id and o.status = 'YETKAZILDI' and o.created_at >= t.d - interval '1 day') x), '[]'::json),
    'seller', coalesce((select json_agg(json_build_object('store', s.name, 'done', (select count(*) from orders o where o.store_id = s.id and o.status = 'YETKAZILDI' and o.created_at >= t.d), 'open', (select count(*) from orders o where o.store_id = s.id and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')),
         'out', (select count(*) from products p where p.store_id = s.id and p.is_active and (p.sold_out or p.stock <= 0)))) from me join stores s on s.id = me.store_id and me.role = 'manager' cross join t), '[]'::json),
    'courier', coalesce((select json_agg(json_build_object('store', coalesce(s.name, ''), 'done', x.n, 'fee', x.fee, 'cash', coalesce((select sum(c.total) from cash_open(s.id) c where c.courier_id = me.id), 0)::bigint))
       from me left join stores s on s.id = me.store_id cross join t cross join lateral (select count(*) as n, coalesce(sum(o.delivery_fee), 0)::bigint as fee from orders o where o.courier_id = me.id and o.status = 'YETKAZILDI' and o.status_at >= t.d) x where me.role = 'courier'), '[]'::json),
    'super', (select json_build_object('stores', (select count(*) from stores where status = 'APPROVED'), 'apps', (select count(*) from stores where status = 'PENDING'), 'orders', (select count(*) from orders o, t where o.created_at >= t.d),
         'done', (select count(*) from orders o, t where o.created_at >= t.d and o.status = 'YETKAZILDI'), 'nolink', (select count(*) from stores s where s.status = 'APPROVED' and not exists (select 1 from tg_links l join profiles p on p.id = l.user_id where p.store_id = s.id and p.role = 'courier')
           and not exists (select 1 from push_devices d join profiles p on p.id = d.user_id where p.store_id = s.id and p.role = 'courier')))
       where exists (select 1 from me where role = 'super_admin')))
$$;
create or replace function public.bot_team(p_chat bigint) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(store_tg_state(s.id) order by s.name), '[]'::json) from stores s where s.owner_id in (select user_id from tg_links where chat_id = p_chat)
$$;
do $$ declare f text; begin
  foreach f in array array['notify_call(jsonb,text)', 'notify_retry()', 'outbox_take(int)', 'ring_orders()', 'bot_lease(text,int)', 'ring_claim(bigint,text)', 'tg_turn(int)', 'store_tg_state(uuid)', 'staff_news(uuid,bigint)', 'bot_link_account(uuid,bigint)', 'bot_lost(bigint)', 'bot_open_orders(bigint)', 'bot_today(bigint)', 'bot_team(bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
