-- 065 (egasi tanladi, 30-dekabr): birinchi 50 do'konga oylik 199 000, 51-do'kondan 299 000. Narx o'zi almashadi, oldin kirganlarda 199 000 qoladi.
-- Do'kon olib kelish bonusi: 2 ta do'kon oylikni to'lasa, olib kelganga 1 oy bepul (064 dagi 7 kun o'rniga)
alter table public.settings add column if not exists launch_slots int not null default 50, add column if not exists launch_price int not null default 199000,
  add column if not exists full_price int not null default 299000, add column if not exists launch_closed_at timestamptz;
alter table public.stores add column if not exists launch_price int;
alter table public.store_referrals add column if not exists rewarded_at timestamptz;

create or replace function public.launch_left() returns int
language sql stable security definer set search_path = public as $$
  select case when s.launch_closed_at is not null then 0 else greatest(1, s.launch_slots - (select count(*) from stores where launch_price is not null))::int end from settings s where s.id = 1
$$;

/* Do'kon birinchi marta tasdiqlanganda narxi biriktiriladi (sinovda ham: unga 199 000 va'da qilingan) */
create or replace function public.launch_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare c settings%rowtype;
begin
  if new.status = 'APPROVED' and new.launch_price is null and not exists (select 1 from plans where id = new.plan_id and is_custom) then
    select * into c from settings where id = 1 for update;
    if c.launch_closed_at is null then new.launch_price := c.launch_price; end if;
  end if;
  return new;
end $$;

/* Joylar tugadi: yangi do'konlar uchun narx 299 000. Shu paytgacha ariza yuborganlarga ham 199 000 qoladi */
create or replace function public.launch_close() returns trigger
language plpgsql security definer set search_path = public as $$
declare c settings%rowtype;
begin
  if new.launch_price is null or old.launch_price is not null then return null; end if;
  select * into c from settings where id = 1 for update;
  if c.launch_closed_at is null and (select count(*) from stores where launch_price is not null) >= c.launch_slots then
    update settings set launch_closed_at = now() where id = 1;
    update stores s set launch_price = c.launch_price where s.status = 'PENDING' and s.launch_price is null and not exists (select 1 from plans p where p.id = s.plan_id and p.is_custom);
    update plans set price = c.full_price where not is_trial and not is_custom and price = c.launch_price;
    perform log_audit('YETKAZ', 'Ochilish chegirmasi tugadi: yangi do''konlarga oylik ' || c.full_price || ' so''m');
  end if;
  return null;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'stores_launch_lock' and tgrelid = 'public.stores'::regclass) then
    create trigger stores_launch_lock before update of status, plan_id, plan_paid_until on public.stores for each row execute function public.launch_lock();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'stores_launch_close' and tgrelid = 'public.stores'::regclass) then
    create trigger stores_launch_close after update on public.stores for each row execute function public.launch_close();
  end if;
end $$;
update public.stores s set launch_price = (select launch_price from settings where id = 1)
 where s.status = 'APPROVED' and s.launch_price is null and (select launch_closed_at from settings where id = 1) is null and not exists (select 1 from plans p where p.id = s.plan_id and p.is_custom);
update public.plans set description = 'Sinovdan keyin har oy. 100 tagacha taom.' where id = 'START' and description = 'Sinovdan keyin har oy. 100 tagacha taom — narx oshmaydi.';

create or replace function public.app_boot() returns json
language sql stable set search_path = public as $$
  select json_build_object(
    'now',       floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'settings',  (select to_jsonb(s) || jsonb_build_object('trial_left', trial_left(), 'launch_left', launch_left()) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;

create or replace function public.store_app_payload(p_store uuid)
returns table(id uuid, name text, category text, status store_status, plan_name text, amount integer, is_trial boolean, period_days integer, phone text, owner_name text, address text, plan_paid_until timestamptz, created_at timestamptz, admin_chats bigint[], owner_chats bigint[])
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.category, s.status, pl.name,
         case when pl.is_custom then s.custom_price when pl.is_trial then coalesce(s.custom_price, pl.price) else coalesce(s.custom_price, s.launch_price, pl.price) end,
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

/* Har 2 ta to'lagan do'kon — olib kelganga 1 oy */
create or replace function public.pay_referral(p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r store_referrals%rowtype; b stores%rowtype; v_ids uuid[];
begin
  update store_referrals set paid_at = now() where new_store = p_store and paid_at is null and by_store is not null returning * into r;
  if not found then return; end if;
  select * into b from stores where id = r.by_store for update;
  if not found then return; end if;
  select array_agg(x.new_store) into v_ids from (select new_store from store_referrals where by_store = b.id and paid_at is not null and rewarded_at is null order by paid_at limit 2) x;
  if cardinality(v_ids) = 2 then
    update store_referrals set rewarded_at = now() where new_store = any(v_ids);
    update stores set plan_paid_until = greatest(coalesce(plan_paid_until, now()), now()) + interval '1 month' where id = b.id returning * into b;
    insert into store_notices(store_id, kind, body, until) values (b.id, 'admin', 'Rahmat! Siz olib kelgan 2 ta do''kon oylikni to''ladi: tarifingizga 1 oy bepul qo''shildi', b.plan_paid_until);
    perform log_audit('YETKAZ', b.name || ': 2 ta do''kon olib keldi, 1 oy bepul');
  else
    insert into store_notices(store_id, kind, body, until) values (b.id, 'admin', 'Siz olib kelgan «' || r.new_name || '» oylikni to''ladi. Yana 1 ta do''kon to''lasa, sizga 1 oy bepul', b.plan_paid_until);
  end if;
  perform notify_call(jsonb_build_object('event', 'plan', 'store_id', b.id));
end $$;

create or replace function public.my_referrals() returns json
language plpgsql stable security definer set search_path = public as $$
declare v uuid := my_own_store();
begin
  if v is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select json_build_object('wait', count(*) filter (where paid_at is null), 'paid', count(*) filter (where paid_at is not null and rewarded_at is null), 'months', count(*) filter (where rewarded_at is not null) / 2) from store_referrals where by_store = v);
end $$;

revoke all on function public.launch_left(), public.launch_lock(), public.launch_close(), public.pay_referral(uuid) from public, anon, authenticated;
grant execute on function public.launch_left() to anon, authenticated;
