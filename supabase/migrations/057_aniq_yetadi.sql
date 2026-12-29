-- 057: zakaz xabari aniq yetadi (egasi va kuryerga ham), 3 daqiqada takror; qisqa do'kon havolasi yetkazgo.com/nomi

-- 1) Qaysi zakaz uchun oxirgi marta qachon xabar ketgan va nechta qurilmaga yetgan
create table if not exists public.order_rings (
  order_id bigint not null references public.orders(id) on delete cascade,
  kind text not null check (kind in ('new', 'ready')),
  at timestamptz not null default now(),
  sent int not null default 0,
  tries int not null default 1,
  primary key (order_id, kind)
);
alter table public.order_rings enable row level security;
revoke all on public.order_rings from anon, authenticated;
grant all on public.order_rings to service_role;

create or replace function public.ring_mark(p_order bigint, p_kind text, p_sent int, p_all boolean default false) returns void
language sql security definer set search_path = public as $$
  insert into order_rings(order_id, kind, sent)
  select o.id, p_kind, greatest(p_sent, 0) from orders o, orders me
   where me.id = p_order and p_kind in ('new', 'ready')
     and (o.id = me.id or (p_all and o.store_id = me.store_id
          and case p_kind when 'new' then o.status = 'YANGI' else o.status = 'TAYYOR' and not o.pickup and o.courier_id is null end))
  on conflict (order_id, kind) do update set at = now(), sent = excluded.sent, tries = order_rings.tries + 1
$$;
revoke all on function public.ring_mark(bigint, text, int, boolean) from public, anon, authenticated;
grant execute on function public.ring_mark(bigint, text, int, boolean) to service_role;

-- 2) Kimga qayta xabar kerak. Yetgan bo'lsa — 3 daqiqada bir. Hech kimga yetmagan bo'lsa — 15 soniyada, 4 martagacha, keyin 3 daqiqada bir
create or replace function public.ring_list() returns table(order_id bigint, kind text, since timestamptz, cnt integer)
language sql stable security definer set search_path = public as $$
  with w as (
    select o.id, o.store_id, case o.status when 'YANGI' then 'new' else 'ready' end as kind,
           coalesce((select max(e.created_at) from order_events e where e.order_id = o.id and e.status = o.status), o.created_at) as since
      from orders o
     where o.status = 'YANGI' or (o.status = 'TAYYOR' and not o.pickup and o.courier_id is null)),
  d as (
    select w.*, (count(*) over (partition by w.store_id, w.kind))::int as cnt,
           case when r.order_id is null or r.at < w.since then w.since < now() - interval '12 seconds'
                when r.sent = 0 and r.tries < 4 then r.at < now() - interval '14 seconds'
                else r.at < now() - interval '172 seconds' end as due
      from w left join order_rings r on r.order_id = w.id and r.kind = w.kind
     where w.since > now() - interval '31 minutes')
  select distinct on (d.store_id, d.kind) d.id, d.kind, d.since, d.cnt from d where d.due order by d.store_id, d.kind, d.since
$$;

-- 3) Zakazda aniq nuqta bo'lsa (tuman markazi emas) — xabardagi "xarita" tugmasi uchun
create or replace function public.order_pin(p_order bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('lat', o.cust_lat, 'lng', o.cust_lng) from orders o
    join districts d on d.region_id = o.region_id and d.name = o.district
   where o.id = p_order and not o.pickup and o.cust_lat is not null
     and not (abs(o.cust_lat - d.lat) < 0.00001 and abs(o.cust_lng - d.lng) < 0.00001)
     and not (abs(o.cust_lat - 40.3842) < 0.00001 and abs(o.cust_lng - 71.7843) < 0.00001)
$$;
revoke all on function public.order_pin(bigint) from public, anon, authenticated;
grant execute on function public.order_pin(bigint) to service_role;

-- 4) Kimga boradi: yangi zakaz — sotuvchi va do'kon egasi; "soon" — do'konning o'z kuryeri oldindan biladi
create or replace function public.push_targets(p_event text, p_order bigint default null, p_store uuid default null)
returns table(endpoint text, p256dh text, auth text) language sql stable security definer set search_path = public as $$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event = 'soon' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order where not o.pickup and p.role = 'courier' and p.store_id = o.store_id)
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or (p_event = 'new' and d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin')
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;

create or replace function public.order_notify_payload(p_order bigint, p_event text)
returns table(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
language sql stable security definer set search_path = public as $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier'
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'soon' then
           -- sotuvchi yoki egasi bilan bitta Telegram bo'lsa ikki marta bormaydi
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier' and p.store_id = o.store_id
                    and not exists (select 1 from tg_links x join profiles y on y.id = x.user_id join stores s on s.id = o.store_id
                                     where x.chat_id = l.chat_id and (y.id = s.owner_id or (y.store_id = s.id and y.role = 'manager'))))
         when p_event = 'customer' then
           array(select l.chat_id from tg_links l where l.user_id = o.customer_id
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select l.chat_id from tg_links l where l.user_id = o.courier_id)
         when p_event = 'late' then
           admin_telegram_chats()
         else
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where (p.store_id = o.store_id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
                     or (p_event = 'new' and p.id = (select s.owner_id from stores s where s.id = o.store_id))
                     or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$$;

-- 5) Qisqa havola yetkazgo.com/<nomi>: saytning o'z sahifalari bilan bir xil nom berilmaydi
create or replace function public.slug_reserved(p text) returns boolean language sql immutable set search_path = public as $$
  select p = any (array['admin','api','app','assets','bot','cart','courier','404','favicon','hisobni-ochirish','home','index','kuryer','login','manifest','maxfiylik','og','orders',
    'ovoz','panel','pricing','profile','qollanma','robots','seller','shartlar','sitemap','store','sw','track','tumanlar','www','yetkaz','yetkazgo','yordam'])
$$;
do $do$
declare d text := pg_get_functiondef('public.store_slug_guard()'::regprocedure);
begin
  if d !~ 'slug_reserved' then
    d := replace(d, 'while exists (select 1 from store_slugs where slug = v_slug)', 'while slug_reserved(v_slug) or exists (select 1 from store_slugs where slug = v_slug)');
    if d !~ 'slug_reserved' then raise exception '057: store_slug_guard kutilgan ko''rinishda emas'; end if;
    execute d;
  end if;
end $do$;
