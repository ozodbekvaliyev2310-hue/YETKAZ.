-- =====================================================================
-- 012: Jamoa kafe ichida. 011 dan keyin ishga tushiring (qayta ishlatsa ham xavfsiz)
--   • Xodim soniga cheklov yo'q
--   • Kafe egasi menejer va o'z kuryerini taklif kodi bilan qo'shadi; odam o'zi ro'yxatdan o'tib, parolini o'zi qo'yadi
--   • Kafening o'z kuryeri faqat shu kafe buyurtmalarini ko'radi
-- =====================================================================

-- Kuryerda ham store_id bo'lishi mumkin — panel huquqi faqat egasi va menejerga
create or replace function auth_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = auth.uid() and role in ('seller', 'manager')
$$;

-- Ro'yxatdan o'tishda parolni odamning o'zi qo'ygan bo'lsa — panelda qayta so'ralmaydi
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, phone, home_region, home_district, home_mfy, avatar_url, telegram_id, password_set_at)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          coalesce(new.raw_user_meta_data->>'phone', ''),
          (select id from regions where id = new.raw_user_meta_data->>'home_region'),
          nullif(new.raw_user_meta_data->>'home_district', ''),
          nullif(new.raw_user_meta_data->>'home_mfy', ''),
          nullif(new.raw_user_meta_data->>'avatar_url', ''),
          case when new.raw_user_meta_data->>'telegram_id' ~ '^[0-9]{1,20}$' then (new.raw_user_meta_data->>'telegram_id')::bigint end,
          case when new.raw_user_meta_data->>'own_password' = '1' then now() end)
  on conflict (id) do nothing;
  return new;
end $$;

-- ---------------------------------------------------------------- Takliflar
create table if not exists store_invites (
  id         bigint generated always as identity primary key,
  store_id   uuid not null references stores(id) on delete cascade,
  role       user_role not null check (role in ('manager', 'courier')),
  name       text not null check (char_length(name) between 2 and 80),
  code       text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz,
  used_by    uuid references profiles(id) on delete set null
);
create index if not exists store_invites_store_idx on store_invites(store_id, created_at desc);
alter table store_invites enable row level security;
drop policy if exists store_invites_owner on store_invites;
create policy store_invites_owner on store_invites for select using (
  exists (select 1 from stores s where s.id = store_invites.store_id and s.owner_id = auth.uid()));
revoke all on store_invites from anon, authenticated;
grant select on store_invites to authenticated;

