-- 064: egasi tanladi (30-dekabr): kuryer naqd puli hisobi, mijozni qaytarish, do'kon do'kon olib kelsa ikkalasiga 7 kun bonus

/* 1. Kuryer naqd puli: yetkazilgan naqd zakaz puli topshirilgan deb belgilanmaguncha kuryerda turadi */
create table if not exists public.cash_taken (
  order_id bigint primary key references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  courier text not null default '', amount bigint not null, taken_by text not null default '', at timestamptz not null default now()
);
create index if not exists cash_taken_store on public.cash_taken(store_id, at desc);
alter table public.cash_taken enable row level security;
revoke all on public.cash_taken from public, anon, authenticated;
grant all on public.cash_taken to service_role;

/* Kuryer qo'lidagi, hali topshirilmagan zakazlar. Do'kon o'zi yetkazgani kirmaydi: puli allaqachon do'konda */
create or replace function public.cash_open(p_store uuid) returns table(id bigint, courier_id uuid, name text, total bigint, at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.courier_id, coalesce(nullif(o.courier_name, ''), 'Kuryer'), o.total::bigint, o.status_at from orders o
   where o.store_id = p_store and o.status = 'YETKAZILDI' and o.payment_method = 'CASH' and not o.pickup
     and (o.courier_id is not null or coalesce(o.courier_name, '') not in ('', o.store_name))
     and not exists (select 1 from cash_taken c where c.order_id = o.id)
$$;

/* Qaysi do'kon: egasi yoki sotuvchi */
create or replace function public.cash_store() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(my_boss_store(), (select p.store_id from profiles p where p.id = live_uid() and is_store_seller(p.store_id)))
$$;

create or replace function public.courier_cash() returns json
language plpgsql stable security definer set search_path = public as $$
declare v uuid := cash_store();
begin
  if v is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return json_build_object(
    'now', (select coalesce(json_agg(x order by x.amount desc), '[]'::json) from (
      select max(c.courier_id::text) as courier_id, c.name, count(*)::int as orders, sum(c.total)::bigint as amount, min(c.at) as since, json_agg(c.id order by c.id) as ids from cash_open(v) c group by coalesce(c.courier_id::text, ''), c.name) x),
    'past', (select coalesce(json_agg(x order by x.at desc), '[]'::json) from (
      select courier as name, taken_by, at, count(*)::int as orders, sum(amount)::bigint as amount from cash_taken where store_id = v and at > now() - interval '7 days' group by courier, taken_by, at order by at desc limit 20) x));
end $$;

/* Pul olindi: ekranda ko'ringan zakazlar ro'yxati bo'yicha. Orada yangi zakaz tugagan bo'lsa, u keyingi safarga qoladi */
create or replace function public.courier_cash_take(p_ids bigint[]) returns bigint
language plpgsql security definer set search_path = public as $$
declare v uuid := cash_store(); v_sum bigint; v_who text;
begin
  if v is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), 'Do''kon') into v_who from profiles where id = live_uid();
  with ins as (
    insert into cash_taken(order_id, store_id, courier, amount, taken_by)
    select c.id, v, c.name, c.total, v_who from cash_open(v) c where c.id = any(p_ids[1:1000]) on conflict (order_id) do nothing returning amount)
  select coalesce(sum(amount), 0) into v_sum from ins;
  if v_sum = 0 then raise exception 'Bu pul allaqachon olingan' using errcode = 'P0001'; end if;
  perform log_audit(v_who, 'Kuryerdan naqd olindi: ' || v_sum || ' so''m');
  return v_sum;
end $$;

/* Kuryerning o'ziga: do'konga qancha topshiradi */
create or replace function public.my_cash() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('orders', count(*)::int, 'amount', coalesce(sum(c.total), 0)::bigint)
    from (select distinct o.store_id from orders o where o.courier_id = live_uid()) s, cash_open(s.store_id) c where c.courier_id = live_uid()
$$;

/* 2. Mijozni qaytarish: ko'pdan beri olmagan mijozlar. Yozilgan odam 30 kun ro'yxatda belgilanib turadi */
create table if not exists public.winbacks (
  store_id uuid not null references public.stores(id) on delete cascade, phone text not null, at timestamptz not null default now(), primary key (store_id, phone)
);
alter table public.winbacks enable row level security;
revoke all on public.winbacks from public, anon, authenticated;
grant all on public.winbacks to service_role;

create or replace function public.store_lapsed(p_days int default 14) returns json
language plpgsql stable security definer set search_path = public as $$
declare v uuid := my_boss_store();
begin
  if v is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select coalesce(json_agg(c order by c.sent_at nulls first, c.orders desc, c.last_at desc), '[]'::json) from (
    select o.customer_phone as phone, (array_agg(o.customer_name order by o.created_at desc))[1] as name, count(*)::int as orders,
           sum(o.subtotal - o.discount)::bigint as total, max(o.created_at) as last_at,
           (select w.at from winbacks w where w.store_id = v and w.phone = o.customer_phone and w.at > now() - interval '30 days') as sent_at
      from orders o where o.store_id = v and o.status = 'YETKAZILDI'
       and not exists (select 1 from phone_flags f where f.phone = o.customer_phone and f.store_id = v)
       and not exists (select 1 from orders n where n.store_id = v and n.customer_phone = o.customer_phone and n.created_at > now() - make_interval(days => least(greatest(coalesce(p_days, 14), 7), 365)))
     group by o.customer_phone order by count(*) desc, max(o.created_at) desc limit 100) c);
