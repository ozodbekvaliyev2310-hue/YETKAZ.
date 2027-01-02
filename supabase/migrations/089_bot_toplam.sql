-- 089 (2-yanvar 2027): 100 do'konga bir lahzada 1000 zakaz sinovidan keyin. Bitta odamga ketma-ket tushgan zakazlar bitta xabarda boradi:
-- Telegram bitta chatga sekundiga 1 tadan ko'p xabarni to'xtatadi va butun bot kutib qolardi. Takror chaqiruv ikkinchi xabar yubormaydi.
create table if not exists tg_chat_at (chat_id bigint primary key, at timestamptz not null default clock_timestamp());
create table if not exists notify_seen (order_id bigint not null references orders(id) on delete cascade, event text not null, mark timestamptz not null, primary key (order_id, event, mark));
alter table tg_chat_at enable row level security; alter table notify_seen enable row level security;
revoke all on tg_chat_at, notify_seen from public, anon, authenticated;
create index if not exists tg_outbox_chat_idx on tg_outbox(chat_id);

/* Shu chatga hozir yozsa bo'ladimi: oxirgi xabardan 1,2 soniya o'tgan va navbatida kutayotgani yo'q. false — xabar navbatga qo'yiladi va boshqalari bilan birga ketadi */
create or replace function tg_chat_ok(p_chat bigint) returns boolean language plpgsql security definer set search_path to 'public' as $$
begin
  if exists (select 1 from tg_outbox where chat_id = p_chat and body ? 'join') then return false; end if;
  if exists (select 1 from tg_rate where id = 1 and next_at > clock_timestamp() + interval '700 ms') then return false; end if; -- bot band: yig'ilib birga ketsa, hammaga tezroq yetadi
  insert into tg_chat_at as t values (p_chat, clock_timestamp()) on conflict (chat_id) do update set at = excluded.at where t.at < clock_timestamp() - interval '1200 ms';
  return found;
end $$;

/* Shu zakazning shu holati uchun xabar birinchi martami */
create or replace function notify_once(p_order bigint, p_event text) returns boolean language plpgsql security definer set search_path to 'public' as $$
begin
  insert into notify_seen select o.id, p_event, case p_event when 'ready' then coalesce(o.seek_at, o.created_at) else o.created_at end from orders o where o.id = p_order on conflict do nothing;
  return found;
end $$;

/* Har chatga bir aylanishda bitta xabar: birinchisi, u "yangi zakaz" bo'lsa shu chatning boshqa yangi zakazlari ham (8 tagacha) */
create or replace function outbox_take(p_limit integer default 100) returns table(id bigint, chat_id bigint, body jsonb, order_id bigint, need text) language plpgsql security definer set search_path to 'public' as $$
declare v bigint[];
begin
  delete from tg_outbox x where x.expires_at < now() or x.tries >= 60 or (x.need is not null and not exists (select 1 from orders o where o.id = x.order_id and case when x.need = 'KUTADI' then order_seeks(o) else o.status::text = x.need end));
  with w as (
    select x.id, x.chat_id, x.body ? 'join' as j, row_number() over (partition by x.chat_id order by (x.order_id is null), x.id) as rn, min(x.id) over (partition by x.chat_id) as since
      from tg_outbox x left join tg_chat_at a on a.chat_id = x.chat_id
     where x.try_at <= now() and (a.at is null or a.at < clock_timestamp() - interval '1100 ms')),
  c as (select w.chat_id, w.j from w where w.rn = 1 order by w.since limit p_limit)
  select array_agg(w.id) into v from w join c on c.chat_id = w.chat_id where w.rn = 1 or (c.j and w.j and w.rn <= 8);
  if v is null then return; end if;
  insert into tg_chat_at as t select x.chat_id, clock_timestamp() from tg_outbox x where x.id = any (v) group by x.chat_id on conflict on constraint tg_chat_at_pkey do update set at = excluded.at;
  return query update tg_outbox t set tries = t.tries + 1, try_at = now() + least(60, 8 * power(2, t.tries)) * interval '1 second' where t.id = any (v) returning t.id, t.chat_id, t.body, t.order_id, t.need;
end $$;

do $m$
declare d text; a text := '  delete from customer_points where updated_at < now() - interval ''1 year'';'; b text := '  delete from notify_seen where mark < now() - interval ''3 days''; delete from tg_chat_at where at < now() - interval ''1 day'';';
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'clean_old_logs';
  if position(b in d) = 0 then
    if position(a in d) = 0 then raise exception '089: clean_old_logs o''zgargan'; end if;
    execute replace(d, a, a || E'\n' || b);
  end if;
end $m$;
revoke all on function tg_chat_ok(bigint), notify_once(bigint, text), outbox_take(integer) from public, anon, authenticated;
grant execute on function tg_chat_ok(bigint), notify_once(bigint, text), outbox_take(integer) to service_role;