create or replace function create_invite(p_role user_role, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; v_code text; v_raw text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  select * into s from stores where owner_id = auth.uid();
  if not found then raise exception 'Faqat kafe egasi uchun' using errcode = 'P0001'; end if;
  if s.status <> 'APPROVED' then raise exception 'Avval kafe tasdiqlanishi kerak' using errcode = 'P0001'; end if;
  if p_role is null or p_role not in ('manager', 'courier') then raise exception 'Menejer yoki kuryerni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Ismini yozing' using errcode = 'P0001'; end if;
  if (select count(*) from store_invites where store_id = s.id and used_at is null and expires_at > now()) >= 30 then
    raise exception 'Ochiq takliflar ko''p. Keraksizlarini o''chiring' using errcode = 'P0001';
  end if;
  -- gen_random_uuid — kriptografik tasodif; undan 8 belgi (31^8 variant), chalkash belgilarsiz (0/O, 1/I/L)
  loop
    v_raw := replace(gen_random_uuid()::text, '-', '') ;
    select string_agg(substr(a, 1 + (('x' || substr(v_raw || replace(gen_random_uuid()::text, '-', ''), i * 6 + 1, 6))::bit(24)::int % 31), 1), '' order by i)
      into v_code from generate_series(0, 7) i where i * 6 + 6 <= 64;
    exit when not exists (select 1 from store_invites where code = v_code);
  end loop;
  insert into store_invites(store_id, role, name, code) values (s.id, p_role, trim(p_name), v_code);
  return v_code;
end $$;

create or replace function cancel_invite(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from store_invites i using stores s where i.id = p_id and i.used_at is null and s.id = i.store_id and s.owner_id = auth.uid();
  if not found then raise exception 'Taklif topilmadi' using errcode = 'P0001'; end if;
end $$;

create or replace function clean_code(p text) returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- Kodni kiritgan odam qaysi kafe va qaysi ish ekanini ko'radi
create or replace function invite_info(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('store', s.name, 'role', i.role, 'name', i.name)
    from store_invites i join stores s on s.id = i.store_id
   where i.code = clean_code(p_code) and i.used_at is null and i.expires_at > now() and s.status = 'APPROVED'
$$;

create or replace function accept_invite(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare i store_invites%rowtype; s stores%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid() for update;
  if not found then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into i from store_invites where code = clean_code(p_code) for update;
  if not found then raise exception 'Bunday taklif kodi yo''q' using errcode = 'P0001'; end if;
  if i.used_at is not null then raise exception 'Bu kod allaqachon ishlatilgan' using errcode = 'P0001'; end if;
  if i.expires_at <= now() then raise exception 'Kod muddati tugagan. Kafe egasidan yangisini so''rang' using errcode = 'P0001'; end if;
  select * into s from stores where id = i.store_id;
  if s.status <> 'APPROVED' then raise exception 'Kafe hozir faol emas' using errcode = 'P0001'; end if;
  if me.role <> 'customer' or exists (select 1 from stores where owner_id = me.id) then
    raise exception 'Bu hisobda boshqa ish bor. Boshqa email bilan ro''yxatdan o''ting' using errcode = 'P0001';
  end if;
  update profiles set role = i.role, store_id = s.id, region_id = s.region_id where id = me.id;
  update store_invites set used_at = now(), used_by = me.id where id = i.id;
  perform log_audit('Jamoa', s.name || ': ' || coalesce(nullif(me.full_name, ''), i.name) || case when i.role = 'courier' then ' kuryer' else ' menejer' end || ' bo''lib qo''shildi');
  return i.role::text;
end $$;

create or replace function remove_staff(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; p profiles%rowtype;
begin
  select * into s from stores where owner_id = auth.uid();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user and store_id = s.id and role in ('manager', 'courier') for update;
  if not found then raise exception 'Xodim topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where courier_id = p.id and status in ('TAYYOR', 'ON_THE_WAY')) then
    raise exception 'Kuryerda yetkazilmagan buyurtma bor. Avval uni yakunlasin' using errcode = 'P0001';
  end if;
  update profiles set role = 'customer', store_id = null, region_id = null where id = p.id;
  perform log_audit('Sotuvchi', s.name || ': ' || p.full_name || ' jamoadan olindi');
end $$;

-- Email orqali majburan qo'shish endi yo'q: odamning o'zi taklifni qabul qiladi
drop function if exists add_staff(text);

-- ---------------------------------------------------------------- Kuryer qaysi buyurtmani oladi
-- Kafening o'z kuryeri — faqat shu kafe. Platforma kuryeri — hududidagi, o'z kuryeri yo'q yoki "Kuryer kerak" belgilagan kafelar.
create or replace function store_needs_platform_courier(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.needs_courier from stores s where s.id = p_store), false)
      or not exists (select 1 from profiles p where p.store_id = p_store and p.role = 'courier')
$$;
create or replace function courier_can_take(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles me where me.id = auth.uid() and me.role = 'courier' and (
    me.store_id = p_store
    or (me.store_id is null and me.region_id = store_region(p_store) and store_needs_platform_courier(p_store))))
$$;
create index if not exists profiles_store_role_idx on profiles(store_id, role) where store_id is not null;

drop policy if exists orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = auth.uid()
  or courier_id = auth.uid()
  or is_admin()
  or (status <> 'AWAITING_PAYMENT' and is_store_staff(store_id))
  or (status = 'TAYYOR' and courier_id is null and auth_role() = 'courier' and courier_can_take(store_id))
);

create or replace function claim_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or o.status <> 'TAYYOR' or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if not courier_can_take(o.store_id) then
    raise exception 'Bu buyurtma sizga tegishli emas (boshqa kafe yoki hudud)' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $$;

-- Telegram xabari ham faqat shu buyurtmani ola oladigan kuryerlarga boradi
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
           array(select p.telegram_id from profiles p where p.id = o.customer_id and p.telegram_id is not null)
         else
           array(select distinct p.telegram_id from profiles p join stores s on s.id = o.store_id
                  where p.telegram_id is not null
                    and (p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager'))))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id)
    from orders o where o.id = p_order
$$;

revoke all on function handle_new_user(), order_notify_payload(bigint, text), store_needs_platform_courier(uuid) from public, anon, authenticated;
grant execute on function order_notify_payload(bigint, text) to service_role;
revoke all on function create_invite(user_role, text), cancel_invite(bigint), accept_invite(text), remove_staff(uuid), invite_info(text) from public, anon;
grant execute on function create_invite(user_role, text), cancel_invite(bigint), accept_invite(text), remove_staff(uuid) to authenticated;
grant execute on function invite_info(text) to anon, authenticated;