end $$;

create or replace function public.winback_sent(p_phone text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := my_boss_store();
begin
  if v is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if not exists (select 1 from orders where store_id = v and customer_phone = p_phone) then return; end if;
  insert into winbacks(store_id, phone) values (v, p_phone) on conflict (store_id, phone) do update set at = now();
end $$;

/* 3. Do'kon do'kon olib kelsa: yangisi oylikni to'lab tasdiqlangach ikkalasiga 7 kun. Bitta yangi do'kon — bir marta */
create table if not exists public.store_referrals (
  new_store uuid primary key references public.stores(id) on delete cascade,
  by_store uuid references public.stores(id) on delete set null, by_name text not null default '', new_name text not null default '',
  created_at timestamptz not null default now(), paid_at timestamptz, check (new_store <> by_store)
);
create index if not exists store_referrals_by on public.store_referrals(by_store);
alter table public.store_referrals enable row level security;
revoke all on public.store_referrals from public, anon, authenticated;
grant all on public.store_referrals to service_role;

create or replace function public.set_referrer(p_slug text) returns text
language plpgsql security definer set search_path = public as $$
declare n stores%rowtype; b stores%rowtype;
begin
  select * into n from stores where owner_id = live_uid();
  if not found or n.status <> 'PENDING' then return null; end if; -- faqat endi ochilayotgan do'kon
  select * into b from stores where slug = lower(trim(coalesce(p_slug, ''))) and status = 'APPROVED';
  if not found or b.id = n.id or b.owner_id = n.owner_id or b.phone = n.phone then return null; end if;
  insert into store_referrals(new_store, by_store, by_name, new_name) values (n.id, b.id, b.name, n.name) on conflict (new_store) do nothing;
  return (select by_name from store_referrals where new_store = n.id);
end $$;

create or replace function public.referrer_name(p_slug text) returns text
language sql stable security definer set search_path = public as $$
  select name from stores where slug = lower(trim(coalesce(p_slug, ''))) and status = 'APPROVED'
$$;

create or replace function public.my_referrals() returns json
language plpgsql stable security definer set search_path = public as $$
declare v uuid := my_own_store();
begin
  if v is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select json_build_object('wait', count(*) filter (where paid_at is null), 'paid', count(*) filter (where paid_at is not null)) from store_referrals where by_store = v);
end $$;

create or replace function public.pay_referral(p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r store_referrals%rowtype; x record;
begin
  update store_referrals set paid_at = now() where new_store = p_store and paid_at is null and by_store is not null returning * into r;
  if not found then return; end if;
  for x in select s.id, case when s.id = r.new_store then r.by_name else r.new_name end as other, s.id = r.new_store as fresh from stores s where s.id in (r.new_store, r.by_store) order by s.id for update loop
    update stores set plan_paid_until = greatest(coalesce(plan_paid_until, now()), now()) + interval '7 days' where id = x.id;
    insert into store_notices(store_id, kind, body, until)
      select s.id, 'admin', case when x.fresh then '«' || x.other || '» taklifi bilan keldingiz: tarifingizga 7 kun bepul qo''shildi'
                                 else 'Siz taklif qilgan «' || x.other || '» oylikni to''ladi: tarifingizga 7 kun bepul qo''shildi. Rahmat!' end, s.plan_paid_until from stores s where s.id = x.id;
    perform notify_call(jsonb_build_object('event', 'plan', 'store_id', x.id));
  end loop;
  perform log_audit('YETKAZ', r.by_name || ' → ' || r.new_name || ': ikkalasiga 7 kun bonus');
end $$;

/* Tasdiqlash joyi bitta (panel ham, Telegram ham shu yerdan): faqat pulli oylik tarifda bonus beriladi */
create or replace function public.referral_on_pay() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() = 1 and new.status = 'APPROVED' and new.plan_paid_until is distinct from old.plan_paid_until and new.plan_paid_until > coalesce(old.plan_paid_until, now())
     and exists (select 1 from store_referrals where new_store = new.id and paid_at is null) and exists (select 1 from plans where id = new.plan_id and not is_trial) then
    perform pay_referral(new.id);
  end if;
  return null;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'stores_referral' and tgrelid = 'public.stores'::regclass) then
    create trigger stores_referral after update of plan_paid_until on public.stores for each row execute function public.referral_on_pay();
  end if;
end $$;

revoke all on function public.cash_open(uuid), public.cash_store(), public.pay_referral(uuid), public.referral_on_pay(), public.courier_cash(), public.courier_cash_take(bigint[]), public.my_cash(), public.store_lapsed(int), public.winback_sent(text), public.set_referrer(text), public.referrer_name(text), public.my_referrals() from public, anon, authenticated;
grant execute on function public.courier_cash(), public.courier_cash_take(bigint[]), public.my_cash(), public.store_lapsed(int), public.winback_sent(text), public.set_referrer(text), public.my_referrals() to authenticated;
grant execute on function public.referrer_name(text) to anon, authenticated;
