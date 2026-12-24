-- =====================================================================
-- 027: Super Admin do'kon egasiga saytdan eslatma yuboradi; tarif eslatmasi Telegram botsiz ham ishlaydi. 026 dan keyin
-- =====================================================================
create table if not exists store_notices (
  id         bigint generated always as identity primary key,
  store_id   uuid not null references stores(id) on delete cascade,
  kind       text not null check (kind in ('admin', 'before', 'ended')),
  body       text not null check (char_length(body) between 1 and 400),
  until      timestamptz,
  created_at timestamptz not null default now(),
  seen_at    timestamptz
);
create index if not exists store_notices_store_idx on store_notices(store_id, created_at desc);
-- avtomatik eslatma bitta muddat uchun bir marta
create unique index if not exists store_notices_once on store_notices(store_id, kind, until) where kind <> 'admin';
alter table store_notices enable row level security;
revoke all on store_notices from anon, authenticated;
grant select on store_notices to authenticated;
grant all on store_notices to service_role;
-- Faqat do'kon egasi va Super Admin o'qiydi; yozish faqat quyidagi funksiyalar orqali
drop policy if exists store_notices_read on store_notices;
create policy store_notices_read on store_notices for select to authenticated using (
  (select is_super_admin()) or store_id in (select s.id from stores s where s.owner_id = (select auth.uid())));

-- "ertaga soat 20:21" (Toshkent vaqti)
create or replace function uz_when(p timestamptz) returns text
language sql stable set search_path = public as $$
  select case (p at time zone 'Asia/Tashkent')::date - (now() at time zone 'Asia/Tashkent')::date
           when 0 then 'bugun' when 1 then 'ertaga'
           else extract(day from p at time zone 'Asia/Tashkent')::int || '-' ||
                (array['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'])[extract(month from p at time zone 'Asia/Tashkent')::int] end
         || ' soat ' || to_char(p at time zone 'Asia/Tashkent', 'HH24:MI')
$$;

create or replace function plan_notice_text(p_name text, p_until timestamptz) returns text
language sql stable set search_path = public as $$
  select left('«' || p_name || '»: ' || case
    when p_until is null then 'tarif hali to''lanmagan. To''lov qiling: @ozodbekvaliyevv'
    when p_until <= now() then 'tarif muddati tugadi (' || uz_when(p_until) || '), do''kon mijozlarga ko''rinmayapti. To''lov: @ozodbekvaliyevv'
    else 'tarif ' || uz_when(p_until) || ' da tugaydi. Uzaytirish uchun to''lov: @ozodbekvaliyevv' end, 400)
$$;

-- Super Admin: "Eslatma yuborish". Qaytadi: egasining nechta telefoniga xabar yoqilgan
create or replace function admin_remind_store(p_store uuid) returns int
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; n int;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from store_notices where store_id = p_store and kind = 'admin' and created_at > now() - interval '1 minute') then
    raise exception 'Eslatma hozirgina yuborildi' using errcode = 'P0001';
  end if;
  -- ko'rilmagan eskisi o'rniga yangisi: egasining panelida bitta eslatma turadi
  delete from store_notices where store_id = p_store and kind = 'admin' and seen_at is null;
  insert into store_notices(store_id, kind, body, until) values (p_store, 'admin', plan_notice_text(s.name, s.plan_paid_until), s.plan_paid_until);
  perform notify_call(jsonb_build_object('event', 'plan', 'store_id', p_store));
  perform log_audit('Super Admin', s.name || ' egasiga tarif eslatmasi yuborildi');
  select count(*) into n from push_devices where user_id = s.owner_id;
  return n;
end $$;

create or replace function seen_store_notice(p_id bigint) returns void
language sql security definer set search_path = public as $$
  update store_notices n set seen_at = now()
   where n.id = p_id and n.seen_at is null and exists (select 1 from stores s where s.id = n.store_id and s.owner_id = auth.uid())
$$;

-- Har 10 daqiqada o'zi: tugashiga 1 kun qolganda va tugaganda — bittadan xabar
create or replace function remind_plans() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_id bigint;
begin
  for r in select id, name, plan_paid_until, plan_paid_until <= now() as over from stores
            where status = 'APPROVED' and plan_paid_until > now() - interval '3 days' and plan_paid_until <= now() + interval '24 hours'
            order by plan_paid_until limit 500 loop
    v_id := null;
    insert into store_notices(store_id, kind, body, until)
      values (r.id, case when r.over then 'ended' else 'before' end, plan_notice_text(r.name, r.plan_paid_until), r.plan_paid_until)
      on conflict do nothing returning id into v_id;
    if v_id is not null then
      perform notify_call(jsonb_build_object('event', 'plan', 'store_id', r.id));
      if not r.over then update stores set reminded_for = r.plan_paid_until where id = r.id; end if;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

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
     when p_event in ('app_ok', 'app_no', 'courier_app', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-obuna-eslatma', '*/10 * * * *', 'select public.remind_plans()');
  end if;
exception when others then raise notice 'Jadval qo''yilmadi: %', sqlerrm;
end $$;

revoke all on function push_targets(text, bigint, uuid), remind_plans(), plan_notice_text(text, timestamptz), uz_when(timestamptz) from public, anon, authenticated;
grant execute on function push_targets(text, bigint, uuid) to service_role;
revoke all on function admin_remind_store(uuid), seen_store_notice(bigint) from public, anon;
grant execute on function admin_remind_store(uuid), seen_store_notice(bigint) to authenticated;
revoke all on function store_needs_password() from public, anon, authenticated;
