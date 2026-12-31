-- 071 (31-dekabr): Telegram ichida ariza va parolsiz panel, kuryer botda qabul qiladi, bosh sahifada katta kartalar
-- 1) Bosh sahifa kartasidagi taomlar: rasmi bor va hozir sotilayotgan, birinchisi eng ko'p olinadigani
create or replace function public.store_tops(p_store uuid, p_top uuid) returns json
language sql stable set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', x.id, 'name', x.name, 'price', x.price, 'image_url', x.image_url)), '[]'::json) from (
    select p.id, p.name, p.price, p.image_url from products p
     where p.store_id = p_store and p.is_active and not coalesce(p.sold_out, false) and p.stock > 0 and coalesce(p.image_url, '') <> ''
     order by (p.id = p_top) desc nulls last, p.popular desc, p.created_at, p.id limit 4) x
$$;
CREATE OR REPLACE FUNCTION public.home_stores(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_sort text DEFAULT 'near'::text, p_ids jsonb DEFAULT NULL::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  v as materialized (
    select s.id, s.category, s.name, s.rating_sum, s.rating_count,
           store_open_at(s.schedule, s.is_open) as o,
           store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now()
  ),
  l as materialized (
    select v.*, case when rating_count > 0 then rating_sum::numeric / rating_count else 0 end as r
      from v
     where (p_category is null or category = p_category)
       and (p_ids is null or id::text in (select jsonb_array_elements_text(p_ids)))
       and (p_sort is distinct from 'open' or o)
       and (coalesce(trim(p_q), '') = '' or (search_key(p_q) <> '' and (position(search_key(p_q) in search_key(name)) > 0 or position(search_key(p_q) in search_key(category)) > 0)))
  ),
  pg as (
    select id, row_number() over (order by
             (case when f is not null then 2 else 0 end + case when o then 1 else 0 end) desc,
             case when p_sort = 'rating' then r end desc nulls last,
             case when p_sort = 'popular' then rating_count end desc nulls last,
             coalesce(f, 1000000000), r desc, id) as n
      from l
     order by n offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 10), 1), 30)
  )
  select json_build_object(
    'items', (select coalesce(json_agg(to_jsonb(s) || jsonb_build_object('tops', store_tops(s.id, s.top_product)) order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$function$;
-- 2) Odam botga o'zi yuborgan telefon raqami (Telegram tasdiqlagan). Faqat ariza ochish uchun, 1 kundan keyin o'chadi
create table if not exists public.tg_phones (chat_id bigint primary key, phone text not null, name text not null default '', at timestamptz not null default now());
alter table public.tg_phones enable row level security; revoke all on public.tg_phones from anon, authenticated;
grant select, insert, update, delete on public.tg_phones to service_role;
create or replace function public.bot_phone_save(p_chat bigint, p_phone text, p_name text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from tg_phones where at < now() - interval '1 day';
  if p_phone !~ '^998[0-9]{9}$' then return false; end if;
  insert into tg_phones values (p_chat, '+' || p_phone, left(coalesce(p_name, ''), 80), now()) on conflict (chat_id) do update set phone = excluded.phone, name = excluded.name, at = now();
  return true;
end $$;
/* Shu Telegram ulangan panellar va (yuborgan bo'lsa) raqami. taken: shu raqamda hisob bor; free: u hisobda do'kon yo'q, parolsiz kirsa bo'ladi */
create or replace function public.bot_app_state(p_chat bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'accounts', (select coalesce(json_agg(json_build_object('id', l.user_id, 'kind', a->>'kind', 'store', a->>'store') order by l.created_at), '[]'::json) from tg_links l cross join lateral (select tg_account(l.user_id)::jsonb as a) t where l.chat_id = p_chat),
    'phone', t.phone, 'name', t.name, 'taken', u.id, 'free', u.id is not null and p.role = 'customer' and not exists (select 1 from stores s where s.owner_id = u.id))
    from (select 1) one left join tg_phones t on t.chat_id = p_chat and t.at > now() - interval '1 day'
    left join auth.users u on u.email = replace(t.phone, '+', '') || '@tel.yetkaz.invalid' left join profiles p on p.id = u.id
$$;
/* Telegram ichida hisobiga kirgan odam: shu Telegram o'zi ulanadi */
create or replace function public.bot_link_user(p_user uuid, p_chat bigint) returns json
language plpgsql security definer set search_path = public as $$
declare v_new boolean;
begin
  if not exists (select 1 from profiles where id = p_user) then return json_build_object('ok', false, 'why', 'old'); end if;
  v_new := not exists (select 1 from tg_links where user_id = p_user and chat_id = p_chat);
  if v_new and (select count(*) from tg_links where user_id = p_user) >= 5 then return json_build_object('ok', false, 'why', 'many'); end if;
  insert into tg_links(user_id, chat_id) values (p_user, p_chat) on conflict do nothing;
  update profiles set telegram_id = p_chat where id = p_user and telegram_id is distinct from p_chat;
  return json_build_object('ok', true, 'account', tg_account(p_user), 'name', (select full_name from profiles where id = p_user), 'fresh', v_new,
    'news', case when v_new then staff_news(p_user, p_chat) end);
end $$;
-- 3) Kuryer zakazni xabar ostidagi tugma bilan oladi. Qoidalar paneldagi bilan bir xil: courier_accept
create or replace function public.order_courier_chats(p_order bigint) returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct l.chat_id), '{}') from orders o join profiles p on p.role = 'courier' and p.store_id = o.store_id join tg_links l on l.user_id = p.id where o.id = p_order and not o.pickup
$$;
create or replace function public.bot_accept(p_chat bigint, p_order bigint, p_called boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_me uuid; v_old text := current_setting('request.jwt.claims', true);
begin
  select * into o from orders where id = p_order;
  if not found then return json_build_object('ok', false, 'why', 'gone'); end if;
  select p.id into v_me from tg_links l join profiles p on p.id = l.user_id where l.chat_id = p_chat and p.role = 'courier' and p.store_id = o.store_id order by (p.id = o.courier_id) desc nulls last limit 1;
  if v_me is null then return json_build_object('ok', false, 'why', 'begona'); end if;
  if o.courier_id = v_me and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then return json_build_object('ok', true, 'again', true); end if;
  if o.courier_id is null and o.status = 'YANGI' and order_needs_call(o) and not p_called then return json_build_object('ok', false, 'why', 'call', 'phone', o.customer_phone, 'name', o.customer_name); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_me, 'role', 'authenticated')::text, true);
  begin
    perform courier_accept(p_order, p_called);
  exception when sqlstate 'P0001' then
    perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
    return json_build_object('ok', false, 'why', 'xato', 'text', sqlerrm);
  end;
  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
  delete from tg_rings where order_id = p_order and chat_id = p_chat; -- tasdiq yozilgan xabar o'chib ketmasin
  return json_build_object('ok', true);
end $$;
do $$ declare f text; begin
  foreach f in array array['bot_phone_save(bigint,text,text)', 'bot_app_state(bigint)', 'bot_link_user(uuid,bigint)', 'order_courier_chats(bigint)', 'bot_accept(bigint,bigint,boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
grant execute on function public.store_tops(uuid, uuid) to anon, authenticated, service_role;
-- 4) yetkazgo.com/tg va /tez saytning o'ziniki: do'konga berilmaydi
CREATE OR REPLACE FUNCTION public.slug_reserved(p text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select p = any (array['admin','api','app','assets','bot','cart','courier','404','favicon','hisobni-ochirish','home','index','kuryer','login','manifest','maxfiylik','og','orders',
    'ovoz','panel','pricing','profile','qollanma','robots','seller','shartlar','sitemap','store','sw','tez','tg','track','tumanlar','www','yetkaz','yetkazgo','yordam'])
$function$;
