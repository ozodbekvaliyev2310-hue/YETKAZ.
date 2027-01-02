-- YETKAZGO — 1-fayl: butun baza. Supabase → SQL Editor → New query → joylashtiring → Run
-- Bu fayl avtomatik yig'iladi (npm run sql). O'zgartirishni supabase/migrations ichida qiling.

-- ===== 000_qayta.sql =====
-- Qayta o'rnatishda: 081 holat nomlarini almashtirgan, eski fayllar esa eski nomlarni biladi. Shuning uchun boshida eski nomga qaytadi, 081 oxirida yana yangilaydi.
do $$
begin
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'order_status' and e.enumlabel = 'KURYERDA') then
    alter table public.orders drop constraint if exists orders_bitta_zanjir;
    alter type public.order_status rename value 'KURYERDA' to 'ON_THE_WAY';
  end if;
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'payment_status' and e.enumlabel = 'TOLANMADI') then
    alter type public.payment_status rename value 'TOLANMADI' to 'PENDING';
    alter type public.payment_status rename value 'KARTA_KELDI' to 'PAID';
  end if;
end $$;

-- ===== 001_schema.sql =====
-- =====================================================================
-- YETKAZ — asosiy baza sxemasi (Supabase / PostgreSQL)
-- Supabase Dashboard → SQL Editor ga to'liq nusxalab, bir marta Run qiling.
-- =====================================================================

-- gen_random_uuid() PostgreSQL 13+ ichida bor, qo'shimcha kengaytma kerak emas

-- ---------------------------------------------------------------------
-- 1. TURLAR (ENUM)
-- ---------------------------------------------------------------------
do $$ begin
  create type user_role as enum ('customer','seller','manager','courier','pro_admin','super_admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type store_status as enum ('PENDING','APPROVED','BLOCKED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type order_status as enum (
    'AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR',
    'ON_THE_WAY','YETKAZILDI','BEKOR','RAD_ETILDI'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_method as enum ('CASH','TRANSFER','CLICK','PAYME');
exception when duplicate_object then null; end $$;
-- Oldingi versiyadan yangilanganda: kafe kartasiga o'tkazma
alter type payment_method add value if not exists 'TRANSFER' after 'CASH';

do $$ begin
  create type payment_status as enum ('PENDING','PAID','REFUND_NEEDED','REFUNDED');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. MA'LUMOTNOMA JADVALLARI
-- ---------------------------------------------------------------------
create table if not exists regions (
  id   text primary key,
  name text not null,
  sort int not null default 0
);

create table if not exists districts (
  id        serial primary key,
  region_id text not null references regions(id) on delete cascade,
  name      text not null,
  lat       double precision not null,
  lng       double precision not null,
  unique (region_id, name)
);

create table if not exists mahallas (
  id          serial primary key,
  district_id int not null references districts(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 120),
  unique (district_id, name)
);

create table if not exists plans (
  id           text primary key,
  name         text not null,
  price        int  not null check (price >= 0),
  max_products int  not null check (max_products > 0),
  max_staff    int  not null check (max_staff >= 0),
  description  text not null default '',
  sort         int  not null default 0
);
-- Tarif muddati: period_days bo'lsa — shuncha kun (masalan sinov 15 kun), bo'lmasa — kalendar oy
alter table plans add column if not exists period_days int check (period_days is null or period_days between 1 and 366);
-- Sinov tarifi har bir kafe uchun faqat 1 marta
alter table plans add column if not exists is_trial  boolean not null default false;
-- Individual tarif: narx va limitlar har kafe bilan alohida kelishiladi
alter table plans add column if not exists is_custom boolean not null default false;

create table if not exists settings (
  id                      int primary key default 1 check (id = 1),
  service_fee_enabled     boolean not null default true,
  service_fee_amount      int not null default 2000 check (service_fee_amount >= 0),
  updated_at              timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. FOYDALANUVCHILAR VA DO'KONLAR
-- ---------------------------------------------------------------------
create table if not exists profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  full_name  text not null default '',
  phone      text not null default '',
  role       user_role not null default 'customer',
  store_id   uuid,
  region_id  text references regions(id),
  home_region   text references regions(id),
  home_district text,
  home_mfy      text,
  avatar_url    text,
  telegram_id   bigint unique,          -- Telegram orqali kirganlar uchun
  created_at timestamptz not null default now()
);
alter table profiles add column if not exists telegram_id bigint unique;
-- Kafe egasi panel parolini o'zi o'rnatgan (yoki hozirgisini tasdiqlagan) vaqt
alter table profiles add column if not exists password_set_at timestamptz;

create table if not exists stores (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null unique references profiles(id) on delete restrict,
  slug            text not null unique,
  name            text not null check (char_length(name) between 2 and 80),
  category        text not null,
  description     text not null default '',
  region_id       text not null references regions(id),
  district        text not null,
  address         text not null,
  landmark        text not null default '',
  phone           text not null,
  lat             double precision not null,
  lng             double precision not null,
  -- Haftalik ish jadvali: 7 kun (Dushanba..Yakshanba), har kunda open/close, dam olish (off), tanaffus
  schedule        jsonb not null default '[{"open":"09:00","close":"22:00","off":false},{"open":"09:00","close":"22:00","off":false},{"open":"09:00","close":"22:00","off":false},{"open":"09:00","close":"22:00","off":false},{"open":"09:00","close":"22:00","off":false},{"open":"09:00","close":"22:00","off":false},{"open":"09:00","close":"22:00","off":false}]',
  -- Yetkazish: har kafe o'zi belgilaydi (platforma narx qo'ymaydi).
  -- delivery_fee NULL — kafe yetkazishni yoqmagan, buyurtma qabul qilinmaydi.
  delivery_fee    int check (delivery_fee is null or delivery_fee between 0 and 200000),
  -- shu summadan (taomlar narxi) yetkazish bepul; NULL — bepul emas
  free_from       int check (free_from is null or free_from between 1000 and 10000000),
  -- yetkazadigan tumanlar: [{"district_id":12,"fee":7000}], fee NULL — asosiy narx olinadi
  delivery_areas  jsonb not null default '[]',
  min_order       int not null default 0 check (min_order between 0 and 1000000),
  logo_url        text,
  storefront_url  text, -- kafening tashqi surati (moderatsiya uchun va mijozga ishonch)
  is_open         boolean not null default true,
  prep_minutes    int check (prep_minutes is null or prep_minutes between 5 and 180),
  status          store_status not null default 'PENDING',
  plan_id         text not null references plans(id),
  plan_paid_until timestamptz,
  banner_url      text,
  rating_sum      int not null default 0,
  rating_count    int not null default 0,
  created_at      timestamptz not null default now()
);

do $$ begin
  alter table profiles add constraint profiles_store_fk
    foreign key (store_id) references stores(id) on delete set null;
exception when duplicate_object then null; end $$;

create index if not exists stores_status_idx on stores(status);
create index if not exists stores_region_idx on stores(region_id);
alter table stores add column if not exists prep_minutes int check (prep_minutes is null or prep_minutes between 5 and 180);

-- Kafe hujjatlari (guvohnoma) — faqat egasi va admin ko'radi, mijozlarga ochiq emas
create table if not exists store_docs (
  store_id     uuid primary key references stores(id) on delete cascade,
  license_path text not null,           -- 'docs' (yopiq) omboridagi fayl yo'li: <owner_id>/...
  updated_at   timestamptz not null default now()
);

-- Kafe kartasi (mijoz "kafe kartasiga o'tkazma" tanlasa). Yopiq: faqat egasi, admin
-- va shu kartaga to'lov qiladigan buyurtma egasi (track_order orqali) ko'radi.
create table if not exists store_payout (
  store_id     uuid primary key references stores(id) on delete cascade,
  card_number  text not null check (card_number ~ '^[0-9]{16}$'),
  card_holder  text not null check (char_length(trim(card_holder)) between 2 and 60),
  updated_at   timestamptz not null default now()
);

-- Jadval va zonalarni tekshirish (HH:MM matn sifatida solishtiriladi)
create or replace function valid_schedule(s jsonb) returns boolean language plpgsql immutable as $$
declare d jsonb; re text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if s is null or jsonb_typeof(s) <> 'array' or jsonb_array_length(s) <> 7 then return false; end if;
  for d in select * from jsonb_array_elements(s) loop
    if jsonb_typeof(d) <> 'object' or jsonb_typeof(d->'off') <> 'boolean' then return false; end if;
    if coalesce(d->>'open', '') !~ re or coalesce(d->>'close', '') !~ re then return false; end if;
    if coalesce(d->>'break_from', '') <> '' or coalesce(d->>'break_to', '') <> '' then
      if coalesce(d->>'break_from', '') !~ re or coalesce(d->>'break_to', '') !~ re or d->>'break_from' >= d->>'break_to' then return false; end if;
    end if;
  end loop;
  return true;
end $$;

drop function if exists delivery_fee_for(jsonb, double precision);
drop function if exists valid_zones(jsonb);

-- MFY nomini solishtirish uchun: katta-kichik harf, o‘/o'/o` farqi, "MFY/QFY/OFY" so'zi va bo'shliqlar e'tiborga olinmaydi
create or replace function mfy_key(p text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(lower(coalesce(p, '')), '[‘’ʻʼ`'']', '', 'g'),
           '(\m(mfy|qfy|ofy)\M|[^[:alnum:]]+)', '', 'g')
$$;

-- Tumanlar ro'yxati to'g'rimi: 0–200 ta, har biri {district_id: mavjud tuman, fee: null yoki 0–200 000}, takrorsiz.
-- Ixtiyoriy "mfys": [{name, fee}] — faqat shu mahallalarga (bo'sh yoki yo'q — butun tuman). MFY narxi bo'sh — tuman narxi.
create or replace function valid_areas(a jsonb) returns boolean language plpgsql stable as $$
declare d jsonb; m jsonb; ids int[] := '{}'; keys text[]; i int; f numeric; k text;
begin
  if a is null or jsonb_typeof(a) <> 'array' or jsonb_array_length(a) > 200 then return false; end if;
  for d in select * from jsonb_array_elements(a) loop
    if jsonb_typeof(d) <> 'object' or jsonb_typeof(d->'district_id') <> 'number' then return false; end if;
    i := (d->>'district_id')::int;
    if i = any(ids) or not exists (select 1 from districts where id = i) then return false; end if;
    ids := ids || i;
    if d ? 'fee' and jsonb_typeof(d->'fee') <> 'null' then
      if jsonb_typeof(d->'fee') <> 'number' then return false; end if;
      f := (d->>'fee')::numeric;
      if f < 0 or f > 200000 or f <> trunc(f) then return false; end if;
    end if;
    if d ? 'mfys' and jsonb_typeof(d->'mfys') <> 'null' then
      if jsonb_typeof(d->'mfys') <> 'array' or jsonb_array_length(d->'mfys') > 500 then return false; end if;
      keys := '{}';
      for m in select * from jsonb_array_elements(d->'mfys') loop
        if jsonb_typeof(m) <> 'object' or jsonb_typeof(m->'name') <> 'string' then return false; end if;
        if char_length(trim(m->>'name')) not between 2 and 120 then return false; end if;
        k := mfy_key(m->>'name');
        if k = '' or k = any(keys) then return false; end if;
        keys := keys || k;
        if m ? 'fee' and jsonb_typeof(m->'fee') <> 'null' then
          if jsonb_typeof(m->'fee') <> 'number' then return false; end if;
          f := (m->>'fee')::numeric;
          if f < 0 or f > 200000 or f <> trunc(f) then return false; end if;
        end if;
      end loop;
    end if;
  end loop;
  return true;
end $$;

-- Mijoz manzili kafe hududiga kiradimi: kafe narxi (MFY → tuman → asosiy), aks holda NULL
create or replace function area_fee(p_fee int, p_areas jsonb, p_district int, p_mfy text)
returns int language sql immutable as $$
  select case
    when a is null then null
    when jsonb_typeof(a->'mfys') = 'array' and jsonb_array_length(a->'mfys') > 0 then
      (select coalesce(nullif(m->>'fee', '')::int, nullif(a->>'fee', '')::int, p_fee)
         from jsonb_array_elements(a->'mfys') m
        where mfy_key(m->>'name') = mfy_key(p_mfy) and mfy_key(p_mfy) <> '' limit 1)
    else coalesce(nullif(a->>'fee', '')::int, p_fee)
  end
  from (select (select e from jsonb_array_elements(p_areas) e where (e->>'district_id')::int = p_district limit 1) as a) x
$$;

-- Kafe shu manzilga yetkazadimi va qanchaga (taomlar summasiga qarab bepul bo'lishi mumkin).
-- NULL — yetkazilmaydi (kafe yetkazishni yoqmagan, tuman yoki mahalla ro'yxatda yo'q)
drop function if exists store_delivery_fee(int, int, jsonb, int, int);
create or replace function store_delivery_fee(p_fee int, p_free_from int, p_areas jsonb, p_district int, p_subtotal int, p_mfy text default null)
returns int language sql immutable as $$
  select case
    when p_fee is null then null
    when f is null then null
    when p_free_from is not null and p_subtotal >= p_free_from then 0
    else f
  end
  from (select area_fee(p_fee, p_areas, p_district, p_mfy) as f) x
$$;

-- Jadval bo'yicha hozir ochiqmi (Toshkent vaqti; tungi ish vaqti va tanaffus hisobga olinadi)
create or replace function store_open_at(p_schedule jsonb, p_is_open boolean, p_at timestamptz default now())
returns boolean language plpgsql stable as $$
declare
  loc timestamp := p_at at time zone 'Asia/Tashkent';
  t text := to_char(loc, 'HH24:MI');
  i int := extract(isodow from loc)::int - 1;
  d jsonb := p_schedule->i;
  y jsonb := p_schedule->((i + 6) % 7);
begin
  if not p_is_open or not valid_schedule(p_schedule) then return false; end if;
  -- kechagi tungi smenaning davomi (masalan 18:00–03:00)
  if not (y->>'off')::boolean and y->>'close' < y->>'open' and t < y->>'close' then return true; end if;
  if (d->>'off')::boolean then return false; end if;
  if coalesce(d->>'break_from', '') <> '' and t >= d->>'break_from' and t < d->>'break_to' then return false; end if;
  if d->>'open' = d->>'close' then return true; end if;          -- 24 soat
  if d->>'open' < d->>'close' then return t >= d->>'open' and t < d->>'close'; end if;
  return t >= d->>'open';                                          -- tungi smena, yarim tungacha
end $$;

create or replace function stores_validate() returns trigger language plpgsql as $$
begin
  if not valid_schedule(new.schedule) then
    raise exception 'Ish jadvali noto''g''ri: har kun uchun ochilish va yopilish vaqti (HH:MM) kerak' using errcode = 'P0001';
  end if;
  if not valid_areas(new.delivery_areas) then
    raise exception 'Yetkazish hududlari noto''g''ri: tuman va mahalla takrorlanmasin, narx 0–200 000 so''m' using errcode = 'P0001';
  end if;
  if new.delivery_fee is not null and jsonb_array_length(new.delivery_areas) = 0 then
    raise exception 'Yetkazadigan kamida bitta tumanni tanlang' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists stores_validate_trg on stores;
-- Oldingi versiyadan yangilanayotgan baza uchun (toza bazada hech narsa qilmaydi)
alter table stores drop column if exists delivery_zones;
alter table stores drop column if exists radius_km;
alter table stores add column if not exists delivery_fee int check (delivery_fee is null or delivery_fee between 0 and 200000);
alter table stores add column if not exists free_from int check (free_from is null or free_from between 1000 and 10000000);
alter table stores add column if not exists delivery_areas jsonb not null default '[]';
-- Kafe joylashgan mahalla (MFY) — kuryer va mijoz uchun aniq manzil
alter table stores add column if not exists mfy text not null default '' check (char_length(mfy) <= 120);
-- Tarif: sinov ishlatilganmi, individual shartlar, oxirgi eslatma qaysi muddat uchun yuborilgan
alter table stores add column if not exists trial_used boolean not null default false;
alter table stores add column if not exists custom_price int check (custom_price is null or custom_price between 0 and 100000000);
alter table stores add column if not exists custom_max_products int check (custom_max_products is null or custom_max_products between 1 and 100000);
alter table stores add column if not exists custom_max_staff int check (custom_max_staff is null or custom_max_staff between 0 and 1000);
alter table stores add column if not exists reminded_for timestamptz;
-- Ariza birinchi marta tasdiqlangan vaqt (ariza yuborilgan vaqt — created_at)
alter table stores add column if not exists approved_at timestamptz;
create trigger stores_validate_trg before insert or update of schedule, delivery_fee, delivery_areas on stores
  for each row execute function stores_validate();

create table if not exists products (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references stores(id) on delete cascade,
  category    text not null,
  name        text not null check (char_length(name) between 2 and 120),
  unit        text not null default '1 dona',
  description text not null default '',
  price       int not null check (price > 0),
  old_price   int check (old_price is null or old_price > 0),
  stock       int not null default 0 check (stock >= 0),
  popular     boolean not null default false,
  is_active   boolean not null default true,
  image_url   text,
  created_at  timestamptz not null default now()
);
create index if not exists products_store_idx on products(store_id);

-- Tannarx mijozlarga ko'rinmasligi uchun alohida jadvalda
create table if not exists product_costs (
  product_id uuid primary key references products(id) on delete cascade,
  cost_price int not null default 0 check (cost_price >= 0)
);

-- Promokodlar: har bir do'kon egasi o'z promokodini o'zi yaratadi (faqat o'z do'koniga amal qiladi)
create table if not exists promos (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references stores(id) on delete cascade,
  code       text not null check (code = upper(code) and code ~ '^[A-Z0-9]{3,20}$'),
  pct        int not null check (pct between 1 and 90),
  min_amount int not null default 0 check (min_amount >= 0),
  max_uses   int check (max_uses is null or max_uses > 0),
  used_count int not null default 0,
  expires_at timestamptz,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (store_id, code)
);
create index if not exists promos_store_idx on promos(store_id);

-- ---------------------------------------------------------------------
-- 4. BUYURTMALAR
-- ---------------------------------------------------------------------
create table if not exists orders (
  id              bigint generated always as identity (start with 100001) primary key,
  customer_id     uuid references profiles(id),
  tracking_token  uuid not null default gen_random_uuid() unique,
  store_id        uuid not null references stores(id),
  courier_id      uuid references profiles(id),
  status          order_status not null,
  store_name      text not null,
  store_lat       double precision not null,
  store_lng       double precision not null,
  customer_name   text not null,
  customer_phone  text not null,
  courier_name    text,
  courier_phone   text,
  region_id       text references regions(id),
  district        text not null default '',
  mfy             text not null default '',
  address         text not null,
  landmark        text not null default '',
  comment         text not null default '',
  cust_lat        double precision not null,
  cust_lng        double precision not null,
  distance_km     numeric(6,2) not null,
  subtotal        int not null,
  discount        int not null default 0,
  delivery_fee    int not null default 0,
  service_fee     int not null default 0,
  total           int not null,
  promo_code      text,
  payment_method  payment_method not null,
  payment_status  payment_status not null default 'PENDING',
  reject_reason   text,
  rating          int check (rating between 1 and 5),
  rating_comment  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists orders_customer_idx on orders(customer_id, created_at desc);
create index if not exists orders_store_idx on orders(store_id, created_at desc);
create index if not exists orders_courier_idx on orders(courier_id);
create index if not exists orders_status_idx on orders(status);
create index if not exists orders_phone_idx on orders(customer_phone, created_at desc);

create table if not exists order_items (
  id         bigint generated always as identity primary key,
  order_id   bigint not null references orders(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  name       text not null,
  price      int not null,
  qty        int not null check (qty > 0)
);
create index if not exists order_items_order_idx on order_items(order_id);

create table if not exists order_costs (
  order_id   bigint primary key references orders(id) on delete cascade,
  cost_total int not null default 0
);

create table if not exists order_events (
  id         bigint generated always as identity primary key,
  order_id   bigint not null references orders(id) on delete cascade,
  status     order_status not null,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on order_events(order_id);

create table if not exists courier_locations (
  courier_id uuid primary key references profiles(id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  accuracy   int,
  updated_at timestamptz not null default now()
);

create table if not exists inventory_logs (
  id         bigint generated always as identity primary key,
  store_id   uuid not null references stores(id) on delete cascade,
  type       text not null,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists inventory_logs_store_idx on inventory_logs(store_id, created_at desc);

create table if not exists audit_logs (
  id         bigint generated always as identity primary key,
  actor_id   uuid,
  role       text not null,
  text       text not null,
  created_at timestamptz not null default now()
);

create table if not exists payments (
  id              bigint generated always as identity primary key,
  provider        text not null check (provider in ('PAYME','CLICK')),
  provider_txn_id text not null,
  order_id        bigint not null references orders(id),
  amount_tiyin    bigint not null,
  state           int not null,
  reason          int,
  create_time     bigint not null,
  perform_time    bigint not null default 0,
  cancel_time     bigint not null default 0,
  unique (provider, provider_txn_id)
);

-- ---------------------------------------------------------------------
-- 5. YORDAMCHI FUNKSIYALAR
-- ---------------------------------------------------------------------
create or replace function auth_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function auth_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = auth.uid()
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('pro_admin','super_admin') from profiles where id = auth.uid()), false)
$$;

create or replace function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'super_admin' from profiles where id = auth.uid()), false)
$$;

-- Joriy foydalanuvchi shu do'kon egasi yoki xodimimi
create or replace function is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from stores s where s.id = p_store and s.owner_id = auth.uid())
      or exists (select 1 from profiles p where p.id = auth.uid()
                 and p.store_id = p_store and p.role in ('seller','manager'))
$$;

create or replace function store_region(p_store uuid) returns text
language sql stable security definer set search_path = public as $$
  select region_id from stores where id = p_store
$$;

create or replace function haversine_km(lat1 double precision, lng1 double precision,
                                        lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;

drop function if exists store_open_now(time, time, boolean); -- eski versiya: endi store_open_at(schedule)

create or replace function log_audit(p_role text, p_text text) returns void
language sql security definer set search_path = public as $$
  insert into audit_logs(actor_id, role, text) values (auth.uid(), p_role, p_text)
$$;

create or replace function slugify(p text) returns text language sql immutable as $$
  select trim(both '-' from regexp_replace(
    lower(translate(p,
      'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЫЭЮЯЎҚҒҲабвгдеёжзийклмнопрстуфхцчшщыэюяўқғҳЪЬъьʻʼ‘’''`',
      'abvgdeejziyklmnoprstufxscssyeuyoqghabvgdeejziyklmnoprstufxscssyeuyoqgh')),
    '[^a-z0-9]+', '-', 'g'))
$$;

-- Yangi foydalanuvchi ro'yxatdan o'tganda profil yaratish
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, phone, home_region, home_district, home_mfy, avatar_url)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          coalesce(new.raw_user_meta_data->>'phone', ''),
          (select id from regions where id = new.raw_user_meta_data->>'home_region'),
          nullif(new.raw_user_meta_data->>'home_district', ''),
          nullif(new.raw_user_meta_data->>'home_mfy', ''),
          nullif(new.raw_user_meta_data->>'avatar_url', ''))
  on conflict (id) do nothing;
  return new;
end $$;

-- auth.users Supabase'niki: triggerni qayta o'chirib bo'lmaydi, shuning uchun faqat yo'q bo'lsa yaratiladi
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and tgrelid = 'auth.users'::regclass) then
    create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
  end if;
end $$;

-- Tarif bo'yicha mahsulot limiti
create or replace function check_product_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_cnt int;
begin
  select coalesce(s.custom_max_products, p.max_products) into v_max from stores s join plans p on p.id = s.plan_id where s.id = new.store_id;
  select count(*) into v_cnt from products where store_id = new.store_id;
  if v_cnt >= v_max then
    raise exception 'Tarif limiti: ko''pi bilan % ta mahsulot', v_max using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists products_limit on products;
create trigger products_limit before insert on products
  for each row execute function check_product_limit();

-- Yangi mahsulot uchun tannarx qatori
create or replace function product_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into product_costs(product_id, cost_price) values (new.id, 0) on conflict do nothing;
  insert into inventory_logs(store_id, type, text)
    values (new.store_id, 'KIRIM', new.name || ': +' || new.stock || ' ta (yangi mahsulot)');
  return new;
end $$;

drop trigger if exists products_after_ins on products;
create trigger products_after_ins after insert on products
  for each row execute function product_after_insert();

-- Zaxira qo'lda o'zgarganda jurnal
create or replace function product_stock_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stock <> old.stock and current_setting('yetkaz.skip_stock_log', true) is distinct from '1' then
    insert into inventory_logs(store_id, type, text)
      values (new.store_id, case when new.stock > old.stock then 'KIRIM' else 'TAHRIR' end,
              new.name || ': ' || old.stock || ' → ' || new.stock);
  end if;
  return new;
end $$;

drop trigger if exists products_stock_log on products;
create trigger products_stock_log after update of stock on products
  for each row execute function product_stock_log();

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists orders_touch on orders;
create trigger orders_touch before update on orders
  for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------
-- 6. RLS (XAVFSIZLIK QOIDALARI)
-- ---------------------------------------------------------------------
alter table regions           enable row level security;
alter table districts         enable row level security;
alter table plans             enable row level security;
alter table mahallas          enable row level security;
alter table settings          enable row level security;
alter table profiles          enable row level security;
alter table stores            enable row level security;
alter table products          enable row level security;
alter table product_costs     enable row level security;
alter table promos            enable row level security;
alter table orders            enable row level security;
alter table order_items       enable row level security;
alter table order_costs       enable row level security;
alter table order_events      enable row level security;
alter table courier_locations enable row level security;
alter table inventory_logs    enable row level security;
alter table audit_logs        enable row level security;
alter table payments          enable row level security;

-- Ochiq ma'lumotnomalar
drop policy if exists regions_read on regions;
create policy regions_read on regions for select using (true);
drop policy if exists districts_read on districts;
create policy districts_read on districts for select using (true);
drop policy if exists mahallas_read on mahallas;
create policy mahallas_read on mahallas for select using (true);
drop policy if exists mahallas_admin on mahallas;
create policy mahallas_admin on mahallas for all using (is_super_admin()) with check (is_super_admin());
drop policy if exists plans_read on plans;
create policy plans_read on plans for select using (true);
drop policy if exists plans_admin on plans;
create policy plans_admin on plans for update using (is_super_admin()) with check (is_super_admin());
drop policy if exists settings_read on settings;
create policy settings_read on settings for select using (true);
drop policy if exists settings_admin on settings;
create policy settings_admin on settings for update using (is_super_admin()) with check (is_super_admin());

-- Profillar: o'zini, adminlar hammani, do'kon egasi o'z xodimlarini ko'radi
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select using (
  id = auth.uid() or is_admin()
  or (store_id is not null and exists (select 1 from stores s where s.id = profiles.store_id and s.owner_id = auth.uid()))
);
drop policy if exists profiles_update_self on profiles;
create policy profiles_update_self on profiles for update using (id = auth.uid()) with check (id = auth.uid());
revoke update on profiles from authenticated, anon;
grant update (full_name, phone, home_region, home_district, home_mfy, avatar_url) on profiles to authenticated;

-- Do'konlar
drop policy if exists stores_read on stores;
create policy stores_read on stores for select using (
  (status = 'APPROVED' and plan_paid_until >= now())
  or owner_id = auth.uid() or is_admin() or id = auth_store_id()
);
drop policy if exists stores_owner_update on stores;
create policy stores_owner_update on stores for update
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
revoke update on stores from authenticated, anon;
grant update (name, category, description, region_id, district, mfy, address, landmark, phone, lat, lng, schedule, delivery_fee,
              free_from, delivery_areas, min_order, is_open, banner_url, logo_url, storefront_url, prep_minutes) on stores to authenticated;

-- Hujjatlar: faqat do'kon egasi va admin
alter table store_payout enable row level security;
drop policy if exists store_payout_rw on store_payout;
create policy store_payout_rw on store_payout for all
  using (is_admin() or exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));

-- Savatda "kafe kartasiga o'tkazma" usulini yoqish uchun: faqat ha/yo'q (raqamning o'zi emas)
create or replace function store_accepts_transfer(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from store_payout where store_id = p_store)
$$;

alter table store_docs enable row level security;
drop policy if exists store_docs_rw on store_docs;
create policy store_docs_rw on store_docs for all
  using (is_admin() or exists (select 1 from stores s where s.id = store_docs.store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from stores s where s.id = store_docs.store_id and s.owner_id = auth.uid()));

-- Mahsulotlar
drop policy if exists products_read on products;
create policy products_read on products for select using (
  (is_active and exists (select 1 from stores s where s.id = products.store_id
                         and s.status = 'APPROVED' and s.plan_paid_until >= now()))
  or is_store_staff(store_id) or is_admin()
);
drop policy if exists products_staff_insert on products;
create policy products_staff_insert on products for insert with check (is_store_staff(store_id));
drop policy if exists products_staff_update on products;
create policy products_staff_update on products for update
  using (is_store_staff(store_id)) with check (is_store_staff(store_id));
drop policy if exists products_staff_delete on products;
create policy products_staff_delete on products for delete using (is_store_staff(store_id));

drop policy if exists product_costs_staff on product_costs;
create policy product_costs_staff on product_costs for all using (
  is_admin() or exists (select 1 from products p where p.id = product_costs.product_id and is_store_staff(p.store_id))
) with check (
  exists (select 1 from products p where p.id = product_costs.product_id and is_store_staff(p.store_id))
);

-- Promokodlar: faqat do'kon egasi yaratadi/o'zgartiradi; admin ko'radi. Mijoz faqat check_promo orqali tekshiradi.
drop policy if exists promos_admin on promos;
drop policy if exists promos_owner on promos;
create policy promos_owner on promos for all
  using (is_admin() or exists (select 1 from stores s where s.id = promos.store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from stores s where s.id = promos.store_id and s.owner_id = auth.uid()));
revoke update on promos from authenticated, anon;
grant update (pct, min_amount, max_uses, expires_at, active) on promos to authenticated;

-- Bitta do'konda ko'pi bilan 30 ta promokod (bazani to'ldirib yubormaslik uchun)
create or replace function promos_limit() returns trigger language plpgsql as $$
begin
  if (select count(*) from promos where store_id = new.store_id) >= 30 then
    raise exception 'Bitta do''konda ko''pi bilan 30 ta promokod bo''ladi' using errcode = 'P0001';
  end if;
  new.used_count := 0;
  return new;
end $$;
drop trigger if exists promos_limit_trg on promos;
create trigger promos_limit_trg before insert on promos for each row execute function promos_limit();

-- Buyurtmalar (yozish faqat RPC orqali)
drop policy if exists orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = auth.uid()
  or courier_id = auth.uid()
  or is_admin()
  or (status <> 'AWAITING_PAYMENT' and is_store_staff(store_id))
  or (status = 'TAYYOR' and courier_id is null and auth_role() = 'courier'
      and store_region(store_id) = (select region_id from profiles where id = auth.uid()))
);

drop policy if exists order_items_read on order_items;
create policy order_items_read on order_items for select using (
  exists (select 1 from orders o where o.id = order_items.order_id)
);
drop policy if exists order_events_read on order_events;
create policy order_events_read on order_events for select using (
  exists (select 1 from orders o where o.id = order_events.order_id)
);
drop policy if exists order_costs_read on order_costs;
create policy order_costs_read on order_costs for select using (
  is_admin() or exists (select 1 from orders o where o.id = order_costs.order_id
                        and o.status <> 'AWAITING_PAYMENT' and is_store_staff(o.store_id))
);

-- Kuryer joylashuvi
drop policy if exists courier_loc_self on courier_locations;
create policy courier_loc_self on courier_locations for all
  using (courier_id = auth.uid()) with check (courier_id = auth.uid() and auth_role() = 'courier');
drop policy if exists courier_loc_watch on courier_locations;
create policy courier_loc_watch on courier_locations for select using (
  is_admin() or exists (
    select 1 from orders o where o.courier_id = courier_locations.courier_id
      and o.status in ('TAYYOR','ON_THE_WAY')
      and (o.customer_id = auth.uid() or is_store_staff(o.store_id))
  )
);

drop policy if exists inventory_read on inventory_logs;
create policy inventory_read on inventory_logs for select using (is_store_staff(store_id) or is_admin());
drop policy if exists audit_read on audit_logs;
create policy audit_read on audit_logs for select using (is_admin());
-- payments: siyosat yo'q = mijozlar uchun yopiq (faqat service_role)

-- ---------------------------------------------------------------------
-- 7. RPC FUNKSIYALAR (biznes mantiq server tomonda)
-- ---------------------------------------------------------------------

-- eski versiyadan qolgan bo'lsa (qayta ishga tushirish uchun)
alter table profiles add column if not exists home_region text references regions(id);
alter table profiles add column if not exists home_district text;
alter table profiles add column if not exists home_mfy text;
alter table profiles add column if not exists avatar_url text;
alter table orders alter column customer_id drop not null;
alter table orders add column if not exists tracking_token uuid not null default gen_random_uuid() unique;
alter table orders add column if not exists region_id text references regions(id);
alter table orders add column if not exists district text not null default '';
alter table orders add column if not exists mfy text not null default '';
drop function if exists place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, payment_method, text);
-- 032 kengaytirgan shakllari: qayta ishga tushirilganda ikki xil bo'lib qolmasin (032 oxirida yana yaratadi)
drop function if exists place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean);
drop function if exists place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean);

-- 7.1 Buyurtma berish (ro'yxatdan o'tmagan mehmon ham bera oladi).
--     Narx, masofa, zaxira, promokod — hammasi serverda hisoblanadi.
create or replace function place_order(
  p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision,
  p_region text, p_district text, p_mfy text,
  p_address text, p_landmark text, p_comment text, p_name text, p_phone text,
  p_payment payment_method, p_promo text
) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_store stores%rowtype;
  v_set settings%rowtype;
  v_km double precision;
  v_dist int;
  v_item jsonb;
  v_prod products%rowtype;
  v_cost int;
  v_qty int;
  v_subtotal int := 0;
  v_cost_total int := 0;
  v_discount int := 0;
  v_delivery int := 0;
  v_service int := 0;
  v_promo promos%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_promo, ''))), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_order_id bigint;
  v_token uuid;
  v_status order_status;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Ismni kiriting' using errcode = 'P0001'; end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_mfy, ''))) < 2 then raise exception 'MFY (mahalla) nomini kiriting' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 3 then raise exception 'Manzilni kiriting' using errcode = 'P0001'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Savat bo''sh' using errcode = 'P0001';
  end if;

  -- Suiiste'moldan himoya: bitta raqamdan ko'p faol / tez-tez buyurtma bo'lmasin
  if (select count(*) from orders where customer_phone = v_phone
        and status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')) >= 3 then
    raise exception 'Bu raqamda 3 ta faol buyurtma bor. Avval ular yetkazilsin.' using errcode = 'P0001';
  end if;
  if (select count(*) from orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Juda ko''p urinish. Birozdan keyin qayta urinib ko''ring.' using errcode = 'P0001';
  end if;

  select * into v_store from stores where id = p_store_id;
  if not found or v_store.status <> 'APPROVED' or coalesce(v_store.plan_paid_until, '-infinity') < now() then
    raise exception 'Do''kon faol emas' using errcode = 'P0001';
  end if;
  if not store_open_at(v_store.schedule, v_store.is_open) then
    raise exception 'Do''kon hozir yopiq' using errcode = 'P0001';
  end if;

  v_km := haversine_km(v_store.lat, v_store.lng, p_lat, p_lng);
  -- Yetkazish narxi faqat shu kafening o'z sozlamasidan olinadi
  if v_store.delivery_fee is null then
    raise exception 'Bu do''kon yetkazib berishni yoqmagan' using errcode = 'P0001';
  end if;
  select id into v_dist from districts where region_id = p_region and name = trim(p_district);
  if v_dist is null or not exists (select 1 from jsonb_array_elements(v_store.delivery_areas) e where (e->>'district_id')::int = v_dist) then
    raise exception 'Bu kafe %ga yetkazib bermaydi', trim(p_district) using errcode = 'P0001';
  end if;
  if area_fee(v_store.delivery_fee, v_store.delivery_areas, v_dist, p_mfy) is null then
    raise exception 'Bu kafe % mahallasiga yetkazib bermaydi — boshqa kafeni tanlang', trim(p_mfy) using errcode = 'P0001';
  end if;

  select * into v_set from settings where id = 1;

  if p_payment = 'TRANSFER' and not exists (select 1 from store_payout where store_id = p_store_id) then
    raise exception 'Bu kafe karta orqali o''tkazmani yoqmagan — naqd pulni tanlang' using errcode = 'P0001';
  end if;
  -- Naqd va kafe kartasiga o'tkazma: buyurtma darhol kafega boradi; Click/Payme — to'lov kutiladi
  v_status := case when p_payment in ('CASH', 'TRANSFER') then 'YANGI'::order_status else 'AWAITING_PAYMENT'::order_status end;

  insert into orders(customer_id, store_id, status, store_name, store_lat, store_lng,
                     customer_name, customer_phone, region_id, district, mfy, address, landmark, comment,
                     cust_lat, cust_lng, distance_km, subtotal, total, payment_method)
  values (v_uid, v_store.id, v_status, v_store.name, v_store.lat, v_store.lng,
          trim(p_name), v_phone, p_region, trim(p_district), trim(p_mfy), trim(p_address),
          coalesce(trim(p_landmark), ''), coalesce(trim(p_comment), ''),
          p_lat, p_lng, round(v_km::numeric, 2), 0, 0, p_payment)
  returning id, tracking_token into v_order_id, v_token;

  perform set_config('yetkaz.skip_stock_log', '1', true);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
    select * into v_prod from products where id = (v_item->>'product_id')::uuid for update;
    if not found or v_prod.store_id <> v_store.id or not v_prod.is_active then
      raise exception 'Mahsulot topilmadi' using errcode = 'P0001';
    end if;
    if v_prod.stock < v_qty then
      raise exception '"%" uchun zaxirada faqat % ta bor', v_prod.name, v_prod.stock using errcode = 'P0001';
    end if;
    select coalesce(cost_price, 0) into v_cost from product_costs where product_id = v_prod.id;
    v_subtotal := v_subtotal + v_prod.price * v_qty;
    v_cost_total := v_cost_total + coalesce(v_cost, 0) * v_qty;
    insert into order_items(order_id, product_id, name, price, qty) values (v_order_id, v_prod.id, v_prod.name, v_prod.price, v_qty);
    update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, 'BAND', v_prod.name || ': -' || v_qty || ' (#' || v_order_id || ')');
  end loop;

  perform set_config('yetkaz.skip_stock_log', '0', true);

  if v_subtotal < v_store.min_order then
    raise exception 'Bu kafeda eng kam buyurtma % so''m', replace(to_char(v_store.min_order, 'FM999,999,999'), ',', ' ') using errcode = 'P0001';
  end if;

  if v_code is not null then
    select * into v_promo from promos where store_id = v_store.id and code = v_code for update;
    if not found or not v_promo.active or (v_promo.expires_at is not null and v_promo.expires_at < now())
       or (v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses) then
      raise exception 'Promokod yaroqsiz' using errcode = 'P0001';
    end if;
    if v_subtotal < v_promo.min_amount then
      raise exception '% uchun kamida % so''m xarid kerak', v_code, v_promo.min_amount using errcode = 'P0001';
    end if;
    v_discount := round(v_subtotal * v_promo.pct / 100.0);
    update promos set used_count = used_count + 1 where id = v_promo.id;
  end if;

  if v_set.service_fee_enabled then v_service := v_set.service_fee_amount; end if;
  -- bepul chegarasi taomlar summasi bo'yicha (chegirmagacha)
  v_delivery := store_delivery_fee(v_store.delivery_fee, v_store.free_from, v_store.delivery_areas, v_dist, v_subtotal, p_mfy);

  update orders set subtotal = v_subtotal, discount = v_discount, delivery_fee = v_delivery,
                    service_fee = v_service, total = v_subtotal - v_discount + v_delivery + v_service,
                    promo_code = v_code
   where id = v_order_id;

  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_events(order_id, status) values (v_order_id, v_status);

  -- Ro'yxatdan o'tgan bo'lsa, ma'lumotlarini profilga saqlab qo'yamiz
  if v_uid is not null then
    update profiles set full_name = trim(p_name), phone = v_phone,
           home_region = p_region, home_district = trim(p_district), home_mfy = trim(p_mfy)
     where id = v_uid;
  end if;

  perform log_audit(case when v_uid is null then 'Mehmon' else 'Mijoz' end,
                    'Buyurtma #' || v_order_id || ' yaratildi (' || v_store.name || ')');
  return json_build_object('id', v_order_id, 'token', v_token);
end $$;

create or replace function restock_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_store uuid;
begin
  select store_id into v_store from orders where id = p_order_id;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, name, qty from order_items where order_id = p_order_id and product_id is not null loop
    update products set stock = stock + r.qty where id = r.product_id;
    insert into inventory_logs(store_id, type, text) values (v_store, 'QAYTIM', r.name || ': +' || r.qty || ' (#' || p_order_id || ')');
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
end $$;

-- 7.3 Buyurtmani bekor qilish (mijoz hisobidan yoki kuzatish havolasi orqali)
create or replace function cancel_order_core(p_order_id bigint, p_who text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.status not in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI') then
    raise exception 'Bu bosqichda bekor qilib bo''lmaydi' using errcode = 'P0001';
  end if;
  update orders set status = 'BEKOR',
         payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  perform restock_order(p_order_id);
  insert into order_events(order_id, status, note) values (p_order_id, 'BEKOR', 'Mijoz bekor qildi');
  perform log_audit(p_who, 'Buyurtma #' || p_order_id || ' bekor qilindi');
end $$;

create or replace function cancel_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from orders where id = p_order_id and customer_id = auth.uid()) then
    raise exception 'Buyurtma topilmadi' using errcode = 'P0001';
  end if;
  perform cancel_order_core(p_order_id, 'Mijoz');
end $$;

create or replace function cancel_order_by_token(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  select id into v_id from orders where tracking_token = p_token;
  if v_id is null then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  perform cancel_order_core(v_id, 'Mehmon');
end $$;

create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;

  if is_store_staff(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI');
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status = 'YETKAZILDI');
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || p_status);
end $$;

-- 7.5 Kuryer tayyor buyurtmani o'ziga oladi
create or replace function claim_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role <> 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or o.status <> 'TAYYOR' or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if store_region(o.store_id) is distinct from me.region_id then
    raise exception 'Bu buyurtma sizning hududingizda emas' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $$;

-- 7.6 Mijoz yetkazilgan buyurtmani baholaydi
create or replace function rate_order_core(p_order_id bigint, p_rating int, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Baho 1–5' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or o.status <> 'YETKAZILDI' then
    raise exception 'Faqat yetkazilgan buyurtmani baholash mumkin' using errcode = 'P0001';
  end if;
  if o.rating is not null then raise exception 'Allaqachon baholangan' using errcode = 'P0001'; end if;
  update orders set rating = p_rating, rating_comment = nullif(trim(coalesce(p_comment, '')), '') where id = p_order_id;
  update stores set rating_sum = rating_sum + p_rating, rating_count = rating_count + 1 where id = o.store_id;
end $$;

create or replace function rate_order(p_order_id bigint, p_rating int, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from orders where id = p_order_id and customer_id = auth.uid()) then
    raise exception 'Buyurtma topilmadi' using errcode = 'P0001';
  end if;
  perform rate_order_core(p_order_id, p_rating, p_comment);
end $$;

create or replace function rate_order_by_token(p_token uuid, p_rating int, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  select id into v_id from orders where tracking_token = p_token;
  if v_id is null then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  perform rate_order_core(v_id, p_rating, p_comment);
end $$;

-- 7.6b Kuzatish havolasi orqali buyurtmani ko'rish (ro'yxatdan o'tmagan mijoz uchun)
create or replace function track_order(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- kafe kartasi faqat shu buyurtma egasiga (token faqat unda) va faqat o'tkazma tanlanganda
    'payout', case when o.payment_method = 'TRANSFER'
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end
  ) into r;
  return r;
end $$;

-- 7.6c Telefon raqami + buyurtma raqami bo'yicha kuzatish havolasini topish
create or replace function find_order(p_phone text, p_order_id bigint) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  select tracking_token into v_token from orders where id = p_order_id and customer_phone = v_phone;
  if v_token is null then raise exception 'Bunday raqam va telefon bilan buyurtma topilmadi' using errcode = 'P0001'; end if;
  return v_token;
end $$;

drop function if exists register_store(text, text, text, text, text, text, text, text, double precision, double precision, time, time, numeric);
drop function if exists register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, jsonb, int, int, text, text, text, text);
drop function if exists register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text);
drop function if exists register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text, boolean, boolean); -- 033 imzosi: qayta o'rnatishda ikkitasi bo'lib qolmasin
create or replace function register_store(
  p_name text, p_category text, p_description text, p_plan text, p_region text, p_district text,
  p_address text, p_landmark text, p_phone text, p_lat double precision, p_lng double precision,
  p_schedule jsonb, p_delivery_fee int, p_free_from int, p_areas jsonb, p_min_order int, p_prep int,
  p_logo text, p_banner text, p_storefront text, p_license text, p_mfy text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_slug text; v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from stores where owner_id = auth.uid()) then
    raise exception 'Sizda allaqachon kafe arizasi bor' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Kafe nomini kiriting (2–80 belgi)' using errcode = 'P0001'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from plans where id = p_plan and is_custom) then
    raise exception 'Individual tarif uchun Telegramda @ozodbekvaliyevv ga yozing' using errcode = 'P0001';
  end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman yoki shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = trim(p_district)) then
    raise exception 'Tuman yoki shaharni ro''yxatdan tanlang' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_mfy, ''))) not between 2 and 120 then raise exception 'Mahallani (MFY) tanlang' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 5 then raise exception 'Ko''cha va uy raqamini aniq yozing' using errcode = 'P0001'; end if;
  -- O'zbekiston chegarasi (taxminiy to'rtburchak) — noto'g'ri nuqtani to'xtatadi
  if p_lat is null or p_lng is null or p_lat not between 37.1 and 45.6 or p_lng not between 55.9 and 73.2 then
    raise exception 'Kafe joyini xaritada belgilang (O''zbekiston hududida)' using errcode = 'P0001';
  end if;
  if p_min_order is null or p_min_order not between 0 and 1000000 then raise exception 'Eng kam buyurtma 0–1 000 000 so''m' using errcode = 'P0001'; end if;
  if p_prep is not null and p_prep not between 5 and 180 then raise exception 'Tayyorlash vaqti 5–180 daqiqa' using errcode = 'P0001'; end if;
  if p_delivery_fee is not null and p_delivery_fee not between 0 and 200000 then raise exception 'Yetkazish narxi 0–200 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_free_from, 0) <> 0 and p_free_from not between 1000 and 10000000 then raise exception 'Bepul yetkazish summasi kamida 1 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_banner, '') = '' then raise exception 'Muqova suratini yuklang' using errcode = 'P0001'; end if;
  if coalesce(p_storefront, '') = '' then raise exception 'Kafening tashqi suratini yuklang' using errcode = 'P0001'; end if;
  if coalesce(p_license, '') = '' or p_license not like auth.uid()::text || '/%' then
    raise exception 'Guvohnoma suratini yuklang' using errcode = 'P0001';
  end if;

  v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe');
  while exists (select 1 from stores where slug = v_slug) loop
    v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe') || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into stores(owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone,
                     lat, lng, schedule, delivery_fee, free_from, delivery_areas, min_order, prep_minutes,
                     logo_url, banner_url, storefront_url, plan_id, status)
  values (auth.uid(), v_slug, trim(p_name), p_category, left(trim(coalesce(p_description, '')), 300), p_region, trim(p_district), trim(p_mfy),
          trim(p_address), coalesce(trim(p_landmark), ''), v_phone, p_lat, p_lng, p_schedule, p_delivery_fee, nullif(p_free_from, 0), coalesce(p_areas, '[]'::jsonb), p_min_order, p_prep,
          nullif(p_logo, ''), p_banner, p_storefront, p_plan, 'PENDING')
  returning id into v_id;
  insert into store_docs(store_id, license_path) values (v_id, p_license);

  perform log_audit('Ariza', 'Yangi kafe arizasi: ' || trim(p_name));
  return v_id;
end $$;

-- 7.8 Super admin: do'kon holati va tarif to'lovi
create or replace function admin_set_store_status(p_store uuid, p_status store_status, p_months int default 0)
returns void language plpgsql security definer set search_path = public as $$
-- p_months — to'langan davrlar soni: oylik tarifda oy, kunlik (sinov) tarifda davr (sinov faqat 1)
declare s stores%rowtype; v_plan plans%rowtype; v_add interval;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months < 0 or p_months > 24 then raise exception 'Oy soni 0–24' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  select * into v_plan from plans where id = s.plan_id;

  if p_months > 0 then
    if v_plan.is_trial then
      if s.trial_used then
        raise exception 'Bu kafe 15 kunlik sinovdan foydalangan — oylik tarifga o''tkazing' using errcode = 'P0001';
      end if;
      if p_months <> 1 then raise exception 'Sinov tarifi faqat 1 marta beriladi' using errcode = 'P0001'; end if;
    end if;
    v_add := case when v_plan.period_days is not null then make_interval(days => v_plan.period_days * p_months)
                  else make_interval(months => p_months) end;
  end if;

  update stores set status = p_status,
         plan_paid_until = case when p_months > 0 then greatest(coalesce(plan_paid_until, now()), now()) + v_add else plan_paid_until end,
         trial_used = trial_used or (p_months > 0 and v_plan.is_trial),
         approved_at = case when p_status = 'APPROVED' then coalesce(approved_at, now()) else approved_at end
   where id = p_store;

  if p_status = 'APPROVED' then
    update profiles set role = case when role = 'customer' then 'seller'::user_role else role end, store_id = p_store
     where id = s.owner_id;
  end if;
  perform log_audit('Super Admin', s.name || ' → ' || p_status || case when p_months > 0
    then ' (+' || case when v_plan.period_days is not null then (v_plan.period_days * p_months) || ' kun' else p_months || ' oy' end || ')' else '' end);
end $$;

drop function if exists admin_change_plan(uuid, text);
create or replace function admin_change_plan(p_store uuid, p_plan text, p_price int default null, p_products int default null, p_staff int default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; s stores%rowtype;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  select * into v_plan from plans where id = p_plan;
  if not found then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if v_plan.is_trial and s.trial_used and s.plan_id <> p_plan then
    raise exception 'Bu kafe 15 kunlik sinovdan foydalangan' using errcode = 'P0001';
  end if;
  if v_plan.is_custom then
    if p_price is null or p_price not between 0 and 100000000 then raise exception 'Individual narxni kiriting' using errcode = 'P0001'; end if;
    if p_products is null or p_products not between 1 and 100000 then raise exception 'Mahsulot limitini kiriting (1–100 000)' using errcode = 'P0001'; end if;
    if p_staff is null or p_staff not between 0 and 1000 then raise exception 'Xodim limitini kiriting (0–1000)' using errcode = 'P0001'; end if;
  end if;
  update stores set plan_id = p_plan,
         custom_price = case when v_plan.is_custom then p_price end,
         custom_max_products = case when v_plan.is_custom then p_products end,
         custom_max_staff = case when v_plan.is_custom then p_staff end
   where id = p_store;
  perform log_audit('Super Admin', s.name || ': tarif → ' || v_plan.name ||
    case when v_plan.is_custom then ' (' || p_price || ' so''m, ' || p_products || ' mahsulot)' else '' end);
end $$;

-- 7.8.0 Buyurtma bildirishnomalari (Telegram) — Edge Function "notify" (pg_net orqali, kutmasdan):
--   • new   — yangi buyurtma kafega keldi (holat YANGI): kafe egasi va xodimlariga
--   • ready — buyurtma tayyor, kuryer olmagan (holat TAYYOR): shu hududdagi kuryerlarga
-- Sozlama (bir marta, README 13-bo'lim): insert into notify_config (id, url, secret) values (1, '<funksiya manzili>', '<CRON_SECRET>');
-- Sozlanmagan yoki pg_net yo'q bo'lsa — hech narsa qilmaydi; buyurtma jarayoniga hech qachon xalaqit bermaydi.
create table if not exists notify_config (
  id      int primary key default 1 check (id = 1),
  url     text not null,
  secret  text not null
);
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notify_config' and column_name = 'courier_url') then
    alter table notify_config rename column courier_url to url;
  end if;
end $$;
alter table notify_config enable row level security;          -- siyosat yo'q: faqat server (postgres / service_role)
revoke all on notify_config from anon, authenticated;

drop trigger if exists orders_notify_courier on orders;
drop function if exists notify_courier_ready();
create or replace function notify_order_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare c notify_config%rowtype; v_event text;
begin
  if new.status = 'YANGI' and (tg_op = 'INSERT' or old.status is distinct from 'YANGI') then
    v_event := 'new';
  elsif new.status = 'TAYYOR' and new.courier_id is null and (tg_op = 'INSERT' or old.status is distinct from 'TAYYOR') then
    v_event := 'ready';
  else
    return new;
  end if;
  select * into c from notify_config where id = 1;
  if found and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
        using c.url, jsonb_build_object('event', v_event, 'order_id', new.id),
              jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
    exception when others then null;   -- xabar ketmasa ham buyurtma davom etadi
    end;
  end if;
  return new;
end $$;
drop trigger if exists orders_notify_event on orders;
create trigger orders_notify_event after insert or update of status on orders
  for each row execute function notify_order_event();

-- Edge Function uchun: buyurtma ma'lumoti va kimga yuborish (Telegram ulaganlar).
-- p_event = 'new' — kafe egasi va xodimlari; 'ready' — shu hududdagi kuryerlar
drop function if exists courier_notify_payload(bigint);
drop function if exists order_notify_payload(bigint, text); -- 007 boshqa turga almashtiradi; qayta ishga tushirilganda xato bermasin
create or replace function order_notify_payload(p_order bigint, p_event text)
returns table(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text,
              total int, payment_method payment_method, payment_status payment_status, items text, chats bigint[])
language sql security definer set search_path = public stable as $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where p.role = 'courier' and p.region_id = o.region_id and p.telegram_id is not null)
         else
           array(select distinct p.telegram_id from profiles p join stores s on s.id = o.store_id
                  where p.telegram_id is not null
                    and (p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager'))))
         end
    from orders o where o.id = p_order
$$;
revoke all on function order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function order_notify_payload(bigint, text) to service_role;

-- 7.8.1 Obuna eslatmasi (faqat server: Edge Function "plan-reminders" service_role bilan chaqiradi)
-- Tarif tugashiga 24 soat yoki kamroq qolgan, shu muddat uchun hali eslatilmagan kafelar va ularning panel xodimlari Telegram id'lari
create or replace function due_plan_reminders()
returns table(store_id uuid, store_name text, plan_name text, paid_until timestamptz, chats bigint[])
language sql security definer set search_path = public stable as $$
  select s.id, s.name, p.name, s.plan_paid_until,
         array(select distinct pr.telegram_id from profiles pr
                where pr.telegram_id is not null
                  and (pr.id = s.owner_id or (pr.store_id = s.id and pr.role in ('seller','manager'))))
    from stores s join plans p on p.id = s.plan_id
   where s.status = 'APPROVED'
     and s.plan_paid_until > now() and s.plan_paid_until <= now() + interval '24 hours'
     and s.reminded_for is distinct from s.plan_paid_until
   order by s.plan_paid_until
   limit 500
$$;

create or replace function mark_plan_reminded(p_store uuid, p_until timestamptz) returns void
language sql security definer set search_path = public as $$
  update stores set reminded_for = p_until where id = p_store and plan_paid_until = p_until;
$$;

create or replace function admin_telegram_chats() returns bigint[]
language sql security definer set search_path = public stable as $$
  select coalesce(array_agg(telegram_id), '{}') from profiles where role = 'super_admin' and telegram_id is not null;
$$;

revoke all on function due_plan_reminders(), mark_plan_reminded(uuid, timestamptz), admin_telegram_chats() from public, anon, authenticated;
grant execute on function due_plan_reminders(), mark_plan_reminded(uuid, timestamptz), admin_telegram_chats() to service_role;

-- Kafe egasi panel parolini o'rnatdi / hozirgisini qoldirdi — eslatma boshqa chiqmaydi
create or replace function mark_password_set() returns void
language sql security definer set search_path = public as $$
  update profiles set password_set_at = now() where id = auth.uid();
$$;
revoke all on function mark_password_set() from public, anon;
grant execute on function mark_password_set() to authenticated;

-- Foydalanuvchi Telegram eslatmalarini o'chiradi (Telegram orqali ochilgan hisobda o'chirib bo'lmaydi — kirish shunga bog'liq)
create or replace function unlink_telegram() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from profiles where id = auth.uid() and email like 'tg%@telegram.yetkaz.app') then
    raise exception 'Bu hisob Telegram orqali ochilgan — Telegramni uzib bo''lmaydi' using errcode = 'P0001';
  end if;
  update profiles set telegram_id = null where id = auth.uid();
end $$;
revoke all on function unlink_telegram() from public, anon;
grant execute on function unlink_telegram() to authenticated;

-- 7.9 Super admin: foydalanuvchi roli
create or replace function admin_set_user_role(p_email text, p_role user_role, p_region text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select id into v_id from profiles where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'Bu raqam bilan foydalanuvchi topilmadi. Avval u ro''yxatdan o''tsin' using errcode = 'P0001'; end if;
  if v_id = auth.uid() and p_role <> 'super_admin' then raise exception 'O''zingizni super admindan tushira olmaysiz' using errcode = 'P0001'; end if;
  if p_role = 'courier' and p_region is null then raise exception 'Kuryer uchun hudud tanlang' using errcode = 'P0001'; end if;
  update profiles set role = p_role,
         region_id = coalesce(p_region, region_id),
         store_id = case when p_role in ('seller','manager') then store_id else null end
   where id = v_id;
  perform log_audit('Super Admin', (select coalesce(nullif(full_name, ''), phone) from profiles where id = v_id) || ' → ' || p_role);
end $$;

-- 7.10 Do'kon egasi: xodim qo'shish / olib tashlash
create or replace function add_staff(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; v_id uuid; v_max int; v_cnt int; v_role user_role;
begin
  select * into s from stores where owner_id = auth.uid();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  select coalesce(s.custom_max_staff, max_staff) into v_max from plans where id = s.plan_id;
  select count(*) into v_cnt from profiles where store_id = s.id and role = 'manager';
  if v_cnt >= v_max then raise exception 'Tarif limiti: ko''pi bilan % ta xodim', v_max using errcode = 'P0001'; end if;
  select id, role into v_id, v_role from profiles where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'Bu email bilan foydalanuvchi topilmadi. Avval u ro''yxatdan o''tsin.' using errcode = 'P0001'; end if;
  if v_role <> 'customer' then raise exception 'Bu foydalanuvchi boshqa rolda ishlaydi' using errcode = 'P0001'; end if;
  update profiles set role = 'manager', store_id = s.id where id = v_id;
  perform log_audit('Sotuvchi', s.name || ': xodim qo''shildi ' || p_email);
end $$;

create or replace function remove_staff(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype;
begin
  select * into s from stores where owner_id = auth.uid();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  update profiles set role = 'customer', store_id = null where id = p_user and store_id = s.id and role = 'manager';
  perform log_audit('Sotuvchi', s.name || ': xodim olib tashlandi');
end $$;

-- 7.11 Statistika (faqat YETKAZILDI buyurtmalar — haqiqiy tushum)
create or replace function store_stats(p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid := auth_store_id(); r json;
begin
  if v_store is null or not is_store_staff(v_store) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select json_build_object(
    'revenue', coalesce(sum(o.subtotal - o.discount), 0),
    'cost', coalesce(sum(c.cost_total), 0),
    'orders', count(*)
  ) into r
  from orders o left join order_costs c on c.order_id = o.id
  where o.store_id = v_store and o.status = 'YETKAZILDI'
    and (o.created_at at time zone 'Asia/Tashkent')::date between p_from and p_to;
  return r;
end $$;

create or replace function admin_stats(p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not is_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select json_build_object(
    'totals', (select json_build_object(
        'revenue', coalesce(sum(o.total), 0),
        'goods', coalesce(sum(o.subtotal - o.discount), 0),
        'cost', coalesce(sum(c.cost_total), 0),
        'delivery', coalesce(sum(o.delivery_fee), 0),
        'service', coalesce(sum(o.service_fee), 0),
        'orders', count(*))
      from orders o left join order_costs c on c.order_id = o.id
      where o.status = 'YETKAZILDI' and (o.created_at at time zone 'Asia/Tashkent')::date between p_from and p_to),
    'cancelled', (select count(*) from orders o where o.status in ('BEKOR','RAD_ETILDI')
      and (o.created_at at time zone 'Asia/Tashkent')::date between p_from and p_to),
    'by_store', (select coalesce(json_agg(x order by x.revenue desc), '[]'::json) from (
        select o.store_name as name, count(*) as orders, sum(o.total) as revenue
        from orders o where o.status = 'YETKAZILDI'
          and (o.created_at at time zone 'Asia/Tashkent')::date between p_from and p_to
        group by o.store_name) x),
    'low_stock', (select coalesce(json_agg(y), '[]'::json) from (
        select p.name, s.name as store, p.stock from products p join stores s on s.id = p.store_id
        where p.is_active and p.stock <= 5 order by p.stock limit 50) y),
    'refunds', (select count(*) from orders where payment_status = 'REFUND_NEEDED')
  ) into r;
  return r;
end $$;

-- 7.12 Promokodni savatda oldindan tekshirish (faqat shu do'konning kodi; yakuniy hisob place_order ichida)
drop function if exists check_promo(text, int);
create or replace function check_promo(p_store uuid, p_code text, p_subtotal int) returns int
language plpgsql stable security definer set search_path = public as $$
declare v promos%rowtype;
begin
  select * into v from promos where store_id = p_store and code = upper(trim(coalesce(p_code, '')));
  if not found or not v.active or (v.expires_at is not null and v.expires_at < now())
     or (v.max_uses is not null and v.used_count >= v.max_uses) then
    raise exception 'Promokod topilmadi yoki muddati tugagan' using errcode = 'P0001';
  end if;
  if p_subtotal < v.min_amount then
    raise exception '% uchun kamida % so''m xarid kerak', v.code, v.min_amount using errcode = 'P0001';
  end if;
  return v.pct;
end $$;

-- 7.13 Super admin: pul qaytarilganini belgilash
create or replace function admin_mark_refunded(p_order bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  update orders set payment_status = 'REFUNDED' where id = p_order and payment_status = 'REFUND_NEEDED';
  if not found then raise exception 'Bu buyurtmada qaytarish kutilmayapti' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', '#' || p_order || ' puli qaytarildi deb belgilandi');
end $$;

-- 7.14 Panel uchun buyurtmalar soni (RLS hisobga olinadi — har kim faqat o'zinikini sanaydi).
--      Yuzlab buyurtma bo'lsa ham hammasini yuklamasdan sonlarni ko'rsatish uchun.
create or replace function order_counts(p_store uuid default null) returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')),
    'done',   count(*) filter (where status in ('YETKAZILDI','BEKOR','RAD_ETILDI')),
    'unpaid', count(*) filter (where status = 'AWAITING_PAYMENT'),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date)
  )
  from orders where p_store is null or store_id = p_store
$$;
create index if not exists orders_store_status_idx on orders(store_id, status, created_at desc);
revoke all on function order_counts from public, anon;
grant execute on function order_counts to authenticated;

-- RPC huquqlari
revoke all on function admin_mark_refunded from public, anon;
grant execute on function admin_mark_refunded to authenticated;
revoke all on function check_promo from public;
grant execute on function check_promo to anon, authenticated;
-- Mehmon (ro'yxatdan o'tmagan) mijoz uchun ochiq funksiyalar
revoke all on function place_order, track_order, find_order, cancel_order_by_token, rate_order_by_token from public;
grant execute on function place_order, track_order, find_order, cancel_order_by_token, rate_order_by_token to anon, authenticated;
revoke all on function cancel_order, set_order_status, claim_order, rate_order,
  register_store, admin_set_store_status, admin_change_plan, admin_set_user_role,
  add_staff, remove_staff, store_stats, admin_stats, restock_order, log_audit from public, anon;
grant execute on function cancel_order, set_order_status, claim_order, rate_order,
  register_store, admin_set_store_status, admin_change_plan, admin_set_user_role,
  add_staff, remove_staff, store_stats, admin_stats to authenticated;
-- ichki funksiyalarni to'g'ridan-to'g'ri chaqirib bo'lmaydi
revoke all on function restock_order, log_audit, handle_new_user, check_product_limit,
  product_after_insert, product_stock_log, cancel_order_core, rate_order_core from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. REALTIME
-- ---------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table orders;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table courier_locations;
exception when others then null; end $$;

-- ---------------------------------------------------------------------
-- 9. RASMLAR (Storage)
-- ---------------------------------------------------------------------
do $$ begin
  -- Har bir fayl ko'pi bilan 1 MB, faqat rasm turlari (ilova rasmni ~50–250 KB gacha siqib yuklaydi)
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('images', 'images', true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('docs', 'docs', false, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
exception when others then null; end $$;

do $$ begin
  drop policy if exists images_read on storage.objects;
  create policy images_read on storage.objects for select using (bucket_id = 'images');
  drop policy if exists images_staff_write on storage.objects;
  create policy images_staff_write on storage.objects for insert to authenticated
    with check (bucket_id = 'images' and (storage.foldername(name))[1] = auth_store_id()::text and is_store_staff(auth_store_id()));
  drop policy if exists images_avatar_write on storage.objects;
  create policy images_avatar_write on storage.objects for insert to authenticated
    with check (bucket_id = 'images' and (storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = auth.uid()::text);
  drop policy if exists images_avatar_delete on storage.objects;
  create policy images_avatar_delete on storage.objects for delete to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = auth.uid()::text);
  -- Ariza vaqtida (kafe hali yo'q): applications/<user>/ papkasiga rasm yuklash
  drop policy if exists images_app_write on storage.objects;
  create policy images_app_write on storage.objects for insert to authenticated
    with check (bucket_id = 'images' and (storage.foldername(name))[1] = 'applications' and (storage.foldername(name))[2] = auth.uid()::text);
  drop policy if exists images_app_delete on storage.objects;
  create policy images_app_delete on storage.objects for delete to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = 'applications' and (storage.foldername(name))[2] = auth.uid()::text);
  -- Hujjatlar (guvohnoma): yopiq ombor, faqat egasi va admin o'qiydi
  drop policy if exists docs_owner_write on storage.objects;
  create policy docs_owner_write on storage.objects for insert to authenticated
    with check (bucket_id = 'docs' and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists docs_read on storage.objects;
  create policy docs_read on storage.objects for select to authenticated
    using (bucket_id = 'docs' and ((storage.foldername(name))[1] = auth.uid()::text or is_admin()));
  drop policy if exists docs_owner_delete on storage.objects;
  create policy docs_owner_delete on storage.objects for delete to authenticated
    using (bucket_id = 'docs' and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists images_staff_update on storage.objects;
  create policy images_staff_update on storage.objects for update to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = auth_store_id()::text);
  drop policy if exists images_staff_delete on storage.objects;
  create policy images_staff_delete on storage.objects for delete to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = auth_store_id()::text);
exception when undefined_table or invalid_schema_name then null; end $$;

-- ===== 002_payments.sql =====
-- =====================================================================
-- YETKAZ — onlayn to'lov yordamchi funksiyalari (Click / Payme)
-- Faqat Edge Functions (service_role) chaqiradi.
-- =====================================================================

-- To'lov muvaffaqiyatli: buyurtma do'konga ko'rinadi (AWAITING_PAYMENT → YANGI)
create or replace function payment_mark_paid(p_order bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.payment_status = 'PAID' then return; end if;
  update orders set payment_status = 'PAID',
         status = case when status = 'AWAITING_PAYMENT' then 'YANGI'::order_status else status end
   where id = p_order;
  if o.status = 'AWAITING_PAYMENT' then
    insert into order_events(order_id, status, note) values (p_order, 'YANGI', 'Onlayn to''lov qabul qilindi');
  end if;
  insert into audit_logs(role, text) values ('To''lov', '#' || p_order || ' to''landi (' || o.payment_method || ')');
end $$;

-- To'lov bekor qilindi
create or replace function payment_mark_cancelled(p_order bigint, p_was_paid boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found then return; end if;
  if p_was_paid then
    update orders set payment_status = 'REFUNDED' where id = p_order;
  end if;
  if o.status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA') then
    update orders set status = 'BEKOR' where id = p_order;
    perform restock_order(p_order);
    insert into order_events(order_id, status, note) values (p_order, 'BEKOR', 'To''lov bekor qilindi');
  end if;
  insert into audit_logs(role, text) values ('To''lov', '#' || p_order || ' to''lovi bekor qilindi');
end $$;

revoke all on function payment_mark_paid, payment_mark_cancelled from public, anon, authenticated;
grant execute on function payment_mark_paid, payment_mark_cancelled to service_role;

-- ===== 003_seed.sql =====
-- =====================================================================
-- YETKAZ — boshlang'ich ma'lumotlar: 14 hudud, tumanlar, tariflar, sozlamalar
-- =====================================================================

insert into regions (id, name, sort) values
  ('fergana', 'Farg‘ona viloyati', 1),
  ('tashkent-city', 'Toshkent shahri', 2),
  ('tashkent', 'Toshkent viloyati', 3),
  ('andijan', 'Andijon viloyati', 4),
  ('namangan', 'Namangan viloyati', 5),
  ('samarkand', 'Samarqand viloyati', 6),
  ('bukhara', 'Buxoro viloyati', 7),
  ('kashkadarya', 'Qashqadaryo viloyati', 8),
  ('surkhandarya', 'Surxondaryo viloyati', 9),
  ('jizzakh', 'Jizzax viloyati', 10),
  ('syrdarya', 'Sirdaryo viloyati', 11),
  ('navoi', 'Navoiy viloyati', 12),
  ('khorezm', 'Xorazm viloyati', 13),
  ('karakalpakstan', 'Qoraqalpog‘iston Resp.', 14)
on conflict (id) do update set name = excluded.name, sort = excluded.sort;

-- Tuman/shaharlar va mahallalar (MFY) — 004_hududlar_mfy.sql faylida (barcha 14 hudud).

-- Tariflar: 15 kunlik sinov (1 marta) → oylik → individual (narx kelishiladi, @ozodbekvaliyevv)
insert into plans (id, name, price, max_products, max_staff, description, sort, period_days, is_trial, is_custom) values
  ('TRIAL', 'Sinov — 15 kun', 77000, 100, 3, '15 kun to‘liq ishlab ko‘ring. Har bir kafe uchun 1 marta.', 1, 15, true, false),
  ('START', 'Oylik', 199000, 100, 3, 'Sinovdan keyin har oy. 100 tagacha taom — narx oshmaydi.', 2, null, false, false),
  ('INDIVIDUAL', 'Individual', 0, 3000, 30, 'Ko‘proq taom, filiallar yoki boshqacha shart — o‘zingizga moslab kelishamiz.', 3, null, false, true)
on conflict (id) do nothing;
-- Avvalgi o'rnatishdan o'tish: START nomi "Oylik"ga, BUSINESS/PREMIUM dagi kafelar Oylik tarifga, eski tariflar o'chiriladi
update plans set name = 'Oylik', description = 'Sinovdan keyin har oy. 100 tagacha taom — narx oshmaydi.', sort = 2
 where id = 'START' and name = 'START';
update stores set plan_id = 'START' where plan_id in ('BUSINESS', 'PREMIUM');
delete from plans where id in ('BUSINESS', 'PREMIUM');

insert into settings (id) values (1) on conflict (id) do nothing;

-- Promokodlarni har bir do'kon egasi o'z panelida yaratadi (Sotuvchi paneli → Promokodlar).

-- Qo'shimcha himoya: TRUNCATE qatorlar qoidasini (RLS) chetlab o'tadi — mijoz va xodim rollaridan olib qo'yiladi.
-- Ilova TRUNCATE ishlatmaydi; ma'lumotlar baribir faqat RLS va RPC orqali o'zgaradi.
revoke truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate on tables from anon, authenticated;

-- ===== 005_admin_bot.sql =====
-- =====================================================================
-- YETKAZ — 005: Arizani Telegramdan bir bosishda tasdiqlash (Edge Function "admin-bot")
--
-- Qanday ishlaydi:
--   1) Kafe egasi ariza yuboradi → stores ga PENDING qator qo'shiladi → trigger admin-bot'ga
--      { event: 'new_app', store_id } yuboradi → bot Super Admin(lar)ga
--      "✅ Tasdiqlash / ❌ Rad etish" tugmali xabar yuboradi.
--   2) Admin "✅ Tasdiqlash"ni bosadi → bot bot_set_store_status() ni chaqiradi →
--      admin_set_store_status(…, 'APPROVED', 1) — sinov tarifida 15 kun, oylikda 1 oy qo'shiladi,
--      kafe shu zahoti mijozlarga ko'rinadi, egasining paneli ochiladi.
--   3) Ariza tasdiqlanganda (botdan ham, admin paneldan ham) trigger { event: 'approved' } yuboradi →
--      bot kafe egasiga (Telegram ulagan bo'lsa) "Kafe ishga tushdi" xabarini yuboradi.
--
-- notify_config (001, README 13-bo'lim) dagi manzil va maxfiy so'z ishlatiladi: admin-bot manzili
-- notify manzilidan olinadi (…/functions/v1/notify → …/functions/v1/admin-bot). Alohida sozlash shart emas.
-- Sozlanmagan yoki pg_net yo'q bo'lsa — hech narsa qilmaydi, ariza va tasdiqlash odatdagidek ishlaydi.
-- Qayta ishga tushirish xavfsiz (idempotent).
-- =====================================================================

-- Ariza va tasdiq hodisalarini admin-bot'ga yuborish
create or replace function notify_store_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare c notify_config%rowtype; v_event text;
begin
  if tg_op = 'INSERT' and new.status = 'PENDING' then
    v_event := 'new_app';
  elsif tg_op = 'UPDATE' and new.status = 'APPROVED' and old.status is distinct from 'APPROVED' then
    v_event := 'approved';
  else
    return new;
  end if;
  select * into c from notify_config where id = 1;
  if found and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
        using regexp_replace(c.url, '/[^/]+/?$', '/admin-bot'),
              jsonb_build_object('event', v_event, 'store_id', new.id),
              jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
    exception when others then null;   -- xabar ketmasa ham ariza / tasdiq davom etadi
    end;
  end if;
  return new;
end $$;
drop trigger if exists stores_notify_event on stores;
create trigger stores_notify_event after insert or update of status on stores
  for each row execute function notify_store_event();

-- Bot xabari uchun ariza ma'lumoti va kimga yuborish
drop function if exists store_app_payload(uuid); -- 034 ustunini o'zgartirgan: qayta o'rnatishda xato bermasin
create or replace function store_app_payload(p_store uuid)
returns table(id uuid, name text, category text, status store_status, plan_name text, amount int, is_trial boolean, period_days int,
              phone text, owner_name text, address text, plan_paid_until timestamptz, created_at timestamptz,
              admin_chats bigint[], owner_chat bigint)
language sql security definer set search_path = public stable as $$
  select s.id, s.name, s.category, s.status, pl.name,
         case when pl.is_custom then s.custom_price else coalesce(s.custom_price, pl.price) end,
         pl.is_trial, pl.period_days,
         s.phone, coalesce(o.full_name, ''),
         concat_ws(', ', r.name, s.district, nullif(s.mfy, ''), s.address),
         s.plan_paid_until, s.created_at,
         (select coalesce(array_agg(p.telegram_id), '{}') from profiles p where p.role = 'super_admin' and p.telegram_id is not null),
         o.telegram_id
    from stores s
    join plans pl on pl.id = s.plan_id
    left join regions r on r.id = s.region_id
    left join profiles o on o.id = s.owner_id
   where s.id = p_store
$$;

-- Botdagi tugma: faqat Telegram'i ulangan Super Admin. Tasdiqlash — 1 davr (sinov 15 kun / oylik 1 oy).
-- admin_set_store_status ning o'zi chaqiriladi: tekshiruvlar, sinov cheklovi, rol berish va audit bir joyda qoladi.
create or replace function bot_set_store_status(p_admin_tg bigint, p_store uuid, p_action text)
returns text
language plpgsql security definer set search_path = public as $$
declare v_admin uuid; v_status store_status;
begin
  select id into v_admin from profiles where telegram_id = p_admin_tg and role = 'super_admin';
  if v_admin is null then return 'forbidden'; end if;
  select status into v_status from stores where id = p_store;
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

revoke all on function store_app_payload(uuid), bot_set_store_status(bigint, uuid, text) from public, anon, authenticated;
grant execute on function store_app_payload(uuid), bot_set_store_status(bigint, uuid, text) to service_role;

-- ===== 006_guvohnomasiz.sql =====
-- =====================================================================
-- YETKAZ — 006: Kafe ochishda guvohnoma talab qilinmaydi
-- Ariza: muqova va kafe KIRISH surati majburiy (kirish surati do'kon sahifasida hammaga ko'rinadi).
-- register_store qayta yoziladi (imzo o'zgarmaydi — eski ilovalar ham ishlayveradi). Qayta ishga tushirish xavfsiz.
-- =====================================================================

create or replace function register_store(
  p_name text, p_category text, p_description text, p_plan text, p_region text, p_district text,
  p_address text, p_landmark text, p_phone text, p_lat double precision, p_lng double precision,
  p_schedule jsonb, p_delivery_fee int, p_free_from int, p_areas jsonb, p_min_order int, p_prep int,
  p_logo text, p_banner text, p_storefront text, p_license text, p_mfy text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_slug text; v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from stores where owner_id = auth.uid()) then
    raise exception 'Sizda allaqachon kafe arizasi bor' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Kafe nomini kiriting (2–80 belgi)' using errcode = 'P0001'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from plans where id = p_plan and is_custom) then
    raise exception 'Individual tarif uchun Telegramda @ozodbekvaliyevv ga yozing' using errcode = 'P0001';
  end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman yoki shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = trim(p_district)) then
    raise exception 'Tuman yoki shaharni ro''yxatdan tanlang' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_mfy, ''))) not between 2 and 120 then raise exception 'Mahallani (MFY) tanlang' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 5 then raise exception 'Ko''cha va uy raqamini aniq yozing' using errcode = 'P0001'; end if;
  -- O'zbekiston chegarasi (taxminiy to'rtburchak) — noto'g'ri nuqtani to'xtatadi
  if p_lat is null or p_lng is null or p_lat not between 37.1 and 45.6 or p_lng not between 55.9 and 73.2 then
    raise exception 'Kafe joyini xaritada belgilang (O''zbekiston hududida)' using errcode = 'P0001';
  end if;
  if p_min_order is null or p_min_order not between 0 and 1000000 then raise exception 'Eng kam buyurtma 0–1 000 000 so''m' using errcode = 'P0001'; end if;
  if p_prep is not null and p_prep not between 5 and 180 then raise exception 'Tayyorlash vaqti 5–180 daqiqa' using errcode = 'P0001'; end if;
  if p_delivery_fee is not null and p_delivery_fee not between 0 and 200000 then raise exception 'Yetkazish narxi 0–200 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_free_from, 0) <> 0 and p_free_from not between 1000 and 10000000 then raise exception 'Bepul yetkazish summasi kamida 1 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_banner, '') = '' then raise exception 'Muqova suratini yuklang' using errcode = 'P0001'; end if;
  if coalesce(p_storefront, '') = '' then raise exception 'Kafe kirish suratini yuklang — mijozlar va kuryer shu bilan topadi' using errcode = 'P0001'; end if;
  -- Guvohnoma endi talab qilinmaydi; eski ilova yuborsa — faqat o'z papkasidagi fayl qabul qilinadi
  if coalesce(p_license, '') <> '' and p_license not like auth.uid()::text || '/%' then
    raise exception 'Hujjat fayli noto''g''ri' using errcode = 'P0001';
  end if;

  v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe');
  while exists (select 1 from stores where slug = v_slug) loop
    v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe') || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into stores(owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone,
                     lat, lng, schedule, delivery_fee, free_from, delivery_areas, min_order, prep_minutes,
                     logo_url, banner_url, storefront_url, plan_id, status)
  values (auth.uid(), v_slug, trim(p_name), p_category, left(trim(coalesce(p_description, '')), 300), p_region, trim(p_district), trim(p_mfy),
          trim(p_address), coalesce(trim(p_landmark), ''), v_phone, p_lat, p_lng, p_schedule, p_delivery_fee, nullif(p_free_from, 0), coalesce(p_areas, '[]'::jsonb), p_min_order, p_prep,
          nullif(p_logo, ''), p_banner, p_storefront, p_plan, 'PENDING')
  returning id into v_id;
  if coalesce(p_license, '') <> '' then
    insert into store_docs(store_id, license_path) values (v_id, p_license);
  end if;

  perform log_audit('Ariza', 'Yangi kafe arizasi: ' || trim(p_name));
  return v_id;
end $$;

-- ===== 007_mijoz_telegram.sql =====
-- =====================================================================
-- 007 — Mijozga buyurtma holati Telegramda
-- Telegramni ulagan mijozga (Profil → "Telegramni ulash" yoki Telegram orqali kirgan) xabar boradi:
--   TASDIQLANDI  — kafe qabul qildi, tayyorlanmoqda
--   ON_THE_WAY   — kuryer yo'lda (naqd bo'lsa summa)
--   YETKAZILDI   — yetkazildi, baholash havolasi
--   RAD_ETILDI   — kafe qabul qila olmadi
--   BEKOR        — faqat kafe/admin bekor qilsa (mijozning o'zi bekor qilsa xabar yo'q)
-- Edge Function "notify" (event: 'customer') yuboradi. Qayta ishga tushirish xavfsiz.
-- =====================================================================

create or replace function notify_order_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare c notify_config%rowtype; v_event text; v_uid uuid := auth.uid();
begin
  if new.status = 'YANGI' and (tg_op = 'INSERT' or old.status is distinct from 'YANGI') then
    v_event := 'new';
  elsif new.status = 'TAYYOR' and new.courier_id is null and (tg_op = 'INSERT' or old.status is distinct from 'TAYYOR') then
    v_event := 'ready';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status
        and new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR')
        and not (new.status = 'BEKOR' and (v_uid is null or v_uid = new.customer_id or old.status = 'AWAITING_PAYMENT'))
        and exists (select 1 from profiles p where p.id = new.customer_id and p.telegram_id is not null) then
    v_event := 'customer';
  else
    return new;
  end if;
  select * into c from notify_config where id = 1;
  if found and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
        using c.url, jsonb_build_object('event', v_event, 'order_id', new.id, 'status', new.status),
              jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
    exception when others then null;   -- xabar ketmasa ham buyurtma davom etadi
    end;
  end if;
  return new;
end $$;

-- Qaytadigan ustunlar o'zgardi (token, kuryer) — shuning uchun avval o'chiriladi
drop function if exists order_notify_payload(bigint, text);
create function order_notify_payload(p_order bigint, p_event text)
returns table(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text,
              total int, payment_method payment_method, payment_status payment_status, items text, chats bigint[],
              token uuid, courier_name text, courier_phone text)
language sql security definer set search_path = public stable as $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where p.role = 'courier' and p.region_id = o.region_id and p.telegram_id is not null)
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
revoke all on function order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function order_notify_payload(bigint, text) to service_role;

-- ===== 008_kunlik_hisobot.sql =====
-- =====================================================================
-- 008 — Kafe egasiga kunlik hisobot (Telegram)
-- Har kech (Supabase Cron, README 16-bo'lim) Edge Function "daily-report" chaqiriladi:
--   bugun nechta buyurtma yetkazildi / bekor bo'ldi, savdo (taomlar, chegirmadan keyin),
--   o'rtacha chek, kechagiga nisbatan, eng ko'p sotilgan taom.
-- Faqat kafe egasi va sotuvchilariga (menejerlarga emas — savdo summasi maxfiy).
-- Bugun buyurtma bo'lmagan kafega xabar yuborilmaydi. Bir kunga bitta xabar.
-- Egasi "Kafe sozlamalari"da o'chirib qo'yishi mumkin (stores.daily_report).
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

alter table stores add column if not exists daily_report boolean not null default true;
alter table stores add column if not exists report_sent_on date;

-- Egasi o'zi yoqib/o'chira oladi (qolgan ustunlar ro'yxati 001 dagidek)
grant update (name, category, description, region_id, district, mfy, address, landmark, phone, lat, lng, schedule, delivery_fee,
              free_from, delivery_areas, min_order, is_open, banner_url, logo_url, storefront_url, prep_minutes, daily_report)
  on stores to authenticated;

create or replace function daily_report_payload(p_day date)
returns table(store_id uuid, store_name text, delivered int, cancelled int, in_progress int,
              sales bigint, prev_sales bigint, top_name text, top_qty int, chats bigint[])
language sql security definer set search_path = public stable as $$
  with st as (
    select s.id, s.name,
           array(select distinct pr.telegram_id from profiles pr
                  where pr.telegram_id is not null
                    and (pr.id = s.owner_id or (pr.store_id = s.id and pr.role = 'seller'))) as chats
      from stores s
     where s.status = 'APPROVED' and s.daily_report
       and s.plan_paid_until > now()
       and s.report_sent_on is distinct from p_day
  ),
  o as (
    select o.id, o.store_id, o.status, (o.subtotal - o.discount)::bigint as net,
           (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o join st on st.id = o.store_id
     where o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= (p_day - 1)::timestamp at time zone 'Asia/Tashkent'
       and o.created_at <  (p_day + 1)::timestamp at time zone 'Asia/Tashkent'
  )
  select st.id, st.name,
         count(*) filter (where o.day = p_day and o.status = 'YETKAZILDI')::int,
         count(*) filter (where o.day = p_day and o.status in ('BEKOR', 'RAD_ETILDI'))::int,
         count(*) filter (where o.day = p_day and o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI'))::int,
         coalesce(sum(o.net) filter (where o.day = p_day and o.status = 'YETKAZILDI'), 0)::bigint,
         coalesce(sum(o.net) filter (where o.day = p_day - 1 and o.status = 'YETKAZILDI'), 0)::bigint,
         t.name, t.qty,
         st.chats
    from st
    join o on o.store_id = st.id
    left join lateral (
      select i.name, sum(i.qty)::int as qty
        from order_items i join orders x on x.id = i.order_id
       where x.store_id = st.id and x.status = 'YETKAZILDI'
         and (x.created_at at time zone 'Asia/Tashkent')::date = p_day
       group by i.name order by 2 desc, 1 limit 1
    ) t on true
   where cardinality(st.chats) > 0
   group by st.id, st.name, st.chats, t.name, t.qty
  having count(*) filter (where o.day = p_day) > 0
   order by st.name
   limit 2000
$$;

create or replace function mark_daily_report(p_store uuid, p_day date) returns void
language sql security definer set search_path = public as $$
  update stores set report_sent_on = p_day where id = p_store;
$$;

revoke all on function daily_report_payload(date), mark_daily_report(uuid, date) from public, anon, authenticated;
grant execute on function daily_report_payload(date), mark_daily_report(uuid, date) to service_role;

-- ===== 009_qulayliklar.sql =====
-- =====================================================================
-- YETKAZ — 009: Qulayliklar
--   1) Taomni bir bosishda "Tugadi" qilish (zaxira soni o'zgarmaydi)
--   2) Sevimli kafelar      3) Saqlangan manzillar
--   4) Bugungi hisob        5) Mijozlar ro'yxati (faqat kafe egasiga)
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- 1) "Tugadi" ---------------------------------------------------------
alter table products add column if not exists sold_out boolean not null default false;

-- Tugagan taomga buyurtma server tomonida ham rad etiladi (mijoz sahifasi eskirib qolgan bo'lsa ham)
create or replace function order_item_sold_out() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from products where id = new.product_id and sold_out) then
    raise exception '"%" hozir tugagan', new.name using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function order_item_sold_out() from public, anon, authenticated;
drop trigger if exists order_items_sold_out on order_items;
create trigger order_items_sold_out before insert on order_items
  for each row execute function order_item_sold_out();

-- Bosh sahifadagi "Aksiyalar" tez chiqishi uchun
create index if not exists products_sale_idx on products(created_at desc) where old_price is not null and is_active;

-- 2) Sevimli kafelar --------------------------------------------------
create table if not exists favorites (
  user_id    uuid not null references profiles(id) on delete cascade,
  store_id   uuid not null references stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
alter table favorites enable row level security;
drop policy if exists favorites_own on favorites;
create policy favorites_own on favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on favorites from anon;
grant select, insert, update, delete on favorites to authenticated;

-- 3) Saqlangan manzillar ----------------------------------------------
create table if not exists saved_addresses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  label      text not null check (char_length(trim(label)) between 1 and 20),
  region_id  text not null references regions(id),
  district   text not null check (char_length(trim(district)) between 2 and 80),
  mfy        text not null check (char_length(trim(mfy)) between 2 and 80),
  address    text not null check (char_length(trim(address)) between 3 and 200),
  landmark   text not null default '' check (char_length(landmark) <= 200),
  created_at timestamptz not null default now(),
  unique (user_id, label)
);
alter table saved_addresses enable row level security;
drop policy if exists saved_addresses_own on saved_addresses;
create policy saved_addresses_own on saved_addresses for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on saved_addresses from anon;
grant select, insert, update, delete on saved_addresses to authenticated;

create or replace function saved_addresses_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from saved_addresses where user_id = new.user_id and label <> new.label) >= 5 then
    raise exception 'Ko''pi bilan 5 ta manzil saqlash mumkin' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function saved_addresses_limit() from public, anon, authenticated;
drop trigger if exists saved_addresses_max on saved_addresses;
create trigger saved_addresses_max before insert on saved_addresses
  for each row execute function saved_addresses_limit();

-- 4) Bugungi hisob (Toshkent vaqti, faqat kafe egasi) -------------------
--    Tushum — faqat YETKAZILDI buyurtmalar, chegirmadan keyingi taom summasi ("Hisobot" bilan bir xil qoida)
create or replace function store_today() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid;
  v_day date := (now() at time zone 'Asia/Tashkent')::date;
  r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.*, (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o
     where o.store_id = v_store and o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= ((v_day - 1)::timestamp at time zone 'Asia/Tashkent')
  )
  select json_build_object(
    'revenue',   coalesce(sum(subtotal - discount) filter (where day = v_day and status = 'YETKAZILDI'), 0),
    'yesterday', coalesce(sum(subtotal - discount) filter (where day = v_day - 1 and status = 'YETKAZILDI'), 0),
    'orders',    count(*) filter (where day = v_day and status not in ('BEKOR','RAD_ETILDI')),
    'delivered', count(*) filter (where day = v_day and status = 'YETKAZILDI'),
    'cancelled', count(*) filter (where day = v_day and status in ('BEKOR','RAD_ETILDI')),
    'top', (select coalesce(json_agg(t), '[]'::json) from (
              select i.name, sum(i.qty)::int as qty
                from order_items i join d on d.id = i.order_id
               where d.day = v_day and d.status not in ('BEKOR','RAD_ETILDI')
               group by i.name order by sum(i.qty) desc, i.name limit 3) t)
  ) into r from d;
  return r;
end $$;
revoke all on function store_today() from public, anon;
grant execute on function store_today() to authenticated;

-- 5) Mijozlar: telefon bo'yicha, faqat yetkazilgan buyurtmalar, faqat kafe egasiga --------
create or replace function store_customers() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select coalesce(json_agg(c order by c.orders desc, c.last_at desc), '[]'::json) into r
    from (select o.customer_phone as phone,
                 (array_agg(o.customer_name order by o.created_at desc))[1] as name,
                 count(*)::int as orders, sum(o.subtotal - o.discount)::bigint as total, max(o.created_at) as last_at
            from orders o
           where o.store_id = v_store and o.status = 'YETKAZILDI'
           group by o.customer_phone
           order by count(*) desc, max(o.created_at) desc
           limit 200) c;
  return r;
end $$;
revoke all on function store_customers() from public, anon;
grant execute on function store_customers() to authenticated;

-- ===== 010_aksiya_banner.sql =====
-- =====================================================================
-- 009 — Kafe aksiya banneri
-- Egasi "Kafe sozlamalari"da qisqa e'lon yozadi (masalan "Bugun osh -20%") va muddatini tanlaydi.
-- Kafe sahifasida banner, kafe kartasida "Aksiya" belgisi; muddat tugasa o'zi ko'rinmay qoladi.
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

alter table stores add column if not exists promo_text text;
alter table stores add column if not exists promo_until timestamptz;

do $$ begin
  alter table stores add constraint stores_promo_text_len
    check (promo_text is null or char_length(btrim(promo_text)) between 3 and 80);
exception when duplicate_object then null;
end $$;

-- Egasi o'zi yozadi (ustun huquqlari qo'shiladi — oldingilari o'zgarmaydi)
grant update (promo_text, promo_until) on stores to authenticated;

-- ===== 011_kuryer_ariza_va_sahifalash.sql =====
-- =====================================================================
-- YETKAZ — 011
--   1) Bosh sahifa bo'lib-bo'lib yuklanadi: kafelar 10 tadan, saralash serverda
--   2) Kuryerlikka ariza: odam to'ldiradi → admin tanlaydi → kuryer paneli ochiladi
--   3) Kafe "kuryer kerak" deb belgilashi mumkin
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

alter table stores add column if not exists needs_courier boolean not null default false;
grant update (needs_courier) on stores to authenticated;

-- Manzilga yetkazish narxi. Mahalla hali tanlanmagan bo'lsa — tuman narxi (sayt ham shunday ko'rsatadi). NULL — yetkazmaydi
create or replace function store_fee_at(p_fee int, p_areas jsonb, p_district int, p_mfy text)
returns int language sql immutable as $$
  select case when p_fee is null then null
    when mfy_key(p_mfy) = '' then (select coalesce(nullif(e->>'fee', '')::int, p_fee) from jsonb_array_elements(p_areas) e where (e->>'district_id')::int = p_district limit 1)
    else area_fee(p_fee, p_areas, p_district, p_mfy) end
$$;

-- 1a) Kafelar ro'yxati: avval ochiq va sizga yetkazadiganlar. RLS amal qiladi (security invoker)
create or replace function home_stores(
  p_region text, p_district text, p_mfy text default '', p_category text default null, p_q text default null,
  p_sort text default 'near', p_ids jsonb default null, p_offset int default 0, p_limit int default 10
) returns json language sql stable security invoker set search_path = public as $$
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
       and (coalesce(trim(p_q), '') = '' or position(lower(trim(p_q)) in lower(name)) > 0 or position(lower(trim(p_q)) in lower(category)) > 0)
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
    'items', (select coalesce(json_agg(to_jsonb(s) order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$$;

-- 1b) Bosh sahifadagi taomlar: p_q bo'sh — aksiyalar (ochiq va yetkazadigan kafelardan), aks holda qidiruv
create or replace function home_products(
  p_region text, p_district text, p_mfy text default '', p_category text default null, p_q text default null, p_limit int default 10
) returns json language sql stable security invoker set search_path = public as $$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select lower(trim(coalesce(p_q, ''))) as t),
  x as (
    select p.*, s.name as store_name, s.slug as store_slug,
           store_open_at(s.schedule, s.is_open) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from products p join stores s on s.id = p.store_id cross join d cross join q
     where p.is_active and not p.sold_out and p.stock > 0 and s.status = 'APPROVED' and s.plan_paid_until >= now()
       and (p_category is null or s.category = p_category)
       and case when q.t = '' then p.old_price > p.price else position(q.t in lower(p.name)) > 0 end
  )
  select coalesce(json_agg(to_jsonb(y) - 'o' - 'f'), '[]'::json) from (
    select x.* from x cross join q where q.t <> '' or (x.o and x.f)
     order by (x.f and x.o) desc, case when q.t = '' then (x.old_price - x.price)::numeric / x.old_price end desc nulls last, x.popular desc, x.id
     limit least(greatest(coalesce(p_limit, 10), 1), 20)) y
$$;
revoke all on function home_stores(text, text, text, text, text, text, jsonb, int, int), home_products(text, text, text, text, text, int) from public;
grant execute on function home_stores(text, text, text, text, text, text, jsonb, int, int), home_products(text, text, text, text, text, int) to anon, authenticated;

create index if not exists stores_live_idx on stores(plan_paid_until) where status = 'APPROVED';
create index if not exists products_store_menu_idx on products(store_id, popular desc, name, id) where is_active;

-- 2) Kuryerlikka ariza ------------------------------------------------
create table if not exists courier_applications (
  id         bigint generated always as identity primary key,
  token      uuid not null default gen_random_uuid() unique,
  user_id    uuid references profiles(id) on delete set null,
  full_name  text not null check (char_length(full_name) between 5 and 80),
  phone      text not null check (phone ~ '^\+998[0-9]{9}$'),
  age        int  not null check (age between 18 and 70),
  region_id  text not null references regions(id),
  district   text not null,
  transport  text not null check (transport in ('PIYODA', 'VELOSIPED', 'SKUTER', 'MASHINA')),
  hours      text not null check (hours in ('2-4', '4-8', 'TOLIQ', 'DAM')),
  comment    text not null default '' check (char_length(comment) <= 300),
  status     text not null default 'NEW' check (status in ('NEW', 'APPROVED', 'REJECTED')),
  claimed_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists courier_applications_idx on courier_applications(status, created_at desc);
create unique index if not exists courier_applications_one_new on courier_applications(phone) where status = 'NEW';
alter table courier_applications enable row level security;
drop policy if exists courier_applications_admin on courier_applications;
create policy courier_applications_admin on courier_applications for select using (is_super_admin());
revoke all on courier_applications from anon, authenticated;
grant select on courier_applications to authenticated;

create or replace function apply_courier(p_name text, p_phone text, p_age int, p_region text, p_district text, p_transport text, p_hours text, p_comment text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 5 and 80 then raise exception 'Ism va familiyangizni to''liq yozing' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if p_age is null or p_age not between 18 and 70 then raise exception 'Kuryer yoshi 18 dan 70 gacha bo''lsin' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = p_district) then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if coalesce(p_transport, '') not in ('PIYODA', 'VELOSIPED', 'SKUTER', 'MASHINA') then raise exception 'Nimada yetkazishingizni tanlang' using errcode = 'P0001'; end if;
  if coalesce(p_hours, '') not in ('2-4', '4-8', 'TOLIQ', 'DAM') then raise exception 'Bo''sh vaqtingizni tanlang' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_comment, '')) > 300 then raise exception 'Izoh 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  if auth.uid() is not null and auth_role() <> 'customer' then raise exception 'Bu hisobda boshqa rol bor. Ariza uchun oddiy mijoz hisobidan foydalaning' using errcode = 'P0001'; end if;
  if exists (select 1 from courier_applications where status = 'NEW' and (phone = v_phone or user_id = auth.uid())) then
    raise exception 'Arizangiz allaqachon ko''rib chiqilmoqda' using errcode = 'P0001';
  end if;
  -- Suiiste'moldan himoya
  if (select count(*) from courier_applications where phone = v_phone and created_at > now() - interval '30 days') >= 3
     or (select count(*) from courier_applications where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Hozir ariza yuborib bo''lmaydi. Keyinroq urinib ko''ring' using errcode = 'P0001';
  end if;
  insert into courier_applications(user_id, full_name, phone, age, region_id, district, transport, hours, comment)
  values (auth.uid(), trim(p_name), v_phone, p_age, p_region, p_district, p_transport, p_hours, trim(coalesce(p_comment, '')))
  returning token into v_token;
  return v_token;
end $$;

-- Arizachi o'z holatini ko'radi: maxfiy token (telefonida) yoki kirgan hisobi bo'yicha. Shaxsiy ma'lumot qaytmaydi
create or replace function my_courier_application(p_token uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', a.status, 'claimed', a.claimed_at is not null, 'created_at', a.created_at)
    from courier_applications a
   where a.token = p_token or (auth.uid() is not null and a.user_id = auth.uid())
   order by a.created_at desc limit 1
$$;

create or replace function make_courier(p_app bigint, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  select * into a from courier_applications where id = p_app;
  if (select role from profiles where id = p_user) is distinct from 'customer' or exists (select 1 from stores where owner_id = p_user) then
    raise exception 'Bu hisobda boshqa rol yoki kafe bor. Kuryerlik uchun alohida hisob oching' using errcode = 'P0001';
  end if;
  update profiles set role = 'courier', region_id = a.region_id, full_name = a.full_name, phone = a.phone where id = p_user;
  update courier_applications set claimed_at = now(), user_id = p_user where id = p_app;
end $$;

-- Mehmon bo'lib yuborgan odam tasdiqlangach hisobiga kirib panelini ochadi
create or replace function claim_courier(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into a from courier_applications where token = p_token for update;
  if not found or a.status <> 'APPROVED' or a.claimed_at is not null or (a.user_id is not null and a.user_id <> auth.uid()) then
    raise exception 'Tasdiqlangan ariza topilmadi' using errcode = 'P0001';
  end if;
  perform make_courier(a.id, auth.uid());
  perform log_audit('Kuryer', a.full_name || ' kuryer panelini ochdi');
end $$;

create or replace function admin_decide_courier(p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into a from courier_applications where id = p_id for update;
  if not found or a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Super Admin', a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

-- Hududda nechta kafe kuryer qidiryapti
create or replace function couriers_wanted(p_region text) returns int
language sql stable security invoker set search_path = public as $$
  select count(*)::int from stores where needs_courier and region_id = p_region and status = 'APPROVED' and plan_paid_until >= now()
$$;

revoke all on function make_courier(bigint, uuid) from public, anon, authenticated;
revoke all on function apply_courier(text, text, int, text, text, text, text, text), my_courier_application(uuid), couriers_wanted(text), claim_courier(uuid), admin_decide_courier(bigint, boolean) from public, anon;
grant execute on function apply_courier(text, text, int, text, text, text, text, text), my_courier_application(uuid), couriers_wanted(text) to anon, authenticated;
grant execute on function claim_courier(uuid), admin_decide_courier(bigint, boolean) to authenticated;

-- ===== 012_jamoa_va_taklif.sql =====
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

-- telegram_id bu yerdan OLINMAYDI: uni odam o'zi yoza oladi. Faqat telegram-auth (imzo tekshirilgach) yozadi.
-- Ro'yxatdan o'tishda parolni odamning o'zi qo'ygan bo'lsa — panelda qayta so'ralmaydi
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, phone, home_region, home_district, home_mfy, avatar_url, password_set_at)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          coalesce(new.raw_user_meta_data->>'phone', ''),
          (select id from regions where id = new.raw_user_meta_data->>'home_region'),
          nullif(new.raw_user_meta_data->>'home_district', ''),
          nullif(new.raw_user_meta_data->>'home_mfy', ''),
          nullif(new.raw_user_meta_data->>'avatar_url', ''),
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
    raise exception 'Bu hisobda boshqa ish bor. Boshqa raqam bilan ro''yxatdan o''ting' using errcode = 'P0001';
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

-- ===== 013_buyurtma_oraligi.sql =====
-- =====================================================================
-- 013: Xavfsizlik — bitta odam ketma-ket buyurtma bera olmaydi (2 daqiqa). 012 dan keyin ishga tushiring
-- Tekshiruv bazada: telefon raqami yoki hisob bo'yicha. Oraliqni o'zgartirish: update settings set order_gap_seconds = 120;
-- =====================================================================
alter table settings add column if not exists order_gap_seconds int not null default 120 check (order_gap_seconds between 0 and 3600);
create index if not exists orders_phone_time_idx on orders(customer_phone, created_at desc);
create index if not exists orders_customer_time_idx on orders(customer_id, created_at desc) where customer_id is not null;

create or replace function orders_gap() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gap int; v_last timestamptz; v_left int;
begin
  select order_gap_seconds into v_gap from settings where id = 1;
  if coalesce(v_gap, 0) = 0 then return new; end if;
  -- Bir vaqtda ikki marta bosilsa ham bittasi o'tadi
  perform pg_advisory_xact_lock(hashtextextended('order:' || new.customer_phone, 0));
  if new.customer_id is not null then perform pg_advisory_xact_lock(hashtextextended('order:' || new.customer_id::text, 0)); end if;
  select max(t) into v_last from (
    select max(created_at) t from orders where customer_phone = new.customer_phone
    union all select max(created_at) from orders where new.customer_id is not null and customer_id = new.customer_id) x;
  v_left := ceil(extract(epoch from v_last + make_interval(secs => v_gap) - clock_timestamp()));
  if v_left > 0 then
    raise exception 'Xavfsizlik uchun keyingi buyurtmani % dan keyin bera olasiz', (v_left / 60) || ':' || lpad((v_left % 60)::text, 2, '0') using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function orders_gap() from public, anon, authenticated;
drop trigger if exists orders_gap_trg on orders;
create trigger orders_gap_trg before insert on orders for each row execute function orders_gap();

-- ===== 014_telefon_bilan_kirish.sql =====
-- =====================================================================
-- 014: Email yo'q — telefon raqami va parol bilan kirish. 013 dan keyin ishga tushiring
-- Supabase hisobi ichkarida <raqam>@tel.yetkaz.invalid manzili bilan turadi: ".invalid" hech qachon
-- haqiqiy pochta bo'lmaydi, shuning uchun parolni email orqali birov tiklab ololmaydi.
-- =====================================================================
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, phone, home_region, home_district, home_mfy, avatar_url, password_set_at)
  values (new.id, new.email,
          left(coalesce(new.raw_user_meta_data->>'full_name', ''), 80),
          -- telefon kirish raqamidan olinadi, odam yozgan qo'shimcha ma'lumotdan emas
          case when new.email ~ '^998[0-9]{9}@tel\.yetkaz\.invalid$' then '+' || split_part(new.email, '@', 1)
               else coalesce(new.raw_user_meta_data->>'phone', '') end,
          (select id from regions where id = new.raw_user_meta_data->>'home_region'),
          nullif(new.raw_user_meta_data->>'home_district', ''),
          nullif(new.raw_user_meta_data->>'home_mfy', ''),
          nullif(new.raw_user_meta_data->>'avatar_url', ''),
          case when new.raw_user_meta_data->>'own_password' = '1' then now() end)
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;

-- Parolni unutgan odamga vaqtinchalik parol. Kim bera oladi:
--   Super Admin — hammaga (boshqa Super Admindan tashqari); kafe egasi — faqat o'z menejeri va kuryeriga.
-- Eski parol va ochiq kirishlar bekor bo'ladi; odam kirgach o'ziga yangi parol qo'yadi.
create or replace function reset_user_password(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype; v_code text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.id = auth.uid() or p.role = 'super_admin'
     or not (is_super_admin() or (p.role in ('manager', 'courier') and p.store_id is not null
             and exists (select 1 from stores s where s.id = p.store_id and s.owner_id = auth.uid()))) then
    raise exception 'Bu odamning parolini tiklashga ruxsat yo''q' using errcode = 'P0001';
  end if;
  select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '')
    into v_code from generate_series(1, 10);
  v_code := v_code || (floor(random() * 8) + 2)::int; -- kamida bitta raqam
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id;
  delete from auth.sessions where user_id = p.id;
  update profiles set password_set_at = null where id = p.id;
  perform log_audit('Parol', coalesce(nullif(p.full_name, ''), p.phone) || ' uchun vaqtinchalik parol berildi');
  return v_code;
end $$;
revoke all on function reset_user_password(uuid) from public, anon;
grant execute on function reset_user_password(uuid) to authenticated;

-- ===== 015_ariza_raqami.sql =====
-- =====================================================================
-- 015: Ariza raqami — chiroyli 4 xonali son (7676, 8888, 9898, 8889). 014 dan keyin ishga tushiring
-- =====================================================================
alter table stores add column if not exists app_no int;
create unique index if not exists stores_app_no_idx on stores(app_no);

-- Avval ko'pi bilan 2 xil raqamdan iborat sonlar (576 ta: 7777, 7676, 7766, 7667, 8889...) tasodifiy beriladi;
-- ular tugasa — bo'sh qolgan istalgan 4 xonali son, keyin 5 xonali. Raqam hech qachon takrorlanmaydi
create or replace function next_app_no() returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  perform pg_advisory_xact_lock(76767676); -- bir vaqtda kelgan ikki ariza bir xil raqam olmaydi
  select n into v from generate_series(1000, 9999) n
   where not exists (select 1 from stores s where s.app_no = n)
   order by (select count(distinct c) from regexp_split_to_table(n::text, '') c) > 2, random() limit 1;
  if v is null then
    select n into v from generate_series(10000, 99999) n
     where not exists (select 1 from stores s where s.app_no = n)
     order by (select count(distinct c) from regexp_split_to_table(n::text, '') c), random() limit 1;
  end if;
  return v;
end $$;
revoke all on function next_app_no() from public, anon, authenticated;

create or replace function stores_app_no() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.app_no := next_app_no(); -- raqamni faqat baza beradi
  return new;
end $$;
revoke all on function stores_app_no() from public, anon, authenticated;
drop trigger if exists stores_app_no_trg on stores;
create trigger stores_app_no_trg before insert on stores for each row execute function stores_app_no();

-- Oldingi arizalar ham raqam oladi
do $$ declare r record; begin
  for r in select id from stores where app_no is null order by created_at loop
    update stores set app_no = next_app_no() where id = r.id;
  end loop;
end $$;

-- ===== 016_hisobni_ochirish.sql =====
-- =====================================================================
-- 016: Hisobni o'chirish (App Store va Play Market talabi). 015 dan keyin ishga tushiring
-- Kim: kafe egasi, menejer, kuryer, oddiy hisob — faqat O'Z hisobini. Adminlar bu yo'l bilan o'chirilmaydi.
-- Shaxsiy ma'lumot (ism, telefon, kirish, rasm, Telegram, manzillar, karta) o'chadi.
-- Yakunlangan buyurtmalar hisob-kitob uchun qoladi, lekin o'chirilgan odamga bog'lanmaydi.
-- =====================================================================
create or replace function delete_my_account(p_check boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles%rowtype; s stores%rowtype; v_had boolean := false;
  live constant order_status[] := array['AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY']::order_status[];
begin
  select * into me from profiles where id = auth.uid() for update;
  if not found then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if me.role in ('super_admin', 'pro_admin') then
    raise exception 'Admin hisobi bu yerdan o''chirilmaydi' using errcode = 'P0001';
  end if;
  if exists (select 1 from orders where courier_id = me.id and status = any(live)) then
    raise exception 'Yetkazilmagan buyurtmangiz bor. Avval uni yakunlang' using errcode = 'P0001';
  end if;

  select * into s from stores where owner_id = me.id for update;
  if found then
    if exists (select 1 from orders where store_id = s.id and status = any(live)) then
      raise exception 'Kafeda yakunlanmagan buyurtma bor. Avval ularni yakunlang' using errcode = 'P0001';
    end if;
    if p_check then return; end if;
    update profiles set role = 'customer', store_id = null, region_id = null where store_id = s.id and id <> me.id;
    v_had := exists (select 1 from orders where store_id = s.id);
    if v_had then
      delete from store_payout where store_id = s.id;
      delete from store_docs where store_id = s.id;
      delete from store_invites where store_id = s.id;
      delete from favorites where store_id = s.id;
      update products set is_active = false, image_url = null where store_id = s.id;
      update stores set status = 'BLOCKED', is_open = false, phone = '', logo_url = null, banner_url = null, storefront_url = null where id = s.id;
    else
      delete from stores where id = s.id;
    end if;
  end if;

  if p_check then return; end if; -- faqat tekshiruv: o'chirish mumkinmi

  update orders set customer_id = null where customer_id = me.id;
  update orders set courier_id = null, courier_name = null, courier_phone = null where courier_id = me.id;
  delete from courier_applications where user_id = me.id or (me.phone <> '' and phone = me.phone);
  perform log_audit('Hisob', 'Hisob egasi tomonidan o''chirildi (' || me.role || ')');

  if v_had then
    -- kafe tarixi egasi yozuviga bog'langan: yozuv qoladi, lekin ichida shaxsiy ma'lumot yo'q va unga kirib bo'lmaydi
    delete from favorites where user_id = me.id;
    delete from saved_addresses where user_id = me.id;
    update profiles set full_name = 'O‘chirilgan hisob', phone = '', email = null, role = 'customer', store_id = null, region_id = null,
      home_region = null, home_district = null, home_mfy = null, avatar_url = null, telegram_id = null, password_set_at = null where id = me.id;
    delete from auth.sessions where user_id = me.id;
    delete from auth.identities where user_id = me.id;
    update auth.users set email = 'ochirilgan-' || me.id || '@tel.yetkaz.invalid', raw_user_meta_data = '{}'::jsonb, encrypted_password = '' where id = me.id;
  else
    delete from auth.users where id = me.id; -- profil va qolgani o'zi o'chadi
  end if;
end $$;
revoke all on function delete_my_account(boolean) from public, anon;
grant execute on function delete_my_account(boolean) to authenticated;

-- ===== 017_tezlik.sql =====
-- =====================================================================
-- 017: Tezlik. 016 dan keyin ishga tushiring
--   app_boot     — sayt ochilishida 4 ta so'rov o'rniga bitta
--   store_page   — kafe, bo'limlar va menyu bitta so'rovda
--   home_products — ochiq/yopiq va narx har taom uchun emas, har kafe uchun bir marta hisoblanadi
-- =====================================================================
create or replace function app_boot() returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'settings',  (select to_jsonb(s) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;
revoke all on function app_boot() from public;
grant execute on function app_boot() to anon, authenticated;

-- RLS amal qiladi: faol bo'lmagan kafe begonaga ko'rinmaydi (store = null)
create or replace function store_page(p_slug text, p_limit int default 120) returns json
language sql stable security invoker set search_path = public as $$
  with s as materialized (select * from stores where slug = p_slug limit 1),
  p as materialized (select x.* from products x where x.store_id = (select id from s) and x.is_active)
  select json_build_object(
    'store', (select to_jsonb(s) from s),
    'total', (select count(*) from p),
    'cats',  (select coalesce(json_object_agg(category, n), '{}'::json) from (select category, count(*)::int as n from p group by category) g),
    'products', (select coalesce(json_agg(to_jsonb(y) order by y.popular desc, y.name, y.id), '[]'::json)
                   from (select * from p order by popular desc, name, id limit least(greatest(coalesce(p_limit, 120), 1), 200)) y))
$$;
revoke all on function store_page(text, int) from public;
grant execute on function store_page(text, int) to anon, authenticated;

create or replace function home_products(
  p_region text, p_district text, p_mfy text default '', p_category text default null, p_q text default null, p_limit int default 10
) returns json language sql stable security invoker set search_path = public as $$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select lower(trim(coalesce(p_q, ''))) as t),
  st as materialized (
    select s.id, s.name, s.slug, store_open_at(s.schedule, s.is_open) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now() and (p_category is null or s.category = p_category)
  ),
  best as (
    select p.id, (st.f and st.o) as ok, case when q.t = '' then (p.old_price - p.price)::numeric / p.old_price end as sale, p.popular
      from products p join st on st.id = p.store_id cross join q
     where p.is_active and not p.sold_out and p.stock > 0
       and ((q.t = '' and p.old_price is not null and p.old_price > p.price and st.o and st.f) or (q.t <> '' and position(q.t in lower(p.name)) > 0))
     order by 2 desc, 3 desc nulls last, 4 desc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select coalesce(json_agg(to_jsonb(p) || jsonb_build_object('store_name', st.name, 'store_slug', st.slug)
           order by b.ok desc, b.sale desc nulls last, b.popular desc, b.id), '[]'::json)
    from best b join products p on p.id = b.id join st on st.id = p.store_id
$$;

-- ===== 018_bildirishnomalar.sql =====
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

-- ===== 019_soxta_buyurtma.sql =====
-- =====================================================================
-- 019: Soxta buyurtmadan himoya. 018 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   1) Yangi raqam: kafe mijoz bilan gaplashmaguncha buyurtma tasdiqlanmaydi (baza tekshiradi)
--   2) Kuzatish sahifasi kafe raqamini ham oladi — mijoz bir bosishda qo'ng'iroq qiladi
--   3) Qora ro'yxat: 1 buyurtma = 1 belgi. Bitta kafe 2 belgi → shu kafeda, 2 xil kafe → hamma kafeda blok
-- =====================================================================
alter table orders add column if not exists call_checked_at timestamptz;
alter table orders add column if not exists call_checked_by uuid references profiles(id) on delete set null;
alter table orders add column if not exists call_checked_name text;

create table if not exists phone_flags (
  id            bigint generated always as identity primary key,
  phone         text not null,
  customer_name text not null default '',
  store_id      uuid not null references stores(id) on delete cascade,
  order_id      bigint not null unique references orders(id) on delete cascade, -- bitta buyurtma 1 marta sanaladi
  flagged_by    uuid references profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists phone_flags_phone_idx on phone_flags(phone, store_id);
create index if not exists phone_flags_store_idx on phone_flags(store_id, created_at desc);
-- Siyosat yo'q: ro'yxat faqat quyidagi funksiyalar orqali ko'rinadi
alter table phone_flags enable row level security;
revoke all on phone_flags from anon, authenticated;
grant all on phone_flags to service_role;

-- Shu buyurtma uchun avval gaplashish shartmi
create or replace function order_needs_call(o orders) returns boolean
language sql stable security definer set search_path = public as $$
  select o.call_checked_at is null
     and not (o.payment_method in ('CLICK', 'PAYME') and o.payment_status = 'PAID')
     and (exists (select 1 from phone_flags f where f.phone = o.customer_phone)
          or not exists (select 1 from orders d where d.customer_phone = o.customer_phone and d.store_id = o.store_id and d.status = 'YETKAZILDI'))
$$;

create or replace function orders_call_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'YANGI' and new.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI') and order_needs_call(new) then
    raise exception 'Yangi raqam: avval mijoz bilan gaplashing, keyin “Gaplashdim, tasdiqlash”ni bosing' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists orders_call_guard_trg on orders;
create trigger orders_call_guard_trg before update of status on orders for each row execute function orders_call_guard();

-- "Gaplashdim, tasdiqlash": kim va qachon — saqlanadi
create or replace function confirm_call(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_staff(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status <> 'YANGI' then raise exception 'Buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update orders set call_checked_at = now(), call_checked_by = auth.uid(), call_checked_name = v_name where id = p_order_id;
  perform log_audit('Do''kon', '#' || p_order_id || ': mijoz bilan gaplashdi — ' || coalesce(v_name, ''));
  perform set_order_status(p_order_id, 'TASDIQLANDI');
end $$;

-- Kafe panelida qaysi yangi buyurtmalarga qo'ng'iroq kerak
create or replace function store_need_calls(p_store uuid) returns bigint[]
language sql stable security definer set search_path = public as $$
  select case when is_store_staff(p_store)
    then array(select o.id from orders o where o.store_id = p_store and o.status = 'YANGI' and order_needs_call(o)) else '{}'::bigint[] end
$$;

-- Qayerda bloklangan: 'all' — hamma kafeda, 'store' — shu kafeda, null — bloklanmagan
create or replace function phone_block(p_phone text, p_store uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when count(distinct store_id) >= 2 then 'all'
              when count(*) filter (where store_id = p_store) >= 2 then 'store' end
    from phone_flags where phone = p_phone
$$;

create or replace function orders_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if phone_block(new.customer_phone, new.store_id) is not null then
    raise exception 'Bu raqamdan buyurtma berib bo''lmaydi. Xato bo''lsa, kafega qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists orders_block_trg on orders;
create trigger orders_block_trg before insert on orders for each row execute function orders_block();

-- "Soxta buyurtma": buyurtma yopiladi, raqam belgilanadi. Ikki marta bosilsa ham 1 ta
create or replace function flag_fake_order(p_order_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_reason text := 'Buyurtma telefon orqali tasdiqlanmadi';
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_staff(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from phone_flags where order_id = p_order_id) then
    return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', true);
  end if;
  if o.payment_status <> 'PENDING' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;

  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by) values (o.customer_phone, o.customer_name, o.store_id, o.id, auth.uid());
  update orders set status = 'RAD_ETILDI', reject_reason = v_reason where id = p_order_id;
  -- taom hali tayyor bo'lmagan: zaxira qaytadi. Tayyor yoki yo'lda — taom pishgan, qaytmaydi
  if o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') then perform restock_order(p_order_id); end if;
  insert into order_events(order_id, status, note) values (p_order_id, 'RAD_ETILDI', v_reason);
  perform log_audit('Do''kon', '#' || p_order_id || ': ' || o.status || ' → soxta buyurtma deb belgilandi');
  if o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI'));
  end if;
  return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', false);
end $$;

-- Qora ro'yxat. Kafe egasi — faqat o'z belgilari; p_all — hamma kafeniki, faqat Super Admin
create or replace function blacklist(p_all boolean default false) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; r json;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    select id into v_store from stores where owner_id = auth.uid();
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  select coalesce(json_agg(x order by x.last_at desc), '[]'::json) into r from (
    select f.phone, (array_agg(f.customer_name order by f.created_at desc))[1] as name,
           count(*)::int as marks, max(f.created_at) as last_at,
           case when (select count(distinct a.store_id) from phone_flags a where a.phone = f.phone) >= 2 then 'all'
                when exists (select 1 from phone_flags b where b.phone = f.phone and (p_all or b.store_id = v_store) group by b.store_id having count(*) >= 2) then 'store' end as blocked,
           case when p_all then (select string_agg(t.n, ', ' order by t.n) from (select s.name || ' × ' || count(*) as n from phone_flags c join stores s on s.id = c.store_id where c.phone = f.phone group by s.id, s.name) t) end as stores
      from phone_flags f where p_all or f.store_id = v_store
     group by f.phone order by max(f.created_at) desc limit 500) x;
  return r;
end $$;

-- Blokdan chiqarish: kafe egasi — o'z belgisini, Super Admin (p_all) — hammasini
create or replace function unflag_phone(p_phone text, p_all boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare v_store uuid; n int;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    select id into v_store from stores where owner_id = auth.uid();
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  delete from phone_flags where phone = p_phone and (p_all or store_id = v_store);
  get diagnostics n = row_count;
  if n > 0 then perform log_audit(case when p_all then 'Super Admin' else 'Do''kon' end, 'Qora ro''yxatdan chiqarildi: •••' || right(p_phone, 4) || ' (' || n || ' ta belgi)'); end if;
  return n;
end $$;

-- Kuzatish: kafe raqami ham qaytadi (har safar sozlamadagi hozirgi raqam)
create or replace function track_order(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- kafe kartasi faqat shu buyurtma egasiga (token faqat unda) va faqat o'tkazma tanlanganda
    'payout', case when o.payment_method = 'TRANSFER'
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select nullif(s.phone, '') from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

-- 'stopped' — soxta deb yopilgan buyurtma: faqat uni olgan kuryerga (018 dagi funksiyalarga shu hodisa qo'shildi)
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
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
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
         when p_event = 'stopped' then
           array(select p.telegram_id from profiles p where p.id = o.courier_id and p.telegram_id is not null)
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

revoke all on function order_needs_call(orders), orders_call_guard(), orders_block(), phone_block(text, uuid), push_targets(text, bigint, uuid), order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function push_targets(text, bigint, uuid), order_notify_payload(bigint, text) to service_role;
revoke all on function confirm_call(bigint), store_need_calls(uuid), flag_fake_order(bigint), blacklist(boolean), unflag_phone(text, boolean) from public, anon;
grant execute on function confirm_call(bigint), store_need_calls(uuid), flag_fake_order(bigint), blacklist(boolean), unflag_phone(text, boolean) to authenticated;

-- ===== 020_ishonchlilik.sql =====
-- =====================================================================
-- 020: Ishonchlilik. 019 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   1) Bir vaqtda ko'p buyurtma: taomlar har doim bir xil tartibda qulflanadi — so'rovlar bir-birini to'sib qo'ymaydi
--   2) Internet uzilib javob yo'qolsa: o'sha kalit bilan qayta yuborilsa, ikkinchi buyurtma ochilmaydi — birinchisi qaytadi
-- =====================================================================
create or replace function place_order_once(
  p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision,
  p_region text, p_district text, p_mfy text,
  p_address text, p_landmark text, p_comment text, p_name text, p_phone text,
  p_payment payment_method, p_promo text
) returns json
language plpgsql security definer set search_path = public as $$
declare r json; v_id bigint;
begin
  if p_key is null then raise exception 'Buyurtma kaliti yo''q' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('key:' || p_key::text, 0));
  select id into v_id from orders where tracking_token = p_key;
  if v_id is not null then return json_build_object('id', v_id, 'token', p_key); end if;

  if jsonb_typeof(p_items) = 'array' then
    if jsonb_array_length(p_items) > 200 then raise exception 'Savatda juda ko''p taom' using errcode = 'P0001'; end if;
    perform 1 from products
      where id in (select (e->>'product_id')::uuid from jsonb_array_elements(p_items) e) and store_id = p_store_id
      order by id for update;
  end if;
  r := place_order(p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo);
  v_id := (r->>'id')::bigint;
  update orders set tracking_token = p_key where id = v_id;
  return json_build_object('id', v_id, 'token', p_key);
end $$;
revoke all on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text) from public;
grant execute on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text) to anon, authenticated;

-- Zaxirani qaytarish ham o'sha tartibda
create or replace function restock_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_store uuid;
begin
  select store_id into v_store from orders where id = p_order_id;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, name, qty from order_items where order_id = p_order_id and product_id is not null order by product_id loop
    update products set stock = stock + r.qty where id = r.product_id;
    insert into inventory_logs(store_id, type, text) values (v_store, 'QAYTIM', r.name || ': +' || r.qty || ' (#' || p_order_id || ')');
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
end $$;
revoke all on function restock_order(bigint) from public, anon, authenticated;

-- Kafega ketadigan xabarda "yangi raqam" belgisi uchun (faqat server)
create or replace function order_new_phone(p_order bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select o.status = 'YANGI' and order_needs_call(o) from orders o where o.id = p_order), false)
$$;
revoke all on function order_new_phone(bigint) from public, anon, authenticated;
grant execute on function order_new_phone(bigint) to service_role;

-- ===== 021_kuryerni_dokon_tanlaydi.sql =====
-- =====================================================================
-- 021: Kuryerni har bir do'kon o'zi tanlaydi. 020 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   Arizachi do'konni tanlaydi → ariza faqat o'sha do'kon egasiga boradi → egasi qabul qiladi → u shu do'kon kuryeri bo'ladi
-- =====================================================================
alter table courier_applications add column if not exists store_id uuid references stores(id) on delete cascade;
create index if not exists courier_applications_store_idx on courier_applications(store_id, status, created_at desc) where store_id is not null;

-- Do'kon egasi faqat o'ziga kelgan arizani ko'radi (menejer va boshqa do'konlar ko'rmaydi)
drop policy if exists courier_applications_store on courier_applications;
create policy courier_applications_store on courier_applications for select using (
  exists (select 1 from stores s where s.id = courier_applications.store_id and s.owner_id = auth.uid())
);

-- Ariza oynasidagi do'konlar: avval kuryer qidirayotganlari, keyin o'z tumanidagilar
create or replace function courier_stores(p_region text, p_district text default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.needs desc, x.near desc, x.name), '[]'::json) from (
    select s.id, s.name, s.district, s.mfy, s.needs_courier as needs, s.district = coalesce(p_district, '') as near
      from stores s where s.region_id = p_region and s.status = 'APPROVED' and s.plan_paid_until >= now()
     order by s.needs_courier desc, (s.district = coalesce(p_district, '')) desc, s.name limit 300) x
$$;

drop function if exists apply_courier(text, text, int, text, text, text, text, text); -- do'konsiz ariza endi yo'q
create or replace function apply_courier(p_store uuid, p_name text, p_phone text, p_age int, p_region text, p_district text, p_transport text, p_hours text, p_comment text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 5 and 80 then raise exception 'Ism va familiyangizni to''liq yozing' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if p_age is null or p_age not between 18 and 70 then raise exception 'Kuryer yoshi 18 dan 70 gacha bo''lsin' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = p_district) then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from stores where id = p_store and region_id = p_region and status = 'APPROVED' and plan_paid_until >= now()) then
    raise exception 'Qaysi do''konda ishlashni tanlang' using errcode = 'P0001';
  end if;
  if coalesce(p_transport, '') not in ('PIYODA', 'VELOSIPED', 'SKUTER', 'MASHINA') then raise exception 'Nimada yetkazishingizni tanlang' using errcode = 'P0001'; end if;
  if coalesce(p_hours, '') not in ('2-4', '4-8', 'TOLIQ', 'DAM') then raise exception 'Bo''sh vaqtingizni tanlang' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_comment, '')) > 300 then raise exception 'Izoh 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  if auth.uid() is not null and auth_role() <> 'customer' then raise exception 'Bu hisobda boshqa rol bor. Ariza uchun oddiy mijoz hisobidan foydalaning' using errcode = 'P0001'; end if;
  if exists (select 1 from courier_applications where status = 'NEW' and (phone = v_phone or user_id = auth.uid())) then
    raise exception 'Arizangiz allaqachon ko''rib chiqilmoqda' using errcode = 'P0001';
  end if;
  -- Suiiste'moldan himoya
  if (select count(*) from courier_applications where phone = v_phone and created_at > now() - interval '30 days') >= 5
     or (select count(*) from courier_applications where store_id = p_store and created_at > now() - interval '1 hour') >= 50
     or (select count(*) from courier_applications where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Hozir ariza yuborib bo''lmaydi. Keyinroq urinib ko''ring' using errcode = 'P0001';
  end if;
  insert into courier_applications(store_id, user_id, full_name, phone, age, region_id, district, transport, hours, comment)
  values (p_store, auth.uid(), trim(p_name), v_phone, p_age, p_region, p_district, p_transport, p_hours, trim(coalesce(p_comment, '')))
  returning token into v_token;
  return v_token;
end $$;

-- Holat: qaysi do'konga yuborilgani va do'kon raqami ham. Jamoadan olingan kuryerda eski ariza chiqmaydi
create or replace function my_courier_application(p_token uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', a.status, 'claimed', a.claimed_at is not null, 'created_at', a.created_at,
                           'store', (select json_build_object('name', s.name, 'phone', nullif(s.phone, '')) from stores s where s.id = a.store_id))
    from courier_applications a
   where (a.token = p_token or (auth.uid() is not null and a.user_id = auth.uid()))
     and not (a.claimed_at is not null and not exists (select 1 from profiles p where p.id = a.user_id and p.role = 'courier'))
   order by a.created_at desc limit 1
$$;

-- Do'kon javob bermasa — arizani qaytarib olib, boshqasiga yuborish
create or replace function cancel_courier_application(p_token uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update courier_applications set status = 'REJECTED', decided_at = now()
   where status = 'NEW' and (token = p_token or (auth.uid() is not null and user_id = auth.uid()));
  if not found then raise exception 'Kutilayotgan ariza topilmadi' using errcode = 'P0001'; end if;
end $$;

create or replace function make_courier(p_app bigint, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  select * into a from courier_applications where id = p_app;
  if (select role from profiles where id = p_user) is distinct from 'customer' or exists (select 1 from stores where owner_id = p_user) then
    raise exception 'Bu hisobda boshqa rol yoki kafe bor. Kuryerlik uchun alohida hisob oching' using errcode = 'P0001';
  end if;
  update profiles set role = 'courier', store_id = a.store_id, region_id = coalesce(store_region(a.store_id), a.region_id), full_name = a.full_name, phone = a.phone where id = p_user;
  update courier_applications set claimed_at = now(), user_id = p_user where id = p_app;
end $$;

-- Qaror faqat o'sha do'kon egasida
create or replace function store_decide_courier(p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype; s stores%rowtype;
begin
  select * into a from courier_applications where id = p_id for update;
  if found then select * into s from stores where id = a.store_id and owner_id = auth.uid(); end if;
  if s.id is null then raise exception 'Bu ariza sizning do''koningizga emas' using errcode = 'P0001'; end if;
  if a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  if p_ok is null then raise exception 'Qaror tanlanmagan' using errcode = 'P0001'; end if;
  if p_ok and s.status <> 'APPROVED' then raise exception 'Do''kon hozir faol emas' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Do''kon', s.name || ': ' || a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

-- Super Admin: faqat do'konsiz qolgan eski arizalar
create or replace function admin_decide_courier(p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a courier_applications%rowtype;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into a from courier_applications where id = p_id for update;
  if not found or a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  if a.store_id is not null then raise exception 'Bu arizani do''kon egasi ko''rib chiqadi' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Super Admin', a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

-- Xabar endi do'kon egasiga boradi
create or replace function notify_courier_app() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_call(jsonb_build_object('event', case when new.store_id is null then 'courier_new' else 'courier_app' end, 'name', new.full_name, 'district', new.district, 'store_id', new.store_id));
  return new;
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
     when p_event in ('app_ok', 'app_no', 'courier_app') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;

revoke all on function make_courier(bigint, uuid), notify_courier_app(), push_targets(text, bigint, uuid) from public, anon, authenticated;
grant execute on function push_targets(text, bigint, uuid) to service_role;
revoke all on function courier_stores(text, text), apply_courier(uuid, text, text, int, text, text, text, text, text), my_courier_application(uuid), cancel_courier_application(uuid) from public;
grant execute on function courier_stores(text, text), apply_courier(uuid, text, text, int, text, text, text, text, text), my_courier_application(uuid), cancel_courier_application(uuid) to anon, authenticated;
revoke all on function store_decide_courier(bigint, boolean), admin_decide_courier(bigint, boolean) from public, anon;
grant execute on function store_decide_courier(bigint, boolean), admin_decide_courier(bigint, boolean) to authenticated;

-- ===== 022_yakuniy_himoya.sql =====
-- =====================================================================
-- 022: Serverga chiqishdan oldingi himoya. 021 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   1) Telefon + buyurtma raqamini terib-topib, birovning manzilini ko'rib bo'lmaydi: bitta raqamga soatiga 10 ta xato urinish
--   2) Kirmagan odam jadvallarga umuman yoza olmaydi (RLS ustiga ikkinchi qulf)
-- =====================================================================
create table if not exists find_attempts (
  phone text not null,
  at    timestamptz not null default now()
);
create index if not exists find_attempts_idx on find_attempts(phone, at);
alter table find_attempts enable row level security;
revoke all on find_attempts from anon, authenticated;

-- Topilmasa NULL qaytadi (xato ko'tarilsa urinish yozuvi ham bekor bo'lib qolardi)
create or replace function find_order(p_phone text, p_order_id bigint) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('find:' || v_phone, 0));
  if (select count(*) from find_attempts where phone = v_phone and at > now() - interval '1 hour') >= 10 then
    raise exception 'Ko''p urinish bo''ldi. 1 soatdan keyin qayta urining yoki kafega qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  select tracking_token into v_token from orders where id = p_order_id and customer_phone = v_phone;
  if v_token is null then
    insert into find_attempts(phone) values (v_phone);
    delete from find_attempts where at < now() - interval '1 day';
  end if;
  return v_token;
end $$;
revoke all on function find_order(text, bigint) from public;
grant execute on function find_order(text, bigint) to anon, authenticated;

revoke insert, update, delete, truncate on all tables in schema public from anon;

create index if not exists order_items_product_idx on order_items(product_id);
create index if not exists payments_order_idx on payments(order_id);

-- ===== 023_matn_chegaralari.sql =====
-- =====================================================================
-- 023: Matn va narx chegaralari. 022 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   Juda uzun matn bazani to'ldirmasin va sahifani buzmasin. Eski yozuvlarga tegilmaydi
-- =====================================================================
create or replace function text_limits() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'orders' then
    if char_length(new.customer_name) > 80 then raise exception 'Ism 80 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.address) > 300 or char_length(coalesce(new.landmark, '')) > 300 or char_length(coalesce(new.mfy, '')) > 120 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.comment, '')) > 500 then raise exception 'Izoh 500 belgidan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'products' then
    if char_length(new.description) > 1000 then raise exception 'Taom tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.unit) > 40 or char_length(new.category) > 60 then raise exception 'O''lchov yoki bo''lim nomi juda uzun' using errcode = 'P0001'; end if;
    if new.price > 100000000 or coalesce(new.old_price, 0) > 100000000 then raise exception 'Narx 100 000 000 so''mdan oshmasin' using errcode = 'P0001'; end if;
    if new.stock > 1000000 then raise exception 'Zaxira 1 000 000 dan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'stores' then
    if char_length(coalesce(new.description, '')) > 1000 then raise exception 'Kafe tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.address, '')) > 300 or char_length(coalesce(new.landmark, '')) > 300 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_text_trg on orders;
create trigger orders_text_trg before insert on orders for each row execute function text_limits();
drop trigger if exists products_text_trg on products;
create trigger products_text_trg before insert or update of name, description, unit, category, price, old_price, stock on products for each row execute function text_limits();
drop trigger if exists stores_text_trg on stores;
create trigger stores_text_trg before insert or update of description, address, landmark on stores for each row execute function text_limits();
revoke all on function text_limits() from public, anon, authenticated;

-- ===== 024_katta_hajm.sql =====
-- =====================================================================
-- 024: Katta hajmda ham tez. 023 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   Kim nimani ko'rishi O'ZGARMAYDI. Faqat huquq har qatorga alohida emas, so'rov boshida bir marta aniqlanadi
-- =====================================================================
-- Men xodimi yoki egasi bo'lgan do'konlar (is_store_staff bilan bir xil qoida)
create or replace function my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.id), '{}') from (
    select s.id from stores s where s.owner_id = auth.uid()
    union
    select p.store_id from profiles p where p.id = auth.uid() and p.store_id is not null and p.role in ('seller', 'manager')) x
$$;
-- Kuryer sifatida zakazini ola oladigan do'konlarim (courier_can_take bilan bir xil qoida)
create or replace function my_courier_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id), '{}') from profiles me join stores s
      on s.id = me.store_id or (me.store_id is null and s.region_id = me.region_id and store_needs_platform_courier(s.id))
   where me.id = auth.uid() and me.role = 'courier'
$$;
revoke all on function my_store_ids(), my_courier_store_ids() from public;
grant execute on function my_store_ids(), my_courier_store_ids() to anon, authenticated;

drop policy if exists orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = (select auth.uid())
  or courier_id = (select auth.uid())
  or (select is_admin())
  or (status <> 'AWAITING_PAYMENT' and store_id = any ((select my_store_ids())::uuid[]))
  or (status = 'TAYYOR' and courier_id is null and store_id = any ((select my_courier_store_ids())::uuid[]))
);
drop policy if exists order_costs_read on order_costs;
create policy order_costs_read on order_costs for select using (
  (select is_admin()) or exists (select 1 from orders o where o.id = order_costs.order_id and o.status <> 'AWAITING_PAYMENT' and o.store_id = any ((select my_store_ids())::uuid[]))
);
drop policy if exists inventory_read on inventory_logs;
create policy inventory_read on inventory_logs for select using (store_id = any ((select my_store_ids())::uuid[]) or (select is_admin()));
drop policy if exists audit_read on audit_logs;
create policy audit_read on audit_logs for select using ((select is_admin()));
drop policy if exists products_read on products;
create policy products_read on products for select using (
  (is_active and exists (select 1 from stores s where s.id = products.store_id and s.status = 'APPROVED' and s.plan_paid_until >= now()))
  or store_id = any ((select my_store_ids())::uuid[])
  or (select is_admin())
);
drop policy if exists stores_read on stores;
create policy stores_read on stores for select using (
  (status = 'APPROVED' and plan_paid_until >= now())
  or owner_id = (select auth.uid())
  or (select is_admin())
  or id = (select auth_store_id())
);
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select using (
  id = (select auth.uid())
  or (select is_admin())
  or (store_id is not null and exists (select 1 from stores s where s.id = profiles.store_id and s.owner_id = (select auth.uid())))
);

create index if not exists orders_time_idx on orders(created_at desc);
create index if not exists orders_ready_idx on orders(created_at) where status = 'TAYYOR' and courier_id is null;
create index if not exists orders_refund_idx on orders(created_at desc) where payment_status = 'REFUND_NEEDED';
create index if not exists audit_logs_time_idx on audit_logs(created_at desc);
create index if not exists inventory_logs_time_idx on inventory_logs(store_id, id desc);

-- ===== 025_vaqt_rasm_korinish.sql =====
-- =====================================================================
-- 025: Tayyor bo'lish vaqti, 1–3 ta rasm, do'kon ko'rinishi. 024 dan keyin ishga tushiring
--   products.prep_minutes — taomning o'z vaqti: bo'sh = kafening umumiy vaqti, 0 = "Tayyor turadi", 1–180 = daqiqa
--   products.extra_images — 2- va 3-rasm (1-rasm avvalgidek image_url)
--   orders.prep_minutes   — buyurtma berilgan paytdagi vaqt (eng uzoq taom); keyin taom vaqti o'zgarsa ham o'zgarmaydi
--   stores.layout         — 'A' katta rasm, qatorda 1 ta; 'B' qatorda 2 ta; bo'sh = eski ko'rinish. Faqat Super Admin
-- =====================================================================
alter table products add column if not exists prep_minutes int;
alter table products add column if not exists extra_images jsonb not null default '[]'::jsonb;
alter table orders   add column if not exists prep_minutes int;
alter table stores   add column if not exists layout text;

alter table products drop constraint if exists products_prep_chk;
alter table products add constraint products_prep_chk check (prep_minutes is null or prep_minutes between 0 and 180);
alter table products drop constraint if exists products_images_chk;
alter table products add constraint products_images_chk check (
  jsonb_typeof(extra_images) = 'array' and jsonb_array_length(extra_images) <= 2
  and not jsonb_path_exists(extra_images, '$[*] ? (@.type() != "string" || @ == "")'));
alter table stores drop constraint if exists stores_layout_chk;
alter table stores add constraint stores_layout_chk check (layout is null or layout in ('A', 'B'));

-- Xato matni tushunarli bo'lsin va asosiy rasm hech qachon bo'sh qolmasin
create or replace function product_extras() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.prep_minutes is not null and new.prep_minutes not between 0 and 180 then
    raise exception 'Tayyor bo''lish vaqti 1 dan 180 daqiqagacha bo''lsin' using errcode = 'P0001';
  end if;
  new.extra_images := coalesce(new.extra_images, '[]'::jsonb);
  if jsonb_typeof(new.extra_images) <> 'array' then raise exception 'Rasmlar noto''g''ri yuborildi' using errcode = 'P0001'; end if;
  if jsonb_array_length(new.extra_images) > 2 then raise exception 'Bitta taomga ko''pi bilan 3 ta rasm qo''yiladi' using errcode = 'P0001'; end if;
  if coalesce(new.image_url, '') = '' and jsonb_array_length(new.extra_images) > 0 then
    new.image_url := new.extra_images->>0;
    new.extra_images := new.extra_images - 0;
  end if;
  return new;
end $$;
drop trigger if exists products_extras_trg on products;
create trigger products_extras_trg before insert or update of prep_minutes, extra_images, image_url on products
  for each row execute function product_extras();

-- place_order oxirida summani bir marta yozadi — vaqt ham shu payt (taomlar hali qulflangan) saqlanadi
create or replace function order_prep() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select max(coalesce(p.prep_minutes, s.prep_minutes)) into new.prep_minutes
    from order_items i join products p on p.id = i.product_id join stores s on s.id = new.store_id
   where i.order_id = new.id;
  return new;
end $$;
revoke all on function order_prep() from public;
drop trigger if exists orders_prep_trg on orders;
create trigger orders_prep_trg before update of subtotal on orders
  for each row when (old.subtotal = 0 and old.prep_minutes is null) execute function order_prep();

-- Ko'rinishni faqat Super Admin tanlaydi (kafe egasida bu ustunni o'zgartirish huquqi yo'q)
create or replace function admin_set_store_layout(p_store uuid, p_layout text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_layout is null or p_layout not in ('A', 'B') then raise exception 'Ko''rinishni tanlang' using errcode = 'P0001'; end if;
  update stores set layout = p_layout where id = p_store returning name into v_name;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', v_name || ': ko''rinish ' || case p_layout when 'A' then 'A (qatorda 1 ta)' else 'B (qatorda 2 ta)' end);
end $$;
revoke all on function admin_set_store_layout(uuid, text) from public, anon;
grant execute on function admin_set_store_layout(uuid, text) to authenticated;

-- ===== 026_parol_oldin.sql =====
-- =====================================================================
-- 026: Kafe egasi parolni ariza yuborishdan OLDIN qo'yadi; Super Admin o'z do'konini ham boshqaradi. 025 dan keyin
-- =====================================================================

-- Super Admin o'zi do'kon ochsa, roli admin bo'lib qoladi — lekin O'Z do'konining panelidan to'liq foydalanadi (rasm, hisobot)
create or replace function auth_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select p.store_id from profiles p
   where p.id = auth.uid()
     and (p.role in ('seller', 'manager')
          or (p.role = 'super_admin' and exists (select 1 from stores s where s.id = p.store_id and s.owner_id = p.id)))
$$;

-- Parolsiz hisobdan ariza o'tmaydi (Telegram orqali ochilgan va admin hisoblaridan tashqari)
create or replace function store_needs_password() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() = new.owner_id and exists (
    select 1 from profiles p where p.id = new.owner_id and p.role = 'customer' and p.password_set_at is null
       and coalesce(p.email, '') !~ '^tg[0-9]+@telegram\.yetkaz\.app$') then
    raise exception 'Avval panel uchun parol qo''ying' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function store_needs_password() from public;
drop trigger if exists stores_password_trg on stores;
create trigger stores_password_trg before insert on stores for each row execute function store_needs_password();

-- ===== 027_oddiy_admin.sql =====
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

-- ===== 028_panel_parollari.sql =====
-- =====================================================================
-- 028: Har do'konda 4 ta panel, har biriga alohida parol. 027 dan keyin
--   PRO      — do'kon egasi (raqami va paroli bilan): hammasi, 7 kunlik tushum, top mahsulotlar, mijoz izohlari
--   admin    — ish vaqti, telefon, yetkazish, jamoa, sotuvchi va kuryer paroli, bugungi hisob
--   sotuvchi — buyurtmalar va mahsulotlar
--   kuryer   — yetkazishlar
-- Admin, sotuvchi va kuryer hisobiga raqam kerak emas: do'kon sahifasida panel tanlanadi va parol yoziladi
-- =====================================================================
alter table profiles add column if not exists panel text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_panel_check') then
    alter table profiles add constraint profiles_panel_check check (panel is null or panel in ('admin', 'sotuvchi', 'kuryer'));
  end if;
end $$;
create unique index if not exists profiles_panel_once on profiles(store_id, panel) where panel is not null;

-- Men boshqaradigan do'kon: egasi yoki shu do'konning admin paneli
create or replace function my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select id from stores where owner_id = auth.uid() limit 1),
                  (select store_id from profiles where id = auth.uid() and panel = 'admin'))
$$;
revoke all on function my_boss_store() from public, anon;
grant execute on function my_boss_store() to authenticated;

drop policy if exists stores_owner_update on stores;
create policy stores_owner_update on stores for update to authenticated
  using (id = (select my_boss_store())) with check (id = (select my_boss_store()));
drop policy if exists courier_applications_store on courier_applications;
create policy courier_applications_store on courier_applications for select to authenticated using (store_id = (select my_boss_store()));
drop policy if exists store_invites_owner on store_invites;
create policy store_invites_owner on store_invites for select to authenticated using (store_id = (select my_boss_store()));
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (
  id = (select auth.uid()) or (select is_admin()) or (store_id is not null and store_id = (select my_boss_store())));

-- Panel hisobining kirish nomi (odamlarga ko'rinmaydi)
create or replace function panel_email(p_store uuid, p_panel text) returns text
language sql immutable set search_path = public as $$ select p_panel || '.' || p_store || '@panel.yetkaz.invalid' $$;

-- Panel parolini qo'yish yoki almashtirish. Eski parol bilan ochiq turgan panellar chiqarib yuboriladi
create or replace function set_panel_password(p_panel text, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; v_owner boolean; v_id uuid; v_mail text; r record; v_name text;
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi yoki admini uchun' using errcode = 'P0001'; end if;
  v_owner := s.owner_id = auth.uid();
  if p_panel is null or p_panel not in ('admin', 'sotuvchi', 'kuryer') then raise exception 'Panel tanlanmagan' using errcode = 'P0001'; end if;
  if p_panel = 'admin' and not v_owner then raise exception 'Admin parolini faqat do''kon egasi o''zgartiradi' using errcode = 'P0001'; end if;
  v_name := case p_panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' else 'Kuryer' end;
  if char_length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 or p_password !~ '[0-9]' or p_password !~ '[^0-9[:space:][:punct:]]' then
    raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', v_name using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('panel' || s.id));
  -- Har panelniki boshqacha bo'lsin. Egasining paroli bilan faqat egasi chaqirganda solishtiriladi (admin uni taxmin qilib topa olmasin)
  for r in select u.encrypted_password as h, p.panel from auth.users u join profiles p on p.id = u.id
            where (p.store_id = s.id and p.panel is not null and p.panel <> p_panel and (v_owner or p.panel <> 'admin' or p.id = auth.uid()))
               or (v_owner and p.id = s.owner_id) loop
    if coalesce(r.h, '') <> '' and extensions.crypt(p_password, r.h) = r.h then
      raise exception '% paroli % paroli bilan bir xil bo''lmasin', v_name, case r.panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' when 'kuryer' then 'Kuryer' else 'PRO' end using errcode = 'P0001';
    end if;
  end loop;

  v_mail := panel_email(s.id, p_panel);
  select id into v_id from profiles where store_id = s.id and panel = p_panel;
  -- shu nomni oldindan egallab olgan begona hisob bo'lsa — o'chiriladi, ruxsat unga o'tmaydi
  delete from auth.users u where u.email = v_mail and u.id is distinct from v_id;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name, 'own_password', '1'), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
    update profiles set role = case when p_panel = 'kuryer' then 'courier'::user_role else 'manager'::user_role end,
           store_id = s.id, region_id = s.region_id, panel = p_panel, full_name = v_name, phone = s.phone, password_set_at = now() where id = v_id;
    if not found then raise exception 'Panel hisobi ochilmadi' using errcode = 'P0001'; end if;
  else
    update auth.users set email = v_mail, encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $$;

-- Do'kon ochilayotganda uchalasi birga (biri xato bo'lsa, hech biri yozilmaydi)
create or replace function set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_panel_password('admin', p_admin);
  perform set_panel_password('sotuvchi', p_sotuvchi);
  perform set_panel_password('kuryer', p_kuryer);
end $$;

-- Ariza yuborishdan OLDIN tekshiruv: parollar yaramasa, ariza ham yuborilmaydi
create or replace function check_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void
language plpgsql security definer set search_path = public as $$
declare v text[] := array[p_admin, p_sotuvchi, p_kuryer]; n text[] := array['Admin', 'Sotuvchi', 'Kuryer']; i int; h text;
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select u.encrypted_password into h from auth.users u where u.id = auth.uid();
  for i in 1..3 loop
    if char_length(coalesce(v[i], '')) < 8 or octet_length(v[i]) > 72 or v[i] !~ '[0-9]' or v[i] !~ '[^0-9[:space:][:punct:]]' then
      raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', n[i] using errcode = 'P0001';
    end if;
    if coalesce(h, '') <> '' and extensions.crypt(v[i], h) = h then
      raise exception '% paroli o''zingizning (PRO) parolingiz bilan bir xil bo''lmasin', n[i] using errcode = 'P0001';
    end if;
  end loop;
  if v[1] = v[2] or v[1] = v[3] or v[2] = v[3] then raise exception 'Har panelning paroli boshqacha bo''lsin' using errcode = 'P0001'; end if;
end $$;

-- Tarifi tugagan yoki hali tasdiqlanmagan do'konda ham panelga kirsa bo'lsin: faqat nomi va raqami
create or replace function panel_door(p_slug text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', id, 'name', name) from stores where slug = p_slug
$$;

-- PRO: 7 kunlik tushum, tanlangan kunlar bo'yicha top mahsulotlar va mijoz izohlari. Faqat do'kon egasi
create or replace function store_pro(p_days int default 7) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; v_n int := least(greatest(coalesce(p_days, 7), 1), 7); r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.id, (o.created_at at time zone 'Asia/Tashkent')::date as day, o.subtotal - o.discount as s from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent'))
  select json_build_object(
    'days', (select json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(t.s, 0), 'orders', coalesce(t.n, 0)) order by g.x)
               from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x)
               left join (select day, sum(s)::bigint s, count(*)::int n from d group by day) t on t.day = g.x::date),
    'top', (select coalesce(json_agg(q), '[]'::json) from (
              select i.name, sum(i.qty)::int as qty, sum(i.qty * i.price)::bigint as sum from order_items i join d on d.id = i.order_id
               where d.day > v_today - v_n group by i.name order by sum(i.qty) desc, i.name limit 10) q),
    'reviews', (select coalesce(json_agg(w), '[]'::json) from (
              select o.id, o.rating, o.rating_comment as comment, o.customer_name as name, o.created_at as at from orders o
               where o.store_id = v_store and o.rating is not null order by o.created_at desc limit 30) w)
  ) into r;
  return r;
end $$;

create or replace function create_invite(p_role user_role, p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare s stores%rowtype; v_code text; v_raw text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  select * into s from stores where id = my_boss_store();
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

create or replace function cancel_invite(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
begin
  delete from store_invites i using stores s where i.id = p_id and i.used_at is null and s.id = i.store_id and s.id = my_boss_store();
  if not found then raise exception 'Taklif topilmadi' using errcode = 'P0001'; end if;
end $$;

create or replace function remove_staff(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare s stores%rowtype; p profiles%rowtype;
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user and store_id = s.id and role in ('manager', 'courier') and panel is null for update;
  if not found then raise exception 'Xodim topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where courier_id = p.id and status in ('TAYYOR', 'ON_THE_WAY')) then
    raise exception 'Kuryerda yetkazilmagan buyurtma bor. Avval uni yakunlasin' using errcode = 'P0001';
  end if;
  update profiles set role = 'customer', store_id = null, region_id = null where id = p.id;
  perform log_audit('Sotuvchi', s.name || ': ' || p.full_name || ' jamoadan olindi');
end $$;

create or replace function store_decide_courier(p_id bigint, p_ok boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare a courier_applications%rowtype; s stores%rowtype;
begin
  select * into a from courier_applications where id = p_id for update;
  if found then select * into s from stores where id = a.store_id and id = my_boss_store(); end if;
  if s.id is null then raise exception 'Bu ariza sizning do''koningizga emas' using errcode = 'P0001'; end if;
  if a.status <> 'NEW' then raise exception 'Bu ariza allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  if p_ok is null then raise exception 'Qaror tanlanmagan' using errcode = 'P0001'; end if;
  if p_ok and s.status <> 'APPROVED' then raise exception 'Do''kon hozir faol emas' using errcode = 'P0001'; end if;
  update courier_applications set status = case when p_ok then 'APPROVED' else 'REJECTED' end, decided_at = now() where id = p_id;
  if p_ok and a.user_id is not null then perform make_courier(p_id, a.user_id); end if;
  perform log_audit('Do''kon', s.name || ': ' || a.full_name || case when p_ok then ' — kuryerlikka qabul qilindi' else ' — kuryerlik arizasi rad etildi' end);
end $$;

create or replace function reset_user_password(p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare p profiles%rowtype; v_code text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.id = auth.uid() or p.role = 'super_admin'
     or not (is_super_admin() or (p.role in ('manager', 'courier') and p.panel is null and p.store_id is not null and coalesce(p.store_id = my_boss_store(), false))) then
    raise exception 'Bu odamning parolini tiklashga ruxsat yo''q' using errcode = 'P0001';
  end if;
  select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '')
    into v_code from generate_series(1, 10);
  v_code := v_code || (floor(random() * 8) + 2)::int; -- kamida bitta raqam
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id;
  delete from auth.sessions where user_id = p.id;
  update profiles set password_set_at = null where id = p.id;
  perform log_audit('Parol', coalesce(nullif(p.full_name, ''), p.phone) || ' uchun vaqtinchalik parol berildi');
  return v_code;
end $$;

create or replace function store_today()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_store uuid;
  v_day date := (now() at time zone 'Asia/Tashkent')::date;
  r json;
begin
  v_store := my_boss_store();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.*, (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o
     where o.store_id = v_store and o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= ((v_day - 1)::timestamp at time zone 'Asia/Tashkent')
  )
  select json_build_object(
    'revenue',   coalesce(sum(subtotal - discount) filter (where day = v_day and status = 'YETKAZILDI'), 0),
    'yesterday', coalesce(sum(subtotal - discount) filter (where day = v_day - 1 and status = 'YETKAZILDI'), 0),
    'orders',    count(*) filter (where day = v_day and status not in ('BEKOR','RAD_ETILDI')),
    'delivered', count(*) filter (where day = v_day and status = 'YETKAZILDI'),
    'cancelled', count(*) filter (where day = v_day and status in ('BEKOR','RAD_ETILDI')),
    'top', (select coalesce(json_agg(t), '[]'::json) from (
              select i.name, sum(i.qty)::int as qty
                from order_items i join d on d.id = i.order_id
               where d.day = v_day and d.status not in ('BEKOR','RAD_ETILDI')
               group by i.name order by sum(i.qty) desc, i.name limit 3) t)
  ) into r from d;
  return r;
end $$;

-- Davr bo'yicha hisobot endi faqat egasiga (PRO)
create or replace function store_stats(p_from date, p_to date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_store uuid := (select id from stores where owner_id = auth.uid()); r json;
begin
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select json_build_object(
    'revenue', coalesce(sum(o.subtotal - o.discount), 0),
    'cost', coalesce(sum(c.cost_total), 0),
    'orders', count(*)
  ) into r
  from orders o left join order_costs c on c.order_id = o.id
  where o.store_id = v_store and o.status = 'YETKAZILDI'
    and (o.created_at at time zone 'Asia/Tashkent')::date between p_from and p_to;
  return r;
end $$;

create or replace function delete_my_account(p_check boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare me profiles%rowtype; s stores%rowtype; v_had boolean := false;
  live constant order_status[] := array['AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY']::order_status[];
begin
  select * into me from profiles where id = auth.uid() for update;
  if not found then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if me.role in ('super_admin', 'pro_admin') then
    raise exception 'Admin hisobi bu yerdan o''chirilmaydi' using errcode = 'P0001';
  end if;
  if me.panel is not null then raise exception 'Bu do''kon paneli hisobi. Uni do''kon egasi boshqaradi' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where courier_id = me.id and status = any(live)) then
    raise exception 'Yetkazilmagan buyurtmangiz bor. Avval uni yakunlang' using errcode = 'P0001';
  end if;

  select * into s from stores where owner_id = me.id for update;
  if found then
    if exists (select 1 from orders where store_id = s.id and status = any(live)) then
      raise exception 'Kafeda yakunlanmagan buyurtma bor. Avval ularni yakunlang' using errcode = 'P0001';
    end if;
    if p_check then return; end if;
    -- panel hisoblari do'kon bilan birga o'chadi, jamoadagi odamlar oddiy hisobga qaytadi
    update orders set courier_id = null where courier_id in (select id from profiles where store_id = s.id and panel is not null);
    delete from auth.users where id in (select id from profiles where store_id = s.id and panel is not null);
    update profiles set role = 'customer', store_id = null, region_id = null where store_id = s.id and id <> me.id;
    v_had := exists (select 1 from orders where store_id = s.id);
    if v_had then
      delete from store_payout where store_id = s.id;
      delete from store_docs where store_id = s.id;
      delete from store_invites where store_id = s.id;
      delete from favorites where store_id = s.id;
      update products set is_active = false, image_url = null where store_id = s.id;
      update stores set status = 'BLOCKED', is_open = false, phone = '', logo_url = null, banner_url = null, storefront_url = null where id = s.id;
    else
      delete from stores where id = s.id;
    end if;
  end if;

  if p_check then return; end if; -- faqat tekshiruv: o'chirish mumkinmi

  update orders set customer_id = null where customer_id = me.id;
  update orders set courier_id = null, courier_name = null, courier_phone = null where courier_id = me.id;
  delete from courier_applications where user_id = me.id or (me.phone <> '' and phone = me.phone);
  perform log_audit('Hisob', 'Hisob egasi tomonidan o''chirildi (' || me.role || ')');

  if v_had then
    -- kafe tarixi egasi yozuviga bog'langan: yozuv qoladi, lekin ichida shaxsiy ma'lumot yo'q va unga kirib bo'lmaydi
    delete from favorites where user_id = me.id;
    delete from saved_addresses where user_id = me.id;
    update profiles set full_name = 'O‘chirilgan hisob', phone = '', email = null, role = 'customer', store_id = null, region_id = null,
      home_region = null, home_district = null, home_mfy = null, avatar_url = null, telegram_id = null, password_set_at = null where id = me.id;
    delete from auth.sessions where user_id = me.id;
    delete from auth.identities where user_id = me.id;
    update auth.users set email = 'ochirilgan-' || me.id || '@tel.yetkaz.invalid', raw_user_meta_data = '{}'::jsonb, encrypted_password = '' where id = me.id;
  else
    delete from auth.users where id = me.id; -- profil va qolgani o'zi o'chadi
  end if;
end $$;

revoke all on function set_panel_password(text, text), set_panel_passwords(text, text, text), check_panel_passwords(text, text, text), store_pro(int), panel_email(uuid, text), panel_door(text) from public, anon;
grant execute on function set_panel_password(text, text), set_panel_passwords(text, text, text), check_panel_passwords(text, text, text), store_pro(int) to authenticated;
grant execute on function panel_door(text) to anon, authenticated;

-- ===== 029_dokonni_ochirish.sql =====
-- =====================================================================
-- 029: Super Admin yopilgan do'konni butunlay o'chiradi — egasining raqami bo'shaydi va yangi do'kon ochsa bo'ladi. 028 dan keyin
-- Buyurtmasi bor do'kon o'chirilmaydi (hisob-kitob tarixi saqlanadi)
-- =====================================================================
create or replace function admin_delete_store(p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; o profiles%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if s.status <> 'BLOCKED' then raise exception 'Avval do''konni yoping' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where store_id = s.id) then
    raise exception 'Bu do''konda buyurtmalar tarixi bor, shuning uchun o''chirilmaydi. U mijozlarga ko''rinmaydi' using errcode = 'P0001';
  end if;
  select * into o from profiles where id = s.owner_id;
  update orders set courier_id = null where courier_id in (select id from profiles where store_id = s.id and panel is not null);
  delete from auth.users where id in (select id from profiles where store_id = s.id and panel is not null);
  update profiles set role = 'customer', region_id = null where store_id = s.id and id <> s.owner_id and role in ('manager', 'courier');
  delete from stores where id = s.id;
  if o.role = 'seller' then
    update orders set customer_id = null where customer_id = o.id;
    delete from auth.users where id = o.id;
  end if;
  perform log_audit('Super Admin', s.name || ' butunlay o''chirildi');
end $$;
revoke all on function admin_delete_store(uuid) from public, anon;
grant execute on function admin_delete_store(uuid) to authenticated;
-- O'chirilgan do'konning rasmlari ombordan ham o'chsin
do $$ begin
  drop policy if exists images_admin_delete on storage.objects;
  create policy images_admin_delete on storage.objects for delete to authenticated using (bucket_id = 'images' and (select public.is_super_admin()));
exception when undefined_table or invalid_schema_name or insufficient_privilege then null; end $$;

-- ===== 030_buyurtma_rasmi.sql =====
-- =====================================================================
-- 030: Buyurtmadagi har bir mahsulotning rasmi ham ko'rinadi (sotuvchi, kuryer, admin, mijoz). 029 dan keyin
-- Rasm buyurtma bilan birga saqlanadi; mahsulot rasmi almashtirilsa (eski fayl o'chadi) — buyurtmada ham yangilanadi
-- =====================================================================
alter table order_items add column if not exists image_url text;

create or replace function order_item_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select p.image_url into new.image_url from products p where p.id = new.product_id;
  return new;
end $$;
revoke all on function order_item_photo() from public, anon, authenticated;
drop trigger if exists order_items_photo on order_items;
create trigger order_items_photo before insert on order_items for each row execute function order_item_photo();

create or replace function product_photo_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update order_items set image_url = new.image_url where product_id = new.id;
  return null;
end $$;
revoke all on function product_photo_changed() from public, anon, authenticated;
drop trigger if exists products_photo_sync on products;
create trigger products_photo_sync after update of image_url on products
  for each row when (old.image_url is distinct from new.image_url) execute function product_photo_changed();

-- Oldingi buyurtmalar ham rasmli bo'lsin
update order_items i set image_url = p.image_url from products p where p.id = i.product_id and i.image_url is distinct from p.image_url;

-- ===== 031_bepul_sinov.sql =====
-- =====================================================================
-- 031: 15 kunlik 77 000 so'mlik sinov o'rniga 7 kun BEPUL sinov. 030 dan keyin
--   • muddat admin tasdiqlagan paytdan boshlanadi; ariza yuborishda to'lov so'ralmaydi
--   • bitta telefon raqamiga faqat 1 marta (do'kon yoki hisob o'chirilsa ham esda qoladi)
--   • sinovdan keyin to'lagan do'kon bitta bosishda "Oylik"ka o'tadi, ma'lumotlari joyida
--   • oldin 77 000 to'lagan do'konlarning muddatiga (plan_paid_until) tegilmaydi
-- =====================================================================
update plans set name = 'Bepul sinov — 7 kun', price = 0, period_days = 7,
       description = '7 kun to‘liq ishlab ko‘ring, to‘lovsiz. Bitta raqamga 1 marta.'
 where id = 'TRIAL' and price = 77000 and period_days = 15;

create table if not exists free_trials (
  phone      text primary key check (phone ~ '^\+998[0-9]{9}$'),
  store_id   uuid,            -- ataylab bog'lanmagan: do'kon o'chirilsa ham yozuv qoladi
  store_name text not null default '',
  used_at    timestamptz not null default now()
);
alter table free_trials enable row level security;
revoke all on free_trials from anon, authenticated;
grant all on free_trials to service_role;

create or replace function uz_phone(p text) returns text
language sql immutable set search_path = public as $$
  select case when d ~ '^998[0-9]{9}$' then '+' || d when d ~ '^[0-9]{9}$' then '+998' || d end
    from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') d) x
$$;

-- Do'konga tegishli raqamlar: egasi kiradigan raqam va kafe telefoni
create or replace function trial_phones(p_owner uuid, p_phone text) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select uz_phone(p_phone) x
    union all
    select coalesce(uz_phone(substring(u.email from '^(998[0-9]{9})@tel\.')), uz_phone(p.phone))
      from auth.users u left join profiles p on p.id = u.id where u.id = p_owner
  ) t where x is not null
$$;

-- Ariza oynasi birinchi bosqichda so'raydi: shu odam va shu raqamga bepul sinov beriladimi
create or replace function trial_available(p_phone text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and not exists (select 1 from free_trials where phone = any (trial_phones(auth.uid(), p_phone)))
$$;

-- Admin oynasi: shu do'konga bepul sinov berilsinmi yoki oylik to'lov olinsinmi
create or replace function admin_trial_free(p_store uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store;
  if not found then return false; end if;
  return not s.trial_used and not exists (select 1 from free_trials where phone = any (trial_phones(s.owner_id, s.phone)));
end $$;

-- Server tekshiruvi: ishlatilgan raqam bilan bepul sinovga ariza o'tmaydi (oynani chetlab o'tsa ham)
create or replace function store_trial_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plans where id = new.plan_id and is_trial)
     and exists (select 1 from free_trials where phone = any (trial_phones(new.owner_id, new.phone))) then
    raise exception 'Bu raqam bilan bepul sinov ishlatilgan. “Oylik” tarifni tanlang' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists stores_trial_guard on stores;
create trigger stores_trial_guard before insert on stores for each row execute function store_trial_guard();

create or replace function admin_set_store_status(p_store uuid, p_status store_status, p_months int default 0)
returns void language plpgsql security definer set search_path = public as $$
-- p_months — davrlar soni: oylik tarifda to'langan oylar, bepul sinovda faqat 1
declare s stores%rowtype; v_plan plans%rowtype; v_add interval; v_phones text[]; n int;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months < 0 or p_months > 24 then raise exception 'Oy soni 0–24' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  select * into v_plan from plans where id = s.plan_id;

  if p_months > 0 then
    if v_plan.is_trial then
      if s.trial_used then raise exception 'Bu kafe sinovdan foydalangan — oylik to''lov kerak' using errcode = 'P0001'; end if;
      if p_months <> 1 then raise exception 'Sinov faqat 1 marta beriladi' using errcode = 'P0001'; end if;
      v_phones := trial_phones(s.owner_id, s.phone);
      insert into free_trials(phone, store_id, store_name) select unnest(v_phones), s.id, s.name on conflict (phone) do nothing;
      get diagnostics n = row_count;
      if n <> cardinality(v_phones) then
        raise exception 'Bu raqam bilan bepul sinov ishlatilgan — oylik to''lov kerak' using errcode = 'P0001';
      end if;
    end if;
    v_add := case when v_plan.period_days is not null then make_interval(days => v_plan.period_days * p_months)
                  else make_interval(months => p_months) end;
  end if;

  update stores set status = p_status,
         plan_paid_until = case when p_months > 0 then greatest(coalesce(plan_paid_until, now()), now()) + v_add else plan_paid_until end,
         trial_used = trial_used or (p_months > 0 and v_plan.is_trial),
         approved_at = case when p_status = 'APPROVED' then coalesce(approved_at, now()) else approved_at end
   where id = p_store;

  if p_status = 'APPROVED' then
    update profiles set role = case when role = 'customer' then 'seller'::user_role else role end, store_id = p_store
     where id = s.owner_id;
  end if;
  perform log_audit('Super Admin', s.name || ' → ' || p_status || case when p_months > 0
    then ' (+' || case when v_plan.period_days is not null then (v_plan.period_days * p_months) || ' kun' || case when v_plan.price = 0 then ' bepul' else '' end
                       else p_months || ' oy' end || ')' else '' end);
end $$;

-- Oylik to'lov qabul qilindi: sinovdagi do'kon "Oylik"ka o'tadi va ochiladi (bitta amalda, yarim qolmaydi)
create or replace function admin_paid_months(p_store uuid, p_months int) returns void
language plpgsql security definer set search_path = public as $$
declare v_month text;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months is null or p_months not between 1 and 24 then raise exception 'Oy soni 1–24' using errcode = 'P0001'; end if;
  if exists (select 1 from stores s join plans p on p.id = s.plan_id where s.id = p_store and p.is_trial) then
    select id into v_month from plans where not is_trial and not is_custom order by sort limit 1;
    if v_month is null then raise exception 'Oylik tarif topilmadi' using errcode = 'P0001'; end if;
    update stores set plan_id = v_month where id = p_store;
  end if;
  perform admin_set_store_status(p_store, 'APPROVED', p_months);
end $$;

create or replace function admin_change_plan(p_store uuid, p_plan text, p_price int default null, p_products int default null, p_staff int default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  select * into v_plan from plans where id = p_plan;
  if not found then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if v_plan.is_trial and s.plan_id <> p_plan
     and (s.trial_used or exists (select 1 from free_trials where phone = any (trial_phones(s.owner_id, s.phone)))) then
    raise exception 'Bu kafe sinovdan foydalangan' using errcode = 'P0001';
  end if;
  if v_plan.is_custom then
    if p_price is null or p_price not between 0 and 100000000 then raise exception 'Individual narxni kiriting' using errcode = 'P0001'; end if;
    if p_products is null or p_products not between 1 and 100000 then raise exception 'Mahsulot limitini kiriting (1–100 000)' using errcode = 'P0001'; end if;
    if p_staff is null or p_staff not between 0 and 1000 then raise exception 'Xodim limitini kiriting (0–1000)' using errcode = 'P0001'; end if;
  end if;
  update stores set plan_id = p_plan,
         custom_price = case when v_plan.is_custom then p_price end,
         custom_max_products = case when v_plan.is_custom then p_products end,
         custom_max_staff = case when v_plan.is_custom then p_staff end
   where id = p_store;
  perform log_audit('Super Admin', s.name || ': tarif → ' || v_plan.name ||
    case when v_plan.is_custom then ' (' || p_price || ' so''m, ' || p_products || ' mahsulot)' else '' end);
end $$;

revoke all on function uz_phone(text), trial_phones(uuid, text), store_trial_guard() from public, anon, authenticated;
revoke all on function trial_available(text), admin_trial_free(uuid), admin_paid_months(uuid, int),
  admin_set_store_status(uuid, store_status, int), admin_change_plan(uuid, text, int, int, int) from public, anon;
grant execute on function trial_available(text), admin_trial_free(uuid), admin_paid_months(uuid, int),
  admin_set_store_status(uuid, store_status, int), admin_change_plan(uuid, text, int, int, int) to authenticated;

-- Eslatma aynan 24 soat qolganda ketsin (oldin 10 daqiqagacha kechikardi)
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-obuna-eslatma', '* * * * *', 'select public.remind_plans()');
  end if;
exception when others then raise notice 'Jadval qo''yilmadi: %', sqlerrm;
end $$;

-- ===== 032_porsiya_olib_ketish_bonus.sql =====
-- 032: porsiya va qo'shimchalar, olib ketish, doimiy mijozga bonus. Qayta ishga tushirsa ham zarar qilmaydi.

-- 1) Porsiya va qo'shimchalar: [{"name": "Katta", "price": 35000}]
alter table products add column if not exists variants jsonb not null default '[]'::jsonb;
alter table products add column if not exists extras   jsonb not null default '[]'::jsonb;
-- order_items.name — to'liq ("Lavash (Katta) + Pishloq"): chek, panel, kuryer va xabarlarda tanlov doim ko'rinadi
alter table order_items add column if not exists base_name text;
alter table order_items add column if not exists variant   text;
alter table order_items add column if not exists extras    jsonb not null default '[]'::jsonb;

-- 2) Olib ketish
alter table stores add column if not exists pickup_enabled boolean not null default false;
alter table orders add column if not exists pickup boolean not null default false;

-- 3) Bonus: har nechanchi buyurtmaga necha foiz (ikkalasi bo'sh — o'chiq)
alter table stores add column if not exists loyalty_every int;
alter table stores add column if not exists loyalty_pct   int;
alter table orders add column if not exists bonus_pct     int;
alter table stores drop constraint if exists stores_loyalty_chk;
alter table stores add constraint stores_loyalty_chk check (
  (loyalty_every is null and loyalty_pct is null)
  or (loyalty_every is not null and loyalty_pct is not null and loyalty_every between 2 and 50 and loyalty_pct between 1 and 50));
grant update (pickup_enabled, loyalty_every, loyalty_pct) on stores to authenticated;
create index if not exists orders_bonus_idx on orders(store_id, customer_phone, id);

-- Ro'yxatni tekshirib, ortiqcha maydonlarsiz qaytaradi
create or replace function clean_options(p jsonb, p_min int, p_max int, p_low int, p_what text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare e jsonb; r jsonb := '[]'::jsonb; v_name text; v_price int; v_seen text[] := '{}';
begin
  if p is null or jsonb_typeof(p) = 'null' then return r; end if;
  if jsonb_typeof(p) <> 'array' then raise exception '% noto''g''ri yuborildi', p_what using errcode = 'P0001'; end if;
  if jsonb_array_length(p) = 0 then return r; end if;
  if jsonb_array_length(p) < p_min then raise exception '% kamida % ta bo''lsin yoki hammasini olib tashlang', p_what, p_min using errcode = 'P0001'; end if;
  if jsonb_array_length(p) > p_max then raise exception '% ko''pi bilan % ta bo''lsin', p_what, p_max using errcode = 'P0001'; end if;
  for e in select * from jsonb_array_elements(p) loop
    v_name := regexp_replace(trim(coalesce(e->>'name', '')), '\s+', ' ', 'g');
    if char_length(v_name) not between 1 and 40 then raise exception '%: nomi 1–40 belgi bo''lsin', p_what using errcode = 'P0001'; end if;
    if lower(v_name) = any (v_seen) then raise exception '%: "%" ikki marta yozilgan', p_what, v_name using errcode = 'P0001'; end if;
    if coalesce(e->>'price', '') !~ '^[0-9]{1,9}$' or (e->>'price')::int not between p_low and 100000000 then
      raise exception '%: "%" narxini to''g''ri yozing', p_what, v_name using errcode = 'P0001';
    end if;
    v_price := (e->>'price')::int;
    v_seen := v_seen || lower(v_name);
    r := r || jsonb_build_array(jsonb_build_object('name', v_name, 'price', v_price));
  end loop;
  return r;
end $$;

-- Porsiyali taomning asosiy narxi — eng arzon porsiya ("25 000 so'mdan"), eski narx qo'llanmaydi
create or replace function product_options() returns trigger
language plpgsql set search_path = public as $$
begin
  new.variants := clean_options(new.variants, 2, 6, 1, 'Porsiya');
  new.extras   := clean_options(new.extras, 1, 15, 0, 'Qo''shimcha');
  if jsonb_array_length(new.variants) > 0 then
    select min((e->>'price')::int) into new.price from jsonb_array_elements(new.variants) e;
    new.old_price := null;
  end if;
  return new;
end $$;
drop trigger if exists products_options_trg on products;
create trigger products_options_trg before insert or update of variants, extras, price, old_price on products
  for each row execute function product_options();

-- Kuryer olib ketish buyurtmasini umuman ko'rmaydi
drop policy if exists orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = (select auth.uid())
  or courier_id = (select auth.uid())
  or (select is_admin())
  or (status <> 'AWAITING_PAYMENT' and store_id = any ((select my_store_ids())::uuid[]))
  or (status = 'TAYYOR' and not pickup and courier_id is null and store_id = any ((select my_courier_store_ids())::uuid[]))
);

-- Bonus sanog'i: oxirgi (bekor bo'lmagan) bonusdan keyin shu do'konda tugagan buyurtmalar. Tashqaridan chaqirib bo'lmaydi
create or replace function loyalty_count(p_store uuid, p_phone text) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from orders o
   where o.store_id = p_store and o.customer_phone = p_phone and o.status = 'YETKAZILDI'
     and o.id > coalesce((select max(b.id) from orders b where b.store_id = p_store and b.customer_phone = p_phone
                             and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI')), 0)
$$;
revoke all on function loyalty_count(uuid, text) from public, anon, authenticated;

-- Mijozga "yana nechta qoldi". Raqam bo'yicha javob BERILMAYDI: faqat so'ragan odamning o'z qo'lidagi
-- (kuzatish kaliti telefonida turgan yoki o'z hisobidagi) tugagan buyurtmalar sanaladi. Kaliti yo'q odam null oladi.
create or replace function loyalty_status(p_store uuid, p_tokens uuid[] default '{}', p_phone text default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare s record; v_phone text; v_ask text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'); v_from bigint; n int;
begin
  select loyalty_every as every, loyalty_pct as pct into s from stores where id = p_store and status = 'APPROVED';
  if not found or s.every is null then return null; end if;
  if v_ask <> '' then
    v_phone := '+998' || right(v_ask, 9);
  else
    select o.customer_phone into v_phone from orders o
     where o.store_id = p_store and o.status = 'YETKAZILDI' and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid())
     order by o.id desc limit 1;
  end if;
  if v_phone is null or not exists (select 1 from orders o where o.store_id = p_store and o.status = 'YETKAZILDI' and o.customer_phone = v_phone
       and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid())) then
    return json_build_object('every', s.every, 'pct', s.pct, 'left', null);
  end if;
  select coalesce(max(b.id), 0) into v_from from orders b
   where b.store_id = p_store and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
  select count(*) into n from orders o where o.store_id = p_store and o.customer_phone = v_phone and o.status = 'YETKAZILDI' and o.id > v_from
     and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid());
  -- left = 0: hozirgi buyurtma bonusli
  return json_build_object('every', s.every, 'pct', s.pct, 'left', greatest(s.every - 1 - n, 0));
end $$;
revoke all on function loyalty_status(uuid, uuid[], text) from public;
grant execute on function loyalty_status(uuid, uuid[], text) to anon, authenticated;

-- Buyurtma: eski 14 ta kiritmali shakli olib tashlanadi, yangisi eski saytdan kelgan so'rovni ham qabul qiladi
drop function if exists place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text);
create or replace function place_order(p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_uid uuid := auth.uid();
  v_store stores%rowtype;
  v_set settings%rowtype;
  v_km double precision;
  v_dist int;
  v_item jsonb;
  v_prod products%rowtype;
  v_cost int;
  v_qty int;
  v_subtotal int := 0;
  v_cost_total int := 0;
  v_discount int := 0;
  v_delivery int := 0;
  v_service int := 0;
  v_promo promos%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_promo, ''))), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_order_id bigint;
  v_token uuid;
  v_status order_status;
  v_pickup boolean := coalesce(p_pickup, false);
  v_opt jsonb; v_price int; v_name text; v_variant text; v_extras jsonb; v_e text;
  v_bonus int := 0; v_bonus_pct int;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Ismni kiriting' using errcode = 'P0001'; end if;
  -- Olib ketishda manzil so'ralmaydi
  if not v_pickup then
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_mfy, ''))) < 2 then raise exception 'MFY (mahalla) nomini kiriting' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 3 then raise exception 'Manzilni kiriting' using errcode = 'P0001'; end if;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Savat bo''sh' using errcode = 'P0001';
  end if;

  -- Suiiste'moldan himoya: bitta raqamdan ko'p faol / tez-tez buyurtma bo'lmasin
  if (select count(*) from orders where customer_phone = v_phone
        and status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')) >= 3 then
    raise exception 'Bu raqamda 3 ta faol buyurtma bor. Avval ular yetkazilsin.' using errcode = 'P0001';
  end if;
  if (select count(*) from orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Juda ko''p urinish. Birozdan keyin qayta urinib ko''ring.' using errcode = 'P0001';
  end if;

  select * into v_store from stores where id = p_store_id;
  if not found or v_store.status <> 'APPROVED' or coalesce(v_store.plan_paid_until, '-infinity') < now() then
    raise exception 'Do''kon faol emas' using errcode = 'P0001';
  end if;
  if not store_open_at(v_store.schedule, v_store.is_open) then
    raise exception 'Do''kon hozir yopiq' using errcode = 'P0001';
  end if;

  if v_pickup then
    if not v_store.pickup_enabled then raise exception 'Bu kafeda olib ketish yoqilmagan. Yetkazib berishni tanlang' using errcode = 'P0001'; end if;
    -- Buyurtmaga do'konning o'z manzili yoziladi: mijoz shu yerga keladi
    p_lat := v_store.lat; p_lng := v_store.lng; p_region := v_store.region_id; p_district := v_store.district;
    p_mfy := v_store.mfy; p_address := v_store.address; p_landmark := v_store.landmark;
  end if;
  v_km := haversine_km(v_store.lat, v_store.lng, p_lat, p_lng);
  -- Yetkazish narxi faqat shu kafening o'z sozlamasidan olinadi
  if not v_pickup then
  if v_store.delivery_fee is null then
    raise exception 'Bu do''kon yetkazib berishni yoqmagan' using errcode = 'P0001';
  end if;
  select id into v_dist from districts where region_id = p_region and name = trim(p_district);
  if v_dist is null or not exists (select 1 from jsonb_array_elements(v_store.delivery_areas) e where (e->>'district_id')::int = v_dist) then
    raise exception 'Bu kafe %ga yetkazib bermaydi', trim(p_district) using errcode = 'P0001';
  end if;
  if area_fee(v_store.delivery_fee, v_store.delivery_areas, v_dist, p_mfy) is null then
    raise exception 'Bu kafe % mahallasiga yetkazib bermaydi — boshqa kafeni tanlang', trim(p_mfy) using errcode = 'P0001';
  end if;
  end if;

  select * into v_set from settings where id = 1;

  if p_payment = 'TRANSFER' and not exists (select 1 from store_payout where store_id = p_store_id) then
    raise exception 'Bu kafe karta orqali o''tkazmani yoqmagan — naqd pulni tanlang' using errcode = 'P0001';
  end if;
  -- Naqd va kafe kartasiga o'tkazma: buyurtma darhol kafega boradi; Click/Payme — to'lov kutiladi
  v_status := case when p_payment in ('CASH', 'TRANSFER') then 'YANGI'::order_status else 'AWAITING_PAYMENT'::order_status end;

  insert into orders(customer_id, store_id, status, store_name, store_lat, store_lng,
                     customer_name, customer_phone, region_id, district, mfy, address, landmark, comment,
                     cust_lat, cust_lng, distance_km, subtotal, total, payment_method, pickup)
  values (v_uid, v_store.id, v_status, v_store.name, v_store.lat, v_store.lng,
          trim(p_name), v_phone, p_region, trim(p_district), trim(p_mfy), trim(p_address),
          coalesce(trim(p_landmark), ''), coalesce(trim(p_comment), ''),
          p_lat, p_lng, round(v_km::numeric, 2), 0, 0, p_payment, v_pickup)
  returning id, tracking_token into v_order_id, v_token;

  perform set_config('yetkaz.skip_stock_log', '1', true);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
    select * into v_prod from products where id = (v_item->>'product_id')::uuid for update;
    if not found or v_prod.store_id <> v_store.id or not v_prod.is_active then
      raise exception 'Mahsulot topilmadi' using errcode = 'P0001';
    end if;
    if v_prod.stock < v_qty then
      raise exception '"%" uchun zaxirada faqat % ta bor', v_prod.name, v_prod.stock using errcode = 'P0001';
    end if;
    -- Narxni faqat baza hisoblaydi: porsiya va qo'shimchalar nomi bo'yicha taomning o'zidan olinadi
    v_price := v_prod.price; v_name := v_prod.name; v_variant := nullif(trim(coalesce(v_item->>'variant', '')), ''); v_extras := '[]'::jsonb;
    if jsonb_array_length(v_prod.variants) > 0 then
      if v_variant is null then raise exception '"%": porsiyasini tanlang', v_prod.name using errcode = 'P0001'; end if;
      select e into v_opt from jsonb_array_elements(v_prod.variants) e where e->>'name' = v_variant;
      if v_opt is null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001'; end if;
      v_price := (v_opt->>'price')::int;
      v_name := v_name || ' (' || v_variant || ')';
    elsif v_variant is not null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
    end if;
    if coalesce(jsonb_typeof(v_item->'extras'), 'null') = 'array' then
      if jsonb_array_length(v_item->'extras') > 15 then raise exception 'Qo''shimchalar juda ko''p' using errcode = 'P0001'; end if;
      for v_e in select distinct x from jsonb_array_elements_text(v_item->'extras') x loop
        if not exists (select 1 from jsonb_array_elements(v_prod.extras) e where e->>'name' = v_e) then
          raise exception '"%": tanlangan qo''shimcha endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
        end if;
      end loop;
      -- menyudagi tartibda va takrorsiz
      for v_opt in select e from jsonb_array_elements(v_prod.extras) with ordinality t(e, o) where (v_item->'extras') ? (e->>'name') order by o loop
        v_price := v_price + (v_opt->>'price')::int;
        v_name := v_name || ' + ' || (v_opt->>'name');
        v_extras := v_extras || jsonb_build_array(v_opt);
      end loop;
    end if;
    select coalesce(cost_price, 0) into v_cost from product_costs where product_id = v_prod.id;
    v_subtotal := v_subtotal + v_price * v_qty;
    v_cost_total := v_cost_total + coalesce(v_cost, 0) * v_qty;
    insert into order_items(order_id, product_id, name, price, qty, base_name, variant, extras)
    values (v_order_id, v_prod.id, v_name, v_price, v_qty, v_prod.name, v_variant, v_extras);
    update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, 'BAND', v_name || ': -' || v_qty || ' (#' || v_order_id || ')');
  end loop;

  perform set_config('yetkaz.skip_stock_log', '0', true);

  if not v_pickup and v_subtotal < v_store.min_order then
    raise exception 'Bu kafeda eng kam buyurtma % so''m', replace(to_char(v_store.min_order, 'FM999,999,999'), ',', ' ') using errcode = 'P0001';
  end if;

  if v_code is not null then
    select * into v_promo from promos where store_id = v_store.id and code = v_code for update;
    if not found or not v_promo.active or (v_promo.expires_at is not null and v_promo.expires_at < now())
       or (v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses) then
      raise exception 'Promokod yaroqsiz' using errcode = 'P0001';
    end if;
    if v_subtotal < v_promo.min_amount then
      raise exception '% uchun kamida % so''m xarid kerak', v_code, v_promo.min_amount using errcode = 'P0001';
    end if;
    v_discount := round(v_subtotal * v_promo.pct / 100.0);
  end if;

  -- Doimiy mijozga bonus: promokod bilan qo'shilmaydi, kattarog'i olinadi (teng bo'lsa promokod — bonus keyingisiga qoladi)
  if v_store.loyalty_every is not null then
    perform pg_advisory_xact_lock(hashtextextended('bonus:' || v_store.id::text || v_phone, 0));
    if loyalty_count(v_store.id, v_phone) >= v_store.loyalty_every - 1 then
      v_bonus := round(v_subtotal * v_store.loyalty_pct / 100.0);
      if v_bonus > v_discount then v_discount := v_bonus; v_bonus_pct := v_store.loyalty_pct; v_code := null; end if;
    end if;
  end if;
  if v_code is not null then update promos set used_count = used_count + 1 where id = v_promo.id; end if;

  if v_set.service_fee_enabled then v_service := v_set.service_fee_amount; end if;
  -- bepul chegarasi taomlar summasi bo'yicha (chegirmagacha)
  if not v_pickup then v_delivery := store_delivery_fee(v_store.delivery_fee, v_store.free_from, v_store.delivery_areas, v_dist, v_subtotal, p_mfy); end if;

  update orders set subtotal = v_subtotal, discount = v_discount, delivery_fee = v_delivery,
                    service_fee = v_service, total = v_subtotal - v_discount + v_delivery + v_service,
                    promo_code = v_code, bonus_pct = v_bonus_pct
   where id = v_order_id;

  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_events(order_id, status) values (v_order_id, v_status);

  -- Ro'yxatdan o'tgan bo'lsa, ma'lumotlarini profilga saqlab qo'yamiz
  if v_uid is not null then
    update profiles set full_name = trim(p_name), phone = v_phone,
           home_region = case when v_pickup then home_region else p_region end,
           home_district = case when v_pickup then home_district else trim(p_district) end,
           home_mfy = case when v_pickup then home_mfy else trim(p_mfy) end
     where id = v_uid;
  end if;

  perform log_audit(case when v_uid is null then 'Mehmon' else 'Mijoz' end,
                    'Buyurtma #' || v_order_id || ' yaratildi (' || v_store.name || ')');
  return json_build_object('id', v_order_id, 'token', v_token);
end $$;
revoke all on function place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) from public;
grant execute on function place_order(uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) to anon, authenticated;

drop function if exists place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text);
create or replace function place_order_once(p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare r json; v_id bigint;
begin
  if p_key is null then raise exception 'Buyurtma kaliti yo''q' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('key:' || p_key::text, 0));
  select id into v_id from orders where tracking_token = p_key;
  if v_id is not null then return json_build_object('id', v_id, 'token', p_key); end if;

  if jsonb_typeof(p_items) = 'array' then
    if jsonb_array_length(p_items) > 200 then raise exception 'Savatda juda ko''p taom' using errcode = 'P0001'; end if;
    perform 1 from products
      where id in (select (e->>'product_id')::uuid from jsonb_array_elements(p_items) e) and store_id = p_store_id
      order by id for update;
  end if;
  r := place_order(p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup);
  v_id := (r->>'id')::bigint;
  update orders set tracking_token = p_key where id = v_id;
  return json_build_object('id', v_id, 'token', p_key);
end $$;
revoke all on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) from public;
grant execute on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean) to anon, authenticated;

-- Holatlar: olib ketishda Tayyor → Olib ketildi (YETKAZILDI) yoki Kelmadi (RAD_ETILDI, taom pishgan — zaxira qaytmaydi)
create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;

  if is_store_staff(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status = 'YETKAZILDI');
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $$;

create or replace function claim_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or o.status <> 'TAYYOR' or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if not courier_can_take(o.store_id) then
    raise exception 'Bu buyurtma sizga tegishli emas (boshqa kafe yoki hudud)' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $$;

-- Xabarlar: olib ketish buyurtmasi kuryerga bormaydi, tayyor bo'lsa mijozga boradi
create or replace function notify_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed then return new; end if;
  if new.status = 'YANGI' then
    perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status));
  elsif new.status = 'TAYYOR' and new.courier_id is null and not new.pickup then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and (new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR') or (new.pickup and new.status = 'TAYYOR'))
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

create or replace function nag_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare r record; n int := 0;
begin
  for r in select id, status, nag from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '3 minutes')
               or (status = 'YANGI' and nag = 1 and updated_at < now() - interval '7 minutes')
               or (status = 'TAYYOR' and not pickup and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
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

create or replace function push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager')))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event in ('app_ok', 'app_no', 'courier_app', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$$;

drop function if exists order_notify_payload(bigint, text);
create or replace function order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where not o.pickup and p.role = 'courier' and p.telegram_id is not null
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'customer' then
           array(select p.telegram_id from profiles p where p.id = o.customer_id and p.telegram_id is not null
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select p.telegram_id from profiles p where p.id = o.courier_id and p.telegram_id is not null)
         when p_event = 'late' then
           array(select p.telegram_id from profiles p where p.role = 'super_admin' and p.telegram_id is not null)
         else
           array(select distinct p.telegram_id from profiles p join stores s on s.id = o.store_id
                  where p.telegram_id is not null
                    and (p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager')) or (p_event = 'cancelled' and p.id = o.courier_id)))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$$;
revoke all on function order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function order_notify_payload(bigint, text) to service_role;

-- Hisobotda bitta taomning porsiyalari birga sanaladi
create or replace function daily_report_payload(p_day date)
 RETURNS TABLE(store_id uuid, store_name text, delivered integer, cancelled integer, in_progress integer, sales bigint, prev_sales bigint, top_name text, top_qty integer, chats bigint[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  with st as (
    select s.id, s.name,
           array(select distinct pr.telegram_id from profiles pr
                  where pr.telegram_id is not null
                    and (pr.id = s.owner_id or (pr.store_id = s.id and pr.role = 'seller'))) as chats
      from stores s
     where s.status = 'APPROVED' and s.daily_report
       and s.plan_paid_until > now()
       and s.report_sent_on is distinct from p_day
  ),
  o as (
    select o.id, o.store_id, o.status, (o.subtotal - o.discount)::bigint as net,
           (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o join st on st.id = o.store_id
     where o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= (p_day - 1)::timestamp at time zone 'Asia/Tashkent'
       and o.created_at <  (p_day + 1)::timestamp at time zone 'Asia/Tashkent'
  )
  select st.id, st.name,
         count(*) filter (where o.day = p_day and o.status = 'YETKAZILDI')::int,
         count(*) filter (where o.day = p_day and o.status in ('BEKOR', 'RAD_ETILDI'))::int,
         count(*) filter (where o.day = p_day and o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI'))::int,
         coalesce(sum(o.net) filter (where o.day = p_day and o.status = 'YETKAZILDI'), 0)::bigint,
         coalesce(sum(o.net) filter (where o.day = p_day - 1 and o.status = 'YETKAZILDI'), 0)::bigint,
         t.name, t.qty,
         st.chats
    from st
    join o on o.store_id = st.id
    left join lateral (
      select coalesce(i.base_name, i.name) as name, sum(i.qty)::int as qty
        from order_items i join orders x on x.id = i.order_id
       where x.store_id = st.id and x.status = 'YETKAZILDI'
         and (x.created_at at time zone 'Asia/Tashkent')::date = p_day
       group by coalesce(i.base_name, i.name) order by 2 desc, 1 limit 1
    ) t on true
   where cardinality(st.chats) > 0
   group by st.id, st.name, st.chats, t.name, t.qty
  having count(*) filter (where o.day = p_day) > 0
   order by st.name
   limit 2000
$$;

create or replace function store_pro(p_days integer DEFAULT 7)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; v_n int := least(greatest(coalesce(p_days, 7), 1), 7); r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.id, (o.created_at at time zone 'Asia/Tashkent')::date as day, o.subtotal - o.discount as s from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent'))
  select json_build_object(
    'days', (select json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(t.s, 0), 'orders', coalesce(t.n, 0)) order by g.x)
               from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x)
               left join (select day, sum(s)::bigint s, count(*)::int n from d group by day) t on t.day = g.x::date),
    'top', (select coalesce(json_agg(q), '[]'::json) from (
              select coalesce(i.base_name, i.name) as name, sum(i.qty)::int as qty, sum(i.qty * i.price)::bigint as sum from order_items i join d on d.id = i.order_id
               where d.day > v_today - v_n group by coalesce(i.base_name, i.name) order by sum(i.qty) desc, 1 limit 10) q),
    'reviews', (select coalesce(json_agg(w), '[]'::json) from (
              select o.id, o.rating, o.rating_comment as comment, o.customer_name as name, o.created_at as at from orders o
               where o.store_id = v_store and o.rating is not null order by o.created_at desc limit 30) w)
  ) into r;
  return r;
end $$;

create or replace function store_today()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_store uuid;
  v_day date := (now() at time zone 'Asia/Tashkent')::date;
  r json;
begin
  v_store := my_boss_store();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select o.*, (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o
     where o.store_id = v_store and o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= ((v_day - 1)::timestamp at time zone 'Asia/Tashkent')
  )
  select json_build_object(
    'revenue',   coalesce(sum(subtotal - discount) filter (where day = v_day and status = 'YETKAZILDI'), 0),
    'yesterday', coalesce(sum(subtotal - discount) filter (where day = v_day - 1 and status = 'YETKAZILDI'), 0),
    'orders',    count(*) filter (where day = v_day and status not in ('BEKOR','RAD_ETILDI')),
    'delivered', count(*) filter (where day = v_day and status = 'YETKAZILDI'),
    'cancelled', count(*) filter (where day = v_day and status in ('BEKOR','RAD_ETILDI')),
    'top', (select coalesce(json_agg(t), '[]'::json) from (
              select coalesce(i.base_name, i.name) as name, sum(i.qty)::int as qty
                from order_items i join d on d.id = i.order_id
               where d.day = v_day and d.status not in ('BEKOR','RAD_ETILDI')
               group by coalesce(i.base_name, i.name) order by sum(i.qty) desc, 1 limit 3) t)
  ) into r from d;
  return r;
end $$;

-- ===== 033_panellar_vizitka_raqam.sql =====
-- =====================================================================
-- 033: Panellar ajratildi, QR vizitka sharti, do'kon telefoni. 032 dan keyin ishga tushiring
--   PRO (egasi)  — faqat tushum (oxirgi 7 kun) va o'z kartasi
--   Admin        — sozlamalar, jamoa, parollar (o'ziniki ham), promokod, mijozlar; buyurtmani faqat ko'radi
--   Sotuvchi     — buyurtma va taomlar; yangi buyurtma xabari faqat unga. Kod bilan qo'shilgan menejer ham shu
--   Kuryer       — o'zgarmadi
-- Cheklovlar shu yerda (RLS va funksiyalar), ekranning o'zi yetarli emas. Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- ---------- 1. Kim kim ----------
-- Do'kon xodimi: Admin yoki Sotuvchi (egasi bunga kirmaydi)
create or replace function is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = auth.uid() and p.store_id = p_store and p.role = 'manager')
$$;
-- Sotuvchi: "sotuvchi" paneli yoki taklif kodi bilan qo'shilgan menejer (panel bo'sh)
create or replace function is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = auth.uid() and p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin')
$$;
revoke all on function is_store_seller(uuid) from public;
grant execute on function is_store_seller(uuid) to anon, authenticated;
-- Buyurtma va ombor jurnalini o'qiydigan do'konlar: xodimlar. Egasi tushumni store_pro orqali ko'radi
create or replace function my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.store_id), '{}') from profiles p where p.id = auth.uid() and p.store_id is not null and p.role = 'manager'
$$;
-- Admin paneli boshqaradigan do'kon
create or replace function my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = auth.uid() and role = 'manager' and panel = 'admin'
$$;

-- ---------- 2. Jadval ruxsatlari ----------
drop policy if exists products_staff_insert on products;
create policy products_staff_insert on products for insert with check (is_store_seller(store_id));
drop policy if exists products_staff_update on products;
create policy products_staff_update on products for update using (is_store_seller(store_id)) with check (is_store_seller(store_id));
drop policy if exists products_staff_delete on products;
create policy products_staff_delete on products for delete using (is_store_seller(store_id));

drop policy if exists product_costs_staff on product_costs;
create policy product_costs_staff on product_costs for all
  using (is_admin() or exists (select 1 from products p where p.id = product_costs.product_id and is_store_seller(p.store_id)))
  with check (exists (select 1 from products p where p.id = product_costs.product_id and is_store_seller(p.store_id)));

-- Tannarx va foyda do'kon panellarida ko'rsatilmaydi
drop policy if exists order_costs_read on order_costs;
create policy order_costs_read on order_costs for select using ((select is_admin()));

drop policy if exists promos_owner on promos;
create policy promos_owner on promos for all
  using (is_admin() or store_id = (select my_boss_store())) with check (store_id = (select my_boss_store()));

-- Karta: o'qish — egasi va sayt admini, yozish — faqat egasi
drop policy if exists store_payout_rw on store_payout;
drop policy if exists store_payout_read on store_payout;
create policy store_payout_read on store_payout for select using (is_admin() or exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));
drop policy if exists store_payout_add on store_payout;
create policy store_payout_add on store_payout for insert with check (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));
drop policy if exists store_payout_edit on store_payout;
create policy store_payout_edit on store_payout for update using (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));
drop policy if exists store_payout_off on store_payout;
create policy store_payout_off on store_payout for delete using (exists (select 1 from stores s where s.id = store_payout.store_id and s.owner_id = auth.uid()));

do $$ begin
  if to_regclass('storage.objects') is null then return; end if;
  drop policy if exists images_staff_update on storage.objects;
  create policy images_staff_update on storage.objects for update to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = public.auth_store_id()::text and public.is_store_staff(public.auth_store_id()));
  drop policy if exists images_staff_delete on storage.objects;
  create policy images_staff_delete on storage.objects for delete to authenticated
    using (bucket_id = 'images' and (storage.foldername(name))[1] = public.auth_store_id()::text and public.is_store_staff(public.auth_store_id()));
end $$;

-- ---------- 3. Buyurtma: faqat sotuvchi ----------

create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status = 'YETKAZILDI');
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

create or replace function confirm_call(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status <> 'YANGI' then raise exception 'Buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update orders set call_checked_at = now(), call_checked_by = auth.uid(), call_checked_name = v_name where id = p_order_id;
  perform log_audit('Do''kon', '#' || p_order_id || ': mijoz bilan gaplashdi — ' || coalesce(v_name, ''));
  perform set_order_status(p_order_id, 'TASDIQLANDI');
end $function$;

create or replace function flag_fake_order(p_order_id bigint)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_reason text := 'Buyurtma telefon orqali tasdiqlanmadi';
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from phone_flags where order_id = p_order_id) then
    return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', true);
  end if;
  if o.payment_status <> 'PENDING' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;

  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by) values (o.customer_phone, o.customer_name, o.store_id, o.id, auth.uid());
  update orders set status = 'RAD_ETILDI', reject_reason = v_reason where id = p_order_id;
  -- taom hali tayyor bo'lmagan: zaxira qaytadi. Tayyor yoki yo'lda — taom pishgan, qaytmaydi
  if o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') then perform restock_order(p_order_id); end if;
  insert into order_events(order_id, status, note) values (p_order_id, 'RAD_ETILDI', v_reason);
  perform log_audit('Do''kon', '#' || p_order_id || ': ' || o.status || ' → soxta buyurtma deb belgilandi');
  if o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI'));
  end if;
  return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', false);
end $function$;

create or replace function store_need_calls(p_store uuid)
 RETURNS bigint[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when is_store_seller(p_store)
    then array(select o.id from orders o where o.store_id = p_store and o.status = 'YANGI' and order_needs_call(o)) else '{}'::bigint[] end
$function$;


-- Yangi buyurtma xabari — faqat sotuvchiga; kuryer arizasi — Adminga; tarif va ariza javobi — egasiga

create or replace function push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin')
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin')
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

create or replace function order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where not o.pickup and p.role = 'courier' and p.telegram_id is not null
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'customer' then
           array(select p.telegram_id from profiles p where p.id = o.customer_id and p.telegram_id is not null
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select p.telegram_id from profiles p where p.id = o.courier_id and p.telegram_id is not null)
         when p_event = 'late' then
           array(select p.telegram_id from profiles p where p.role = 'super_admin' and p.telegram_id is not null)
         else
           array(select distinct p.telegram_id from profiles p join stores s on s.id = o.store_id
                  where p.telegram_id is not null
                    and ((p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin') or (p_event = 'cancelled' and p.id = o.courier_id)))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;


-- ---------- 4. PRO: faqat oxirgi 7 kun tushumi ----------
drop function if exists store_stats(date, date);
drop function if exists store_today();

create or replace function store_pro(p_days int default 7) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select (o.created_at at time zone 'Asia/Tashkent')::date as day, sum(o.subtotal - o.discount)::bigint as s, count(*)::int as n from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent') group by 1)
  select json_build_object(
    'days', json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(d.s, 0), 'orders', coalesce(d.n, 0)) order by g.x),
    'total', coalesce(sum(d.s), 0), 'orders', coalesce(sum(d.n), 0)) into r
    from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x) left join d on d.day = g.x::date;
  return r;
end $$;

-- ---------- 5. Admin: mijozlar, izohlar, qora ro'yxat ----------

create or replace function store_customers()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; r json;
begin
  v_store := my_boss_store(); -- faqat Admin paneli
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select coalesce(json_agg(c order by c.orders desc, c.last_at desc), '[]'::json) into r
    from (select o.customer_phone as phone,
                 (array_agg(o.customer_name order by o.created_at desc))[1] as name,
                 count(*)::int as orders, sum(o.subtotal - o.discount)::bigint as total, max(o.created_at) as last_at
            from orders o
           where o.store_id = v_store and o.status = 'YETKAZILDI'
           group by o.customer_phone
           order by count(*) desc, max(o.created_at) desc
           limit 200) c;
  return r;
end $function$;

create or replace function store_reviews() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid := my_boss_store();
begin
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select coalesce(json_agg(w), '[]'::json) from (
    select o.id, o.rating, o.rating_comment as comment, o.customer_name as name, o.created_at as at from orders o
     where o.store_id = v_store and o.rating is not null order by o.created_at desc limit 30) w);
end $$;
revoke all on function store_reviews() from public, anon;
grant execute on function store_reviews() to authenticated;

create or replace function blacklist(p_all boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; r json;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    v_store := my_boss_store(); -- faqat Admin paneli
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  select coalesce(json_agg(x order by x.last_at desc), '[]'::json) into r from (
    select f.phone, (array_agg(f.customer_name order by f.created_at desc))[1] as name,
           count(*)::int as marks, max(f.created_at) as last_at,
           case when (select count(distinct a.store_id) from phone_flags a where a.phone = f.phone) >= 2 then 'all'
                when exists (select 1 from phone_flags b where b.phone = f.phone and (p_all or b.store_id = v_store) group by b.store_id having count(*) >= 2) then 'store' end as blocked,
           case when p_all then (select string_agg(t.n, ', ' order by t.n) from (select s.name || ' × ' || count(*) as n from phone_flags c join stores s on s.id = c.store_id where c.phone = f.phone group by s.id, s.name) t) end as stores
      from phone_flags f where p_all or f.store_id = v_store
     group by f.phone order by max(f.created_at) desc limit 500) x;
  return r;
end $function$;

create or replace function unflag_phone(p_phone text, p_all boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; n int;
begin
  if p_all then
    if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  else
    v_store := my_boss_store(); -- faqat Admin paneli
    if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  end if;
  delete from phone_flags where phone = p_phone and (p_all or store_id = v_store);
  get diagnostics n = row_count;
  if n > 0 then perform log_audit(case when p_all then 'Super Admin' else 'Do''kon' end, 'Qora ro''yxatdan chiqarildi: •••' || right(p_phone, 4) || ' (' || n || ' ta belgi)'); end if;
  return n;
end $function$;


-- ---------- 6. Parollar ----------
-- Ichki funksiya: kim chaqirishi pastdagi ikkitasida tekshiriladi, tashqaridan chaqirib bo'lmaydi
create or replace function panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s stores%rowtype; v_owner boolean := p_owner; v_id uuid; v_mail text; r record; v_name text;
begin
  select * into s from stores where id = p_store;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if p_panel is null or p_panel not in ('admin', 'sotuvchi', 'kuryer') then raise exception 'Panel tanlanmagan' using errcode = 'P0001'; end if;
  v_name := case p_panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' else 'Kuryer' end;
  if char_length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 or p_password !~ '[0-9]' or p_password !~ '[^0-9[:space:][:punct:]]' then
    raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', v_name using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('panel' || s.id));
  -- Har panelniki boshqacha bo'lsin. Egasining paroli bilan faqat egasi chaqirganda solishtiriladi (admin uni taxmin qilib topa olmasin)
  for r in select u.encrypted_password as h, p.panel from auth.users u join profiles p on p.id = u.id
            where (p.store_id = s.id and p.panel is not null and p.panel <> p_panel and (v_owner or p.panel <> 'admin' or p.id = auth.uid()))
               or (v_owner and p.id = s.owner_id) loop
    if coalesce(r.h, '') <> '' and extensions.crypt(p_password, r.h) = r.h then
      raise exception '% paroli % paroli bilan bir xil bo''lmasin', v_name, case r.panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' when 'kuryer' then 'Kuryer' else 'PRO' end using errcode = 'P0001';
    end if;
  end loop;

  v_mail := panel_email(s.id, p_panel);
  select id into v_id from profiles where store_id = s.id and panel = p_panel;
  -- shu nomni oldindan egallab olgan begona hisob bo'lsa — o'chiriladi, ruxsat unga o'tmaydi
  delete from auth.users u where u.email = v_mail and u.id is distinct from v_id;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name, 'own_password', '1'), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
    update profiles set role = case when p_panel = 'kuryer' then 'courier'::user_role else 'manager'::user_role end,
           store_id = s.id, region_id = s.region_id, panel = p_panel, full_name = v_name, phone = s.phone, password_set_at = now() where id = v_id;
    if not found then raise exception 'Panel hisobi ochilmadi' using errcode = 'P0001'; end if;
  else
    update auth.users set email = v_mail, encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $function$;

revoke all on function panel_password_core(uuid, text, text, boolean) from public, anon, authenticated;

-- Admin — uchala panel (o'ziniki ham). Egasi — faqat Admin parolini tiklaydi (admin unutsa do'kon qulflanib qolmasin)
create or replace function set_panel_password(p_panel text, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare v_store uuid := my_boss_store(); v_own uuid;
begin
  if v_store is not null then perform panel_password_core(v_store, p_panel, p_password, false); return; end if;
  select id into v_own from stores where owner_id = auth.uid();
  if v_own is null then raise exception 'Faqat Admin paneli uchun' using errcode = 'P0001'; end if;
  if p_panel is distinct from 'admin' then raise exception 'Bu parolni Admin paneli o''zgartiradi' using errcode = 'P0001'; end if;
  perform panel_password_core(v_own, 'admin', p_password, true);
end $$;

-- Ariza bilan birga: egasi uchala parolni bir marta, panel hisoblari hali yo'q paytda qo'yadi
create or replace function set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from stores where owner_id = auth.uid();
  if v is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if exists (select 1 from profiles where store_id = v and panel is not null) then
    raise exception 'Parollar qo''yilgan. Ularni Admin paneli o''zgartiradi' using errcode = 'P0001';
  end if;
  perform panel_password_core(v, 'admin', p_admin, true);
  perform panel_password_core(v, 'sotuvchi', p_sotuvchi, true);
  perform panel_password_core(v, 'kuryer', p_kuryer, true);
end $$;

-- ---------- 7. Ariza: QR vizitka sharti (faqat bepul sinovda) ----------
alter table stores add column if not exists card_agreed_at timestamptz; -- "har zakazga vizitka qo'shaman" roziligi vaqti
drop function if exists register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text);

create or replace function register_store(p_name text, p_category text, p_description text, p_plan text, p_region text, p_district text, p_address text, p_landmark text, p_phone text, p_lat double precision, p_lng double precision, p_schedule jsonb, p_delivery_fee integer, p_free_from integer, p_areas jsonb, p_min_order integer, p_prep integer, p_logo text, p_banner text, p_storefront text, p_license text, p_mfy text default '', p_card_agreed boolean default false, p_need_courier boolean default false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_trial boolean; v_id uuid; v_slug text; v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from stores where owner_id = auth.uid()) then
    raise exception 'Sizda allaqachon kafe arizasi bor' using errcode = 'P0001';
  end if;
  -- panel yoki xodim hisobidan ochilsa, u bir vaqtda ham xodim, ham ega bo'lib qolardi
  if exists (select 1 from profiles where id = auth.uid() and role in ('manager', 'courier')) then
    raise exception 'Siz do''kon xodimi hisobidasiz. Do''kon ochish uchun chiqib, o''z raqamingiz bilan kiring' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Kafe nomini kiriting (2–80 belgi)' using errcode = 'P0001'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from plans where id = p_plan and is_custom) then
    raise exception 'Individual tarif uchun Telegramda @ozodbekvaliyevv ga yozing' using errcode = 'P0001';
  end if;
  select is_trial into v_trial from plans where id = p_plan;
  if v_trial and not coalesce(p_card_agreed, false) then
    raise exception 'Bepul sinov uchun QR vizitka shartini belgilang' using errcode = 'P0001';
  end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman yoki shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = trim(p_district)) then
    raise exception 'Tuman yoki shaharni ro''yxatdan tanlang' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_mfy, ''))) not between 2 and 120 then raise exception 'Mahallani (MFY) tanlang' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 5 then raise exception 'Ko''cha va uy raqamini aniq yozing' using errcode = 'P0001'; end if;
  -- O'zbekiston chegarasi (taxminiy to'rtburchak) — noto'g'ri nuqtani to'xtatadi
  if p_lat is null or p_lng is null or p_lat not between 37.1 and 45.6 or p_lng not between 55.9 and 73.2 then
    raise exception 'Kafe joyini xaritada belgilang (O''zbekiston hududida)' using errcode = 'P0001';
  end if;
  if p_min_order is null or p_min_order not between 0 and 1000000 then raise exception 'Eng kam buyurtma 0–1 000 000 so''m' using errcode = 'P0001'; end if;
  if p_prep is not null and p_prep not between 5 and 180 then raise exception 'Tayyorlash vaqti 5–180 daqiqa' using errcode = 'P0001'; end if;
  if p_delivery_fee is not null and p_delivery_fee not between 0 and 200000 then raise exception 'Yetkazish narxi 0–200 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_free_from, 0) <> 0 and p_free_from not between 1000 and 10000000 then raise exception 'Bepul yetkazish summasi kamida 1 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_banner, '') = '' then raise exception 'Muqova suratini yuklang' using errcode = 'P0001'; end if;
  if coalesce(p_storefront, '') = '' then raise exception 'Kafe kirish suratini yuklang — mijozlar va kuryer shu bilan topadi' using errcode = 'P0001'; end if;
  -- Guvohnoma endi talab qilinmaydi; eski ilova yuborsa — faqat o'z papkasidagi fayl qabul qilinadi
  if coalesce(p_license, '') <> '' and p_license not like auth.uid()::text || '/%' then
    raise exception 'Hujjat fayli noto''g''ri' using errcode = 'P0001';
  end if;

  v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe');
  while exists (select 1 from stores where slug = v_slug) loop
    v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe') || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into stores(owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone,
                     lat, lng, schedule, delivery_fee, free_from, delivery_areas, min_order, prep_minutes,
                     logo_url, banner_url, storefront_url, plan_id, status, card_agreed_at, needs_courier)
  values (auth.uid(), v_slug, trim(p_name), p_category, left(trim(coalesce(p_description, '')), 300), p_region, trim(p_district), trim(p_mfy),
          trim(p_address), coalesce(trim(p_landmark), ''), v_phone, p_lat, p_lng, p_schedule, p_delivery_fee, nullif(p_free_from, 0), coalesce(p_areas, '[]'::jsonb), p_min_order, p_prep,
          nullif(p_logo, ''), p_banner, p_storefront, p_plan, 'PENDING', case when v_trial then now() end, coalesce(p_need_courier, false))
  returning id into v_id;
  if coalesce(p_license, '') <> '' then
    insert into store_docs(store_id, license_path) values (v_id, p_license);
  end if;

  perform log_audit('Ariza', 'Yangi kafe arizasi: ' || trim(p_name));
  return v_id;
end $function$;

revoke all on function register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function register_store(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, int, int, jsonb, int, int, text, text, text, text, text, boolean, boolean) to authenticated;

-- ---------- 8. Do'kon telefoni bo'sh yoki chala qolmasin (mijoz shunga qo'ng'iroq qiladi) ----------
create or replace function store_phone_check() returns trigger
language plpgsql set search_path = public as $$
begin
  -- hisob o'chirilganda do'kon yopiladi va raqami tozalanadi (016)
  if new.phone is distinct from old.phone and new.phone !~ '^\+998[0-9]{9}$' and not (new.phone = '' and new.status = 'BLOCKED') then
    raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists stores_phone_trg on stores;
create trigger stores_phone_trg before update of phone on stores for each row execute function store_phone_check();

-- ===== 034_telegram_start.sql =====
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

-- ===== 035_uzluksiz_qongiroq.sql =====
-- =====================================================================
-- 035: Uzluksiz qo'ng'iroq va ishga tushirish xavfsizligi. 034 dan keyin ishga tushiring
--   1) Qabul qilinmagan buyurtma har 15 soniyada qayta xabar beradi (sayt yopiq bo'lsa ham): sotuvchiga — yangi, kuryerga — tayyor
--   2) 10 daqiqa javob bo'lmasa sayt adminiga, 30 daqiqada buyurtma o'zi yopiladi: mijoz abadiy kutib qolmaydi, zaxira qaytadi
--   3) Bitta internet manzilidan soxta buyurtma to'foni to'xtatiladi
--   4) Har kuni zaxira nusxa (yopiq papka), eski texnik yozuvlar tozalanadi
--   5) "Sinab ko'rish" va "telefon ulanganmi" uchun funksiyalar
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

-- ---------- 1. Qo'ng'iroq ----------
-- Telegramdagi takroriy xabar: keyingisi kelganda oldingisi o'chadi, chat to'lib ketmaydi
create table if not exists tg_rings (
  order_id   bigint not null references orders(id) on delete cascade,
  chat_id    bigint not null,
  message_id bigint not null,
  created_at timestamptz not null default now(),
  primary key (order_id, chat_id)
);
alter table tg_rings enable row level security; -- siyosat yo'q: brauzer ko'rmaydi
revoke all on tg_rings from anon, authenticated;
grant all on tg_rings to service_role;

-- Hozir jiringlashi kerak bo'lganlar: har do'kondan eng ko'p kutgani va nechta kutayotgani.
-- Birinchi daqiqalarda har 15 soniyada, keyin daqiqasiga bir marta
create or replace function ring_list() returns table(order_id bigint, kind text, since timestamptz, cnt int)
language sql stable security definer set search_path = public as $$
  with w as (
    select o.id, o.store_id, case o.status when 'YANGI' then 'new' else 'ready' end as kind,
           coalesce((select max(e.created_at) from order_events e where e.order_id = o.id and e.status = o.status), o.created_at) as since
      from orders o
     where o.status = 'YANGI' or (o.status = 'TAYYOR' and not o.pickup and o.courier_id is null))
  select distinct on (w.store_id, w.kind) w.id, w.kind, w.since, (count(*) over (partition by w.store_id, w.kind))::int
    from w
   where w.since < now() - interval '12 seconds'
     and (w.since > now() - case w.kind when 'new' then interval '10 minutes' else interval '5 minutes' end
          or (w.since > now() - case w.kind when 'new' then interval '31 minutes' else interval '20 minutes' end and extract(second from now()) < 15))
   order by w.store_id, w.kind, w.since
$$;

-- Qabul qilingan buyurtmalarning takroriy xabari: chatdan olib tashlanadi
create or replace function ring_stale() returns table(order_id bigint, chat_id bigint, message_id bigint)
language sql stable security definer set search_path = public as $$
  select r.order_id, r.chat_id, r.message_id from tg_rings r join orders o on o.id = r.order_id
   where not (o.status = 'YANGI' or (o.status = 'TAYYOR' and not o.pickup and o.courier_id is null)) limit 200
$$;

create or replace function ring_orders() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ring_list()) or exists (select 1 from ring_stale()) then
    perform notify_call('{"event":"ring"}'::jsonb);
  end if;
end $$;

-- ---------- 2. Javobsiz buyurtma ----------
create or replace function nag_orders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id, status, nag, payment_status from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '10 minutes')
               or (status = 'YANGI' and nag >= 1 and updated_at < now() - interval '20 minutes')
               or (status = 'TAYYOR' and not pickup and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
            order by id limit 100 for update skip locked loop
    if r.status = 'YANGI' and r.nag = 0 then
      perform notify_call(jsonb_build_object('event', 'late', 'order_id', r.id, 'status', r.status));
      update orders set nag = 1 where id = r.id;
    elsif r.status = 'YANGI' then
      -- 30 daqiqa javob yo'q: yopiladi, mijozga xabar boradi, taom zaxiraga qaytadi
      update orders set status = 'RAD_ETILDI', reject_reason = 'Do''kon 30 daqiqa ichida javob bermadi',
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform restock_order(r.id);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', 'Do''kon 30 daqiqa ichida javob bermadi');
      perform log_audit('YETKAZ', '#' || r.id || ': 30 daqiqa javobsiz qoldi — yopildi');
    else
      perform notify_call(jsonb_build_object('event', 'nocourier', 'order_id', r.id, 'status', r.status));
      update orders set nag = 10 where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- 3. Soxta buyurtma to'foni ----------
create table if not exists order_ips (
  order_id   bigint primary key references orders(id) on delete cascade,
  ip         text not null, -- ochiq manzil emas, faqat izi (hash)
  created_at timestamptz not null default now()
);
create index if not exists order_ips_idx on order_ips(ip, created_at);
alter table order_ips enable row level security;
revoke all on order_ips from anon, authenticated;

create or replace function request_ip() returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare h json := nullif(current_setting('request.headers', true), '')::json; v text;
begin
  v := coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(trim(split_part(h->>'x-forwarded-for', ',', 1)), ''));
  return case when v is null then null else encode(sha256(convert_to('yetkaz:' || v, 'utf8')), 'hex') end;
exception when others then return null;
end $$;

-- Mobil internetda ko'p odam bitta manzildan chiqadi: chegara oddiy mijozga tegmaydigan qilib qo'yilgan
create or replace function order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI') >= 8
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 40 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists orders_flood_trg on orders;
create trigger orders_flood_trg after insert on orders for each row execute function order_flood_guard();

-- ---------- 4. Zaxira va tozalash ----------
do $$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets(id, name, public) values ('zaxira', 'zaxira', false) on conflict (id) do nothing;
  drop policy if exists zaxira_admin_read on storage.objects;
  create policy zaxira_admin_read on storage.objects for select to authenticated
    using (bucket_id = 'zaxira' and (storage.foldername(name))[1] = 'malumot' and (select public.is_super_admin()));
end $$;

-- Zaxiraga kiradigan jadvallar (o'zgarmas ro'yxatlar va maxfiy kalitlar kirmaydi)
create or replace function backup_tables() returns text[]
language sql stable security definer set search_path = public as $$
  select array_agg(c.relname::text order by c.relname) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname not in ('districts', 'mahallas', 'regions', 'notify_config', 'tg_codes', 'tg_rings', 'order_ips', 'push_devices', 'push_orders', 'find_attempts')
$$;
create or replace function backup_rows(p_table text, p_from int, p_size int) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not (p_table = any (backup_tables())) then raise exception 'jadval yo''q'; end if;
  execute format('select coalesce(json_agg(t), ''[]'') from (select * from public.%I order by 1, 2 limit $1 offset $2) t', p_table) into r using p_size, p_from;
  return r;
end $$;
-- Kirish hisoblari (parol emas, uning izi): do'konlar tiklangach o'z paroli bilan kira oladi. Faqat server papkasiga
create or replace function backup_users() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  return (select coalesce(json_agg(json_build_object('id', u.id, 'email', u.email, 'encrypted_password', u.encrypted_password, 'raw_user_meta_data', u.raw_user_meta_data, 'created_at', u.created_at)), '[]') from auth.users u);
end $$;

create or replace function clean_old_logs() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $$;

-- ---------- 5. Xodim: "eshitiladimi?" ----------
create or replace function alert_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('push', (select count(*) from push_devices where user_id = auth.uid()), 'tg', (select count(*) from tg_links where user_id = auth.uid()))
$$;

-- Admin paneli: nechta sotuvchi va kuryerga xabar yetadi
create or replace function store_alerts() returns json
language sql stable security definer set search_path = public as $$
  with p as (select id, role from profiles where store_id = my_boss_store() and (role = 'courier' or (role = 'manager' and panel is distinct from 'admin'))),
       ok as (select p.role from p where exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id))
  select json_build_object('seller', (select count(*) from ok where role = 'manager'), 'courier', (select count(*) from ok where role = 'courier'))
$$;

create table if not exists alert_tests (user_id uuid primary key references profiles(id) on delete cascade, at timestamptz not null default now());
alter table alert_tests enable row level security;
revoke all on alert_tests from anon, authenticated;
create or replace function alert_test() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and role in ('manager', 'courier', 'seller', 'super_admin')) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from alert_tests where user_id = auth.uid() and at > now() - interval '20 seconds') then raise exception 'Sinov yuborildi. Yana sinash uchun 20 soniya kuting' using errcode = 'P0001'; end if;
  insert into alert_tests(user_id) values (auth.uid()) on conflict (user_id) do update set at = now();
  perform notify_call(jsonb_build_object('event', 'test', 'user_id', auth.uid()));
end $$;

-- ---------- Ruxsatlar va jadval ----------
revoke all on function ring_list(), ring_stale(), ring_orders(), nag_orders(), request_ip(), order_flood_guard(), backup_tables(), backup_rows(text, int, int), backup_users(), clean_old_logs()
  from public, anon, authenticated;
grant execute on function ring_list(), ring_stale(), backup_tables(), backup_rows(text, int, int), backup_users() to service_role;
revoke all on function alert_state(), store_alerts(), alert_test() from public, anon;
grant execute on function alert_state(), store_alerts(), alert_test() to authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-qongiroq', '15 seconds', 'select public.ring_orders()');
    perform cron.schedule('yetkaz-tozalash', '20 22 * * *', 'select public.clean_old_logs()');
    perform cron.schedule('yetkaz-zaxira', '30 21 * * *', $c$select public.notify_call('{"event":"backup"}'::jsonb, 'zaxira')$c$);
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;

-- ===== 036_aniq_manzil.sql =====
-- =====================================================================
-- 036: Aniq manzil va ishga tushish oldidan himoya
-- 1) Uy raqamisiz (va mo'ljalsiz) buyurtma ham, do'kon ham qabul qilinmaydi
-- 2) Buyurtma berish kirgan odamning ismi va raqamini almashtirib yubormaydi
-- 3) To'lanmay tashlab ketilgan onlayn buyurtma 1 soatda yopiladi, taom qaytadi
-- 4) Unutilgan eski buyurtma mijozning raqamini abadiy band qilib qo'ymaydi
-- 5) Bitta hisob rasm omborini to'ldirib qo'ya olmaydi
-- Ko'p marta ishga tushirsa ham zarar qilmaydi
-- =====================================================================

-- ---------- 1. Manzil ----------
create or replace function address_exact(p_address text, p_landmark text) returns boolean
language sql immutable set search_path = public as $$
  select char_length(trim(coalesce(p_address, ''))) >= 3 and (p_address ~ '[0-9]' or char_length(trim(coalesce(p_landmark, ''))) >= 5)
$$;
create or replace function address_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'orders' then
    if new.pickup then return new; end if;
  elsif tg_op = 'UPDATE' then
    -- hisob o'chirilganda manzil tozalanadi (016); o'zgarmagan eski manzil saqlashga xalaqit bermaydi
    if new.address is not distinct from old.address or new.status = 'BLOCKED' then return new; end if;
  end if;
  if not address_exact(new.address, new.landmark) then
    raise exception 'Uy raqamini yozing. Raqami yo''q bo''lsa, mo''ljalni yozing (masalan: 5-maktab orqasida)' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function address_guard() from public, anon, authenticated;
drop trigger if exists orders_address_trg on orders;
create trigger orders_address_trg before insert on orders for each row execute function address_guard();
drop trigger if exists stores_address_trg on stores;
create trigger stores_address_trg before insert or update of address on stores for each row execute function address_guard();

-- ---------- 2 va 4. Buyurtma funksiyasidagi ikki joy ----------
do $yk$
declare f text := pg_get_functiondef('place_order(uuid,jsonb,double precision,double precision,text,text,text,text,text,text,text,text,payment_method,text,boolean)'::regprocedure); g text;
begin
  if f like '%-- 036%' then return; end if;
  g := replace(f, 'update profiles set full_name = trim(p_name), phone = v_phone,',
    '-- 036: boshqa odamga buyurtma berilsa, o''z ismi va raqami almashmaydi; sotuvchi va egasiniki umuman tegilmaydi
    update profiles set full_name = coalesce(nullif(trim(full_name), ''''), trim(p_name)), phone = coalesce(nullif(phone, ''''), v_phone),');
  if g = f then raise exception '036: profil joyi topilmadi'; end if; f := g;
  g := replace(f, 'where id = v_uid;', 'where id = v_uid and role = ''customer'';');
  if g = f then raise exception '036: profil sharti topilmadi'; end if; f := g;
  g := replace(f, '''TAYYORLANMOQDA'',''TAYYOR'',''ON_THE_WAY'')) >= 3', '''TAYYORLANMOQDA'',''TAYYOR'',''ON_THE_WAY'') and created_at > now() - interval ''12 hours'') >= 3');
  if g = f then raise exception '036: faol buyurtma joyi topilmadi'; end if;
  execute g;
end $yk$;

-- ---------- 3. To'lanmagan onlayn buyurtma ----------
create or replace function drop_unpaid() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from orders o where status = 'AWAITING_PAYMENT' and payment_status = 'PENDING' and created_at < now() - interval '1 hour'
            -- to'lov tizimida boshlangan to'lov bo'lsa, uning javobi kutiladi (ko'pi bilan 13 soat)
            and (created_at < now() - interval '13 hours' or not exists (select 1 from payments p where p.order_id = o.id))
            order by id limit 200 for update skip locked loop
    update orders set status = 'BEKOR' where id = r.id;
    perform restock_order(r.id);
    insert into order_events(order_id, status, note) values (r.id, 'BEKOR', 'Vaqtida to''lanmadi');
    perform log_audit('YETKAZ', '#' || r.id || ': vaqtida to''lanmadi — yopildi');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function drop_unpaid() from public, anon, authenticated;

-- ---------- 5. Rasm ombori: ariza va avatar papkasida bir odamga ko'pi bilan 40 ta fayl ----------
create or replace function my_upload_room(p_folder text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return (select count(*) from storage.objects where bucket_id = 'images' and name like p_folder || '/' || auth.uid()::text || '/%') < 40;
end $$;
revoke all on function my_upload_room(text) from public, anon;
grant execute on function my_upload_room(text) to authenticated;
do $$ begin
  drop policy if exists images_avatar_write on storage.objects;
  create policy images_avatar_write on storage.objects for insert to authenticated
    with check (bucket_id = 'images' and (storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = auth.uid()::text and public.my_upload_room('avatars'));
  drop policy if exists images_app_write on storage.objects;
  create policy images_app_write on storage.objects for insert to authenticated
    with check (bucket_id = 'images' and (storage.foldername(name))[1] = 'applications' and (storage.foldername(name))[2] = auth.uid()::text and public.my_upload_room('applications'));
end $$;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-tolanmagan', '*/10 * * * *', 'select public.drop_unpaid()');
  end if;
end $$;
notify pgrst, 'reload schema';

-- ===== 037_ommaga_chiqish.sql =====
-- =====================================================================
-- 037. Ommaga chiqish oldidan tekshiruvda topilgan kamchiliklar
--  1) Kuryer yo'q / javob bermayapti: zakaz osilib qolmaydi (do'kon o'zi yetkazadi, kuryer almashadi)
--  2) Mijoz eshikda olmasa: kuryer ham, do'kon ham "olmadi" deb yopadi
--  3) Panel paroli almashsa: eski telefon darhol yopiladi, zakaz xabari ham bormaydi
--  4) Mobil internet: bitta manzildan chiqadigan ko'p mijoz to'silib qolmaydi
--  5) Telefon soati noto'g'ri bo'lsa ham kafe "yopiq" ko'rinmaydi (server vaqti)
--  6) Saytdagi xatolar jurnali
--  7) Tezlik: indekslar va ruxsat qoidalari
-- Qayta ishga tushirsa ham xavfsiz.
-- =====================================================================

-- ---------- 1–2. Buyurtma holati ----------
create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

create or replace function notify_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed then return new; end if;
  if new.status = 'YANGI' then
    perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status));
  elsif new.status = 'TAYYOR' and new.courier_id is null and not new.pickup then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and (new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR') or (new.pickup and new.status = 'TAYYOR'))
     -- eshikda olmagan mijozga "kafe qabul qila olmadi" degan xabar ketmasin
     and not (new.status = 'RAD_ETILDI' and old.status = 'ON_THE_WAY')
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

create or replace function release_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := auth_role() = 'courier' and o.courier_id = auth.uid();
  if not coalesce(v_me, false) and not coalesce(is_store_seller(o.store_id), false) then
    raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001';
  end if;
  if o.pickup or o.status not in ('TAYYOR', 'ON_THE_WAY') or (o.status = 'TAYYOR' and o.courier_id is null) then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set status = 'TAYYOR', courier_id = null, courier_name = null, courier_phone = null, nag = 0 where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', v_note); -- shu vaqtdan boshqa kuryerlarga yana jiringlaydi
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $$;
revoke all on function release_order(bigint) from public, anon;
grant execute on function release_order(bigint) to authenticated;

-- ---------- 3. Parol almashsa eski kirish darhol yopiladi ----------
-- Panel hisobining kirish belgisi parol almashishidan oldin olingan bo'lsa — hech narsa ko'rmaydi (avval 1 soatgacha ishlab turardi)
create or replace function live_uid() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := auth.uid(); v_iat numeric;
begin
  if v is null then return null; end if;
  begin v_iat := (nullif(current_setting('request.jwt.claims', true), '')::json->>'iat')::numeric; exception when others then return v; end;
  if v_iat is not null and exists (select 1 from profiles where id = v and panel is not null and password_set_at is not null and v_iat < floor(extract(epoch from password_set_at)) - 2) then return null; end if;
  return v;
end $$;

create or replace function auth_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = live_uid()
$$;

create or replace function auth_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select p.store_id from profiles p
   where p.id = live_uid()
     and (p.role in ('seller', 'manager')
          or (p.role = 'super_admin' and exists (select 1 from stores s where s.id = p.store_id and s.owner_id = p.id)))
$$;

create or replace function is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin')
$$;

create or replace function is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager')
$$;

create or replace function my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.store_id), '{}') from profiles p where p.id = live_uid() and p.store_id is not null and p.role = 'manager'
$$;

create or replace function my_courier_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id), '{}') from profiles me join stores s
      on s.id = me.store_id or (me.store_id is null and s.region_id = me.region_id and store_needs_platform_courier(s.id))
   where me.id = live_uid() and me.role = 'courier'
$$;

create or replace function my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = live_uid() and role = 'manager' and panel = 'admin'
$$;

create or replace function courier_can_take(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles me where me.id = live_uid() and me.role = 'courier' and (
    me.store_id = p_store
    or (me.store_id is null and me.region_id = store_region(p_store) and store_needs_platform_courier(p_store))))
$$;

create or replace function panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s stores%rowtype; v_owner boolean := p_owner; v_id uuid; v_mail text; r record; v_name text;
begin
  select * into s from stores where id = p_store;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if p_panel is null or p_panel not in ('admin', 'sotuvchi', 'kuryer') then raise exception 'Panel tanlanmagan' using errcode = 'P0001'; end if;
  v_name := case p_panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' else 'Kuryer' end;
  if char_length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 or p_password !~ '[0-9]' or p_password !~ '[^0-9[:space:][:punct:]]' then
    raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', v_name using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('panel' || s.id));
  -- Har panelniki boshqacha bo'lsin. Egasining paroli bilan faqat egasi chaqirganda solishtiriladi (admin uni taxmin qilib topa olmasin)
  for r in select u.encrypted_password as h, p.panel from auth.users u join profiles p on p.id = u.id
            where (p.store_id = s.id and p.panel is not null and p.panel <> p_panel and (v_owner or p.panel <> 'admin' or p.id = auth.uid()))
               or (v_owner and p.id = s.owner_id) loop
    if coalesce(r.h, '') <> '' and extensions.crypt(p_password, r.h) = r.h then
      raise exception '% paroli % paroli bilan bir xil bo''lmasin', v_name, case r.panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' when 'kuryer' then 'Kuryer' else 'PRO' end using errcode = 'P0001';
    end if;
  end loop;

  v_mail := panel_email(s.id, p_panel);
  select id into v_id from profiles where store_id = s.id and panel = p_panel;
  -- shu nomni oldindan egallab olgan begona hisob bo'lsa — o'chiriladi, ruxsat unga o'tmaydi
  delete from auth.users u where u.email = v_mail and u.id is distinct from v_id;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name, 'own_password', '1'), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
    update profiles set role = case when p_panel = 'kuryer' then 'courier'::user_role else 'manager'::user_role end,
           store_id = s.id, region_id = s.region_id, panel = p_panel, full_name = v_name, phone = s.phone, password_set_at = now() where id = v_id;
    if not found then raise exception 'Panel hisobi ochilmadi' using errcode = 'P0001'; end if;
  else
    update auth.users set email = v_mail, encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
    -- eski xodimning telefoniga va Telegramiga endi zakaz (mijoz raqami, manzili) bormaydi
    delete from push_devices where user_id = v_id;
    delete from tg_links where user_id = v_id;
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $function$;

-- ---------- 4. Soxta zakaz to'foni ----------
create or replace function order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    -- bitta do'konda 8 ta, hamma do'konda 25 ta hali qabul qilinmagan zakaz; qabul qilingani haqiqiy hisoblanadi
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI' and o.store_id = new.store_id) >= 8
       or (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status in ('YANGI', 'AWAITING_PAYMENT')) >= 25
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;

-- ---------- 5. Server vaqti ----------
create or replace function app_boot() returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'now',       floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'settings',  (select to_jsonb(s) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;

-- ---------- 6. Saytdagi xatolar ----------
create table if not exists client_errors (
  id bigint generated always as identity primary key,
  day date not null default (now() at time zone 'Asia/Tashkent')::date,
  hash text not null,
  msg text not null,
  stack text not null default '',
  page text not null default '',
  device text not null default '',
  n int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (day, hash)
);
alter table client_errors enable row level security;
revoke all on client_errors from anon, authenticated;
grant select, delete on client_errors to authenticated;
drop policy if exists client_errors_admin on client_errors;
create policy client_errors_admin on client_errors for all to authenticated using ((select is_super_admin())) with check ((select is_super_admin()));

-- Mehmon ham yubora oladi, lekin: qisqa matn, raqamlar yashiriladi, kuniga ko'pi bilan 200 xil xato
create or replace function log_client_error(p_msg text, p_stack text default '', p_page text default '', p_device text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_msg text := regexp_replace(left(coalesce(p_msg, ''), 300), '[0-9]{7,}', '#', 'g'); v_page text := left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 60);
        v_day date := (now() at time zone 'Asia/Tashkent')::date; v_hash text;
begin
  if char_length(trim(v_msg)) < 3 then return; end if;
  v_hash := md5(v_msg || '|' || v_page);
  update client_errors set n = least(n + 1, 1000000), last_at = now() where day = v_day and hash = v_hash;
  if found then return; end if;
  if (select count(*) from client_errors where day = v_day) >= 200 then return; end if;
  insert into client_errors(day, hash, msg, stack, page, device)
  values (v_day, v_hash, v_msg, regexp_replace(left(coalesce(p_stack, ''), 1200), '[0-9]{7,}', '#', 'g'), v_page, left(coalesce(p_device, ''), 160))
  on conflict (day, hash) do update set n = client_errors.n + 1, last_at = now();
end $$;
revoke all on function log_client_error(text, text, text, text) from public;
grant execute on function log_client_error(text, text, text, text) to anon, authenticated;

create or replace function clean_old_logs() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from client_errors where last_at < now() - interval '30 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $$;

-- ---------- 7. Tezlik ----------
drop index if exists orders_phone_idx; -- orders_phone_time_idx bilan bir xil
create index if not exists courier_applications_user_idx on courier_applications(user_id);
create index if not exists courier_applications_region_idx on courier_applications(region_id);
create index if not exists favorites_store_idx on favorites(store_id);
create index if not exists orders_region_idx on orders(region_id);
create index if not exists orders_call_by_idx on orders(call_checked_by) where call_checked_by is not null;
create index if not exists phone_flags_by_idx on phone_flags(flagged_by);
create index if not exists profiles_region_idx on profiles(region_id) where region_id is not null;
create index if not exists profiles_home_region_idx on profiles(home_region) where home_region is not null;
create index if not exists saved_addresses_region_idx on saved_addresses(region_id);
create index if not exists store_invites_used_idx on store_invites(used_by) where used_by is not null;
create index if not exists stores_plan_idx on stores(plan_id);

-- Qoidada "kim kirgan" har qatorda emas, so'rovda bir marta hisoblanadi
do $$
declare r record; q text; c text; f constant text := '(select auth.uid())';
begin
  for r in select * from pg_policies where schemaname = 'public' and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'auth\.uid\(\)' loop
    -- eskisi o'ralgan bo'lsa tegilmaydi
    q := case when r.qual ~* 'select auth\.uid\(\)' then r.qual else replace(r.qual, 'auth.uid()', f) end;
    c := case when r.with_check ~* 'select auth\.uid\(\)' then r.with_check else replace(r.with_check, 'auth.uid()', f) end;
    if q is distinct from r.qual or c is distinct from r.with_check then
      execute format('alter policy %I on public.%I', r.policyname, r.tablename) || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || c || ')', '');
    end if;
  end loop;
end $$;

-- Xodim funksiyalari tashqariga (hisobsiz odamga) yopiq
do $$ begin
  revoke all on function live_uid() from public;
  grant execute on function live_uid() to anon, authenticated, service_role;
end $$;
notify pgrst, 'reload schema';

-- ===== 038_taom_soni_otkazma_unutilgan.sql =====
-- =====================================================================
-- YETKAZ 038: taom soni har kuni yangilanadi, kartaga o'tkazma himoyasi, unutilgan zakazlar
-- Qayta ishga tushirsa ham buzilmaydi.
-- =====================================================================

-- 1. TAOM SONI ---------------------------------------------------------
-- KUNLIK — har kuni 05:00 da (Toshkent) daily_stock ga qaytadi; CHEKSIZ — sanalmaydi; QOLDIQ — ombordagi son, o'zi to'lmaydi
alter table products add column if not exists stock_mode text not null default 'KUNLIK' check (stock_mode in ('KUNLIK', 'CHEKSIZ', 'QOLDIQ'));
alter table products add column if not exists daily_stock int check (daily_stock between 1 and 1000000);
alter table products add column if not exists stock_day date;

-- Ish kuni 05:00 da almashadi: tunda ishlaydigan kafe soat 00:00 da "yangilanib" qolmaydi
create or replace function work_day(p timestamptz default now()) returns date
language sql stable set search_path = public as $$ select ((p at time zone 'Asia/Tashkent') - interval '5 hours')::date $$;

create or replace function product_stock_mode() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.stock_mode = 'KUNLIK' then
      if new.daily_stock is not null then new.stock := new.daily_stock;
      elsif new.stock > 0 then new.daily_stock := new.stock;
      else new.stock_mode := 'QOLDIQ'; end if;
    end if;
    new.stock_day := work_day();
  elsif new.stock_mode = 'KUNLIK' then
    if new.daily_stock is null then raise exception 'Har kuni nechta bo''lishini yozing' using errcode = 'P0001'; end if;
    if old.stock_mode <> 'KUNLIK' then
      if new.stock = old.stock then new.stock := new.daily_stock; end if;
      new.stock_day := work_day();
    elsif new.daily_stock is distinct from old.daily_stock and old.daily_stock is not null and new.stock = old.stock then
      -- bugun sotilgani hisobda qoladi
      new.stock := greatest(0, old.stock + new.daily_stock - old.daily_stock);
    end if;
  end if;
  if new.stock_mode <> 'KUNLIK' then new.daily_stock := null; end if;
  -- Cheksiz taomda son hech qachon kamaymaydi: hamma eski tekshiruv (stock > 0) o'zgarishsiz ishlaydi
  if new.stock_mode = 'CHEKSIZ' then new.stock := 9999; end if;
  return new;
end $$;
drop trigger if exists products_mode_trg on products;

-- Oldingi taomlar: do'kon mahsuloti — ombor qoldig'i, taom — shu kungi soni har kuni
update products p set stock_mode = case when p.stock > 0 and s.category <> 'Do‘kon' then 'KUNLIK' else 'QOLDIQ' end,
       daily_stock = case when p.stock > 0 and s.category <> 'Do‘kon' then p.stock end, stock_day = work_day()
  from stores s where s.id = p.store_id and p.stock_mode = 'KUNLIK' and p.daily_stock is null;

create trigger products_mode_trg before insert or update of stock, stock_mode, daily_stock on products
  for each row execute function product_stock_mode();

create or replace function refill_products() returns int
language plpgsql security definer set search_path = public as $$
declare n int; v_day date := work_day();
begin
  perform set_config('yetkaz.skip_stock_log', '1', true);
  update products set stock = coalesce(daily_stock, stock), sold_out = false, stock_day = v_day
   where stock_mode in ('KUNLIK', 'CHEKSIZ') and stock_day < v_day;
  get diagnostics n = row_count;
  perform set_config('yetkaz.skip_stock_log', '0', true);
  return n;
end $$;

-- Kechagi zakaz bugun yopilsa, bugungi yangi songa qo'shilib ketmasin
create or replace function restock_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_store uuid; v_day date;
begin
  select store_id, work_day(created_at) into v_store, v_day from orders where id = p_order_id;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, name, qty from order_items where order_id = p_order_id and product_id is not null order by product_id loop
    update products set stock = stock + r.qty where id = r.product_id and stock_mode <> 'CHEKSIZ' and not (stock_mode = 'KUNLIK' and stock_day > v_day);
    if found then
      insert into inventory_logs(store_id, type, text) values (v_store, 'QAYTIM', r.name || ': +' || r.qty || ' (#' || p_order_id || ')');
    end if;
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
end $$;

-- 2. KARTAGA O'TKAZMA ---------------------------------------------------
alter table orders add column if not exists transfer_at timestamptz;     -- mijoz "Pulni o'tkazdim" dedi
alter table orders add column if not exists transfer_no_at timestamptz;  -- kafe "Pul tushmagan" dedi
alter table orders add column if not exists transfer_ok_at timestamptz;  -- kafe "Pul tushdi" dedi
alter table orders add column if not exists status_at timestamptz;       -- hozirgi holat qachon boshlangan
alter table orders add column if not exists stuck_nag smallint not null default 0;
alter table orders add column if not exists auto_closed boolean not null default false;
update orders set status_at = updated_at where status_at is null;
alter table orders alter column status_at set default now();

create or replace function orders_state() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now(); new.stuck_nag := 0;
    if new.status in ('BEKOR', 'RAD_ETILDI') and new.payment_method = 'TRANSFER' and new.transfer_at is not null and new.payment_status = 'PENDING' then
      new.payment_status := 'REFUND_NEEDED';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_state_trg on orders;
create trigger orders_state_trg before update of status on orders for each row execute function orders_state();

create or replace function orders_refund_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_call(jsonb_build_object('event', 'refund', 'order_id', new.id, 'status', new.status));
  return new;
end $$;
drop trigger if exists orders_refund_trg on orders;
create trigger orders_refund_trg after update on orders for each row
  when (new.payment_method = 'TRANSFER' and new.payment_status = 'REFUND_NEEDED' and old.payment_status is distinct from new.payment_status)
  execute function orders_refund_notify();

-- Mijoz: "Pulni o'tkazdim". Yopilgan zakazda ham (3 kun) aytishi mumkin: qaytarish kerak bo'lib turadi
create or replace function customer_transferred(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_closed boolean;
begin
  select * into o from orders where tracking_token = p_token for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.transfer_at is not null and o.transfer_no_at is null then return; end if; -- ikki marta bosildi
  v_closed := o.status in ('BEKOR', 'RAD_ETILDI');
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'PENDING' or o.transfer_no_at is not null
     or not (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
             or (v_closed and o.status_at > now() - interval '3 days' and exists (select 1 from order_events where order_id = o.id and status = 'TASDIQLANDI'))) then
    raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001';
  end if;
  update orders set transfer_at = now(), payment_status = case when v_closed then 'REFUND_NEEDED'::payment_status else payment_status end where id = o.id;
  perform log_audit('Mijoz', '#' || o.id || ': pulni o''tkazdim dedi');
  if not v_closed then perform notify_call(jsonb_build_object('event', 'paid', 'order_id', o.id, 'status', o.status)); end if;
end $$;

-- Sotuvchi: pul tushdi / tushmagan / mijozga qaytardim
create or replace function store_transfer(p_order_id bigint, p_act text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.payment_method = 'TRANSFER' and p_act = 'keldi' and o.payment_status = 'PENDING' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then
    update orders set payment_status = 'PAID', transfer_at = coalesce(transfer_at, now()), transfer_no_at = null, transfer_ok_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'kelmadi' and o.transfer_at is not null and o.transfer_no_at is null and o.transfer_ok_at is null and o.payment_status in ('PENDING', 'REFUND_NEEDED') then
    update orders set payment_status = 'PENDING', transfer_no_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'qaytardi' and o.payment_status = 'REFUND_NEEDED' then
    update orders set payment_status = 'REFUNDED' where id = o.id;
  else
    raise exception 'Bu buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001';
  end if;
  perform log_audit('Do''kon', '#' || o.id || ': ' || case p_act when 'keldi' then 'pul kartaga tushdi' when 'kelmadi' then 'pul tushmagan dedi' else 'pul mijozga qaytarildi' end);
end $$;

create or replace function track_order(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- kafe kartasi faqat shu buyurtma egasiga va faqat kafe qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select nullif(s.phone, '') from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

-- 3. UNUTILGAN ZAKAZ -----------------------------------------------------
-- Shu holatda qancha tursa "unutilgan" hisoblanadi (daqiqa). Sayt ham shu qoidani ko'rsatadi: lib/stuck.ts
create or replace function stuck_minutes(p_status order_status, p_pickup boolean, p_courier uuid, p_prep int) returns int
language sql immutable set search_path = public as $$
  select case p_status when 'TASDIQLANDI' then 10
                       when 'TAYYORLANMOQDA' then coalesce(p_prep, 30) + 10
                       when 'TAYYOR' then case when p_pickup then 60 when p_courier is null then 15 else 20 end
                       when 'ON_THE_WAY' then 60 end
$$;

-- Har daqiqada: 3 martagacha eslatma (15 daqiqada bir), 12 soatda natijasiz zakaz yopiladi
create or replace function nag_stuck() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  for r in select id, status, status_at from orders
            where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
              and (status_at < now() - interval '12 hours'
                   or (stuck_nag < 3 and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes) + 15 * stuck_nag)))
            order by status_at limit 100 for update skip locked loop
    if r.status_at < now() - interval '12 hours' then
      -- Taom berilgan-berilmagani noma'lum: mijozga "rad etildi" xabari ketmaydi, taom soni qaytmaydi. Sotuvchi 7 kun ichida "yetkazilgan edi" deya oladi
      perform set_config('yetkaz.quiet', '1', true);
      update orders set status = 'RAD_ETILDI', reject_reason = v_why, auto_closed = true,
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform set_config('yetkaz.quiet', '0', true);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', v_why);
      perform log_audit('YETKAZ', '#' || r.id || ': ' || r.status || ' — 12 soat natijasiz, yopildi');
    else
      update orders set stuck_nag = stuck_nag + 1 where id = r.id;
      perform notify_call(jsonb_build_object('event', 'stuck', 'order_id', r.id, 'status', r.status));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function fix_auto_closed(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if not o.auto_closed or o.status <> 'RAD_ETILDI' or o.status_at < now() - interval '7 days' or o.payment_status = 'REFUNDED' then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  perform set_config('yetkaz.quiet', '1', true);
  update orders set status = 'YETKAZILDI', reject_reason = null, auto_closed = false, payment_status = 'PAID' where id = o.id;
  perform set_config('yetkaz.quiet', '0', true);
  insert into order_events(order_id, status, note) values (o.id, 'YETKAZILDI', 'Keyin belgilandi');
  perform log_audit('Do''kon', '#' || o.id || ': yetkazilgan edi deb belgilandi');
end $$;

create or replace function notify_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed or current_setting('yetkaz.quiet', true) = '1' then return new; end if;
  if new.status = 'YANGI' then
    perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status));
  elsif new.status = 'TAYYOR' and new.courier_id is null and not new.pickup then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and (new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR') or (new.pickup and new.status = 'TAYYOR'))
     -- eshikda olmagan mijozga "kafe qabul qila olmadi" degan xabar ketmasin
     and not (new.status = 'RAD_ETILDI' and old.status = 'ON_THE_WAY')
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

create or replace function push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and p.panel is distinct from 'admin')
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin')
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

create or replace function order_counts(p_store uuid default null) returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')),
    'done',   count(*) filter (where status in ('YETKAZILDI','BEKOR','RAD_ETILDI')),
    'unpaid', count(*) filter (where status = 'AWAITING_PAYMENT'),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'stuck',  count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes))),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date)
  )
  from orders where p_store is null or store_id = p_store
$$;

create index if not exists orders_stuck_idx on orders(status_at) where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY');

revoke all on function refill_products(), nag_stuck(), orders_refund_notify(), customer_transferred(uuid), store_transfer(bigint, text), fix_auto_closed(bigint), restock_order(bigint) from public, anon, authenticated;
grant execute on function customer_transferred(uuid) to anon, authenticated;
grant execute on function store_transfer(bigint, text), fix_auto_closed(bigint) to authenticated;
grant execute on function stuck_minutes(order_status, boolean, uuid, int), work_day(timestamptz) to anon, authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-taom-soni', '0,10,20 0 * * *', 'select public.refill_products()'); -- 05:00, 05:10, 05:20 Toshkent
    perform cron.schedule('yetkaz-unutilgan', '* * * * *', 'select public.nag_stuck()');
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;

-- ===== 039_sinchiklab_tekshiruv.sql =====
-- =====================================================================
-- YETKAZ 039: birma-bir tekshiruvda topilgan xatolar
-- Qayta ishga tushirsa ham buzilmaydi.
-- =====================================================================

-- 1. Kartaga o'tkazma: taom yetkazildi degani pul tushdi degani emas. "Pul tushdi" bosilmaguncha to'lanmagan bo'lib turadi
-- 2. Kuryer olgan yoki almashgan paytdan "unutilgan" muddati qaytadan sanaladi
create or replace function orders_state() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now(); new.stuck_nag := 0;
    if new.payment_method = 'TRANSFER' and new.transfer_ok_at is null then
      if new.status = 'YETKAZILDI' then new.payment_status := 'PENDING';
      elsif new.status in ('BEKOR', 'RAD_ETILDI') and new.transfer_at is not null and new.transfer_no_at is null and new.payment_status = 'PENDING' then new.payment_status := 'REFUND_NEEDED';
      end if;
    end if;
  elsif new.courier_id is distinct from old.courier_id then
    new.status_at := now(); new.stuck_nag := 0;
  end if;
  return new;
end $$;
drop trigger if exists orders_state_trg on orders;
create trigger orders_state_trg before update of status, courier_id on orders for each row execute function orders_state();

create or replace function customer_transferred(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_closed boolean;
begin
  select * into o from orders where tracking_token = p_token for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.transfer_at is not null and o.transfer_no_at is null then return; end if; -- ikki marta bosildi
  v_closed := o.status in ('BEKOR', 'RAD_ETILDI');
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'PENDING' or o.transfer_no_at is not null
     or not (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
             or (o.status = 'YETKAZILDI' and o.status_at > now() - interval '7 days')
             or (v_closed and o.status_at > now() - interval '3 days' and exists (select 1 from order_events where order_id = o.id and status = 'TASDIQLANDI'))) then
    raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001';
  end if;
  update orders set transfer_at = now(), payment_status = case when v_closed then 'REFUND_NEEDED'::payment_status else payment_status end where id = o.id;
  perform log_audit('Mijoz', '#' || o.id || ': pulni o''tkazdim dedi');
  if not v_closed then perform notify_call(jsonb_build_object('event', 'paid', 'order_id', o.id, 'status', o.status)); end if;
end $$;

create or replace function store_transfer(p_order_id bigint, p_act text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.payment_method = 'TRANSFER' and p_act = 'keldi' and o.payment_status = 'PENDING' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI') then
    update orders set payment_status = 'PAID', transfer_at = coalesce(transfer_at, now()), transfer_no_at = null, transfer_ok_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'kelmadi' and o.transfer_at is not null and o.transfer_no_at is null and o.transfer_ok_at is null and o.payment_status in ('PENDING', 'REFUND_NEEDED') then
    update orders set payment_status = 'PENDING', transfer_no_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'qaytardi' and o.payment_status = 'REFUND_NEEDED' then
    update orders set payment_status = 'REFUNDED' where id = o.id;
  else
    raise exception 'Bu buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001';
  end if;
  perform log_audit('Do''kon', '#' || o.id || ': ' || case p_act when 'keldi' then 'pul kartaga tushdi' when 'kelmadi' then 'pul tushmagan dedi' else 'pul mijozga qaytarildi' end);
end $$;

create or replace function track_order(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- kafe kartasi faqat shu buyurtma egasiga va faqat kafe qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select nullif(s.phone, '') from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

create or replace function order_counts(p_store uuid default null) returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY')),
    'done',   count(*) filter (where status in ('YETKAZILDI','BEKOR','RAD_ETILDI')),
    'unpaid', count(*) filter (where status = 'AWAITING_PAYMENT'),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'owed',   count(*) filter (where status = 'YETKAZILDI' and payment_method = 'TRANSFER' and payment_status = 'PENDING' and status_at > now() - interval '7 days'),
    'stuck',  count(*) filter (where status in ('TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes))),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date)
  )
  from orders where p_store is null or store_id = p_store
$$;

-- 3. Kuryer tugmani ikki marta bossa, o'ziga "boshqa kuryer olgan" chiqmasin
create or replace function claim_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if found and o.courier_id = me.id and o.status in ('TAYYOR', 'ON_THE_WAY') then return; end if; -- ikki marta bosildi: allaqachon sizniki
  if not found or o.status <> 'TAYYOR' or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if not courier_can_take(o.store_id) then
    raise exception 'Bu buyurtma sizga tegishli emas (boshqa kafe yoki hudud)' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $$;

-- ===== 040_sotuvchi_qabul.sql =====
-- =====================================================================
-- YETKAZ 040: sotuvchi ham buyurtma qabulini vaqtincha to'xtata oladi
-- Sotuvchi yopsa, ertalab 05:00 da (Toshkent) o'zi ochiladi: unutib qo'yilmaydi. Admin paneli yopganini sotuvchi ocholmaydi.
-- =====================================================================
alter table stores add column if not exists paused_at timestamptz; -- faqat sotuvchi yopgan bo'lsa to'ladi

create or replace function stores_pause() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.is_open is distinct from old.is_open or new.paused_at is distinct from old.paused_at then
    new.paused_at := case when new.is_open then null
                          when current_setting('yetkaz.sotuvchi', true) = '1' then now()
                          when new.is_open is distinct from old.is_open then null
                          else old.paused_at end;
  end if;
  return new;
end $$;
drop trigger if exists stores_pause_trg on stores;
create trigger stores_pause_trg before update on stores for each row execute function stores_pause();

create or replace function seller_set_open(p_open boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype;
begin
  select st.* into s from stores st join profiles p on p.store_id = st.id where p.id = auth.uid() for update of st;
  if not found or p_open is null or not coalesce(is_store_seller(s.id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if s.is_open = p_open then return; end if;
  if p_open and s.paused_at is null then raise exception 'Do''konni Admin paneli yopgan. Uni o''sha yerdan ochadi' using errcode = 'P0001'; end if;
  perform set_config('yetkaz.sotuvchi', '1', true);
  update stores set is_open = p_open where id = s.id;
  perform set_config('yetkaz.sotuvchi', '0', true);
  perform log_audit('Do''kon', s.name || ': sotuvchi buyurtma qabulini ' || case when p_open then 'yoqdi' else 'to''xtatdi' end);
end $$;

create or replace function reopen_paused() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update stores set is_open = true where not is_open and paused_at is not null and work_day(paused_at) < work_day();
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function seller_set_open(boolean), reopen_paused() from public, anon, authenticated;
grant execute on function seller_set_open(boolean) to authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-qabul', '1,11,21 0 * * *', 'select public.reopen_paused()'); -- 05:01, 05:11, 05:21 Toshkent
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;

-- ===== 041_sinov_10_va_qr.sql =====
-- =====================================================================
-- YETKAZ 041: bepul sinov faqat 10 ta do'konga, hamma do'konga QR shartlari
-- Qayta ishga tushirsa ham buzilmaydi.
-- =====================================================================

-- 1. BEPUL JOYLAR. Hisob shu yangilanishdan boshlanadi: undan oldingi sinov do'konlari kirmaydi
alter table settings add column if not exists trial_slots int not null default 10 check (trial_slots between 0 and 10000);
alter table settings add column if not exists trial_since timestamptz not null default now();
update plans set description = '7 kun to‘liq ishlab ko‘ring, to‘lovsiz. Bitta raqamga 1 marta. Joylar soni cheklangan.'
 where id = 'TRIAL' and description = '7 kun to‘liq ishlab ko‘ring, to‘lovsiz. Bitta raqamga 1 marta.';

-- Bitta do'kon ikki raqam yozadi (egasi va kafe telefoni) — bitta joy hisoblanadi. O'chirilgan do'kon ham joyni band qiladi
create or replace function trial_left(p_except uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, s.trial_slots - (select count(distinct coalesce(f.store_id::text, f.phone)) from free_trials f
                                       where f.used_at >= s.trial_since and f.store_id is distinct from p_except))::int
    from settings s where s.id = 1
$$;

-- Joy faqat admin tasdiqlaganda band bo'ladi. Panel ham, Telegram bot ham shu yerdan o'tadi; ikki tasdiq bir vaqtda bo'lsa navbat bilan
create or replace function trial_slot_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('trial_slots', 0));
  if coalesce(trial_left(new.store_id), 0) < 1 then
    raise exception 'Bepul sinov joylari tugagan. Do''konni oylik tarif bilan oching' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists free_trials_slot_trg on free_trials;
create trigger free_trials_slot_trg before insert on free_trials for each row execute function trial_slot_guard();

create or replace function store_trial_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plans where id = new.plan_id and is_trial) then
    if exists (select 1 from free_trials where phone = any (trial_phones(new.owner_id, new.phone))) then
      raise exception 'Bu raqam bilan bepul sinov ishlatilgan. “Oylik” tarifni tanlang' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' and coalesce(trial_left(), 0) < 1 then
      raise exception 'Bepul sinov joylari tugagan. “Oylik” tarifni tanlang' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- Joy qolmagan bo'lsa admin oynasi oylik to'lovni so'raydi
create or replace function admin_trial_free(p_store uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store;
  if not found then return false; end if;
  return not s.trial_used and trial_left(p_store) > 0 and not exists (select 1 from free_trials where phone = any (trial_phones(s.owner_id, s.phone)));
end $$;

create or replace function app_boot() returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'now',       floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'settings',  (select to_jsonb(s) || jsonb_build_object('trial_left', trial_left()) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;

-- 2. QR SHARTLARI: bepul va oylik tarifda bir xil
do $yk$
declare v_oid oid; f text; g text;
begin
  select oid into v_oid from pg_proc where proname = 'register_store' and pronamespace = 'public'::regnamespace and prosrc like '%p_card_agreed%';
  if v_oid is null then raise exception '041: register_store topilmadi'; end if;
  f := pg_get_functiondef(v_oid);
  if f like '%-- 041%' then return; end if;
  g := replace(f, 'if v_trial and not coalesce(p_card_agreed, false) then', 'if not coalesce(p_card_agreed, false) then -- 041: hamma tarifda');
  if g = f then raise exception '041: rozilik sharti topilmadi'; end if; f := g;
  g := replace(f, 'Bepul sinov uchun QR vizitka shartini belgilang', 'Do''''kon shartlariga rozilikni belgilang. Belgi ko''''rinmasa, sahifani yangilang');
  if g = f then raise exception '041: rozilik matni topilmadi'; end if; f := g;
  g := replace(f, 'case when v_trial then now() end', 'now()');
  if g = f then raise exception '041: rozilik vaqti topilmadi'; end if;
  execute g;
end $yk$;

-- Do'kon admini "chiqardim" deb belgilaydi: joy — eshik va kassa, stol — har stol, vizitka — 500 ta
alter table stores add column if not exists qr_done text[] not null default '{}';
create or replace function store_qr_done(p_key text, p_done boolean) returns text[]
language plpgsql security definer set search_path = public as $$
declare v_store uuid := my_boss_store(); r text[];
begin
  if v_store is null then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_key is null or p_key not in ('joy', 'stol', 'vizitka') then raise exception 'Noto''g''ri belgi' using errcode = 'P0001'; end if;
  update stores set qr_done = case when p_done then array(select distinct x from unnest(qr_done || p_key) x order by x) else array_remove(qr_done, p_key) end
   where id = v_store returning qr_done into r;
  return r;
end $$;

revoke all on function trial_left(uuid), trial_slot_guard(), store_trial_guard(), store_qr_done(text, boolean) from public, anon, authenticated;
grant execute on function trial_left(uuid) to anon, authenticated;
grant execute on function store_qr_done(text, boolean) to authenticated;

-- ===== 042_qr_manzil_abadiy.sql =====
-- YETKAZ 042: har do'konning QR manzili yagona va abadiy.
-- Do'kon o'chirilsa ham manzili boshqasiga berilmaydi, chop etilgan QR hech qachon begona do'konga olib bormaydi.
create table if not exists store_slugs (
  slug       text primary key,
  store_id   uuid not null,
  created_at timestamptz not null default now()
);
alter table store_slugs enable row level security;
revoke all on store_slugs from public, anon, authenticated;
insert into store_slugs(slug, store_id) select slug, id from stores on conflict (slug) do nothing;

create or replace function store_slug_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_base text; v_slug text; n int := 1;
begin
  if tg_op = 'UPDATE' then
    if new.slug is distinct from old.slug then
      raise exception 'Do''kon manzili o''zgarmaydi: chop etilgan QR kodlar shunga bog''langan' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- bir xil nomli ikki do'kon bir vaqtda ochilsa, navbat bilan
  perform pg_advisory_xact_lock(hashtextextended('store_slugs', 0));
  -- zaxiradan tiklash: o'z manzili o'zida qoladi
  if exists (select 1 from store_slugs where slug = new.slug and store_id = new.id) then return new; end if;
  -- 40 belgigacha: manzil qisqa bo'lsa QR katakchalari yirik chiqadi
  v_base := coalesce(nullif(trim(both '-' from left(slugify(coalesce(new.slug, new.name)), 40)), ''), 'kafe');
  v_slug := v_base;
  while exists (select 1 from store_slugs where slug = v_slug) or exists (select 1 from stores where slug = v_slug) loop
    n := n + 1; v_slug := v_base || '-' || n;
  end loop;
  new.slug := v_slug;
  insert into store_slugs(slug, store_id) values (v_slug, new.id);
  return new;
end $$;
drop trigger if exists stores_slug_guard on stores;
create trigger stores_slug_guard before insert or update of slug on stores for each row execute function store_slug_guard();
revoke all on function store_slug_guard() from public, anon, authenticated;

-- ariza funksiyasi nomni o'zi bermaydi: yagona manzilni yuqoridagi qoida tanlaydi
do $yk$
declare v_oid oid; f text; g text;
begin
  select oid into v_oid from pg_proc where proname = 'register_store' and pronamespace = 'public'::regnamespace and prosrc like '%p_card_agreed%';
  if v_oid is null then raise exception '042: register_store topilmadi'; end if;
  f := pg_get_functiondef(v_oid);
  if f like '%-- 042%' then return; end if;
  g := regexp_replace(f, '  while exists \(select 1 from stores where slug = v_slug\) loop.*?end loop;', '  -- 042: yagona manzilni store_slug_guard tanlaydi');
  if g = f then raise exception '042: manzil qatori topilmadi'; end if;
  execute g;
end $yk$;

-- ===== 043_admin_zakaz_xabari.sql =====
-- YETKAZ 043: yangi zakaz xabari do'konning Admin paneliga ham boradi (telefon xabari va Telegram).
-- Adminga bir marta keladi; qabul qilinguncha har 15 soniyada takrorlash faqat Sotuvchida qoladi.
create or replace function order_just_new(p_order bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select o.status = 'YANGI' and coalesce((select max(e.created_at) from order_events e where e.order_id = o.id and e.status = 'YANGI'), o.created_at) > now() - interval '11 seconds'
    from orders o where o.id = p_order
$$;
revoke all on function order_just_new(bigint) from public, anon, authenticated;

do $yk$
declare v text; f text; g text;
begin
  foreach v in array array['push_targets(text,bigint,uuid)', 'order_notify_payload(bigint,text)'] loop
    f := pg_get_functiondef(v::regprocedure);
    continue when f like '%order_just_new%';
    g := replace(f, 'p.panel is distinct from ''admin''', '(p.panel is distinct from ''admin'' or (p_event = ''new'' and order_just_new(p_order)))');
    if g = f then raise exception '043: % ichida panel sharti topilmadi', v; end if;
    execute g;
  end loop;
end $yk$;

-- ===== 044_havola_imlosi.sql =====
-- YETKAZ 044: kirillcha nomdan to'g'ri havola. Oldin "Шашлычная" → "saslycnay" bo'lib, harflar yo'qolardi, endi "shashlychnaya".
-- Havola abadiy (042), shuning uchun do'konlar ochilishidan oldin to'g'rilanadi. Mavjud do'konlarning havolasi o'zgarmaydi.
create or replace function slugify(p text) returns text language sql immutable as $$
  select trim(both '-' from regexp_replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(
        translate(p, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЫЭЮЯЎҚҒҲЪЬ', 'абвгдеёжзийклмнопрстуфхцчшщыэюяўқғҳъь'),
        'щ', 'sh'), 'ш', 'sh'), 'ч', 'ch'), 'ц', 'ts'), 'ю', 'yu'), 'я', 'ya'), 'ё', 'yo'),
      'абвгдежзийклмнопрстуфхыэўқғҳABCDEFGHIJKLMNOPQRSTUVWXYZъьʻʼ‘’''`',
      'abvgdejziyklmnoprstufxyeoqghabcdefghijklmnopqrstuvwxyz'),
    '[^a-z0-9]+', '-', 'g'))
$$;

create or replace function store_slug_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_base text; v_slug text; n int := 1;
begin
  if tg_op = 'UPDATE' then
    if new.slug is distinct from old.slug then
      raise exception 'Do''kon manzili o''zgarmaydi: chop etilgan QR kodlar shunga bog''langan' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- bir xil nomli ikki do'kon bir vaqtda ochilsa, navbat bilan
  perform pg_advisory_xact_lock(hashtextextended('store_slugs', 0));
  -- zaxiradan tiklash: o'z manzili o'zida qoladi
  if exists (select 1 from store_slugs where slug = new.slug and store_id = new.id) then return new; end if;
  -- 40 belgigacha: manzil qisqa bo'lsa QR katakchalari yirik chiqadi. So'z o'rtasidan kesilmaydi
  v_base := slugify(coalesce(new.slug, new.name));
  if char_length(v_base) > 40 then
    v_base := case when left(v_base, 41) like '%-%' then regexp_replace(left(v_base, 41), '-[^-]*$', '') else left(v_base, 40) end;
  end if;
  v_base := coalesce(nullif(trim(both '-' from v_base), ''), 'kafe');
  v_slug := v_base;
  while exists (select 1 from store_slugs where slug = v_slug) or exists (select 1 from stores where slug = v_slug) loop
    n := n + 1; v_slug := v_base || '-' || n;
  end loop;
  new.slug := v_slug;
  insert into store_slugs(slug, store_id) values (v_slug, new.id);
  return new;
end $$;

-- ===== 045_jonli_sayt.sql =====
-- YETKAZ 045: jonli saytda chiqishi mumkin bo'lgan muammolar

-- 1) Qidiruv: "lag'mon", "lag’mon", "lagmon" ham "Lag‘mon"ni topadi. Klaviaturalar tutuqni har xil belgi bilan yozadi
create or replace function search_key(p text) returns text language sql immutable parallel safe as $$
  select trim(translate(lower(coalesce(p, '')), '‘’ʻʼ`''´', ''))
$$;
-- katta menyuda (120 dan ko'p taom) qidiruv shu ustun bo'yicha: ?name_key=ilike.*lagmon*
create or replace function name_key(p products) returns text language sql stable as $$ select search_key(p.name) $$;
revoke all on function search_key(text), name_key(products) from public;
grant execute on function search_key(text), name_key(products) to anon, authenticated, service_role;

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
    'items', (select coalesce(json_agg(to_jsonb(s) order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$function$;

CREATE OR REPLACE FUNCTION public.home_products(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select search_key(p_q) as t),
  st as materialized (
    select s.id, s.name, s.slug, store_open_at(s.schedule, s.is_open) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now() and (p_category is null or s.category = p_category)
  ),
  best as (
    select p.id, (st.f and st.o) as ok, case when q.t = '' then (p.old_price - p.price)::numeric / p.old_price end as sale, p.popular
      from products p join st on st.id = p.store_id cross join q
     where p.is_active and not p.sold_out and p.stock > 0
       and ((q.t = '' and p.old_price is not null and p.old_price > p.price and st.o and st.f) or (q.t <> '' and position(q.t in search_key(p.name)) > 0))
     order by 2 desc, 3 desc nulls last, 4 desc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select coalesce(json_agg(to_jsonb(p) || jsonb_build_object('store_name', st.name, 'store_slug', st.slug)
           order by b.ok desc, b.sale desc nulls last, b.popular desc, b.id), '[]'::json)
    from best b join products p on p.id = b.id join st on st.id = p.store_id
$function$;

-- 2) Zaxiraga +10 / -1: tayyor son yozilmaydi, bazadagi songa qo'shiladi. Ro'yxat ochiq turganda sotilgani qaytib qolmaydi
create or replace function stock_add(p_product uuid, p_delta int) returns int
language plpgsql set search_path = public as $$
declare n int;
begin
  if p_delta is null or p_delta = 0 or p_delta not between -1000 and 1000 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
  update products set stock = greatest(0, stock + p_delta), sold_out = case when stock <= 0 and p_delta > 0 then false else sold_out end
   where id = p_product returning stock into n;
  if not found then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  return n;
end $$;
revoke all on function stock_add(uuid, int) from public, anon;
grant execute on function stock_add(uuid, int) to authenticated;

-- 3) Ikki telefonda bir vaqtda bosilsa "ruxsat yo'q" demaydi
CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
  v_mine boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  -- 045: ikkinchi telefon yoki ikki marta bosish: holat allaqachon shu — xato emas
  v_mine := coalesce(is_store_seller(o.store_id), false) or (v_role = 'courier' and o.courier_id is not null and o.courier_id = auth.uid());
  if v_mine and o.status = p_status then return; end if;

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok and v_mine then
    raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001';
  end if;
  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

-- 4) Promokod: zakaz bekor bo'lsa ishlatilgan soni qaytadi. Oldin bekor qilingan zakazlar ham limitni yeb qo'yardi.
-- Tranzaksiya oxirida ishlaydi: qulflash tartibi zakaz berishniki bilan bir xil (avval taom, keyin promokod)
create or replace function orders_promo_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_was boolean := old.status in ('BEKOR', 'RAD_ETILDI'); v_now boolean := new.status in ('BEKOR', 'RAD_ETILDI');
begin
  if v_now and not v_was then update promos set used_count = greatest(0, used_count - 1) where store_id = new.store_id and code = new.promo_code;
  elsif v_was and not v_now then update promos set used_count = used_count + 1 where store_id = new.store_id and code = new.promo_code; end if;
  return null;
end $$;
revoke all on function orders_promo_back() from public, anon, authenticated;
drop trigger if exists orders_promo_back_trg on orders;
create constraint trigger orders_promo_back_trg after update on orders deferrable initially deferred
  for each row when (new.promo_code is not null and old.status is distinct from new.status) execute function orders_promo_back();

-- 5) Tozalash: jurnal va eski ulanishlar cheksiz o'smaydi (bepul bazada joy cheklangan). Zakazlar va hisob-kitobga tegilmaydi
create or replace function clean_old_logs() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from client_errors where last_at < now() - interval '30 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  delete from inventory_logs where created_at < now() - interval '60 days';
  delete from audit_logs where created_at < now() - interval '1 year';
  delete from alert_tests where at < now() - interval '7 days';
  delete from find_attempts where at < now() - interval '1 day';
  delete from push_orders p using orders o where o.id = p.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from order_chats c using orders o where o.id = c.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from push_devices d where d.user_id is null and d.updated_at < now() - interval '60 days' and not exists (select 1 from push_orders p where p.endpoint = d.endpoint);
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $$;
revoke all on function clean_old_logs() from public, anon, authenticated;

-- ===== 046_xizmat_haqi_yoq.sql =====
-- 046: mijozdan xizmat haqi olinmaydi. Platforma daromadi faqat do'kon tarifi.
-- Bir marta ishlaydi: keyin admin Sozlamalarda o'zi yoqsa, qayta o'rnatish uni o'chirib yubormaydi.
do $$
begin
  if (select column_default from information_schema.columns
      where table_schema='public' and table_name='settings' and column_name='service_fee_enabled') = 'true' then
    alter table public.settings alter column service_fee_enabled set default false;
    alter table public.settings alter column service_fee_amount set default 0;
    update public.settings set service_fee_enabled = false, service_fee_amount = 0 where id = 1;
  end if;
end $$;

-- ===== 047_joy_chegarasi.sql =====
-- YETKAZ 047: bepul tarif chegarasi yaqinlashsa sayt egasiga Telegram xabari
-- Rasm ombori va baza hajmi har kuni tekshiriladi. 80, 90 va 95 foizda bir martadan xabar, joy bo'shatilmasa haftada bir eslatma.
-- Trafik (egress) hajmini baza ko'ra olmaydi: u Supabase → Usage sahifasida.
create table if not exists platform_limits (
  kind    text primary key check (kind in ('rasm', 'baza')),
  max_mb  int not null check (max_mb between 100 and 10000000),
  told    int not null default 0,
  told_at timestamptz
);
alter table platform_limits enable row level security;
revoke all on platform_limits from anon, authenticated;
insert into platform_limits(kind, max_mb) values ('rasm', 1024), ('baza', 500) on conflict (kind) do nothing;

create or replace function platform_usage() returns table(kind text, max_mb int, used_mb numeric, pct int)
language plpgsql stable security definer set search_path = public as $$
declare v_files bigint := 0;
begin
  if to_regclass('storage.objects') is not null then
    begin
      execute 'select coalesce(sum((metadata->>''size'')::bigint), 0) from storage.objects' into v_files;
    exception when undefined_column then v_files := 0;
    end;
  end if;
  return query
    select l.kind, l.max_mb, round(u.b / 1048576.0, 1), floor(u.b * 100.0 / (l.max_mb * 1048576.0))::int
      from platform_limits l
      cross join lateral (select case l.kind when 'rasm' then v_files else pg_database_size(current_database()) end as b) u
     order by l.kind desc;
end $$;
revoke all on function platform_usage() from public, anon, authenticated;

create or replace function check_platform_limits() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_level int; v_items jsonb := '[]'; v_told int; v_at timestamptz;
begin
  for r in select * from platform_usage() loop
    v_level := case when r.pct >= 95 then 95 when r.pct >= 90 then 90 when r.pct >= 80 then 80 else 0 end;
    select told, told_at into v_told, v_at from platform_limits l where l.kind = r.kind for update;
    if v_level > v_told or (v_level > 0 and v_at < now() - interval '7 days') then
      v_items := v_items || jsonb_build_object('kind', r.kind, 'pct', r.pct, 'used', r.used_mb, 'max', r.max_mb);
      update platform_limits l set told = v_level, told_at = now() where l.kind = r.kind;
    elsif v_level < v_told then
      update platform_limits l set told = v_level where l.kind = r.kind; -- joy bo'shadi: keyingi safar yana aytiladi
    end if;
  end loop;
  if jsonb_array_length(v_items) > 0 then
    perform notify_call(jsonb_build_object('event', 'limit', 'items', v_items), 'admin-bot');
  end if;
  return jsonb_array_length(v_items);
end $$;
revoke all on function check_platform_limits() from public, anon, authenticated;

-- Super Admin → Sozlamalar: hozirgi holat; pullik tarifga o'tilganda chegara shu yerda oshiriladi
create or replace function admin_platform_limits(p_kind text default null, p_max_mb int default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and role = 'super_admin') then
    raise exception 'Ruxsat yo''q' using errcode = 'P0001';
  end if;
  if p_kind is not null then
    if p_max_mb is null or p_max_mb not between 100 and 10000000 then raise exception 'Chegara kamida 100 MB' using errcode = 'P0001'; end if;
    update platform_limits set max_mb = p_max_mb, told = 0, told_at = null where kind = p_kind;
  end if;
  return (select json_agg(u) from platform_usage() u);
end $$;
revoke all on function admin_platform_limits(text, int) from public, anon;
grant execute on function admin_platform_limits(text, int) to authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-joy', '0 5 * * *', 'select public.check_platform_limits()'); -- Toshkentda 10:00
  end if;
exception when others then null; end $$;

-- ===== 048_sinov_5_va_15.sql =====
-- =====================================================================
-- YETKAZ 048: birinchi 5 do'kon — 7 kun bepul; joy tugagach — 15 kun 77 000 so'm; sinovdan keyin hamma — oylik 199 000 so'm
-- Sinov (bepuli ham, pullisi ham) bitta raqamga 1 marta: 7 kun ishlatgan do'kon 15 kunlikni ololmaydi.
-- Qayta ishga tushirsa ham buzilmaydi: admin o'zgartirgan narx va joylar soniga tegilmaydi.
-- =====================================================================
do $$
begin
  if not exists (select 1 from plans where id = 'SINOV15') then
    insert into plans (id, name, price, max_products, max_staff, description, sort, period_days, is_trial, is_custom)
    values ('SINOV15', 'Sinov — 15 kun', 77000, 100, 3, '15 kun to‘liq ishlab ko‘ring. Faqat yangi do‘konga, bitta raqamga 1 marta.', 2, 15, true, false);
    update plans set sort = 3 where id = 'START';
    update plans set sort = 4 where id = 'INDIVIDUAL';
    -- shu yangilanish birinchi marta qo'yilyapti: bepul joylar 10 emas, 5 ta
    alter table settings alter column trial_slots set default 5;
    update settings set trial_slots = 5 where id = 1 and trial_slots = 10;
  end if;
end $$;

alter table free_trials add column if not exists paid boolean not null default false;
alter table stores add column if not exists trial_moved boolean not null default false; -- bepul joy yetmay, 15 kunlikka o'tgan ariza

-- Joyni faqat bepul sinov band qiladi
create or replace function trial_left(p_except uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, s.trial_slots - (select count(distinct coalesce(f.store_id::text, f.phone)) from free_trials f
                                       where not f.paid and f.used_at >= s.trial_since and f.store_id is distinct from p_except))::int
    from settings s where s.id = 1
$$;

create or replace function trial_slot_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.paid := coalesce((select p.price > 0 from stores s join plans p on p.id = s.plan_id where s.id = new.store_id), false);
  if new.paid then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('trial_slots', 0));
  if coalesce(trial_left(new.store_id), 0) < 1 then
    raise exception 'Bepul sinov joylari tugagan. Do''konni 15 kunlik sinov yoki oylik tarif bilan oching' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Bepul joy tugadi: navbatda turgan bepul arizalar 15 kunlik sinovga o'tadi (egasi panelida tushuntiriladi, pul o'zi yechilmaydi)
create or replace function trial_move_pending() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_next text;
begin
  if coalesce(trial_left(), 0) > 0 then
    -- admin joyni ko'paytirdi: 15 kunlikka o'tgan, hali ochilmagan arizalar bepulga qaytadi
    if tg_table_name = 'settings' then
      select id into v_next from plans where is_trial and price = 0 order by sort limit 1;
      if v_next is not null then
        update stores set plan_id = v_next, trial_moved = false
         where status = 'PENDING' and trial_moved and plan_id in (select id from plans where is_trial and price > 0);
      end if;
    end if;
    return null;
  end if;
  select id into v_next from plans where is_trial and price > 0 order by sort limit 1;
  if v_next is null then return null; end if;
  update stores s set plan_id = v_next, trial_moved = true
   where s.status = 'PENDING' and s.plan_id in (select id from plans where is_trial and price = 0)
     and not (tg_table_name = 'free_trials' and s.id in (select store_id from free_trials where store_id is not null));
  return null;
end $$;
drop trigger if exists free_trials_move_trg on free_trials;
create trigger free_trials_move_trg after insert on free_trials for each statement execute function trial_move_pending();
drop trigger if exists settings_trial_move_trg on settings;
create trigger settings_trial_move_trg after update of trial_slots on settings for each statement execute function trial_move_pending();

create or replace function store_trial_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_price int;
begin
  select price into v_price from plans where id = new.plan_id and is_trial;
  if not found then return new; end if;
  if exists (select 1 from free_trials where phone = any (trial_phones(new.owner_id, new.phone))) then
    raise exception 'Bu raqam bilan sinov ishlatilgan. “Oylik” tarifni tanlang' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    if v_price = 0 and coalesce(trial_left(), 0) < 1 then
      raise exception 'Bepul joylar tugagan. “Sinov — 15 kun” yoki “Oylik” tarifni tanlang' using errcode = 'P0001';
    end if;
    if v_price > 0 and coalesce(trial_left(), 0) > 0 and exists (select 1 from plans where is_trial and price = 0) then
      raise exception 'Hozir bepul joy bor: 7 kunlik bepul sinovni tanlang' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- Admin oynasi: tanlangan sinovni berish mumkinmi (raqam ishlatmagan; bepulida joy ham bor). Bo'lmasa oylik to'lov so'raladi
create or replace function admin_trial_free(p_store uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare s stores%rowtype; v_price int;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store;
  if not found then return false; end if;
  select price into v_price from plans where id = s.plan_id and is_trial;
  return not s.trial_used and (coalesce(v_price, 0) > 0 or trial_left(p_store) > 0)
     and not exists (select 1 from free_trials where phone = any (trial_phones(s.owner_id, s.phone)));
end $$;
revoke all on function trial_slot_guard(), trial_move_pending(), store_trial_guard() from public, anon, authenticated;

-- ===== 049_joy_tugadi_xabar.sql =====
-- =====================================================================
-- 049: Bepul joy tugab arizasi to'lovli sinovga o'tgan (yoki joy ko'payib bepulga qaytgan) do'kon egasiga xabar boradi.
--      Ilgari faqat paneliga kirsa bilardi. 048 dan keyin
-- =====================================================================
create or replace function trial_move_pending() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_next plans%rowtype; r record; v_back boolean := coalesce(trial_left(), 0) > 0;
begin
  if v_back and tg_table_name <> 'settings' then return null; end if;
  if v_back then
    -- admin joyni ko'paytirdi: 15 kunlikka o'tgan, hali ochilmagan arizalar bepulga qaytadi
    select * into v_next from plans where is_trial and price = 0 order by sort limit 1;
  else
    select * into v_next from plans where is_trial and price > 0 order by sort limit 1;
  end if;
  if v_next.id is null then return null; end if;
  for r in
    update stores s set plan_id = v_next.id, trial_moved = not v_back
     where s.status = 'PENDING' and s.plan_id in (select id from plans where is_trial and (price > 0) = v_back)
       and (s.trial_moved or not v_back)
       and not (tg_table_name = 'free_trials' and s.id in (select store_id from free_trials where store_id is not null))
    returning s.id, s.name
  loop
    -- Panelda alohida yozuvi bor (TrialMoved), shuning uchun "ko'rilgan" bo'lib yoziladi
    insert into store_notices(store_id, kind, body, seen_at)
      values (r.id, 'admin', left('«' || r.name || '»: ' || case
        when v_back then 'bepul joy ochildi. Arizangiz yana ' || v_next.period_days || ' kunlik bepul sinovga qaytdi, to''lov kerak emas.'
        else 'bepul joylar tugadi. Arizangiz ' || v_next.period_days || ' kunlik sinovga o''tdi: ' || replace(to_char(v_next.price, 'FM999,999,999'), ',', ' ')
          || ' so''m. Xohlasangiz to''laysiz va do''kon ochiladi. To''lamasangiz, hech narsa yechilmaydi.' end, 400), clock_timestamp());
    perform notify_call(jsonb_build_object('event', 'plan', 'store_id', r.id));
  end loop;
  return null;
end $$;
revoke all on function trial_move_pending() from public, anon, authenticated;

-- ===== 050_yigirma_xato.sql =====
-- =====================================================================
-- 050: kuryer almashganda yoki do'kon "Mijoz olmadi" desa, buyurtmadagi kuryerga xabar boradi;
--      xodim paroli tiklansa, eski telefoniga zakaz (mijoz raqami, manzili) bormaydi.
-- Qayta ishga tushirilsa ham xavfsiz. Edge Function "notify" ham yangilanadi ("released" hodisasi).
-- =====================================================================

create or replace function public.release_order(p_order_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := auth_role() = 'courier' and o.courier_id = auth.uid();
  if not coalesce(v_me, false) and not coalesce(is_store_seller(o.store_id), false) then
    raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001';
  end if;
  if o.pickup or o.status not in ('TAYYOR', 'ON_THE_WAY') or (o.status = 'TAYYOR' and o.courier_id is null) then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set status = 'TAYYOR', courier_id = null, courier_name = null, courier_phone = null, nag = 0 where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', v_note); -- shu vaqtdan boshqa kuryerlarga yana jiringlaydi
  -- 050: do'kon almashtirdi — eski kuryer bilib qolsin, bitta zakazga ikki kuryer bormasin
  if not coalesce(v_me, false) and o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'released', 'order_id', p_order_id, 'user_id', o.courier_id));
  end if;
  -- holat o'zgarmadi (TAYYOR edi): boshqa kuryerlarga darhol xabar (aks holda trigger yuboradi)
  if o.status = 'TAYYOR' then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', 'TAYYOR'));
  end if;
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $$;

-- Do'kon yo'ldagi zakazni "Mijoz olmadi" deb yopdi: kuryer behuda bormasin (049 gacha unga xabar yo'q edi)
create or replace function public.orders_stop_courier()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- kuryer o'zi belgilagan bo'lsa kerak emas; soxta zakazda flag_fake_order o'zi yuboradi
  if coalesce(current_setting('yetkaz.quiet', true), '') <> '1' and auth.uid() is distinct from new.courier_id
     and new.reject_reason is distinct from 'Buyurtma telefon orqali tasdiqlanmadi' then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', new.id, 'status', new.status));
  end if;
  return null;
end $$;
revoke all on function public.orders_stop_courier() from public, anon, authenticated;
drop trigger if exists orders_stop_courier_trg on public.orders;
create trigger orders_stop_courier_trg after update of status on public.orders
  for each row when (new.status = 'RAD_ETILDI' and old.status = 'ON_THE_WAY' and new.courier_id is not null)
  execute function public.orders_stop_courier();

create or replace function public.reset_user_password(p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype; v_code text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.id = auth.uid() or p.role = 'super_admin'
     or not (is_super_admin() or (p.role in ('manager', 'courier') and p.panel is null and p.store_id is not null and coalesce(p.store_id = my_boss_store(), false))) then
    raise exception 'Bu odamning parolini tiklashga ruxsat yo''q' using errcode = 'P0001';
  end if;
  select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '')
    into v_code from generate_series(1, 10);
  v_code := v_code || (floor(random() * 8) + 2)::int; -- kamida bitta raqam
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id;
  delete from auth.sessions where user_id = p.id;
  -- 050: eski (yo'qolgan yoki boshqa odamdagi) telefonga endi zakaz bormaydi; yangi parol bilan kirgach qayta yoqadi
  delete from push_devices where user_id = p.id;
  delete from tg_links where user_id = p.id;
  update profiles set password_set_at = null where id = p.id;
  perform log_audit('Parol', coalesce(nullif(p.full_name, ''), p.phone) || ' uchun vaqtinchalik parol berildi');
  return v_code;
end $$;

-- Bitta Wi-Fi'dan bitta do'konga: qabul qilinmagan 20 ta zakazgacha
create or replace function public.order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    -- bitta do'konda 20 ta (050 gacha 8 edi: universitet yoki kafe Wi-Fi'sidagi haqiqiy mijozga tegardi), hamma do'konda 25 ta hali qabul qilinmagan zakaz; qabul qilingani haqiqiy hisoblanadi
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI' and o.store_id = new.store_id) >= 20
       or (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status in ('YANGI', 'AWAITING_PAYMENT')) >= 25
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;

-- ===== 051_egasiga_ovoz_holati.sql =====
-- =====================================================================
-- 051: Do'kon egasi (PRO) ham ko'radi: nechta sotuvchi va kuryer telefoniga yopiq turganda xabar yetadi (faqat son).
-- Oldin bu holat faqat Admin panelida chiqardi. Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.store_alerts() returns json
language sql stable security definer set search_path = public as $$
  with p as (select id, role from profiles where store_id = coalesce(my_boss_store(), (select s.id from stores s join profiles me on me.id = s.owner_id and me.role = 'seller' where s.owner_id = auth.uid()))
                and (role = 'courier' or (role = 'manager' and panel is distinct from 'admin'))),
       ok as (select p.role from p where exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id))
  select json_build_object('seller', (select count(*) from ok where role = 'manager'), 'courier', (select count(*) from ok where role = 'courier'))
$$;
revoke all on function public.store_alerts() from public, anon;
grant execute on function public.store_alerts() to authenticated;

-- ===== 052_kuryer_manzil_wifi.sql =====
-- =====================================================================
-- 052: do'kon tarifi zakaz yo'lda turganda tugasa ham kuryer do'kon manzili va telefonini ko'radi;
--      bitta Wi-Fi'dan hamma do'konga jami qabul qilinmagan zakaz chegarasi 25 → 60.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================

-- Kuryerning o'z do'koni va hozir qo'lida zakazi bor do'konlar
create or replace function public.my_courier_work_stores()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select me.store_id as id from profiles me where me.id = live_uid() and me.role = 'courier' and me.store_id is not null
    union
    select o.store_id from orders o join profiles me on me.id = o.courier_id
     where o.courier_id = live_uid() and me.role = 'courier' and o.status in ('TAYYOR', 'ON_THE_WAY')) x
$$;
revoke all on function public.my_courier_work_stores() from public;
grant execute on function public.my_courier_work_stores() to anon, authenticated;

drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select using (
  (status = 'APPROVED' and plan_paid_until >= now())
  or owner_id = (select auth.uid())
  or (select is_admin())
  or id = (select auth_store_id())
  or id = any ((select my_courier_work_stores())::uuid[])
);

-- Universitet yoki bozor Wi-Fi'sida bir nechta do'kon bo'lsa 25 ta kamlik qilardi
create or replace function public.order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    -- bitta do'konda 20 ta, hamma do'konda 60 ta (052 gacha 25) hali qabul qilinmagan zakaz; qabul qilingani haqiqiy hisoblanadi
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI' and o.store_id = new.store_id) >= 20
       or (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status in ('YANGI', 'AWAITING_PAYMENT')) >= 60
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;

-- ===== 053_xato_telegramga.sql =====
-- =====================================================================
-- 053: saytda yangi xato chiqsa site admini Telegramiga xabar boradi (admin-bot, event 'site_error').
-- Bir xil xato kuniga 1 marta, jami kuniga ko'pi bilan 5 ta xabar. Qolgani "Audit jurnal"da turadi.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.log_client_error(p_msg text, p_stack text default '', p_page text default '', p_device text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_msg text := regexp_replace(left(coalesce(p_msg, ''), 300), '[0-9]{7,}', '#', 'g'); v_page text := left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 60);
        v_day date := (now() at time zone 'Asia/Tashkent')::date; v_hash text; v_new boolean; v_cnt int;
begin
  if char_length(trim(v_msg)) < 3 then return; end if;
  v_hash := md5(v_msg || '|' || v_page);
  update client_errors set n = least(n + 1, 1000000), last_at = now() where day = v_day and hash = v_hash;
  if found then return; end if;
  select count(*) into v_cnt from client_errors where day = v_day;
  if v_cnt >= 200 then return; end if;
  insert into client_errors(day, hash, msg, stack, page, device)
  values (v_day, v_hash, v_msg, regexp_replace(left(coalesce(p_stack, ''), 1200), '[0-9]{7,}', '#', 'g'), v_page, left(coalesce(p_device, ''), 160))
  on conflict (day, hash) do update set n = client_errors.n + 1, last_at = now()
  returning (xmax = 0) into v_new;
  if v_new and v_cnt < 5 then
    begin
      perform notify_call(jsonb_build_object('event', 'site_error', 'msg', v_msg, 'page', v_page, 'device', left(coalesce(p_device, ''), 160)), 'admin-bot');
    exception when others then null; -- xabar ketmasa ham xato jurnalda qoladi
    end;
  end if;
end $$;
revoke all on function public.log_client_error(text, text, text, text) from public;
grant execute on function public.log_client_error(text, text, text, text) to anon, authenticated;

-- ===== 054_muzlatish.sql =====
-- =====================================================================
-- 054: muzlatish. Tarifi tugagan yoki admin to'xtatgan do'konning 4 ta paneli ham yopiladi (baza darajasida).
-- Ma'lumotlar o'chmaydi. To'lov tasdiqlansa (admin_paid_months) o'zi ochiladi.
-- Yo'ldagi zakaz qolib ketmasin: oxirgi 24 soatdagi tugallanmagan zakaz bor paytda panel ishlab turadi, yangi zakaz tushmaydi.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.store_frozen(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (s.status = 'BLOCKED' or (s.status = 'APPROVED' and coalesce(s.plan_paid_until, '-infinity') < now()))
      and not exists (select 1 from orders o where o.store_id = s.id and o.created_at > now() - interval '24 hours'
                         and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY'))
    from stores s where s.id = p_store), false)
$$;
revoke all on function public.store_frozen(uuid) from public, anon;
grant execute on function public.store_frozen(uuid) to authenticated, service_role;

create or replace function public.is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager') and not store_frozen(p_store)
$$;

create or replace function public.is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin') and not store_frozen(p_store)
$$;

create or replace function public.my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.store_id), '{}') from profiles p where p.id = live_uid() and p.store_id is not null and p.role = 'manager' and not store_frozen(p.store_id)
$$;

create or replace function public.my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = live_uid() and role = 'manager' and panel = 'admin' and not store_frozen(store_id)
$$;

create or replace function public.my_courier_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id), '{}') from profiles me join stores s
      on s.id = me.store_id or (me.store_id is null and s.region_id = me.region_id and store_needs_platform_courier(s.id))
   where me.id = live_uid() and me.role = 'courier' and not store_frozen(s.id)
$$;

-- ===== 055_shu_oy.sql =====
-- =====================================================================
-- 055: PRO panel — "YETKAZ sizga nima berdi": shu oyda tugagan zakaz, taomlar puli va yangi mijozlar. Faqat do'kon egasi.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.store_month() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; v_from timestamptz := date_trunc('month', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent'; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select json_build_object('orders', count(*), 'revenue', coalesce(sum(o.subtotal - o.discount), 0)::bigint,
      'customers', count(distinct o.customer_phone) filter (where not exists (
        select 1 from orders x where x.store_id = v_store and x.status = 'YETKAZILDI' and x.customer_phone = o.customer_phone and x.created_at < v_from)))
    into r from orders o where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= v_from;
  return r;
end $$;
revoke all on function public.store_month() from public, anon;
grant execute on function public.store_month() to authenticated;

-- ===== 056_dokon_sozi_va_nuqta.sql =====
-- 056: xabarlarda "kafe" o'rniga "do'kon"; mijoz faqat do'kon qabul qilguncha bekor qiladi; saqlangan manzilda aniq nuqta

-- 1) Saqlangan "Uy", "Ish" manzillari xaritadagi nuqtani ham eslab qoladi (bo'sh — nuqta belgilanmagan)
alter table public.saved_addresses add column if not exists lat double precision, add column if not exists lng double precision;

-- 2) Bekor qilish: qabul qilingandan keyin (TASDIQLANDI va undan keyin) mijoz bekor qila olmaydi. Do'kon o'zi rad eta oladi
create or replace function public.cancel_order_core(p_order_id bigint, p_who text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR','RAD_ETILDI') then raise exception 'Buyurtma allaqachon bekor qilingan' using errcode = 'P0001'; end if;
  if o.status not in ('AWAITING_PAYMENT','YANGI') then
    raise exception 'Do''kon buyurtmani qabul qilgan, endi bekor qilib bo''lmaydi. Do''konga qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  update orders set status = 'BEKOR',
         payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  perform restock_order(p_order_id);
  insert into order_events(order_id, status, note) values (p_order_id, 'BEKOR', 'Mijoz bekor qildi');
  perform log_audit(p_who, 'Buyurtma #' || p_order_id || ' bekor qilindi');
end $$;

-- 3) Baza xabarlaridagi "kafe" so'zi. Funksiya mantig'i va ruxsatlari o'zgarmaydi, faqat matn
do $do$
declare f record; d text;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosrc ~* 'kafe' loop
    d := pg_get_functiondef(f.oid);
    d := replace(d, '), ''''), ''kafe'')', '), ''''), ''dokon'')'); -- havola manzili: apostrofsiz
    d := regexp_replace(d, '\mKafe', 'Do''''kon', 'g');
    d := regexp_replace(d, '\mkafengiz', 'do''''koningiz', 'g');
    d := regexp_replace(d, '\mkafe', 'do''''kon', 'g');
    execute d;
  end loop;
end $do$;

-- ===== 057_aniq_yetadi.sql =====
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

-- ===== 058_korinishni_egasi_tanlaydi.sql =====
-- 058: mahsulotlar ko'rinishini (qatorda 1 ta yoki 2 ta) do'kon egasi tanlaydi. Yangi do'kon tasdiqlanganda turiga mosi o'zi qo'yiladi

create or replace function public.store_set_layout(p_layout text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  -- do'kon egasi (PRO paneli) yoki shu do'konning Admin paneli
  select s.id into v_id from stores s where s.owner_id = live_uid() or s.id = my_boss_store() limit 1;
  if v_id is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_layout is null or p_layout not in ('A', 'B') then raise exception 'Ko''rinishni tanlang' using errcode = 'P0001'; end if;
  update stores set layout = p_layout where id = v_id and layout is distinct from p_layout returning name into v_name;
  if found then perform log_audit('Do''kon', v_name || ': ko''rinish ' || case p_layout when 'A' then 'A (qatorda 1 ta)' else 'B (qatorda 2 ta)' end); end if;
end $$;
revoke all on function public.store_set_layout(text) from public, anon;
grant execute on function public.store_set_layout(text) to authenticated;

-- Birinchi marta tasdiqlanganda: "Do'kon" turiga 2 tadan, qolganiga katta rasm (src/lib/prep.ts → suggestLayout)
create or replace function public.store_first_layout() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'APPROVED' and old.status is distinct from 'APPROVED' and old.approved_at is null and new.layout is null then
    new.layout := case when new.category in ('Do‘kon', 'Do''kon') then 'B' else 'A' end;
  end if;
  return new;
end $$;
revoke all on function public.store_first_layout() from public, anon, authenticated;
drop trigger if exists stores_first_layout_trg on public.stores;
create trigger stores_first_layout_trg before update of status on public.stores for each row execute function public.store_first_layout();

-- ===== 059_masul_raqam.sql =====
-- 059: yetkazishga mas'ul alohida raqam; do'kon 5 daqiqada qabul qilmasa mijozga shu raqam boradi

alter table public.stores add column if not exists delivery_phone text;
alter table public.stores drop constraint if exists stores_delivery_phone_chk;
alter table public.stores add constraint stores_delivery_phone_chk check (delivery_phone is null or delivery_phone ~ '^\+998[0-9]{9}$');
grant select (delivery_phone) on public.stores to anon, authenticated;
grant update (delivery_phone) on public.stores to authenticated;
alter table public.order_rings add column if not exists slow_at timestamptz;

-- Hisob o'chirilganda bu raqam ham tozalanadi
CREATE OR REPLACE FUNCTION public.store_phone_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- hisob o'chirilganda do'kon yopiladi va raqami tozalanadi (016)
  if new.phone is distinct from old.phone and new.phone !~ '^\+998[0-9]{9}$' and not (new.phone = '' and new.status = 'BLOCKED') then
    raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001';
  end if;
  if new.phone = '' then new.delivery_phone := null; end if;
  return new;
end $function$;

-- Kuzatish sahifasidagi qo'ng'iroq tugmasi: mas'ul raqam, yozilmagan bo'lsa do'kon raqami
CREATE OR REPLACE FUNCTION public.track_order(p_token uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- do''kon kartasi faqat shu buyurtma egasiga va faqat do''kon qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.nag_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0;
begin
  -- 059: 5 daqiqa javob yo'q — mijozga do'konning mas'ul raqami bir marta yuboriladi
  for r in update order_rings g set slow_at = now() from orders o
            where o.id = g.order_id and g.kind = 'new' and g.slow_at is null and o.status = 'YANGI'
              and coalesce(o.status_at, o.created_at) < now() - interval '5 minutes' returning o.id loop
    perform notify_call(jsonb_build_object('event', 'slow', 'order_id', r.id));
  end loop;
  for r in select id, status, nag, payment_status from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '10 minutes')
               or (status = 'YANGI' and nag >= 1 and updated_at < now() - interval '20 minutes')
               or (status = 'TAYYOR' and not pickup and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
            order by id limit 100 for update skip locked loop
    if r.status = 'YANGI' and r.nag = 0 then
      perform notify_call(jsonb_build_object('event', 'late', 'order_id', r.id, 'status', r.status));
      update orders set nag = 1 where id = r.id;
    elsif r.status = 'YANGI' then
      -- 30 daqiqa javob yo'q: yopiladi, mijozga xabar boradi, taom zaxiraga qaytadi
      update orders set status = 'RAD_ETILDI', reject_reason = 'Do''kon 30 daqiqa ichida javob bermadi',
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform restock_order(r.id);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', 'Do''kon 30 daqiqa ichida javob bermadi');
      perform log_audit('YETKAZ', '#' || r.id || ': 30 daqiqa javobsiz qoldi — yopildi');
    else
      perform notify_call(jsonb_build_object('event', 'nocourier', 'order_id', r.id, 'status', r.status));
      update orders set nag = 10 where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- ===== 060_kanal_obunasi.sql =====
-- 060: bot avval kanalga obuna bo'lishni so'raydi. Kutayotgan odam nima uchun kelgani shu yerda turadi: obuna bo'lishi bilan ish o'zi davom etadi
create table if not exists public.tg_gate (
  chat_id bigint primary key,
  payload text not null default '' check (length(payload) <= 64),
  message_id bigint,
  created_at timestamptz not null default now()
);
alter table public.tg_gate enable row level security;
revoke all on public.tg_gate from anon, authenticated;
grant all on public.tg_gate to service_role;

-- ===== 061_yoniga_taklif.sql =====
-- 061: savatdan keyin "Yoniga nima olasiz?" — qaysi bo'limga qaysi bo'limlar taklif qilinishini sotuvchi belgilaydi
--   stores.pairs: {"Kaboblar": ["Non va somsa", "Ichimliklar"]}; bo'sh (null) — sayt o'zi mosini taklif qiladi (src/lib/pairs.ts)
alter table public.stores add column if not exists pairs jsonb;
grant select (pairs) on public.stores to anon, authenticated;

create or replace function public.store_set_pairs(p_pairs jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  select s.id, s.name into v_id, v_name from stores s
   where s.owner_id = live_uid() or s.id = my_boss_store() or is_store_seller(s.id) limit 1;
  if v_id is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_pairs is not null and (jsonb_typeof(p_pairs) <> 'object' or length(p_pairs::text) > 6000
     or exists (select 1 from jsonb_each(p_pairs) e where length(e.key) not between 1 and 60 or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) > 8)
     or jsonb_path_exists(p_pairs, '$.*[*] ? (@.type() != "string" || @ == "")')) then
    raise exception 'Taklif ro''yxati noto''g''ri yuborildi' using errcode = 'P0001';
  end if;
  update stores set pairs = p_pairs where id = v_id;
  perform log_audit('Do''kon', v_name || ': yoniga taklif o''zgardi');
end $$;
revoke all on function public.store_set_pairs(jsonb) from public, anon;
grant execute on function public.store_set_pairs(jsonb) to authenticated;

-- ===== 062_uch_panel.sql =====
-- 062: 3 ta panel — Egasi, Sotuvchi, Kuryer. PRO va Admin birlashdi:
--   do'kon egasi (raqami va paroli bilan) hammasini bitta panelda qiladi: buyurtma, menyu, pul, sozlama.
--   Eski Admin paroli ham ishlayveradi: u egasidan faqat tushum va karta raqamini ko'rmasligi bilan farq qiladi.
--   Sotuvchi va kuryer huquqi o'zgarmadi: pul, sozlama, jamoa va parollar ularga yopiq.

-- Egasi va do'koni: tasdiqlangan, muzlamagan. live_uid — paroli almashgan eski kirish hisobga olinmaydi
create or replace function public.my_own_store() returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from stores s join profiles p on p.id = s.owner_id
   where s.owner_id = live_uid() and p.store_id = s.id and p.role in ('seller', 'super_admin') and not store_frozen(s.id) limit 1
$$;
revoke all on function public.my_own_store() from public, anon;
grant execute on function public.my_own_store() to authenticated;

create or replace function public.my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select store_id from profiles where id = live_uid() and role = 'manager' and panel = 'admin' and not store_frozen(store_id)), my_own_store())
$$;

create or replace function public.my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.id), '{}') from (
    select p.store_id as id from profiles p where p.id = live_uid() and p.store_id is not null and p.role = 'manager' and not store_frozen(p.store_id)
    union select my_own_store()) x where x.id is not null
$$;

create or replace function public.is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager') and not store_frozen(p_store))
      or coalesce(p_store = my_own_store(), false)
$$;

create or replace function public.is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_store_seller(p_store)
$$;

-- Do'konda zakazni eshitadigan sotuvchi telefoni bormi? Bo'lmasa hamma xabar egasiga boradi (egasi o'zi ishlaydigan do'kon)
create or replace function public.store_seller_reached(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin'
                    and (exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id)))
$$;
revoke all on function public.store_seller_reached(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

CREATE OR REPLACE FUNCTION public.order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                     or p.id = (select s.owner_id from stores s where s.id = o.store_id and (p_event = 'new' or not store_seller_reached(s.id)))
                     or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;

CREATE OR REPLACE FUNCTION public.store_alerts()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with p as (select id, role from profiles where store_id = coalesce(my_boss_store(), (select s.id from stores s join profiles me on me.id = s.owner_id and me.role = 'seller' where s.owner_id = auth.uid()))
                and (role = 'courier' or (role = 'manager' and panel is distinct from 'admin'))
             union select s.id, 'manager'::user_role from stores s where s.owner_id = auth.uid()), -- egasining o'z telefoni ham zakazni eshitadi
       ok as (select p.role from p where exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id))
  select json_build_object('seller', (select count(*) from ok where role = 'manager'), 'courier', (select count(*) from ok where role = 'courier'))
$function$;

-- Parollar: egasi sotuvchi va kuryernikini (eski Admin bo'lsa, uni ham) o'zi qo'yadi
create or replace function public.set_panel_password(p_panel text, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare v_own uuid; v_boss uuid;
begin
  select id into v_own from stores where owner_id = live_uid();
  if v_own is not null then perform panel_password_core(v_own, p_panel, p_password, true); return; end if;
  v_boss := my_boss_store();
  if v_boss is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  perform panel_password_core(v_boss, p_panel, p_password, false);
end $$;

CREATE OR REPLACE FUNCTION public.set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  select id into v from stores where owner_id = auth.uid();
  if v is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if exists (select 1 from profiles where store_id = v and panel is not null) then
    raise exception 'Parollar qo''yilgan. Ularni Egasi panelida o''zgartirasiz' using errcode = 'P0001';
  end if;
  if p_admin is not null then perform panel_password_core(v, 'admin', p_admin, true); end if; -- 062: yangi do'konda Admin paroli yo'q
  perform panel_password_core(v, 'sotuvchi', p_sotuvchi, true);
  perform panel_password_core(v, 'kuryer', p_kuryer, true);
end $function$;

CREATE OR REPLACE FUNCTION public.check_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v text[] := array[p_admin, p_sotuvchi, p_kuryer]; n text[] := array['Admin', 'Sotuvchi', 'Kuryer']; i int; h text;
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select u.encrypted_password into h from auth.users u where u.id = auth.uid();
  for i in 1..3 loop
    continue when i = 1 and v[1] is null; -- 062: Admin paroli endi shart emas
    if char_length(coalesce(v[i], '')) < 8 or octet_length(v[i]) > 72 or v[i] !~ '[0-9]' or v[i] !~ '[^0-9[:space:][:punct:]]' then
      raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', n[i] using errcode = 'P0001';
    end if;
    if coalesce(h, '') <> '' and extensions.crypt(v[i], h) = h then
      raise exception '% paroli o''zingizning parolingiz bilan bir xil bo''lmasin', n[i] using errcode = 'P0001';
    end if;
  end loop;
  if v[1] = v[2] or v[1] = v[3] or v[2] = v[3] then raise exception 'Har panelning paroli boshqacha bo''lsin' using errcode = 'P0001'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s stores%rowtype; v_owner boolean := p_owner; v_id uuid; v_mail text; r record; v_name text;
begin
  select * into s from stores where id = p_store;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if p_panel is null or p_panel not in ('admin', 'sotuvchi', 'kuryer') then raise exception 'Panel tanlanmagan' using errcode = 'P0001'; end if;
  v_name := case p_panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' else 'Kuryer' end;
  if char_length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 or p_password !~ '[0-9]' or p_password !~ '[^0-9[:space:][:punct:]]' then
    raise exception '% paroli: kamida 8 belgi, harf va raqam bo''lsin', v_name using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('panel' || s.id));
  -- Har panelniki boshqacha bo'lsin. Egasining paroli bilan faqat egasi chaqirganda solishtiriladi (admin uni taxmin qilib topa olmasin)
  for r in select u.encrypted_password as h, p.panel from auth.users u join profiles p on p.id = u.id
            where (p.store_id = s.id and p.panel is not null and p.panel <> p_panel and (v_owner or p.panel <> 'admin' or p.id = auth.uid()))
               or (v_owner and p.id = s.owner_id) loop
    if coalesce(r.h, '') <> '' and extensions.crypt(p_password, r.h) = r.h then
      raise exception '% paroli % paroli bilan bir xil bo''lmasin', v_name, case r.panel when 'admin' then 'Admin' when 'sotuvchi' then 'Sotuvchi' when 'kuryer' then 'Kuryer' else 'Egasi' end using errcode = 'P0001';
    end if;
  end loop;

  v_mail := panel_email(s.id, p_panel);
  select id into v_id from profiles where store_id = s.id and panel = p_panel;
  -- shu nomni oldindan egallab olgan begona hisob bo'lsa — o'chiriladi, ruxsat unga o'tmaydi
  delete from auth.users u where u.email = v_mail and u.id is distinct from v_id;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name, 'own_password', '1'), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
    update profiles set role = case when p_panel = 'kuryer' then 'courier'::user_role else 'manager'::user_role end,
           store_id = s.id, region_id = s.region_id, panel = p_panel, full_name = v_name, phone = s.phone, password_set_at = now() where id = v_id;
    if not found then raise exception 'Panel hisobi ochilmadi' using errcode = 'P0001'; end if;
  else
    update auth.users set email = v_mail, encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
    -- eski xodimning telefoniga va Telegramiga endi zakaz (mijoz raqami, manzili) bormaydi
    delete from push_devices where user_id = v_id;
    delete from tg_links where user_id = v_id;
    update profiles set password_set_at = now() where id = v_id;
  end if;
  perform log_audit('Parol', s.name || ': ' || v_name || ' paneli paroli qo''yildi');
end $function$;

CREATE OR REPLACE FUNCTION public.seller_set_open(p_open boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s stores%rowtype;
begin
  select st.* into s from stores st join profiles p on p.store_id = st.id where p.id = auth.uid() for update of st;
  if not found or p_open is null or not coalesce(is_store_seller(s.id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if s.is_open = p_open then return; end if;
  if p_open and s.paused_at is null then raise exception 'Do''konni egasi yopgan. Uni egasi ochadi' using errcode = 'P0001'; end if;
  perform set_config('yetkaz.sotuvchi', '1', true);
  update stores set is_open = p_open where id = s.id;
  perform set_config('yetkaz.sotuvchi', '0', true);
  perform log_audit('Do''kon', s.name || ': sotuvchi buyurtma qabulini ' || case when p_open then 'yoqdi' else 'to''xtatdi' end);
end $function$;

CREATE OR REPLACE FUNCTION public.tg_account(p_user uuid)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'kind', case when p.role = 'super_admin' then 'super' when p.role = 'courier' then 'kuryer' when p.panel = 'admin' then 'admin'
                 when p.role = 'manager' then 'sotuvchi' when p.role = 'seller' then 'pro' when s.id is not null then 'ariza' else 'mijoz' end,
    'store', s.name)
    from profiles p
    left join lateral (select st.id, st.name from stores st where st.id = p.store_id or st.owner_id = p.id order by (st.id = p.store_id) desc nulls last, st.created_at desc limit 1) s on true
   where p.id = p_user
$function$;

-- Kuryer arizasi xabari egasining Telegramiga ham boradi
create or replace function public.store_chats(p_store uuid, p_who text) returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct l.chat_id), '{}')
    from tg_links l join profiles p on p.id = l.user_id join stores s on s.id = p_store
   where case p_who when 'egasi' then p.id = s.owner_id when 'admin' then p.id = s.owner_id or (p.store_id = s.id and p.panel = 'admin') else false end
$$;

-- ===== 063_suhbat_va_ochirish.sql =====
-- 063: 1) YETKAZ bilan suhbat — mijoz, do'kon va kuryer muammosini yozadi, sayt admini "7" paneldan yoki Telegramdan javob beradi
--      2) "Butunlay o'chirish" do'konni zakazlari tarixi bilan birga o'chiradi (egasi so'radi, 30-dekabr)
--      3) ovoz tekshiruvi natijasi: telefonda ovoz chiqdimi (sababi bilan)

create table if not exists public.help_threads (
  id uuid primary key default gen_random_uuid(),       -- hisobsiz odamga kalit ham shu: bilmagan odam o'qiy olmaydi
  no bigint generated always as identity (start with 101) unique,
  user_id uuid references public.profiles(id) on delete cascade,
  store_name text not null default '', kind text not null default 'mijoz',
  name text not null, phone text not null default '',
  closed boolean not null default false, wait boolean not null default true, -- wait: admin javobi kutilyapti
  fresh boolean not null default false,                                       -- fresh: odam javobni hali ko'rmagan
  ip text, created_at timestamptz not null default now(), last_at timestamptz not null default now()
);
create table if not exists public.help_msgs (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.help_threads(id) on delete cascade,
  admin boolean not null default false, body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists help_msgs_thread on public.help_msgs(thread_id, id);
create index if not exists help_threads_last on public.help_threads(last_at desc);
create unique index if not exists help_threads_user on public.help_threads(user_id) where user_id is not null; -- bitta odam — bitta suhbat
create table if not exists public.sound_checks (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  user_id uuid references public.profiles(id) on delete cascade, played boolean, heard boolean, why text not null default '', device text not null default ''
);
alter table public.help_threads enable row level security; alter table public.help_msgs enable row level security; alter table public.sound_checks enable row level security;
revoke all on public.help_threads, public.help_msgs, public.sound_checks from public, anon, authenticated;
grant all on public.help_threads, public.help_msgs, public.sound_checks to service_role;

create or replace function public.help_json(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', t.id, 'no', t.no, 'name', t.name, 'phone', t.phone, 'store', t.store_name, 'kind', t.kind, 'closed', t.closed, 'fresh', t.fresh, 'wait', t.wait,
    'msgs', coalesce((select json_agg(json_build_object('id', m.id, 'admin', m.admin, 'body', m.body, 'at', m.created_at) order by m.id)
                        from (select * from help_msgs where thread_id = t.id order by id desc limit 200) m), '[]'::json))
    from help_threads t where t.id = p_id
$$;

/* Kimning suhbati: hisobiga kirgan bo'lsa — hisobiniki, bo'lmasa telefonida saqlangan kaliti */
create or replace function public.help_find(p_key uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when live_uid() is not null then (select id from help_threads where user_id = live_uid())
              else (select id from help_threads where id = p_key and user_id is null) end
$$;

create or replace function public.help_send(p_key uuid, p_body text, p_name text default '', p_phone text default '') returns json
language plpgsql security definer set search_path = public as $$
declare v_id uuid; me profiles%rowtype; v_uid uuid := live_uid(); v_body text := trim(coalesce(p_body, '')); v_name text := trim(coalesce(p_name, '')); v_phone text := left(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), 16);
        v_ip text := request_ip(); v_store text := ''; v_kind text := 'mijoz'; v_new boolean := false;
begin
  if auth.uid() is not null and v_uid is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if char_length(v_body) < 2 then raise exception 'Muammoni yozing' using errcode = 'P0001'; end if;
  if char_length(v_body) > 1000 then raise exception 'Xabar 1000 ta belgidan oshmasin' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('yordam' || coalesce(v_uid::text, p_key::text, '')));
  v_id := help_find(p_key);
  if v_id is null then
    if v_uid is not null then
      select * into me from profiles where id = v_uid;
      if me.role = 'super_admin' then raise exception 'Bu suhbatda siz javob berasiz: “7” paneldagi Murojaatlar' using errcode = 'P0001'; end if;
      select coalesce(s.name, '') into v_store from stores s where s.id = me.store_id or s.owner_id = me.id order by (s.id = me.store_id) desc nulls last limit 1;
      v_kind := case when me.role = 'courier' then 'kuryer' when me.role = 'customer' and coalesce(v_store, '') = '' then 'mijoz' else 'dokon' end;
      v_name := coalesce(nullif(v_name, ''), nullif(me.full_name, ''), 'Foydalanuvchi'); v_phone := coalesce(nullif(v_phone, ''), me.phone, '');
    else
      if p_key is null then raise exception 'Sahifani yangilang' using errcode = 'P0001'; end if;
      if exists (select 1 from help_threads where id = p_key) then raise exception 'Bu suhbat hisobingizga bog''langan. Avval tizimga kiring' using errcode = 'P0001'; end if;
      if char_length(v_name) < 2 then raise exception 'Ismingizni kiriting' using errcode = 'P0001'; end if;
    end if;
    -- spam: bitta internetdan kuniga 5 ta, hammasi bo'lib 300 ta yangi suhbat
    if v_ip is not null and (select count(*) from help_threads where ip = v_ip and created_at > now() - interval '1 day') >= 5
       or (select count(*) from help_threads where created_at > now() - interval '1 day') >= 300 then
      raise exception 'Bugun murojaatlar ko''p. Ertaga yozing yoki do''koningizga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    delete from help_threads where last_at < now() - interval '180 days';
    insert into help_threads(id, user_id, store_name, kind, name, phone, ip) values (coalesce(case when v_uid is null then p_key end, gen_random_uuid()), v_uid, coalesce(v_store, ''), v_kind, left(v_name, 80), v_phone, v_ip) returning id into v_id;
    v_new := true;
  end if;
  -- internet uzilib qayta bosilsa bir xil xabar ikki marta tushmaydi
  if not exists (select 1 from help_msgs where thread_id = v_id and not admin and body = v_body and created_at > now() - interval '2 minutes') then
    if (select count(*) from help_msgs where thread_id = v_id and not admin and created_at > now() - interval '10 minutes') >= 10 then
      raise exception 'Juda tez yozyapsiz. Bir necha daqiqa kuting' using errcode = 'P0001';
    end if;
    insert into help_msgs(thread_id, body) values (v_id, v_body);
    update help_threads set wait = true, closed = false, fresh = false, last_at = now() where id = v_id;
    perform notify_call(jsonb_build_object('event', 'help_new', 'thread', v_id), 'admin-bot');
  end if;
  return help_json(v_id);
end $$;

create or replace function public.help_get(p_key uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_id uuid; r json;
begin
  -- hisobsiz yozib, keyin kirgan bo'lsa suhbati hisobiga o'tadi
  if live_uid() is not null and p_key is not null and help_find(p_key) is null and not coalesce(is_super_admin(), false) then
    update help_threads set user_id = live_uid() where id = p_key and user_id is null;
  end if;
  v_id := help_find(p_key);
  if v_id is null then return null; end if;
  r := help_json(v_id);
  update help_threads set fresh = false where id = v_id and fresh;
  return r;
end $$;

/* Javob keldimi: ochmasdan so'raladi (belgi va xabar uchun) */
create or replace function public.help_fresh(p_key uuid default null) returns text
language sql stable security definer set search_path = public as $$
  select (select left(m.body, 140) from help_msgs m where m.thread_id = t.id and m.admin order by m.id desc limit 1) from help_threads t where t.id = help_find(p_key) and t.fresh
$$;

create or replace function public.help_list(p_all boolean default false) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select coalesce(json_agg(x order by x.wait desc, x.last_at desc), '[]'::json) from (
    select t.id, t.no, t.name, t.phone, t.store_name as store, t.kind, t.closed, t.wait, t.last_at,
           (select left(m.body, 160) from help_msgs m where m.thread_id = t.id order by m.id desc limit 1) as last
      from help_threads t where p_all or not t.closed order by t.wait desc, t.last_at desc limit 200) x);
end $$;

create or replace function public.help_open(p_id uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return help_json(p_id);
end $$;

create or replace function public.help_answer(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare v_body text := trim(coalesce(p_body, ''));
begin
  if char_length(v_body) not between 1 and 1000 then raise exception 'Javob 1–1000 ta belgi bo''lsin' using errcode = 'P0001'; end if;
  update help_threads set wait = false, closed = false, fresh = true, last_at = now() where id = p_id;
  if not found then raise exception 'Suhbat topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from help_msgs where thread_id = p_id and admin and body = v_body and created_at > now() - interval '20 seconds') then return; end if;
  insert into help_msgs(thread_id, admin, body) values (p_id, true, v_body);
  perform notify_call(jsonb_build_object('event', 'help_reply', 'thread', p_id), 'notify');
end $$;

create or replace function public.help_reply(p_id uuid, p_body text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  perform help_answer(p_id, p_body);
  return help_json(p_id);
end $$;

create or replace function public.help_done(p_id uuid, p_closed boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  update help_threads set closed = coalesce(p_closed, true), wait = false where id = p_id;
end $$;

/* Bot uchun (faqat server): xabar matni va kimga borishi; Telegramdan javob */
create or replace function public.bot_help(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('no', t.no, 'name', t.name, 'phone', t.phone, 'store', t.store_name, 'kind', t.kind,
    'ask', (select m.body from help_msgs m where m.thread_id = t.id and not m.admin order by m.id desc limit 1),
    'answer', (select m.body from help_msgs m where m.thread_id = t.id and m.admin order by m.id desc limit 1),
    'admins', admin_telegram_chats(), 'chats', (select coalesce(array_agg(distinct l.chat_id), '{}') from tg_links l where l.user_id = t.user_id))
    from help_threads t where t.id = p_id
$$;
create or replace function public.bot_help_act(p_chat bigint, p_no bigint, p_id uuid, p_body text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_chat is null or not (p_chat = any(admin_telegram_chats())) then return 'forbidden'; end if;
  select id into v_id from help_threads where id = p_id or no = p_no limit 1;
  if v_id is null then return 'not_found'; end if;
  if p_body is null then update help_threads set closed = true, wait = false where id = v_id; return 'done'; end if;
  perform help_answer(v_id, p_body);
  return 'sent';
end $$;

create or replace function public.log_sound(p_played boolean, p_heard boolean, p_why text default '', p_device text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from sound_checks where at > now() - interval '1 day') >= 300 then return; end if;
  delete from sound_checks where at < now() - interval '30 days';
  insert into sound_checks(user_id, played, heard, why, device) values (live_uid(), p_played, p_heard, left(coalesce(p_why, ''), 200), left(coalesce(p_device, ''), 200));
end $$;

revoke all on function public.help_json(uuid), public.help_find(uuid), public.help_answer(uuid, text), public.bot_help(uuid), public.bot_help_act(bigint, bigint, uuid, text),
  public.help_send(uuid, text, text, text), public.help_get(uuid), public.help_fresh(uuid), public.help_list(boolean), public.help_open(uuid), public.help_reply(uuid, text), public.help_done(uuid, boolean),
  public.log_sound(boolean, boolean, text, text) from public, anon, authenticated;
grant execute on function public.help_send(uuid, text, text, text), public.help_get(uuid), public.help_fresh(uuid), public.log_sound(boolean, boolean, text, text) to anon, authenticated;
grant execute on function public.help_list(boolean), public.help_open(uuid), public.help_reply(uuid, text), public.help_done(uuid, boolean) to authenticated;
grant execute on function public.bot_help(uuid), public.bot_help_act(bigint, bigint, uuid, text) to service_role;

/* Butunlay o'chirish: zakazlar tarixi ham o'chadi. Himoya: faqat sayt admini va faqat muzlatilgan do'kon */
create or replace function public.admin_delete_store(p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; o profiles%rowtype; n int;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if s.status <> 'BLOCKED' then raise exception 'Avval do''konni yoping' using errcode = 'P0001'; end if;
  select * into o from profiles where id = s.owner_id;
  delete from payments where order_id in (select id from orders where store_id = s.id);
  delete from orders where store_id = s.id; get diagnostics n = row_count;
  update orders set courier_id = null where courier_id in (select id from profiles where store_id = s.id and panel is not null);
  delete from auth.users where id in (select id from profiles where store_id = s.id and panel is not null);
  update profiles set role = 'customer', region_id = null where store_id = s.id and id <> s.owner_id and role in ('manager', 'courier');
  delete from stores where id = s.id;
  if o.role = 'seller' then
    update orders set customer_id = null where customer_id = o.id;
    delete from auth.users where id = o.id;
  end if;
  perform log_audit('Super Admin', s.name || ' butunlay o''chirildi (' || n || ' ta zakaz tarixi bilan)');
end $$;

-- ===== 064_naqd_qaytarish_bonus.sql =====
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

-- ===== 065_ochilish_narxi.sql =====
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

-- ===== 066_yangi_dokon_korinishi.sql =====
-- 066 (egasi tanladi, 30-dekabr): yangi do'kon menyusi qatorda 2 tadan ochiladi — taomlar birinchi ekranda. Egasi "Rasm va ko'rinish"da almashtiradi, ochiq do'konlarga tegmaydi
create or replace function public.store_first_layout() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'APPROVED' and old.status is distinct from 'APPROVED' and old.approved_at is null and new.layout is null then new.layout := 'B'; end if;
  return new;
end $$;
revoke all on function public.store_first_layout() from public, anon, authenticated;

-- ===== 067_uch_panel_chegirma.sql =====
-- =====================================================================
-- 067 (30-dekabr, egasi so'radi va tanladi)
-- 1) Zakazni KURYER qabul qiladi va yetkazadi; sotuvchi faqat ko'radi va mahsulot joylaydi. Olib ketish zakazini do'kon o'zi beradi
-- 2) Chegirma: bitta tugma, hamma mahsulot narxi tushadi (20% yoki o'zi yozgan foiz), o'chirilsa asl narx qaytadi
-- 3) Vaqt haqiqiy: yetkazilgan zakazlardan hisoblanadi, taxminiy 25 daqiqa olib tashlandi
-- 4) Yetkazish faqat do'konning o'z viloyati ichida
-- =====================================================================

-- ---------- 1. Kuryer ----------
alter policy orders_read on public.orders using (
  customer_id = (select auth.uid()) or courier_id = (select auth.uid()) or (select is_admin())
  or (status <> 'AWAITING_PAYMENT'::order_status and store_id = any ((select my_store_ids())::uuid[]))
  or (status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') and not pickup and courier_id is null and store_id = any ((select my_courier_store_ids())::uuid[])));

CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
  v_mine boolean;
  v_own boolean := false;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  -- 045: ikkinchi telefon yoki ikki marta bosish: holat allaqachon shu — xato emas
  v_mine := coalesce(is_store_seller(o.store_id), false) or (v_role = 'courier' and o.courier_id is not null and o.courier_id = auth.uid());
  if v_mine and o.status = p_status then return; end if;
  -- 067: do'konning o'z kuryeri hali olinmagan yangi zakazni ham rad eta oladi (mahsulot tugagan, soxta)
  v_own := v_role = 'courier' and o.courier_id is null and exists (select 1 from profiles p where p.id = live_uid() and p.store_id = o.store_id and p.role = 'courier');

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') and p_status = 'ON_THE_WAY')
         or (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  if not v_ok and coalesce(v_own, false) and not o.pickup then
    v_ok := o.status = 'YANGI' and p_status = 'RAD_ETILDI';
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok and v_mine then
    raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001';
  end if;
  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

CREATE OR REPLACE FUNCTION public.claim_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = auth.uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if found and o.courier_id = me.id and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then return; end if; -- ikki marta bosildi: allaqachon sizniki
  if not found or o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') or o.courier_id is not null then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki tayyor emas' using errcode = 'P0001';
  end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if not courier_can_take(o.store_id) then
    raise exception 'Bu buyurtma sizga tegishli emas (boshqa do''kon yoki hudud)' using errcode = 'P0001';
  end if;
  update orders set courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, o.status, 'Kuryer qabul qildi: ' || me.full_name);
  perform log_audit('Kuryer', me.full_name || ' #' || p_order_id || ' ni oldi');
end $function$;

CREATE OR REPLACE FUNCTION public.release_order(p_order_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := auth_role() = 'courier' and o.courier_id = auth.uid();
  if not coalesce(v_me, false) and not coalesce(is_store_seller(o.store_id), false) then
    raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001';
  end if;
  if o.pickup or o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') or (o.status <> 'ON_THE_WAY' and o.courier_id is null) then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set status = 'TAYYOR', courier_id = null, courier_name = null, courier_phone = null, nag = 0 where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', v_note); -- shu vaqtdan boshqa kuryerlarga yana jiringlaydi
  -- 050: do'kon almashtirdi — eski kuryer bilib qolsin, bitta zakazga ikki kuryer bormasin
  if not coalesce(v_me, false) and o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'released', 'order_id', p_order_id, 'user_id', o.courier_id));
  end if;
  -- holat o'zgarmadi (TAYYOR edi): boshqa kuryerlarga darhol xabar (aks holda trigger yuboradi)
  if o.status = 'TAYYOR' then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', 'TAYYOR'));
  end if;
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $function$;

CREATE OR REPLACE FUNCTION public.flag_fake_order(p_order_id bigint)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; v_reason text := 'Buyurtma telefon orqali tasdiqlanmadi';
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or exists (select 1 from profiles p where p.id = live_uid() and p.role = 'courier' and p.store_id = o.store_id and (o.courier_id is null or o.courier_id = p.id))) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from phone_flags where order_id = p_order_id) then
    return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', true);
  end if;
  if o.payment_status <> 'PENDING' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;

  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by) values (o.customer_phone, o.customer_name, o.store_id, o.id, auth.uid());
  update orders set status = 'RAD_ETILDI', reject_reason = v_reason where id = p_order_id;
  -- taom hali tayyor bo'lmagan: zaxira qaytadi. Tayyor yoki yo'lda — taom pishgan, qaytmaydi
  if o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') then perform restock_order(p_order_id); end if;
  insert into order_events(order_id, status, note) values (p_order_id, 'RAD_ETILDI', v_reason);
  perform log_audit('Do''kon', '#' || p_order_id || ': ' || o.status || ' → soxta buyurtma deb belgilandi');
  if o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI'));
  end if;
  return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', false);
end $function$;

CREATE OR REPLACE FUNCTION public.order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                  where (p_event in ('new', 'waiting', 'nocourier') and not o.pickup and p.role = 'courier'
                         and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
                     or (p_event = 'stuck' and p.id = o.courier_id)
                     or (p_event in ('paid', 'refund', 'nocourier') and p.id = (select s.owner_id from stores s where s.id = o.store_id))
                     or (p.store_id = o.store_id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
                     or p.id = (select s.owner_id from stores s where s.id = o.store_id and (p_event = 'new' or not store_seller_reached(s.id)))
                     or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;

CREATE OR REPLACE FUNCTION public.push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event = 'soon' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order where not o.pickup and p.role = 'courier' and p.store_id = o.store_id)
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       (p_event in ('new', 'waiting', 'nocourier') and d.user_id in (select p.id from profiles p join orders o on o.id = p_order
          where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id)))))
       or (p_event = 'stuck' and d.user_id = (select courier_id from orders where id = p_order))
       or (p_event in ('paid', 'refund', 'nocourier') and d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order))
       or d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event in ('app_new', 'courier_new', 'late') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

-- Kuryer yangi zakazni qabul qiladi: bir bosishda qabul + tayyorlanmoqda. p_called — mijoz bilan gaplashdi (yangi raqam)
create or replace function public.courier_accept(p_order_id bigint, p_called boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; me profiles%rowtype;
begin
  select * into me from profiles where id = live_uid();
  if me.role is distinct from 'courier' then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.courier_id = me.id and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then return; end if;
  if not courier_can_take(o.store_id) then raise exception 'Bu buyurtma sizga tegishli emas (boshqa do''kon yoki hudud)' using errcode = 'P0001'; end if;
  if o.pickup then raise exception 'Bu buyurtmani mijoz o''zi olib ketadi' using errcode = 'P0001'; end if;
  if o.courier_id is not null or o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki u yopilgan' using errcode = 'P0001';
  end if;
  if o.status <> 'YANGI' then perform claim_order(p_order_id); return; end if;
  if order_needs_call(o) and not coalesce(p_called, false) then
    raise exception 'Yangi raqam: avval mijoz bilan gaplashing' using errcode = 'P0001';
  end if;
  update orders set status = 'TASDIQLANDI', courier_id = me.id, courier_name = me.full_name, courier_phone = me.phone,
         call_checked_at = case when p_called then now() else call_checked_at end,
         call_checked_by = case when p_called then me.id else call_checked_by end,
         call_checked_name = case when p_called then coalesce(nullif(me.full_name, ''), me.phone) else call_checked_name end
   where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TASDIQLANDI', 'Kuryer qabul qildi: ' || coalesce(me.full_name, ''));
  update orders set status = 'TAYYORLANMOQDA' where id = p_order_id;
  insert into order_events(order_id, status) values (p_order_id, 'TAYYORLANMOQDA');
  perform log_audit('Kuryer', coalesce(me.full_name, '') || ' #' || p_order_id || ' ni qabul qildi');
end $$;
revoke all on function public.courier_accept(bigint, boolean) from public, anon;
grant execute on function public.courier_accept(bigint, boolean) to authenticated;

-- Kuryer avval qo'ng'iroq qilishi kerak bo'lgan yangi zakazlar
create or replace function public.courier_need_calls() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(o.id), '{}') from orders o
   where o.status = 'YANGI' and not o.pickup and o.courier_id is null and o.store_id = any (my_courier_store_ids()) and order_needs_call(o)
$$;
revoke all on function public.courier_need_calls() from public, anon;
grant execute on function public.courier_need_calls() to authenticated;

-- ---------- 2. Chegirma ----------
alter table public.stores add column if not exists sale_pct int;
alter table public.stores add column if not exists real_minutes int;
alter table public.products add column if not exists full_price int;
alter table public.products add column if not exists full_old int;
alter table public.products add column if not exists full_variants jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stores_sale_chk') then
    alter table public.stores add constraint stores_sale_chk check (sale_pct is null or sale_pct between 1 and 90);
  end if;
end $$;

-- Chegirmali narx: pastga, 100 so'mga yaxlitlanadi (arzon narsada 1 so'mgacha). Mijoz va'da qilingan foizdan kam olmaydi
create or replace function public.sale_price(p int, pct int) returns int language sql immutable set search_path = public as $$
  select case when p >= 1000 then greatest(100, (p::bigint * (100 - pct) / 100 / 100)::int * 100) else greatest(1, (p::bigint * (100 - pct) / 100)::int) end
$$;

-- full_* — asl narx (faqat chegirma yoniq paytda). Narxni sotuvchi o'zgartirsa, yozgani asl narx deb olinadi
create or replace function public.product_sale() returns trigger language plpgsql set search_path = public as $$
declare v_pct int; v_var boolean := jsonb_array_length(coalesce(new.variants, '[]'::jsonb)) > 0; v_new boolean;
begin
  select sale_pct into v_pct from stores where id = new.store_id;
  if v_pct is null then
    if new.full_price is not null then
      new.price := new.full_price; new.old_price := new.full_old; new.variants := coalesce(new.full_variants, new.variants);
    end if;
    new.full_price := null; new.full_old := null; new.full_variants := null;
    return new;
  end if;
  if tg_op = 'INSERT' then v_new := true;
  elsif new.full_price is null then v_new := true;
  elsif new.full_price is distinct from old.full_price or new.full_old is distinct from old.full_old or new.full_variants is distinct from old.full_variants then
    v_new := false; -- yangi asl narx to'g'ridan yozildi
    if v_var and new.variants is distinct from old.variants then new.full_variants := new.variants; end if;
    if not v_var then new.full_variants := '[]'::jsonb; end if;
  elsif v_var then v_new := new.variants is distinct from old.variants;
  else v_new := new.price is distinct from old.price or new.old_price is distinct from old.old_price or new.variants is distinct from old.variants; end if;
  if v_new then
    -- faqat narx yozilgan bo'lsa, eski narx katagidagi chegirma soni asl eski narx deb olinmaydi
    if tg_op = 'UPDATE' and old.full_price is not null and new.old_price is not distinct from old.old_price then new.full_old := old.full_old; else new.full_old := new.old_price; end if;
    new.full_price := new.price; new.full_variants := coalesce(new.variants, '[]'::jsonb);
  end if;
  if new.full_old <= new.full_price then new.full_old := null; end if;
  if v_var then
    select jsonb_agg(jsonb_set(e, '{price}', to_jsonb(sale_price((e->>'price')::int, v_pct))) order by n) into new.variants
      from jsonb_array_elements(new.full_variants) with ordinality x(e, n);
    select min((e->>'price')::int) into new.price from jsonb_array_elements(new.variants) e;
    select min((e->>'price')::int) into new.old_price from jsonb_array_elements(new.full_variants) e;
  else
    new.price := sale_price(new.full_price, v_pct);
    new.old_price := case when new.full_price > new.price then new.full_price end;
  end if;
  return new;
end $$;
revoke all on function public.product_sale() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'products_sale_trg') then
    create trigger products_sale_trg before insert or update of price, old_price, variants, full_price, full_old, full_variants, store_id on public.products
      for each row execute function product_sale();
  end if;
end $$;

-- Yoqish: 1–90. O'chirish: null yoki 0. Egasi va sotuvchi
create or replace function public.set_sale(p_store uuid, p_pct int) returns int
language plpgsql security definer set search_path = public as $$
declare v int := nullif(p_pct, 0);
begin
  if not coalesce(is_store_seller(p_store), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if v is not null and v not between 1 and 90 then raise exception 'Chegirma 1%% dan 90%% gacha bo''ladi' using errcode = 'P0001'; end if;
  update stores set sale_pct = v where id = p_store and sale_pct is distinct from v;
  if found then
    update products set full_price = full_price where store_id = p_store;
    perform log_audit('Do''kon', case when v is null then 'chegirma o''chirildi' else 'hamma mahsulotga ' || v || '% chegirma yoqildi' end);
  end if;
  return v;
end $$;
revoke all on function public.set_sale(uuid, int) from public, anon;
grant execute on function public.set_sale(uuid, int) to authenticated;

-- ---------- 3. Haqiqiy vaqt ----------
-- Oxirgi 20 ta yetkazilgan zakazning o'rtasi (buyurtmadan eshikkacha). 3 tadan kam bo'lsa vaqt ko'rsatilmaydi
create or replace function public.store_real_time() returns trigger language plpgsql security definer set search_path = public as $$
declare v int; n int;
begin
  select count(*), round(percentile_cont(0.5) within group (order by m)) into n, v from (
    select extract(epoch from (case when o.id = new.id then now() else o.status_at end) - o.created_at) / 60 as m from orders o
     where o.store_id = new.store_id and o.status = 'YETKAZILDI' and not o.pickup and not o.auto_closed and o.created_at > now() - interval '60 days'
       and (case when o.id = new.id then now() else o.status_at end) - o.created_at between interval '2 minutes' and interval '3 hours'
     order by o.id desc limit 20) x;
  update stores set real_minutes = case when n >= 3 then greatest(5, v) end where id = new.store_id and real_minutes is distinct from (case when n >= 3 then greatest(5, v) end);
  return null;
end $$;
revoke all on function public.store_real_time() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'orders_real_time_trg') then
    create trigger orders_real_time_trg after update of status on public.orders for each row
      when (new.status = 'YETKAZILDI' and old.status is distinct from new.status) execute function store_real_time();
  end if;
end $$;
-- Sayt o'zi qo'ygan 25 daqiqa hech kim o'lchamagan son edi
update public.stores set prep_minutes = null where prep_minutes = 25;

-- ---------- 4. Yetkazish faqat o'z viloyatida ----------
create or replace function public.store_own_region() returns trigger language plpgsql set search_path = public as $$
begin
  if (tg_op = 'INSERT' or new.delivery_areas is distinct from old.delivery_areas) and jsonb_typeof(new.delivery_areas) = 'array'
     and exists (select 1 from jsonb_array_elements(new.delivery_areas) a join districts d on d.id = (a->>'district_id')::int where d.region_id <> new.region_id) then
    raise exception 'Faqat o''z viloyatingiz ichida yetkazish mumkin' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.store_own_region() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'stores_own_region_trg') then
    create trigger stores_own_region_trg before insert or update of delivery_areas on public.stores for each row execute function store_own_region();
  end if;
end $$;

-- ===== 068_narx_199.sql =====
-- 068 (egasi aytdi, 31-dekabr): oylik narx hammaga doim 199 000. 299 000 va "birinchi 50 ta do'kon" qoidasi olib tashlandi.
-- launch_closed_at to'lgach launch_left() = 0, launch_lock va launch_close (065) hech narsa qilmaydi: narx faqat "7" panelidagi tarifdan olinadi
update public.settings set launch_closed_at = now() where id = 1 and launch_closed_at is null;
update public.settings set full_price = launch_price where id = 1 and full_price is distinct from launch_price;
update public.plans set price = 199000 where id = 'START' and price = 299000;

-- ===== 069_eng_kop_va_yuk.sql =====
-- 069 (31-dekabr): "Eng ko'p olinadi" haqiqiy savdodan, kuryer paneli ko'p zakazda ham yengil
alter table public.stores add column if not exists top_product uuid;

-- Zakaz yetkazilganda: haqiqiy vaqt (067) va oxirgi 30 kunda eng ko'p zakazga tushgan mahsulot. 3 ta zakazdan kam bo'lsa ko'rsatilmaydi
create or replace function public.store_real_time() returns trigger language plpgsql security definer set search_path = public as $$
declare v int; n int; v_top uuid;
begin
  select count(*), round(percentile_cont(0.5) within group (order by m)) into n, v from (
    select extract(epoch from (case when o.id = new.id then now() else o.status_at end) - o.created_at) / 60 as m from orders o
     where o.store_id = new.store_id and o.status = 'YETKAZILDI' and not o.pickup and not o.auto_closed and o.created_at > now() - interval '60 days'
       and (case when o.id = new.id then now() else o.status_at end) - o.created_at between interval '2 minutes' and interval '3 hours'
     order by o.created_at desc limit 20) x;
  select i.product_id into v_top from (select id from orders where store_id = new.store_id and status = 'YETKAZILDI' and created_at > now() - interval '30 days' order by created_at desc limit 500) o
    join order_items i on i.order_id = o.id join products p on p.id = i.product_id and p.is_active
   group by i.product_id having count(distinct o.id) >= 3 order by count(distinct o.id) desc, sum(i.qty) desc, i.product_id limit 1;
  update stores set real_minutes = case when n >= 3 then greatest(5, v) end, top_product = v_top
   where id = new.store_id and (real_minutes is distinct from (case when n >= 3 then greatest(5, v) end) or top_product is distinct from v_top);
  return null;
end $$;
revoke all on function public.store_real_time() from public, anon, authenticated;

-- Do'konlar ro'yxati har zakaz uchun qayta hisoblanmaydi: bir marta olinadi
create or replace function public.courier_need_calls() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(o.id), '{}') from orders o
   where o.status = 'YANGI' and not o.pickup and o.courier_id is null and o.store_id = any ((select my_courier_store_ids())::uuid[]) and order_needs_call(o)
$$;
revoke all on function public.courier_need_calls() from public, anon;
grant execute on function public.courier_need_calls() to authenticated;

create index if not exists sound_checks_user_idx on public.sound_checks(user_id);

-- ===== 070_bot_bolimlar.sql =====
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

-- ===== 071_ilova_va_kartalar.sql =====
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

-- ===== 072_bekor_yoq.sql =====
-- 072 (31-dekabr): mijoz do'konga tushgan zakazni bekor qila olmaydi; bosh sahifa kartasida mahsulot yo'q; kuryer ulanmagan bo'lsa egasi darrov biladi
CREATE OR REPLACE FUNCTION public.cancel_order_core(p_order_id bigint, p_who text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR','RAD_ETILDI') then raise exception 'Buyurtma allaqachon bekor qilingan' using errcode = 'P0001'; end if;
  -- 072 (egasi so'rovi): do'konga tushgan zakazni mijoz bekor qila olmaydi. Faqat to'lanmay, do'konga bormagan zakaz yopiladi
  if o.status <> 'AWAITING_PAYMENT' then
    raise exception 'Berilgan buyurtma bekor qilinmaydi. Do''konga qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  update orders set status = 'BEKOR',
         payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  perform restock_order(p_order_id);
  insert into order_events(order_id, status, note) values (p_order_id, 'BEKOR', 'Mijoz bekor qildi');
  perform log_audit(p_who, 'Buyurtma #' || p_order_id || ' bekor qilindi');
end $function$;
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
    'items', (select coalesce(json_agg(to_jsonb(s) order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$function$;
/* Yangi zakaz do'kon kuryeriga yetadimi: Telegrami yoki telefon xabari yoqilgan kuryer bormi */
create or replace function public.order_courier_reached(p_order bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select o.pickup or exists (select 1 from profiles p where p.role = 'courier' and p.store_id = o.store_id
           and (exists (select 1 from tg_links l where l.user_id = p.id) or exists (select 1 from push_devices d where d.user_id = p.id)))
         or store_needs_platform_courier(o.store_id)
    from orders o where o.id = p_order
$$;
revoke all on function public.order_courier_reached(bigint) from public, anon, authenticated; grant execute on function public.order_courier_reached(bigint) to service_role;

-- ===== 073_bitta_rasm.sql =====
-- 073 (31-dekabr): do'kon ochishda bitta rasm va logo; kirish surati so'ralmaydi
CREATE OR REPLACE FUNCTION public.register_store(p_name text, p_category text, p_description text, p_plan text, p_region text, p_district text, p_address text, p_landmark text, p_phone text, p_lat double precision, p_lng double precision, p_schedule jsonb, p_delivery_fee integer, p_free_from integer, p_areas jsonb, p_min_order integer, p_prep integer, p_logo text, p_banner text, p_storefront text, p_license text, p_mfy text DEFAULT ''::text, p_card_agreed boolean DEFAULT false, p_need_courier boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_trial boolean; v_id uuid; v_slug text; v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from stores where owner_id = auth.uid()) then
    raise exception 'Sizda allaqachon do''kon arizasi bor' using errcode = 'P0001';
  end if;
  -- panel yoki xodim hisobidan ochilsa, u bir vaqtda ham xodim, ham ega bo'lib qolardi
  if exists (select 1 from profiles where id = auth.uid() and role in ('manager', 'courier')) then
    raise exception 'Siz do''kon xodimi hisobidasiz. Do''kon ochish uchun chiqib, o''z raqamingiz bilan kiring' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Do''kon nomini kiriting (2–80 belgi)' using errcode = 'P0001'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from plans where id = p_plan and is_custom) then
    raise exception 'Individual tarif uchun Telegramda @ozodbekvaliyevv ga yozing' using errcode = 'P0001';
  end if;
  select is_trial into v_trial from plans where id = p_plan;
  if not coalesce(p_card_agreed, false) then -- 041: hamma tarifda
    raise exception 'Do''kon shartlariga rozilikni belgilang. Belgi ko''rinmasa, sahifani yangilang' using errcode = 'P0001';
  end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman yoki shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = trim(p_district)) then
    raise exception 'Tuman yoki shaharni ro''yxatdan tanlang' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_mfy, ''))) not between 2 and 120 then raise exception 'Mahallani (MFY) tanlang' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 5 then raise exception 'Ko''cha va uy raqamini aniq yozing' using errcode = 'P0001'; end if;
  -- O'zbekiston chegarasi (taxminiy to'rtburchak) — noto'g'ri nuqtani to'xtatadi
  if p_lat is null or p_lng is null or p_lat not between 37.1 and 45.6 or p_lng not between 55.9 and 73.2 then
    raise exception 'Do''kon joyini xaritada belgilang (O''zbekiston hududida)' using errcode = 'P0001';
  end if;
  if p_min_order is null or p_min_order not between 0 and 1000000 then raise exception 'Eng kam buyurtma 0–1 000 000 so''m' using errcode = 'P0001'; end if;
  if p_prep is not null and p_prep not between 5 and 180 then raise exception 'Tayyorlash vaqti 5–180 daqiqa' using errcode = 'P0001'; end if;
  if p_delivery_fee is not null and p_delivery_fee not between 0 and 200000 then raise exception 'Yetkazish narxi 0–200 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_free_from, 0) <> 0 and p_free_from not between 1000 and 10000000 then raise exception 'Bepul yetkazish summasi kamida 1 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_banner, '') = '' then raise exception 'Do''kon rasmini yuklang' using errcode = 'P0001'; end if;
  -- Guvohnoma endi talab qilinmaydi; eski ilova yuborsa — faqat o'z papkasidagi fayl qabul qilinadi
  if coalesce(p_license, '') <> '' and p_license not like auth.uid()::text || '/%' then
    raise exception 'Hujjat fayli noto''g''ri' using errcode = 'P0001';
  end if;

  v_slug := coalesce(nullif(slugify(p_name), ''), 'dokon');
  -- 042: yagona manzilni store_slug_guard tanlaydi

  insert into stores(owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone,
                     lat, lng, schedule, delivery_fee, free_from, delivery_areas, min_order, prep_minutes,
                     logo_url, banner_url, storefront_url, plan_id, status, card_agreed_at, needs_courier)
  values (auth.uid(), v_slug, trim(p_name), p_category, left(trim(coalesce(p_description, '')), 300), p_region, trim(p_district), trim(p_mfy),
          trim(p_address), coalesce(trim(p_landmark), ''), v_phone, p_lat, p_lng, p_schedule, p_delivery_fee, nullif(p_free_from, 0), coalesce(p_areas, '[]'::jsonb), p_min_order, p_prep,
          nullif(p_logo, ''), p_banner, nullif(p_storefront, ''), p_plan, 'PENDING', now(), coalesce(p_need_courier, false))
  returning id into v_id;
  if coalesce(p_license, '') <> '' then
    insert into store_docs(store_id, license_path) values (v_id, p_license);
  end if;

  perform log_audit('Ariza', 'Yangi do''kon arizasi: ' || trim(p_name));
  return v_id;
end $function$;

-- ===== 074_ottiz_tort.sql =====
-- 074 (31-dekabr): 34 ta muammo. Kuryersiz do'kon zakaz olmaydi, 10 daqiqada bekor qilish, topshirish kodi, tasdiqlangan bonus,
-- do'konning tarifi yashirin, o'xshash qidiruv, uzoq zaxira, keraksiz rasmlar, 1 yildan keyin shaxsiy ma'lumot o'chadi
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

/* 1. Kuryeri ulangan do'kon. Ulangan: botga bog'langan yoki telefon bildirishnomasi yoqilgan */
alter table stores add column if not exists courier_ready boolean not null default false;
create or replace function store_courier_ok(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from stores s join profiles p on p.role = 'courier'
                   and (p.store_id = s.id or (p.store_id is null and p.region_id = s.region_id and store_needs_platform_courier(s.id)))
                  where s.id = p_store
                    and (exists (select 1 from tg_links l where l.user_id = p.id) or exists (select 1 from push_devices d where d.user_id = p.id)))
$$;
create or replace function refresh_couriers(p_store uuid default null) returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if p_store is not null then
    update stores set courier_ready = not courier_ready where id = p_store and courier_ready is distinct from store_courier_ok(id);
  else
    update stores set courier_ready = not courier_ready where status = 'APPROVED' and courier_ready is distinct from store_courier_ok(id);
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function courier_link_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid; u uuid[] := '{}';
begin
  if tg_table_name = 'profiles' then
    if tg_op <> 'INSERT' then u := u || old.store_id; end if;
    if tg_op <> 'DELETE' then u := u || new.store_id; end if;
  else
    if tg_op <> 'INSERT' then u := u || (select store_id from profiles where id = old.user_id and role = 'courier'); end if;
    if tg_op <> 'DELETE' then u := u || (select store_id from profiles where id = new.user_id and role = 'courier'); end if;
  end if;
  foreach v in array array(select distinct x from unnest(u) x where x is not null) loop perform refresh_couriers(v); end loop;
  return null;
end $$;
create or replace trigger tg_links_courier_trg after insert or update or delete on tg_links for each row execute function courier_link_changed();
create or replace trigger push_courier_trg after insert or delete or update of user_id on push_devices for each row execute function courier_link_changed();
create or replace trigger profiles_courier_trg after insert or delete or update of role, store_id on profiles for each row execute function courier_link_changed();
create or replace function store_courier_need() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin perform refresh_couriers(new.id); return null; end $$;
create or replace trigger stores_courier_trg after update of needs_courier, status on stores for each row execute function store_courier_need();

/* 2. Yopilishiga necha daqiqa qoldi; null — bugun yopilmaydi */
create or replace function store_minutes_left(p_schedule jsonb, p_at timestamptz default now()) returns integer language plpgsql stable set search_path to 'public' as $$
declare loc timestamp := p_at at time zone 'Asia/Tashkent'; t text := to_char(loc, 'HH24:MI'); i int := extract(isodow from loc)::int - 1;
  d jsonb := p_schedule->i; y jsonb := p_schedule->((i + 6) % 7); x jsonb := p_schedule->((i + 1) % 7); m int := extract(hour from loc)::int * 60 + extract(minute from loc)::int; c int;
begin
  if not (y->>'off')::boolean and y->>'close' < y->>'open' and t < y->>'close' then
    return split_part(y->>'close', ':', 1)::int * 60 + split_part(y->>'close', ':', 2)::int - m;
  end if;
  if (d->>'off')::boolean or d->>'open' = d->>'close' then return null; end if;
  c := split_part(d->>'close', ':', 1)::int * 60 + split_part(d->>'close', ':', 2)::int;
  if d->>'open' < d->>'close' then
    if d->>'close' >= '23:55' and not (x->>'off')::boolean and x->>'open' <= '00:05' then return null; end if; -- kechayu kunduz
    return c - m;
  end if;
  return 1440 - m + c;
end $$;

/* 3. Topshirish kodi: mijozda turadi, kuryer so'rab yozadi */
create table if not exists order_codes (order_id bigint primary key references orders(id) on delete cascade, code text not null, tries integer not null default 0, how text);
alter table order_codes enable row level security;
revoke all on order_codes from anon, authenticated;
alter table orders add column if not exists no_code boolean not null default false;
alter table orders add column if not exists wait_told_at timestamptz;

CREATE OR REPLACE FUNCTION public.place_order(p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_store stores%rowtype;
  v_set settings%rowtype;
  v_km double precision;
  v_dist int;
  v_item jsonb;
  v_prod products%rowtype;
  v_cost int;
  v_qty int;
  v_subtotal int := 0;
  v_cost_total int := 0;
  v_discount int := 0;
  v_delivery int := 0;
  v_service int := 0;
  v_promo promos%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_promo, ''))), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_order_id bigint;
  v_token uuid;
  v_status order_status;
  v_pickup boolean := coalesce(p_pickup, false);
  v_opt jsonb; v_price int; v_name text; v_variant text; v_extras jsonb; v_e text;
  v_bonus int := 0; v_bonus_pct int; v_proof uuid[]; v_from bigint; v_need int; v_left int;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Ismni kiriting' using errcode = 'P0001'; end if;
  -- Olib ketishda manzil so'ralmaydi
  if not v_pickup then
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_mfy, ''))) < 2 then raise exception 'MFY (mahalla) nomini kiriting' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 3 then raise exception 'Manzilni kiriting' using errcode = 'P0001'; end if;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Savat bo''sh' using errcode = 'P0001';
  end if;

  -- Suiiste'moldan himoya: bitta raqamdan ko'p faol / tez-tez buyurtma bo'lmasin
  if (select count(*) from orders where customer_phone = v_phone
        and status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and created_at > now() - interval '12 hours') >= 3 then
    raise exception 'Bu raqamda 3 ta faol buyurtma bor. Avval ular yetkazilsin.' using errcode = 'P0001';
  end if;
  if (select count(*) from orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Juda ko''p urinish. Birozdan keyin qayta urinib ko''ring.' using errcode = 'P0001';
  end if;

  select * into v_store from stores where id = p_store_id;
  if not found or v_store.status <> 'APPROVED' or coalesce(v_store.plan_paid_until, '-infinity') < now() then
    raise exception 'Do''kon faol emas' using errcode = 'P0001';
  end if;
  if not store_open_at(v_store.schedule, v_store.is_open) then
    raise exception 'Do''kon hozir yopiq' using errcode = 'P0001';
  end if;

  if v_pickup then
    if not v_store.pickup_enabled then raise exception 'Bu do''konda olib ketish yoqilmagan. Yetkazib berishni tanlang' using errcode = 'P0001'; end if;
    -- Buyurtmaga do'konning o'z manzili yoziladi: mijoz shu yerga keladi
    p_lat := v_store.lat; p_lng := v_store.lng; p_region := v_store.region_id; p_district := v_store.district;
    p_mfy := v_store.mfy; p_address := v_store.address; p_landmark := v_store.landmark;
  end if;
  v_km := haversine_km(v_store.lat, v_store.lng, p_lat, p_lng);
  -- Yetkazish narxi faqat shu do''konning o'z sozlamasidan olinadi
  if not v_pickup then
  if v_store.delivery_fee is null then
    raise exception 'Bu do''kon yetkazib berishni yoqmagan' using errcode = 'P0001';
  end if;
  -- 074: kuryeriga xabar bormaydigan do'kon zakaz olmaydi
  if not store_courier_ok(v_store.id) then
    raise exception 'Do''konda hozir kuryer yo''q. Birozdan keyin urinib ko''ring' using errcode = 'P0001';
  end if;
  select id into v_dist from districts where region_id = p_region and name = trim(p_district);
  if v_dist is null or not exists (select 1 from jsonb_array_elements(v_store.delivery_areas) e where (e->>'district_id')::int = v_dist) then
    raise exception 'Bu do''kon %ga yetkazib bermaydi', trim(p_district) using errcode = 'P0001';
  end if;
  if area_fee(v_store.delivery_fee, v_store.delivery_areas, v_dist, p_mfy) is null then
    raise exception 'Bu do''kon % mahallasiga yetkazib bermaydi — boshqa do''konni tanlang', trim(p_mfy) using errcode = 'P0001';
  end if;
  end if;

  select * into v_set from settings where id = 1;

  if p_payment = 'TRANSFER' and not exists (select 1 from store_payout where store_id = p_store_id) then
    raise exception 'Bu do''kon karta orqali o''tkazmani yoqmagan — naqd pulni tanlang' using errcode = 'P0001';
  end if;
  -- Naqd va do''kon kartasiga o'tkazma: buyurtma darhol do''konga boradi; Click/Payme — to'lov kutiladi
  v_status := case when p_payment in ('CASH', 'TRANSFER') then 'YANGI'::order_status else 'AWAITING_PAYMENT'::order_status end;

  insert into orders(customer_id, store_id, status, store_name, store_lat, store_lng,
                     customer_name, customer_phone, region_id, district, mfy, address, landmark, comment,
                     cust_lat, cust_lng, distance_km, subtotal, total, payment_method, pickup)
  values (v_uid, v_store.id, v_status, v_store.name, v_store.lat, v_store.lng,
          trim(p_name), v_phone, p_region, trim(p_district), trim(p_mfy), trim(p_address),
          coalesce(trim(p_landmark), ''), coalesce(trim(p_comment), ''),
          p_lat, p_lng, round(v_km::numeric, 2), 0, 0, p_payment, v_pickup)
  returning id, tracking_token into v_order_id, v_token;

  perform set_config('yetkaz.skip_stock_log', '1', true);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
    select * into v_prod from products where id = (v_item->>'product_id')::uuid for update;
    if not found or v_prod.store_id <> v_store.id or not v_prod.is_active then
      raise exception 'Mahsulot topilmadi' using errcode = 'P0001';
    end if;
    if v_prod.stock < v_qty then
      raise exception '"%" uchun zaxirada faqat % ta bor', v_prod.name, v_prod.stock using errcode = 'P0001';
    end if;
    -- Narxni faqat baza hisoblaydi: porsiya va qo'shimchalar nomi bo'yicha taomning o'zidan olinadi
    v_price := v_prod.price; v_name := v_prod.name; v_variant := nullif(trim(coalesce(v_item->>'variant', '')), ''); v_extras := '[]'::jsonb;
    if jsonb_array_length(v_prod.variants) > 0 then
      if v_variant is null then raise exception '"%": porsiyasini tanlang', v_prod.name using errcode = 'P0001'; end if;
      select e into v_opt from jsonb_array_elements(v_prod.variants) e where e->>'name' = v_variant;
      if v_opt is null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001'; end if;
      v_price := (v_opt->>'price')::int;
      v_name := v_name || ' (' || v_variant || ')';
    elsif v_variant is not null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
    end if;
    if coalesce(jsonb_typeof(v_item->'extras'), 'null') = 'array' then
      if jsonb_array_length(v_item->'extras') > 15 then raise exception 'Qo''shimchalar juda ko''p' using errcode = 'P0001'; end if;
      for v_e in select distinct x from jsonb_array_elements_text(v_item->'extras') x loop
        if not exists (select 1 from jsonb_array_elements(v_prod.extras) e where e->>'name' = v_e) then
          raise exception '"%": tanlangan qo''shimcha endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
        end if;
      end loop;
      -- menyudagi tartibda va takrorsiz
      for v_opt in select e from jsonb_array_elements(v_prod.extras) with ordinality t(e, o) where (v_item->'extras') ? (e->>'name') order by o loop
        v_price := v_price + (v_opt->>'price')::int;
        v_name := v_name || ' + ' || (v_opt->>'name');
        v_extras := v_extras || jsonb_build_array(v_opt);
      end loop;
    end if;
    select coalesce(cost_price, 0) into v_cost from product_costs where product_id = v_prod.id;
    v_subtotal := v_subtotal + v_price * v_qty;
    v_cost_total := v_cost_total + coalesce(v_cost, 0) * v_qty;
    insert into order_items(order_id, product_id, name, price, qty, base_name, variant, extras)
    values (v_order_id, v_prod.id, v_name, v_price, v_qty, v_prod.name, v_variant, v_extras);
    update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, 'BAND', v_name || ': -' || v_qty || ' (#' || v_order_id || ')');
  end loop;

  perform set_config('yetkaz.skip_stock_log', '0', true);

  -- 074: yopilguncha tayyorlab ulgurmaydigan zakaz olinmaydi (vaqti yozilmagan bo'lsa kamida 10 daqiqa qolsin)
  v_left := store_minutes_left(v_store.schedule);
  if v_left is not null then
    select greatest(10, coalesce(max(coalesce(p.prep_minutes, v_store.prep_minutes)), 0)) into v_need from order_items i join products p on p.id = i.product_id where i.order_id = v_order_id;
    if v_left < v_need then raise exception 'Do''kon % daqiqadan keyin yopiladi, tayyorlashga % daqiqa kerak. Do''kon ochilganda buyurtma bering', v_left, v_need using errcode = 'P0001'; end if;
  end if;

  if not v_pickup and v_subtotal < v_store.min_order then
    raise exception 'Bu do''konda eng kam buyurtma % so''m', replace(to_char(v_store.min_order, 'FM999,999,999'), ',', ' ') using errcode = 'P0001';
  end if;

  if v_code is not null then
    select * into v_promo from promos where store_id = v_store.id and code = v_code for update;
    if not found or not v_promo.active or (v_promo.expires_at is not null and v_promo.expires_at < now())
       or (v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses) then
      raise exception 'Promokod yaroqsiz' using errcode = 'P0001';
    end if;
    if v_subtotal < v_promo.min_amount then
      raise exception '% uchun kamida % so''m xarid kerak', v_code, v_promo.min_amount using errcode = 'P0001';
    end if;
    v_discount := round(v_subtotal * v_promo.pct / 100.0);
  end if;

  -- Doimiy mijozga bonus: promokod bilan qo'shilmaydi, kattarog'i olinadi (teng bo'lsa promokod — bonus keyingisiga qoladi)
  if v_store.loyalty_every is not null then
    perform pg_advisory_xact_lock(hashtextextended('bonus:' || v_store.id::text || v_phone, 0));
    -- 074: faqat shu telefondan (kaliti bor) yoki shu hisobdan berilgan zakazlar sanaladi: begona raqam bonusini ishlatib bo'lmaydi
    v_proof := coalesce(nullif(current_setting('yetkaz.proof', true), ''), '{}')::uuid[];
    select coalesce(max(b.id), 0) into v_from from orders b where b.store_id = v_store.id and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
    if (select count(*) from orders c where c.store_id = v_store.id and c.customer_phone = v_phone and c.status = 'YETKAZILDI' and c.id > v_from
          and (c.tracking_token = any (v_proof) or (v_uid is not null and c.customer_id = v_uid))) >= v_store.loyalty_every - 1 then
      v_bonus := round(v_subtotal * v_store.loyalty_pct / 100.0);
      if v_bonus > v_discount then v_discount := v_bonus; v_bonus_pct := v_store.loyalty_pct; v_code := null; end if;
    end if;
  end if;
  if v_code is not null then update promos set used_count = used_count + 1 where id = v_promo.id; end if;

  if v_set.service_fee_enabled then v_service := v_set.service_fee_amount; end if;
  -- bepul chegarasi taomlar summasi bo'yicha (chegirmagacha)
  if not v_pickup then v_delivery := store_delivery_fee(v_store.delivery_fee, v_store.free_from, v_store.delivery_areas, v_dist, v_subtotal, p_mfy); end if;

  update orders set subtotal = v_subtotal, discount = v_discount, delivery_fee = v_delivery,
                    service_fee = v_service, total = v_subtotal - v_discount + v_delivery + v_service,
                    promo_code = v_code, bonus_pct = v_bonus_pct
   where id = v_order_id;

  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_events(order_id, status) values (v_order_id, v_status);
  if not v_pickup then insert into order_codes(order_id, code) values (v_order_id, lpad((floor(random() * 10000))::int::text, 4, '0')); end if;

  -- Ro'yxatdan o'tgan bo'lsa, ma'lumotlarini profilga saqlab qo'yamiz
  if v_uid is not null then
    -- 036: boshqa odamga buyurtma berilsa, o'z ismi va raqami almashmaydi; sotuvchi va egasiniki umuman tegilmaydi
    update profiles set full_name = coalesce(nullif(trim(full_name), ''), trim(p_name)), phone = coalesce(nullif(phone, ''), v_phone),
           home_region = case when v_pickup then home_region else p_region end,
           home_district = case when v_pickup then home_district else trim(p_district) end,
           home_mfy = case when v_pickup then home_mfy else trim(p_mfy) end
     where id = v_uid and role = 'customer';
  end if;

  perform log_audit(case when v_uid is null then 'Mehmon' else 'Mijoz' end,
                    'Buyurtma #' || v_order_id || ' yaratildi (' || v_store.name || ')');
  return json_build_object('id', v_order_id, 'token', v_token);
end $function$;

/* 4. Bonus isboti bilan zakaz: shu telefondagi oldingi zakaz kalitlari */
create or replace function place_order_proof(p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false, p_tokens uuid[] default '{}')
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  perform set_config('yetkaz.proof', coalesce(p_tokens[1:60], '{}')::text, true);
  return place_order_once(p_key, p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup);
end $$;
grant execute on function place_order_proof(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean, uuid[]) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.cancel_order_core(p_order_id bigint, p_who text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR','RAD_ETILDI') then raise exception 'Buyurtma allaqachon bekor qilingan' using errcode = 'P0001'; end if;
  -- 074: do'kon 10 daqiqa ichida javob bermasa mijoz bekor qila oladi. Qabul qilingani bekor bo'lmaydi (072)
  if o.status <> 'AWAITING_PAYMENT' and not (o.status = 'YANGI' and coalesce(o.status_at, o.created_at) <= now() - interval '10 minutes') then
    raise exception '%', case when o.status = 'YANGI' then 'Do''kon javobini kuting: 10 daqiqadan keyin bekor qila olasiz' else 'Qabul qilingan buyurtma bekor qilinmaydi. Do''konga qo''ng''iroq qiling' end using errcode = 'P0001';
  end if;
  update orders set status = 'BEKOR',
         payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  perform restock_order(p_order_id);
  insert into order_events(order_id, status, note) values (p_order_id, 'BEKOR', 'Mijoz bekor qildi');
  perform log_audit(p_who, 'Buyurtma #' || p_order_id || ' bekor qilindi');
end $function$;
CREATE OR REPLACE FUNCTION public.track_order(p_token uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' - 'wait_told_at' - 'no_code' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- do''kon kartasi faqat shu buyurtma egasiga va faqat do''kon qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    -- 074: topshirish kodi faqat mijozga; do'kon xodimi va kuryer hisobidan ochilsa ko'rinmaydi
    'code', case when not o.pickup and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') and o.courier_id is distinct from auth.uid() and not coalesce(is_store_staff(o.store_id), false)
      then (select c.code from order_codes c where c.order_id = o.id and c.how is null) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $function$;
CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
  v_mine boolean;
  v_own boolean := false;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  -- 045: ikkinchi telefon yoki ikki marta bosish: holat allaqachon shu — xato emas
  v_mine := coalesce(is_store_seller(o.store_id), false) or (v_role = 'courier' and o.courier_id is not null and o.courier_id = auth.uid());
  if v_mine and o.status = p_status then return; end if;
  -- 067: do'konning o'z kuryeri hali olinmagan yangi zakazni ham rad eta oladi (mahsulot tugagan, soxta)
  v_own := v_role = 'courier' and o.courier_id is null and exists (select 1 from profiles p where p.id = live_uid() and p.store_id = o.store_id and p.role = 'courier');

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') and p_status = 'ON_THE_WAY')
         or (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  -- 074: kuryer mijozdagi kodni yozib topshiradi (courier_deliver)
  if v_ok and v_label = 'Kuryer' and p_status = 'YETKAZILDI' and coalesce(current_setting('yetkaz.code', true), '') <> o.id::text
     and exists (select 1 from order_codes where order_id = o.id and how is null) then
    raise exception 'Mijozdan 4 xonali kodni so''rang. Oyna chiqmasa, sahifani yangilang' using errcode = 'P0001';
  end if;

  if not v_ok and coalesce(v_own, false) and not o.pickup then
    v_ok := o.status = 'YANGI' and p_status = 'RAD_ETILDI';
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok and v_mine then
    raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001';
  end if;
  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; c order_codes%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.courier_id is distinct from live_uid() then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status = 'YETKAZILDI' then return json_build_object('ok', true); end if;
  if o.status <> 'ON_THE_WAY' then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  select * into c from order_codes where order_id = o.id for update;
  if found and c.how is null then
    if not coalesce(p_nocode, false) then
      if c.tries >= 5 then return json_build_object('ok', false, 'left', 0); end if;
      if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.code then
        update order_codes set tries = tries + 1 where order_id = o.id;
        return json_build_object('ok', false, 'left', 4 - c.tries);
      end if;
    end if;
    update order_codes set how = case when coalesce(p_nocode, false) then 'kodsiz' else 'kod' end where order_id = o.id;
    if coalesce(p_nocode, false) then update orders set no_code = true where id = o.id; end if;
  end if;
  perform set_config('yetkaz.code', o.id::text, true);
  perform set_order_status(o.id, 'YETKAZILDI');
  return json_build_object('ok', true);
end $$;
revoke execute on function courier_deliver(bigint, text, boolean) from public, anon;
grant execute on function courier_deliver(bigint, text, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.order_needs_call(o orders)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.call_checked_at is null
     and not (o.payment_method in ('CLICK', 'PAYME') and o.payment_status = 'PAID')
     and (exists (select 1 from phone_flags f where f.phone = o.customer_phone)
          or not exists (select 1 from orders d where d.customer_phone = o.customer_phone and d.status = 'YETKAZILDI'))
$function$;

create index if not exists orders_phone_done_idx on orders (customer_phone) where status = 'YETKAZILDI';

/* 5. Soxta zakaz: avval qo'ng'iroq natijasi. "begona" — raqam egasi zakaz bermagan: raqami belgilanmaydi */
create or replace function close_fake_order(p_order_id bigint, p_why text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_text text;
begin
  if p_why = 'soxta' then return flag_fake_order(p_order_id); end if;
  v_text := case p_why when 'begona' then 'Raqam egasi buyurtma bermagan' when 'javobsiz' then 'Mijoz telefonni olmadi' end;
  if v_text is null then raise exception 'Sababini tanlang' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or exists (select 1 from profiles p where p.id = live_uid() and p.role = 'courier' and p.store_id = o.store_id and (o.courier_id is null or o.courier_id = p.id))) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  if o.payment_status <> 'PENDING' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  update orders set status = 'RAD_ETILDI', reject_reason = v_text where id = o.id;
  if o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') then perform restock_order(o.id); end if;
  insert into order_events(order_id, status, note) values (o.id, 'RAD_ETILDI', v_text);
  perform log_audit('Do''kon', '#' || o.id || ': ' || o.status || ' → ' || v_text || ' (raqam belgilanmadi)');
  if o.courier_id is not null and o.courier_id is distinct from auth.uid() and o.status <> 'ON_THE_WAY' then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI'));
  end if;
  return json_build_object('blocked', null, 'already', false);
end $$;
revoke execute on function close_fake_order(bigint, text) from public, anon;
grant execute on function close_fake_order(bigint, text) to authenticated;

/* 6. Kuryer olmagan yoki natijasi belgilanmagan zakaz: mijozga ham aytiladi */
CREATE OR REPLACE FUNCTION public.nag_stuck()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  perform refresh_couriers(); -- 074: ulangan-uzilgan kuryerlar daqiqada bir tekshiriladi
  for r in update orders set wait_told_at = now()
            where not pickup and wait_told_at is null and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR')
              and status_at < now() - make_interval(mins => case when status = 'TAYYOR' then 30 else coalesce(prep_minutes, 30) + 30 end)
              and status_at > now() - interval '12 hours' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'wait', 'order_id', r.id, 'status', r.status));
  end loop;
  for r in select id, status, status_at from orders
            where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
              and (status_at < now() - interval '12 hours'
                   or (stuck_nag < 3 and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes) + 15 * stuck_nag)))
            order by status_at limit 100 for update skip locked loop
    if r.status_at < now() - interval '12 hours' then
      -- Taom berilgan-berilmagani noma'lum: mijozga "rad etildi" xabari ketmaydi, taom soni qaytmaydi. Sotuvchi 7 kun ichida "yetkazilgan edi" deya oladi
      perform set_config('yetkaz.quiet', '1', true);
      update orders set status = 'RAD_ETILDI', reject_reason = v_why, auto_closed = true,
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform set_config('yetkaz.quiet', '0', true);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', v_why);
      perform notify_call(jsonb_build_object('event', 'closed', 'order_id', r.id, 'status', 'RAD_ETILDI'));
      perform log_audit('YETKAZ', '#' || r.id || ': ' || r.status || ' — 12 soat natijasiz, yopildi');
    else
      update orders set stuck_nag = stuck_nag + 1 where id = r.id;
      perform notify_call(jsonb_build_object('event', 'stuck', 'order_id', r.id, 'status', r.status));
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;
CREATE OR REPLACE FUNCTION public.order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
           -- 074: avval do'kon egasi; u ulanmagan bo'lsagina saytning admini
           coalesce((select nullif(store_chats(o.store_id, 'admin'), '{}')), admin_telegram_chats())
         else
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where (p_event in ('new', 'waiting', 'nocourier') and not o.pickup and p.role = 'courier'
                         and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
                     or (p_event = 'stuck' and p.id = o.courier_id)
                     or (p_event in ('paid', 'refund', 'nocourier') and p.id = (select s.owner_id from stores s where s.id = o.store_id))
                     or (p.store_id = o.store_id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
                     or p.id = (select s.owner_id from stores s where s.id = o.store_id and (p_event = 'new' or not store_seller_reached(s.id)))
                     or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;
CREATE OR REPLACE FUNCTION public.push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event = 'soon' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order where not o.pickup and p.role = 'courier' and p.store_id = o.store_id)
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       (p_event in ('new', 'waiting', 'nocourier') and d.user_id in (select p.id from profiles p join orders o on o.id = p_order
          where not o.pickup and p.role = 'courier' and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id)))))
       or (p_event = 'stuck' and d.user_id = (select courier_id from orders where id = p_order))
       or (p_event in ('paid', 'refund', 'nocourier') and d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order))
       or d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event = 'late' then case when exists (select 1 from orders o join stores s on s.id = o.store_id join tg_links l on l.user_id = s.owner_id where o.id = p_order)
            or exists (select 1 from orders o join stores s on s.id = o.store_id join push_devices x on x.user_id = s.owner_id where o.id = p_order)
       then d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order) else d.user_id in (select id from profiles where role = 'super_admin') end
     when p_event in ('app_new', 'courier_new') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;

/* 7. Do'konning tarifi, muddati va maxsus narxi begonaga ko'rinmaydi. To'liq qator: egasi, xodimi va sayt admini uchun */
/* 1 — aynan o'xshaydi, 0 — o'xshamaydi. Bitta harf xato yozilsa ham topiladi */
create or replace function search_near(p_q text, p_name text) returns real language sql immutable parallel safe set search_path to 'public' as $$
  select case when char_length(search_key(p_q)) >= 4 and extensions.word_similarity(search_key(p_q), search_key(p_name)) >= 0.5 then extensions.word_similarity(search_key(p_q), search_key(p_name)) else 0 end
$$;
CREATE OR REPLACE FUNCTION public.home_stores(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_sort text DEFAULT 'near'::text, p_ids jsonb DEFAULT NULL::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  v as materialized (
    select s.id, s.category, s.name, s.rating_sum, s.rating_count,
           store_open_at(s.schedule, s.is_open) and (s.courier_ready or s.pickup_enabled) as o,
           store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now()
       and (p_ids is not null or coalesce(p_region, '') = '' or s.region_id = p_region) -- 074: faqat mijozning viloyati
  ),
  hit as (select exists (select 1 from v where position(search_key(p_q) in search_key(name)) > 0 or position(search_key(p_q) in search_key(category)) > 0) as h), -- aynan topilmasagina o'xshashi
  l as materialized (
    select v.*, case when rating_count > 0 then rating_sum::numeric / rating_count else 0 end as r
      from v
     where (p_category is null or category = p_category)
       and (p_ids is null or id::text in (select jsonb_array_elements_text(p_ids)))
       and (p_sort is distinct from 'open' or o)
       and (coalesce(trim(p_q), '') = '' or (search_key(p_q) <> '' and (position(search_key(p_q) in search_key(name)) > 0 or position(search_key(p_q) in search_key(category)) > 0 or (not (select h from hit) and search_near(p_q, name) > 0))))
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
    'items', (select coalesce(json_agg(to_jsonb(s) - array['plan_id', 'plan_paid_until', 'trial_used', 'trial_moved', 'custom_price', 'custom_max_products', 'custom_max_staff', 'launch_price', 'reminded_for', 'approved_at', 'daily_report', 'report_sent_on', 'app_no', 'card_agreed_at', 'qr_done'] order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$function$;
CREATE OR REPLACE FUNCTION public.home_products(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select search_key(p_q) as t),
  st as materialized (
    select s.id, s.name, s.slug, store_open_at(s.schedule, s.is_open) and (s.courier_ready or s.pickup_enabled) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now() and (p_category is null or s.category = p_category) and (coalesce(p_region, '') = '' or s.region_id = p_region)
  ),
  hit as (select exists (select 1 from products p join st on st.id = p.store_id cross join q where p.is_active and q.t <> '' and position(q.t in search_key(p.name)) > 0) as h),
  best as (
    select p.id, (st.f and st.o) as ok, case when q.t = '' then (p.old_price - p.price)::numeric / p.old_price when position(q.t in search_key(p.name)) > 0 then 1 else search_near(q.t, p.name) / 2 end as sale, p.popular
      from products p join st on st.id = p.store_id cross join q
     where p.is_active and not p.sold_out and p.stock > 0
       and ((q.t = '' and p.old_price is not null and p.old_price > p.price and st.o and st.f) or (q.t <> '' and (position(q.t in search_key(p.name)) > 0 or (not (select h from hit) and search_near(q.t, p.name) > 0))))
     order by 2 desc, 3 desc nulls last, 4 desc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select coalesce(json_agg(to_jsonb(p) || jsonb_build_object('store_name', st.name, 'store_slug', st.slug)
           order by b.ok desc, b.sale desc nulls last, b.popular desc, b.id), '[]'::json)
    from best b join products p on p.id = b.id join st on st.id = p.store_id
$function$;
CREATE OR REPLACE FUNCTION public.store_page(p_slug text, p_limit integer DEFAULT 120)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with s as materialized (select * from stores where slug = p_slug and ((status = 'APPROVED' and plan_paid_until >= now()) or owner_id = auth.uid() or is_admin() or id = auth_store_id() or id = any (my_courier_work_stores())) limit 1),
  p as materialized (select x.* from products x where x.store_id = (select id from s) and x.is_active)
  select json_build_object(
    'store', (select to_jsonb(s) - array['plan_id', 'plan_paid_until', 'trial_used', 'trial_moved', 'custom_price', 'custom_max_products', 'custom_max_staff', 'launch_price', 'reminded_for', 'approved_at', 'daily_report', 'report_sent_on', 'app_no', 'card_agreed_at', 'qr_done'] from s),
    'total', (select count(*) from p),
    'cats',  (select coalesce(json_object_agg(category, n), '{}'::json) from (select category, count(*)::int as n from p group by category) g),
    'products', (select coalesce(json_agg(to_jsonb(y) order by y.popular desc, y.name, y.id), '[]'::json)
                   from (select * from p order by popular desc, name, id limit least(greatest(coalesce(p_limit, 120), 1), 200)) y))
$function$;
CREATE OR REPLACE FUNCTION public.couriers_wanted(p_region text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select count(*)::int from stores where needs_courier and region_id = p_region and status = 'APPROVED' and plan_paid_until >= now()
$function$;

create or replace function store_live(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from stores s where s.id = p_store and s.status = 'APPROVED' and s.plan_paid_until >= now())
$$;
alter policy products_read on products using ((is_active and store_live(store_id)) or store_id = any ((select my_store_ids())::uuid[]) or (select is_admin()));
create or replace function stores_full() returns setof stores language sql stable security definer set search_path to 'public' as $$
  select * from stores where (select is_admin()) or owner_id = (select auth.uid()) or id = (select auth_store_id())
$$;
revoke execute on function stores_full() from public, anon;
grant execute on function stores_full() to authenticated;
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'stores' and column_name <> all (array['plan_id', 'plan_paid_until', 'trial_used', 'trial_moved', 'custom_price', 'custom_max_products', 'custom_max_staff', 'launch_price', 'reminded_for', 'approved_at', 'daily_report', 'report_sent_on', 'app_no', 'card_agreed_at', 'qr_done']);
  execute 'revoke select on public.stores from anon, authenticated';
  execute 'grant select (' || v_cols || ') on public.stores to anon, authenticated';
end $$;

/* 8. Tushum: karta o'tkazmasi tasdiqlanmagani alohida */
CREATE OR REPLACE FUNCTION public.store_pro(p_days integer DEFAULT 7)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; v_today date := (now() at time zone 'Asia/Tashkent')::date; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  with d as (
    select (o.created_at at time zone 'Asia/Tashkent')::date as day, sum(o.subtotal - o.discount)::bigint as s, count(*)::int as n from orders o
     where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent') group by 1)
  select json_build_object(
    'days', json_agg(json_build_object('day', g.x::date, 'revenue', coalesce(d.s, 0), 'orders', coalesce(d.n, 0)) order by g.x),
    'total', coalesce(sum(d.s), 0), 'orders', coalesce(sum(d.n), 0),
    'wait', (select coalesce(sum(o.total), 0) from orders o where o.store_id = v_store and o.status = 'YETKAZILDI' and o.payment_method = 'TRANSFER' and o.payment_status = 'PENDING' and o.created_at >= ((v_today - 6)::timestamp at time zone 'Asia/Tashkent'))) into r
    from generate_series((v_today - 6)::timestamp, v_today::timestamp, interval '1 day') g(x) left join d on d.day = g.x::date;
  return r;
end $function$;

/* 9. YaTT yoki MChJ nomi va STIR: admin yozsa, Shartlar va Maxfiylikda chiqadi */
alter table settings add column if not exists legal_name text;
alter table settings add column if not exists legal_stir text;
do $$ begin
  alter table settings add constraint settings_legal_check check ((legal_stir is null or legal_stir ~ '^[0-9]{9}$') and char_length(coalesce(legal_name, '')) <= 120);
exception when duplicate_object then null; end $$;

/* 10. Zaxira: Supabase'dan tashqarida ham (Cloudflare). Chipta — 10 daqiqalik bir martalik ruxsat */
create table if not exists backup_tickets (id uuid primary key default gen_random_uuid(), at timestamptz not null default now());
create table if not exists backup_files (name text primary key, at timestamptz not null default now());
create table if not exists backup_log (at timestamptz primary key default now(), ok boolean not null, note text);
alter table backup_tickets enable row level security; alter table backup_files enable row level security; alter table backup_log enable row level security;
revoke all on backup_tickets, backup_files, backup_log from anon, authenticated;
create or replace function backup_ticket_ok(p_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from backup_tickets where id = p_id and at > now() - interval '10 minutes')
$$;
grant execute on function backup_ticket_ok(uuid) to anon, authenticated;
/* Rasmlar: hali tashqariga ko'chirilmagani */
create or replace function backup_images(p_limit integer default 200) returns setof text language plpgsql stable security definer set search_path to 'public' as $$
begin
  return query execute 'select o.name::text from storage.objects o left join backup_files b on b.name = o.name where o.bucket_id = ''images'' and b.name is null order by o.name limit $1' using p_limit;
end $$;
/* Hech qayerda ishlatilmayotgan rasm: 7 kundan eski, tashqi nusxasi bor */
create or replace function unused_images(p_limit integer default 200) returns setof text language plpgsql stable security definer set search_path to 'public' as $$
begin
  return query execute $q$
    with used as materialized (
      select distinct regexp_replace(m[1], '(-t)?(-s)?$', '') as b from (
        select regexp_matches(concat_ws(' ', logo_url, banner_url, storefront_url), '/([^/ "?]+)\.(?:webp|jpe?g|png)', 'g') m from stores
        union all select regexp_matches(coalesce(image_url, '') || ' ' || coalesce(extra_images::text, ''), '/([^/ "?,}]+)\.(?:webp|jpe?g|png)', 'g') from products
        union all select regexp_matches(image_url, '/([^/ "?]+)\.(?:webp|jpe?g|png)', 'g') from order_items where image_url is not null
        union all select regexp_matches(avatar_url, '/([^/ "?]+)\.(?:webp|jpe?g|png)', 'g') from profiles where avatar_url is not null) x)
    select o.name::text from storage.objects o join backup_files f on f.name = o.name
     where o.bucket_id = 'images' and o.created_at < now() - interval '7 days'
       and not exists (select 1 from used u where u.b = regexp_replace(regexp_replace(o.name, '^.*/', ''), '(-t)?(-s)?\.[a-z0-9]+$', ''))
     order by o.name limit $1 $q$ using p_limit;
end $$;
revoke execute on function backup_images(integer), unused_images(integer), refresh_couriers(uuid), store_courier_ok(uuid) from public, anon, authenticated;
grant execute on function backup_images(integer), unused_images(integer) to service_role;
grant all on backup_tickets, backup_files, backup_log to service_role;

CREATE OR REPLACE FUNCTION public.backup_tables()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select array_agg(c.relname::text order by c.relname) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname not in ('districts', 'mahallas', 'regions', 'notify_config', 'tg_codes', 'tg_rings', 'order_ips', 'push_devices', 'push_orders', 'find_attempts', 'backup_tickets')
$function$;
CREATE OR REPLACE FUNCTION public.clean_old_logs()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from client_errors where last_at < now() - interval '30 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  delete from inventory_logs where created_at < now() - interval '60 days';
  delete from audit_logs where created_at < now() - interval '1 year';
  delete from alert_tests where at < now() - interval '7 days';
  delete from find_attempts where at < now() - interval '1 day';
  delete from push_orders p using orders o where o.id = p.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from order_chats c using orders o where o.id = c.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from push_devices d where d.user_id is null and d.updated_at < now() - interval '60 days' and not exists (select 1 from push_orders p where p.endpoint = d.endpoint);
  -- 074: shaxsiy ma'lumot 1 yil saqlanadi. Zakaz va summasi hisobot uchun qoladi, ismi, telefoni va manzili o'chadi
  update orders set customer_name = '—', customer_phone = '', address = '—', landmark = '', comment = '', mfy = '', cust_lat = store_lat, cust_lng = store_lng, distance_km = 0
   where status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and customer_phone <> '' and created_at < now() - interval '1 year';
  delete from courier_applications where status <> 'NEW' and created_at < now() - interval '1 year';
  delete from phone_flags where created_at < now() - interval '1 year';
  delete from order_codes c using orders o where o.id = c.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '30 days';
  delete from backup_tickets where at < now() - interval '1 day';
  delete from backup_log where at < now() - interval '60 days';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $function$;
CREATE OR REPLACE FUNCTION public.place_order_once(p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r json; v_id bigint;
begin
  if p_key is null then raise exception 'Buyurtma kaliti yo''q' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('key:' || p_key::text, 0));
  select id into v_id from orders where tracking_token = p_key;
  if v_id is not null then return json_build_object('id', v_id, 'token', p_key); end if;

  if jsonb_typeof(p_items) = 'array' then
    if jsonb_array_length(p_items) > 200 then raise exception 'Savatda juda ko''p mahsulot' using errcode = 'P0001'; end if;
    perform 1 from products
      where id in (select (e->>'product_id')::uuid from jsonb_array_elements(p_items) e) and store_id = p_store_id
      order by id for update;
  end if;
  r := place_order(p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup);
  v_id := (r->>'id')::bigint;
  update orders set tracking_token = p_key where id = v_id;
  return json_build_object('id', v_id, 'token', p_key);
end $function$;
CREATE OR REPLACE FUNCTION public.text_limits()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_table_name = 'orders' then
    if char_length(new.customer_name) > 80 then raise exception 'Ism 80 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.address) > 300 or char_length(coalesce(new.landmark, '')) > 300 or char_length(coalesce(new.mfy, '')) > 120 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.comment, '')) > 500 then raise exception 'Izoh 500 belgidan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'products' then
    if char_length(new.description) > 1000 then raise exception 'Mahsulot tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.unit) > 40 or char_length(new.category) > 60 then raise exception 'O''lchov yoki bo''lim nomi juda uzun' using errcode = 'P0001'; end if;
    if new.price > 100000000 or coalesce(new.old_price, 0) > 100000000 then raise exception 'Narx 100 000 000 so''mdan oshmasin' using errcode = 'P0001'; end if;
    if new.stock > 1000000 then raise exception 'Zaxira 1 000 000 dan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'stores' then
    if char_length(coalesce(new.description, '')) > 1000 then raise exception 'Do''kon tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.address, '')) > 300 or char_length(coalesce(new.landmark, '')) > 300 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.product_extras()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.prep_minutes is not null and new.prep_minutes not between 0 and 180 then
    raise exception 'Tayyor bo''lish vaqti 1 dan 180 daqiqagacha bo''lsin' using errcode = 'P0001';
  end if;
  new.extra_images := coalesce(new.extra_images, '[]'::jsonb);
  if jsonb_typeof(new.extra_images) <> 'array' then raise exception 'Rasmlar noto''g''ri yuborildi' using errcode = 'P0001'; end if;
  if jsonb_array_length(new.extra_images) > 2 then raise exception 'Bitta mahsulotga ko''pi bilan 3 ta rasm qo''yiladi' using errcode = 'P0001'; end if;
  if coalesce(new.image_url, '') = '' and jsonb_array_length(new.extra_images) > 0 then
    new.image_url := new.extra_images->>0;
    new.extra_images := new.extra_images - 0;
  end if;
  return new;
end $function$;

select refresh_couriers();

-- ===== 075_kuryer_ishda.sql =====
-- 075 (31-dekabr): kuryer "Ishdaman / Dam olaman", "Men ololmayman" (zakaz boshqalarda qoladi), kodsiz topshirish egasiga aytiladi,
-- yo'ldagi zakazni sotuvchi yopa olmaydi, qo'ng'iroq faqat isbotlangan telefonga shart emas, bonusni do'kon tiklaydi

/* 1. Kuryer ishda yoki dam olyapti. Hisob bitta, telefon ko'p bo'lishi mumkin: botda har telefon o'zi, panelda hisobning hammasi */
alter table profiles add column if not exists resting_at timestamptz;
alter table tg_links add column if not exists off_at timestamptz;
alter table stores add column if not exists courier_rest boolean not null default false; -- ulangan, lekin hammasi dam olyapti
alter table orders add column if not exists phone_ok boolean not null default false;
alter table orders add column if not exists bonus_ok boolean not null default false;
create table if not exists order_declines (order_id bigint not null references orders(id) on delete cascade, who text not null, at timestamptz not null default now(), primary key (order_id, who));
create table if not exists rest_told (store_id uuid primary key references stores(id) on delete cascade, at timestamptz not null default now());
alter table order_declines enable row level security; alter table rest_told enable row level security;
revoke all on order_declines, rest_told from anon, authenticated;
grant all on order_declines, rest_told to service_role;

create or replace function store_couriers(p_store uuid) returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select p.id from stores s join profiles p on p.role = 'courier'
     and (p.store_id = s.id or (p.store_id is null and p.region_id = s.region_id and store_needs_platform_courier(s.id)))
   where s.id = p_store
$$;
create or replace function store_courier_ok(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from store_couriers(p_store) c(id) join profiles p on p.id = c.id
                  where p.resting_at is null
                    and (exists (select 1 from tg_links l where l.user_id = p.id and l.off_at is null) or exists (select 1 from push_devices d where d.user_id = p.id)))
$$;
create or replace function store_courier_linked(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from store_couriers(p_store) c(id) where exists (select 1 from tg_links l where l.user_id = c.id) or exists (select 1 from push_devices d where d.user_id = c.id))
$$;
create or replace function refresh_couriers(p_store uuid default null) returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int; r record;
begin
  n := 0;
  for r in select x.id, x.ok, not x.ok and store_courier_linked(x.id) as rest, x.courier_ready, x.courier_rest
             from (select s.id, s.courier_ready, s.courier_rest, store_courier_ok(s.id) as ok from stores s where case when p_store is null then s.status = 'APPROVED' else s.id = p_store end) x loop
    if r.ok is distinct from r.courier_ready or r.rest is distinct from r.courier_rest then
      update stores set courier_ready = r.ok, courier_rest = r.rest where id = r.id;
      n := n + 1;
    end if;
    if r.ok then delete from rest_told where store_id = r.id; end if;
  end loop;
  return n;
end $$;
create or replace function courier_link_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid; u uuid[] := '{}';
begin
  if tg_table_name = 'profiles' then
    if tg_op <> 'INSERT' then u := u || old.store_id; end if;
    if tg_op <> 'DELETE' then u := u || new.store_id; end if;
  else
    -- Telegramini ulagan kuryer ishga tayyor
    if tg_table_name = 'tg_links' and tg_op = 'INSERT' then update profiles set resting_at = null where id = new.user_id and role = 'courier' and resting_at is not null; end if;
    if tg_op <> 'INSERT' then u := u || (select store_id from profiles where id = old.user_id and role = 'courier'); end if;
    if tg_op <> 'DELETE' then u := u || (select store_id from profiles where id = new.user_id and role = 'courier'); end if;
  end if;
  foreach v in array array(select distinct x from unnest(u) x where x is not null) loop perform refresh_couriers(v); end loop;
  return null;
end $$;
create or replace trigger profiles_courier_trg after insert or delete or update of role, store_id, resting_at on profiles for each row execute function courier_link_changed();

create or replace function set_duty(p_user uuid, p_on boolean, p_chat bigint default null) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ish:' || p_user::text, 0));
  if p_on then
    if p_chat is not null then update tg_links set off_at = null where user_id = p_user and chat_id = p_chat and off_at is not null;
    elsif not exists (select 1 from tg_links where user_id = p_user and off_at is null) then update tg_links set off_at = null where user_id = p_user; end if;
    update profiles set resting_at = null where id = p_user and resting_at is not null;
  elsif p_chat is not null and exists (select 1 from tg_links where user_id = p_user and chat_id <> p_chat and off_at is null) then
    update tg_links set off_at = now() where user_id = p_user and chat_id = p_chat and off_at is null; -- hamkasbi ishda: faqat shu telefon jim
  else
    update tg_links set off_at = now() where user_id = p_user and off_at is null;
    update profiles set resting_at = now() where id = p_user and resting_at is null;
  end if;
end $$;
/* Panel: null — faqat holatini so'raydi */
create or replace function courier_duty(p_on boolean default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare v uuid := live_uid();
begin
  if not exists (select 1 from profiles where id = v and role = 'courier') then raise exception 'Faqat kuryerlar uchun' using errcode = 'P0001'; end if;
  if p_on is not null then
    perform set_duty(v, p_on);
    perform log_audit('Kuryer', (select coalesce(full_name, '') from profiles where id = v) || case when p_on then ': ishda' else ': dam olyapti' end);
  end if;
  return (select json_build_object('on', p.resting_at is null, 'chats', (select count(*) from tg_links l where l.user_id = p.id),
            'open', coalesce((select courier_ready from stores s where s.id = p.store_id), true)) from profiles p where p.id = v);
end $$;
/* Bot: shu chat ulangan kuryer hisoblari */
create or replace function bot_duty(p_chat bigint, p_on boolean default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  if p_on is not null then
    for r in select p.id from tg_links l join profiles p on p.id = l.user_id where l.chat_id = p_chat and p.role = 'courier' order by p.id loop perform set_duty(r.id, p_on, p_chat); end loop;
  end if;
  return (select json_build_object('courier', count(*) > 0, 'on', coalesce(bool_or(p.resting_at is null and l.off_at is null), false),
            'closed', coalesce(array_agg(s.name order by s.name) filter (where s.id is not null and s.status = 'APPROVED' and not s.courier_ready), '{}'))
            from tg_links l join profiles p on p.id = l.user_id and p.role = 'courier' left join stores s on s.id = p.store_id where l.chat_id = p_chat);
end $$;
/* Do'kon ochiq, kuryeri esa dam olyapti: egasiga va kuryerga 8 soatda bir marta aytiladi */
create or replace function tell_resting() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  for r in select s.id from stores s left join rest_told t on t.store_id = s.id
            where s.status = 'APPROVED' and s.courier_rest and not s.courier_ready and s.delivery_fee is not null and coalesce(s.plan_paid_until, '-infinity') > now()
              and store_open_at(s.schedule, s.is_open) and (t.at is null or t.at < now() - interval '8 hours') limit 200 loop
    insert into rest_told(store_id) values (r.id) on conflict (store_id) do update set at = now();
    perform notify_call(jsonb_build_object('event', 'rest', 'store_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;
create or replace function rest_chats(p_store uuid) returns bigint[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct l.chat_id), '{}') from store_couriers(p_store) c(id) join profiles p on p.id = c.id join tg_links l on l.user_id = p.id where p.resting_at < now() - interval '5 minutes'
$$;

/* 2. "Men ololmayman": u: hisob, c: Telegram, p: telefon. Hisobda bitta odam bo'lsa hammasi jim bo'ladi */
create or replace function courier_quiet(p_user uuid, p_order bigint, p_chat bigint, p_endpoint text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from profiles where id = p_user and resting_at is not null)
      or exists (select 1 from tg_links where user_id = p_user and chat_id = p_chat and off_at is not null)
      or exists (select 1 from order_declines where order_id = p_order and who in ('u:' || p_user, coalesce('c:' || p_chat, '-'), coalesce('p:' || md5(p_endpoint), '-')))
$$;
create or replace function store_seller_chats(p_store uuid) returns bigint[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct l.chat_id), '{}') from tg_links l join profiles p on p.id = l.user_id where p.store_id = p_store and p.role = 'manager'
$$;
/* Zakazni hali ola oladigan kuryerlar soni */
create or replace function couriers_left(p_order bigint) returns integer language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from (
    select 'c' || l.chat_id from orders o cross join lateral store_couriers(o.store_id) c(id) join tg_links l on l.user_id = c.id where o.id = p_order and not courier_quiet(c.id, o.id, l.chat_id, null)
    union select 'p' || d.endpoint from orders o cross join lateral store_couriers(o.store_id) c(id) join push_devices d on d.user_id = c.id where o.id = p_order and not courier_quiet(c.id, o.id, null, d.endpoint)) x
$$;
create or replace function decline_core(p_order bigint, p_user uuid, p_chat bigint, p_endpoint text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; n int; v_left int;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.pickup or o.courier_id is not null or o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') then
    raise exception 'Buyurtmani boshqa kuryer olgan yoki u yopilgan' using errcode = 'P0001';
  end if;
  insert into order_declines(order_id, who)
    select o.id, w from unnest(array['c:' || p_chat, 'p:' || md5(p_endpoint), case when (select count(*) from tg_links where user_id = p_user) <= 1 then 'u:' || p_user end]) w where w is not null
    on conflict do nothing;
  get diagnostics n = row_count;
  v_left := couriers_left(o.id);
  if n > 0 then
    perform log_audit('Kuryer', coalesce((select full_name from profiles where id = p_user), '') || ' #' || o.id || ' ni ololmasligini aytdi');
    perform notify_call(jsonb_build_object('event', 'declined', 'order_id', o.id, 'status', o.status));
  end if;
  return json_build_object('ok', true, 'left', v_left);
end $$;
create or replace function courier_decline(p_order_id bigint, p_endpoint text default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare v uuid := live_uid(); v_store uuid;
begin
  select store_id into v_store from orders where id = p_order_id;
  if v is null or v_store is null or not coalesce(courier_can_take(v_store), false) then raise exception 'Bu buyurtma sizga tegishli emas (boshqa do''kon yoki hudud)' using errcode = 'P0001'; end if;
  return decline_core(p_order_id, v, null, (select endpoint from push_devices where endpoint = p_endpoint and user_id = v));
end $$;
create or replace function bot_decline(p_chat bigint, p_order bigint) returns json language plpgsql security definer set search_path to 'public' as $$
declare v uuid; r json;
begin
  select p.id into v from orders o join profiles p on p.role = 'courier' and p.store_id = o.store_id join tg_links l on l.user_id = p.id and l.chat_id = p_chat where o.id = p_order limit 1;
  if v is null then return json_build_object('ok', false, 'why', 'begona'); end if;
  begin r := decline_core(p_order, v, p_chat, null);
  exception when sqlstate 'P0001' then return json_build_object('ok', false, 'why', 'xato', 'text', sqlerrm); end;
  delete from tg_rings where order_id = p_order and chat_id = p_chat; -- javob yozilgan xabar o'chib ketmasin
  return r;
end $$;

/* 4. Bonusni tiklash: do'kon mijozning yangi telefonidan kelgan zakazni tasdiqlaydi, eski zakazlari shu telefonga sanaladi */
create or replace function bonus_vouched(p_store uuid, p_phone text, p_tokens uuid[]) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from orders o where o.store_id = p_store and o.customer_phone = p_phone and o.bonus_ok and (o.tracking_token = any (p_tokens) or (auth.uid() is not null and o.customer_id = auth.uid())))
$$;
create or replace function bonus_lost(p_ids bigint[]) returns json language sql stable security definer set search_path to 'public' as $$
  select coalesce(json_object_agg(o.id, x.n), '{}'::json) from orders o join stores s on s.id = o.store_id and s.loyalty_every is not null
    cross join lateral (select loyalty_count(o.store_id, o.customer_phone) - (case when o.status = 'YETKAZILDI' then 1 else 0 end) as n) x
   where o.id = any (p_ids[1:200]) and not o.phone_ok and not o.bonus_ok and o.bonus_pct is null and o.status not in ('BEKOR', 'RAD_ETILDI', 'AWAITING_PAYMENT') and x.n > 0 and is_store_seller(o.store_id)
$$;
create or replace function restore_bonus(p_order_id bigint) returns integer language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR', 'RAD_ETILDI', 'AWAITING_PAYMENT') then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  update orders set bonus_ok = true where id = o.id;
  perform log_audit('Do''kon', '#' || o.id || ': mijozning bonus hisobi yangi telefoniga tiklandi');
  return loyalty_count(o.store_id, o.customer_phone);
end $$;

/* 3. O'zgargan funksiyalar */
CREATE OR REPLACE FUNCTION public.place_order(p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_store stores%rowtype;
  v_set settings%rowtype;
  v_km double precision;
  v_dist int;
  v_item jsonb;
  v_prod products%rowtype;
  v_cost int;
  v_qty int;
  v_subtotal int := 0;
  v_cost_total int := 0;
  v_discount int := 0;
  v_delivery int := 0;
  v_service int := 0;
  v_promo promos%rowtype;
  v_code text := nullif(upper(trim(coalesce(p_promo, ''))), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_order_id bigint;
  v_token uuid;
  v_status order_status;
  v_pickup boolean := coalesce(p_pickup, false);
  v_opt jsonb; v_price int; v_name text; v_variant text; v_extras jsonb; v_e text;
  v_bonus int := 0; v_bonus_pct int; v_proof uuid[]; v_from bigint; v_need int; v_left int;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Ismni kiriting' using errcode = 'P0001'; end if;
  -- Olib ketishda manzil so'ralmaydi
  if not v_pickup then
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman / shaharni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_mfy, ''))) < 2 then raise exception 'MFY (mahalla) nomini kiriting' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 3 then raise exception 'Manzilni kiriting' using errcode = 'P0001'; end if;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Savat bo''sh' using errcode = 'P0001';
  end if;

  -- Suiiste'moldan himoya: bitta raqamdan ko'p faol / tez-tez buyurtma bo'lmasin
  if (select count(*) from orders where customer_phone = v_phone
        and status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY') and created_at > now() - interval '12 hours') >= 3 then
    raise exception 'Bu raqamda 3 ta faol buyurtma bor. Avval ular yetkazilsin.' using errcode = 'P0001';
  end if;
  if (select count(*) from orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Juda ko''p urinish. Birozdan keyin qayta urinib ko''ring.' using errcode = 'P0001';
  end if;

  select * into v_store from stores where id = p_store_id;
  if not found or v_store.status <> 'APPROVED' or coalesce(v_store.plan_paid_until, '-infinity') < now() then
    raise exception 'Do''kon faol emas' using errcode = 'P0001';
  end if;
  if not store_open_at(v_store.schedule, v_store.is_open) then
    raise exception 'Do''kon hozir yopiq' using errcode = 'P0001';
  end if;

  if v_pickup then
    if not v_store.pickup_enabled then raise exception 'Bu do''konda olib ketish yoqilmagan. Yetkazib berishni tanlang' using errcode = 'P0001'; end if;
    -- Buyurtmaga do'konning o'z manzili yoziladi: mijoz shu yerga keladi
    p_lat := v_store.lat; p_lng := v_store.lng; p_region := v_store.region_id; p_district := v_store.district;
    p_mfy := v_store.mfy; p_address := v_store.address; p_landmark := v_store.landmark;
  end if;
  v_km := haversine_km(v_store.lat, v_store.lng, p_lat, p_lng);
  -- Yetkazish narxi faqat shu do''konning o'z sozlamasidan olinadi
  if not v_pickup then
  if v_store.delivery_fee is null then
    raise exception 'Bu do''kon yetkazib berishni yoqmagan' using errcode = 'P0001';
  end if;
  -- 074: kuryeriga xabar bormaydigan do'kon zakaz olmaydi
  if not store_courier_ok(v_store.id) then
    raise exception 'Do''konda hozir kuryer yo''q. Birozdan keyin urinib ko''ring' using errcode = 'P0001';
  end if;
  select id into v_dist from districts where region_id = p_region and name = trim(p_district);
  if v_dist is null or not exists (select 1 from jsonb_array_elements(v_store.delivery_areas) e where (e->>'district_id')::int = v_dist) then
    raise exception 'Bu do''kon %ga yetkazib bermaydi', trim(p_district) using errcode = 'P0001';
  end if;
  if area_fee(v_store.delivery_fee, v_store.delivery_areas, v_dist, p_mfy) is null then
    raise exception 'Bu do''kon % mahallasiga yetkazib bermaydi — boshqa do''konni tanlang', trim(p_mfy) using errcode = 'P0001';
  end if;
  end if;

  select * into v_set from settings where id = 1;

  if p_payment = 'TRANSFER' and not exists (select 1 from store_payout where store_id = p_store_id) then
    raise exception 'Bu do''kon karta orqali o''tkazmani yoqmagan — naqd pulni tanlang' using errcode = 'P0001';
  end if;
  -- Naqd va do''kon kartasiga o'tkazma: buyurtma darhol do''konga boradi; Click/Payme — to'lov kutiladi
  v_status := case when p_payment in ('CASH', 'TRANSFER') then 'YANGI'::order_status else 'AWAITING_PAYMENT'::order_status end;

  insert into orders(customer_id, store_id, status, store_name, store_lat, store_lng,
                     customer_name, customer_phone, region_id, district, mfy, address, landmark, comment,
                     cust_lat, cust_lng, distance_km, subtotal, total, payment_method, pickup)
  values (v_uid, v_store.id, v_status, v_store.name, v_store.lat, v_store.lng,
          trim(p_name), v_phone, p_region, trim(p_district), trim(p_mfy), trim(p_address),
          coalesce(trim(p_landmark), ''), coalesce(trim(p_comment), ''),
          p_lat, p_lng, round(v_km::numeric, 2), 0, 0, p_payment, v_pickup)
  returning id, tracking_token into v_order_id, v_token;

  perform set_config('yetkaz.skip_stock_log', '1', true);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
    select * into v_prod from products where id = (v_item->>'product_id')::uuid for update;
    if not found or v_prod.store_id <> v_store.id or not v_prod.is_active then
      raise exception 'Mahsulot topilmadi' using errcode = 'P0001';
    end if;
    if v_prod.stock < v_qty then
      raise exception '"%" uchun zaxirada faqat % ta bor', v_prod.name, v_prod.stock using errcode = 'P0001';
    end if;
    -- Narxni faqat baza hisoblaydi: porsiya va qo'shimchalar nomi bo'yicha taomning o'zidan olinadi
    v_price := v_prod.price; v_name := v_prod.name; v_variant := nullif(trim(coalesce(v_item->>'variant', '')), ''); v_extras := '[]'::jsonb;
    if jsonb_array_length(v_prod.variants) > 0 then
      if v_variant is null then raise exception '"%": porsiyasini tanlang', v_prod.name using errcode = 'P0001'; end if;
      select e into v_opt from jsonb_array_elements(v_prod.variants) e where e->>'name' = v_variant;
      if v_opt is null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001'; end if;
      v_price := (v_opt->>'price')::int;
      v_name := v_name || ' (' || v_variant || ')';
    elsif v_variant is not null then raise exception '"%": bu porsiya endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
    end if;
    if coalesce(jsonb_typeof(v_item->'extras'), 'null') = 'array' then
      if jsonb_array_length(v_item->'extras') > 15 then raise exception 'Qo''shimchalar juda ko''p' using errcode = 'P0001'; end if;
      for v_e in select distinct x from jsonb_array_elements_text(v_item->'extras') x loop
        if not exists (select 1 from jsonb_array_elements(v_prod.extras) e where e->>'name' = v_e) then
          raise exception '"%": tanlangan qo''shimcha endi yo''q, qayta tanlang', v_prod.name using errcode = 'P0001';
        end if;
      end loop;
      -- menyudagi tartibda va takrorsiz
      for v_opt in select e from jsonb_array_elements(v_prod.extras) with ordinality t(e, o) where (v_item->'extras') ? (e->>'name') order by o loop
        v_price := v_price + (v_opt->>'price')::int;
        v_name := v_name || ' + ' || (v_opt->>'name');
        v_extras := v_extras || jsonb_build_array(v_opt);
      end loop;
    end if;
    select coalesce(cost_price, 0) into v_cost from product_costs where product_id = v_prod.id;
    v_subtotal := v_subtotal + v_price * v_qty;
    v_cost_total := v_cost_total + coalesce(v_cost, 0) * v_qty;
    insert into order_items(order_id, product_id, name, price, qty, base_name, variant, extras)
    values (v_order_id, v_prod.id, v_name, v_price, v_qty, v_prod.name, v_variant, v_extras);
    update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, 'BAND', v_name || ': -' || v_qty || ' (#' || v_order_id || ')');
  end loop;

  perform set_config('yetkaz.skip_stock_log', '0', true);

  -- 074: yopilguncha tayyorlab ulgurmaydigan zakaz olinmaydi (vaqti yozilmagan bo'lsa kamida 10 daqiqa qolsin)
  v_left := store_minutes_left(v_store.schedule);
  if v_left is not null then
    select greatest(10, coalesce(max(coalesce(p.prep_minutes, v_store.prep_minutes)), 0)) into v_need from order_items i join products p on p.id = i.product_id where i.order_id = v_order_id;
    if v_left < v_need then raise exception 'Do''kon % daqiqadan keyin yopiladi, tayyorlashga % daqiqa kerak. Do''kon ochilganda buyurtma bering', v_left, v_need using errcode = 'P0001'; end if;
  end if;

  if not v_pickup and v_subtotal < v_store.min_order then
    raise exception 'Bu do''konda eng kam buyurtma % so''m', replace(to_char(v_store.min_order, 'FM999,999,999'), ',', ' ') using errcode = 'P0001';
  end if;

  if v_code is not null then
    select * into v_promo from promos where store_id = v_store.id and code = v_code for update;
    if not found or not v_promo.active or (v_promo.expires_at is not null and v_promo.expires_at < now())
       or (v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses) then
      raise exception 'Promokod yaroqsiz' using errcode = 'P0001';
    end if;
    if v_subtotal < v_promo.min_amount then
      raise exception '% uchun kamida % so''m xarid kerak', v_code, v_promo.min_amount using errcode = 'P0001';
    end if;
    v_discount := round(v_subtotal * v_promo.pct / 100.0);
  end if;

  v_proof := coalesce(nullif(current_setting('yetkaz.proof', true), ''), '{}')::uuid[];
  -- Doimiy mijozga bonus: promokod bilan qo'shilmaydi, kattarog'i olinadi (teng bo'lsa promokod — bonus keyingisiga qoladi)
  if v_store.loyalty_every is not null then
    perform pg_advisory_xact_lock(hashtextextended('bonus:' || v_store.id::text || v_phone, 0));
    -- 074: faqat shu telefondan (kaliti bor) yoki shu hisobdan berilgan zakazlar sanaladi: begona raqam bonusini ishlatib bo'lmaydi
    select coalesce(max(b.id), 0) into v_from from orders b where b.store_id = v_store.id and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
    if (select count(*) from orders c where c.store_id = v_store.id and c.customer_phone = v_phone and c.status = 'YETKAZILDI' and c.id > v_from
          and (c.tracking_token = any (v_proof) or (v_uid is not null and c.customer_id = v_uid) or bonus_vouched(v_store.id, v_phone, v_proof))) >= v_store.loyalty_every - 1 then
      v_bonus := round(v_subtotal * v_store.loyalty_pct / 100.0);
      if v_bonus > v_discount then v_discount := v_bonus; v_bonus_pct := v_store.loyalty_pct; v_code := null; end if;
    end if;
  end if;
  if v_code is not null then update promos set used_count = used_count + 1 where id = v_promo.id; end if;

  if v_set.service_fee_enabled then v_service := v_set.service_fee_amount; end if;
  -- bepul chegarasi taomlar summasi bo'yicha (chegirmagacha)
  if not v_pickup then v_delivery := store_delivery_fee(v_store.delivery_fee, v_store.free_from, v_store.delivery_areas, v_dist, v_subtotal, p_mfy); end if;

  update orders set subtotal = v_subtotal, discount = v_discount, delivery_fee = v_delivery,
                    service_fee = v_service, total = v_subtotal - v_discount + v_delivery + v_service,
                    promo_code = v_code, bonus_pct = v_bonus_pct,
                    -- 075: raqam shu telefonniki: shu telefondan (yoki hisobdan) berilgan zakazi yetkazilgan
                    phone_ok = exists (select 1 from orders d where d.customer_phone = v_phone and d.status = 'YETKAZILDI' and (d.tracking_token = any (v_proof) or (v_uid is not null and d.customer_id = v_uid)))
   where id = v_order_id;

  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_events(order_id, status) values (v_order_id, v_status);
  if not v_pickup then insert into order_codes(order_id, code) values (v_order_id, lpad((floor(random() * 10000))::int::text, 4, '0')); end if;

  -- Ro'yxatdan o'tgan bo'lsa, ma'lumotlarini profilga saqlab qo'yamiz
  if v_uid is not null then
    -- 036: boshqa odamga buyurtma berilsa, o'z ismi va raqami almashmaydi; sotuvchi va egasiniki umuman tegilmaydi
    update profiles set full_name = coalesce(nullif(trim(full_name), ''), trim(p_name)), phone = coalesce(nullif(phone, ''), v_phone),
           home_region = case when v_pickup then home_region else p_region end,
           home_district = case when v_pickup then home_district else trim(p_district) end,
           home_mfy = case when v_pickup then home_mfy else trim(p_mfy) end
     where id = v_uid and role = 'customer';
  end if;

  perform log_audit(case when v_uid is null then 'Mehmon' else 'Mijoz' end,
                    'Buyurtma #' || v_order_id || ' yaratildi (' || v_store.name || ')');
  return json_build_object('id', v_order_id, 'token', v_token);
end $function$;
CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
  v_mine boolean;
  v_own boolean := false;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  -- 045: ikkinchi telefon yoki ikki marta bosish: holat allaqachon shu — xato emas
  v_mine := coalesce(is_store_seller(o.store_id), false) or (v_role = 'courier' and o.courier_id is not null and o.courier_id = auth.uid());
  if v_mine and o.status = p_status then return; end if;
  -- 067: do'konning o'z kuryeri hali olinmagan yangi zakazni ham rad eta oladi (mahsulot tugagan, soxta)
  v_own := v_role = 'courier' and o.courier_id is null and exists (select 1 from profiles p where p.id = live_uid() and p.store_id = o.store_id and p.role = 'courier');

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and (p_status = 'RAD_ETILDI' or (p_status = 'YETKAZILDI' and o.courier_id is null)));
    -- 075: zakaz kuryerda bo'lsa, uni faqat kuryer kod bilan topshiradi
    if not o.pickup and o.status = 'ON_THE_WAY' and p_status = 'YETKAZILDI' and o.courier_id is not null and o.courier_id is distinct from auth.uid() then
      raise exception 'Zakaz kuryerda: uni kuryer mijozdagi kod bilan topshiradi. Kuryer topshirmasa, avval “Kuryerni almashtirish”ni bosing' using errcode = 'P0001';
    end if;
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR') and p_status = 'ON_THE_WAY')
         or (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  -- 074: kuryer mijozdagi kodni yozib topshiradi (courier_deliver)
  if v_ok and v_label = 'Kuryer' and p_status = 'YETKAZILDI' and coalesce(current_setting('yetkaz.code', true), '') <> o.id::text
     and exists (select 1 from order_codes where order_id = o.id and how is null) then
    raise exception 'Mijozdan 4 xonali kodni so''rang. Oyna chiqmasa, sahifani yangilang' using errcode = 'P0001';
  end if;

  if not v_ok and coalesce(v_own, false) and not o.pickup then
    v_ok := o.status = 'YANGI' and p_status = 'RAD_ETILDI';
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok and v_mine then
    raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001';
  end if;
  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  -- 075: kuryerdan olingan zakazni do'kon kodsiz yopdi: egasi bilib turadi
  if v_label = 'Do''kon' and not o.pickup and p_status = 'YETKAZILDI' and exists (select 1 from order_events e where e.order_id = o.id and e.note ~ '^Kuryer (almashtirildi|voz kechdi)')
     and exists (select 1 from order_codes where order_id = o.id and how is null) then
    update order_codes set how = 'kodsiz' where order_id = o.id;
    update orders set no_code = true where id = o.id;
    if auth.uid() is distinct from (select owner_id from stores where id = o.store_id) then perform notify_call(jsonb_build_object('event', 'nocode', 'order_id', o.id, 'status', 'YETKAZILDI')); end if;
  end if;
  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;
create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; c order_codes%rowtype; v_no boolean := false;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.courier_id is distinct from live_uid() then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status = 'YETKAZILDI' then return json_build_object('ok', true); end if;
  if o.status <> 'ON_THE_WAY' then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  select * into c from order_codes where order_id = o.id for update;
  if found and c.how is null then
    if not coalesce(p_nocode, false) then
      if c.tries >= 5 then return json_build_object('ok', false, 'left', 0); end if;
      if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.code then
        update order_codes set tries = tries + 1 where order_id = o.id;
        return json_build_object('ok', false, 'left', 4 - c.tries);
      end if;
    end if;
    update order_codes set how = case when coalesce(p_nocode, false) then 'kodsiz' else 'kod' end where order_id = o.id;
    if coalesce(p_nocode, false) then update orders set no_code = true where id = o.id; v_no := true; end if;
  end if;
  perform set_config('yetkaz.code', o.id::text, true);
  perform set_order_status(o.id, 'YETKAZILDI');
  -- 075: har kodsiz topshirish egasiga xabar bo'lib boradi
  if v_no then perform notify_call(jsonb_build_object('event', 'nocode', 'order_id', o.id, 'status', 'YETKAZILDI')); end if;
  return json_build_object('ok', true);
end $$;
CREATE OR REPLACE FUNCTION public.track_order(p_token uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' - 'wait_told_at' - 'no_code' - 'phone_ok' - 'bonus_ok' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- do''kon kartasi faqat shu buyurtma egasiga va faqat do''kon qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    -- 074: topshirish kodi faqat mijozga; do'kon xodimi va kuryer hisobidan ochilsa ko'rinmaydi
    'code', case when not o.pickup and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY') and o.courier_id is distinct from auth.uid() and not coalesce(is_store_staff(o.store_id), false)
      then (select c.code from order_codes c where c.order_id = o.id and c.how is null) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    -- 075: holat xabari biror joyga boradimi (telefon yoki Telegram)
    'told', exists (select 1 from push_orders po where po.order_id = o.id) or exists (select 1 from order_chats oc where oc.order_id = o.id)
         or (o.customer_id is not null and (exists (select 1 from tg_links l where l.user_id = o.customer_id) or exists (select 1 from push_devices d where d.user_id = o.customer_id))),
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $function$;
CREATE OR REPLACE FUNCTION public.nag_stuck()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  perform refresh_couriers(); -- 074: ulangan-uzilgan kuryerlar daqiqada bir tekshiriladi
  perform tell_resting(); -- 075
  for r in update orders set wait_told_at = now()
            where not pickup and wait_told_at is null and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR')
              and status_at < now() - make_interval(mins => case when status = 'TAYYOR' then 30 else coalesce(prep_minutes, 30) + 30 end)
              and status_at > now() - interval '12 hours' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'wait', 'order_id', r.id, 'status', r.status));
  end loop;
  for r in select id, status, status_at from orders
            where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
              and (status_at < now() - interval '12 hours'
                   or (stuck_nag < 3 and status_at < now() - make_interval(mins => stuck_minutes(status, pickup, courier_id, prep_minutes) + 15 * stuck_nag)))
            order by status_at limit 100 for update skip locked loop
    if r.status_at < now() - interval '12 hours' then
      -- Taom berilgan-berilmagani noma'lum: mijozga "rad etildi" xabari ketmaydi, taom soni qaytmaydi. Sotuvchi 7 kun ichida "yetkazilgan edi" deya oladi
      perform set_config('yetkaz.quiet', '1', true);
      update orders set status = 'RAD_ETILDI', reject_reason = v_why, auto_closed = true,
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform set_config('yetkaz.quiet', '0', true);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', v_why);
      perform notify_call(jsonb_build_object('event', 'closed', 'order_id', r.id, 'status', 'RAD_ETILDI'));
      perform log_audit('YETKAZ', '#' || r.id || ': ' || r.status || ' — 12 soat natijasiz, yopildi');
    else
      update orders set stuck_nag = stuck_nag + 1 where id = r.id;
      perform notify_call(jsonb_build_object('event', 'stuck', 'order_id', r.id, 'status', r.status));
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;
CREATE OR REPLACE FUNCTION public.order_needs_call(o orders)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.call_checked_at is null
     and not (o.payment_method in ('CLICK', 'PAYME') and o.payment_status = 'PAID')
     -- 075: qo'ng'iroq faqat raqam shu telefonniki ekani isbotlangan bo'lsa shart emas (phone_ok). Raqamni bilgan begona odam o'ta olmaydi
     and (not o.phone_ok or exists (select 1 from phone_flags f where f.phone = o.customer_phone))
$function$;
CREATE OR REPLACE FUNCTION public.order_notify_payload(p_order bigint, p_event text)
 RETURNS TABLE(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text, total integer, payment_method payment_method, payment_status payment_status, items text, chats bigint[], token uuid, courier_name text, courier_phone text, pickup boolean, missed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, l.chat_id, null)
                    and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
         when p_event = 'soon' then
           -- sotuvchi yoki egasi bilan bitta Telegram bo'lsa ikki marta bormaydi
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where not o.pickup and p.role = 'courier' and p.store_id = o.store_id and not courier_quiet(p.id, o.id, l.chat_id, null)
                    and not exists (select 1 from tg_links x join profiles y on y.id = x.user_id join stores s on s.id = o.store_id
                                     where x.chat_id = l.chat_id and (y.id = s.owner_id or (y.store_id = s.id and y.role = 'manager'))))
         when p_event = 'customer' then
           array(select l.chat_id from tg_links l where l.user_id = o.customer_id
                 union select c.chat_id from order_chats c where c.order_id = o.id)
         when p_event = 'stopped' then
           array(select l.chat_id from tg_links l where l.user_id = o.courier_id)
         when p_event = 'nocode' then
           coalesce((select nullif(store_chats(o.store_id, 'admin'), '{}')), store_seller_chats(o.store_id))
         when p_event = 'declined' then
           array(select x from unnest(store_chats(o.store_id, 'admin') || store_seller_chats(o.store_id)) x
                  where not exists (select 1 from order_declines d where d.order_id = o.id and d.who = 'c:' || x) group by x)
         when p_event = 'late' then
           -- 074: avval do'kon egasi; u ulanmagan bo'lsagina saytning admini
           coalesce((select nullif(store_chats(o.store_id, 'admin'), '{}')), admin_telegram_chats())
         else
           array(select distinct l.chat_id from tg_links l join profiles p on p.id = l.user_id
                  where (p_event in ('new', 'waiting', 'nocourier') and not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, l.chat_id, null)
                         and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
                     or (p_event = 'stuck' and p.id = o.courier_id)
                     or (p_event in ('paid', 'refund', 'nocourier') and p.id = (select s.owner_id from stores s where s.id = o.store_id))
                     or (p.store_id = o.store_id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
                     or p.id = (select s.owner_id from stores s where s.id = o.store_id and (p_event = 'new' or not store_seller_reached(s.id)))
                     or (p_event = 'cancelled' and p.id = o.courier_id))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id),
         o.pickup,
         coalesce(o.reject_reason, '') ~ 'olib ketmadi'
    from orders o where o.id = p_order
$function$;
CREATE OR REPLACE FUNCTION public.push_targets(p_event text, p_order bigint DEFAULT NULL::bigint, p_store uuid DEFAULT NULL::uuid)
 RETURNS TABLE(endpoint text, p256dh text, auth text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.endpoint, d.p256dh, d.auth from push_devices d
   where case
     when p_event = 'customer' then exists (select 1 from push_orders po where po.order_id = p_order and po.endpoint = d.endpoint)
       or d.user_id = (select customer_id from orders where id = p_order)
     when p_event = 'ready' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order
       where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, null, d.endpoint) and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id))))
     when p_event = 'soon' then d.user_id in (select p.id from profiles p join orders o on o.id = p_order where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, null, d.endpoint) and p.store_id = o.store_id)
     when p_event in ('new', 'waiting', 'nocourier', 'cancelled', 'stuck', 'paid', 'refund') then
       (p_event in ('new', 'waiting', 'nocourier') and d.user_id in (select p.id from profiles p join orders o on o.id = p_order
          where not o.pickup and p.role = 'courier' and not courier_quiet(p.id, o.id, null, d.endpoint) and (p.store_id = o.store_id or (p.store_id is null and p.region_id = store_region(o.store_id) and store_needs_platform_courier(o.store_id)))))
       or (p_event = 'stuck' and d.user_id = (select courier_id from orders where id = p_order))
       or (p_event in ('paid', 'refund', 'nocourier') and d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order))
       or d.user_id in (select p.id from profiles p join orders o on o.id = p_order join stores s on s.id = o.store_id
                      where p.store_id = s.id and p.role = 'manager' and (p.panel is distinct from 'admin' or (p_event = 'new' and order_just_new(p_order))))
       or d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order and (p_event = 'new' or not store_seller_reached(s.id)))
       or (p_event = 'cancelled' and d.user_id = (select courier_id from orders where id = p_order))
     when p_event = 'nocode' then d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order)
     when p_event = 'declined' then d.user_id in (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order
         union select p.id from orders o join profiles p on p.store_id = o.store_id and p.role = 'manager' where o.id = p_order)
     when p_event = 'rest' then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'wake' then d.user_id in (select p.id from store_couriers(p_store) c(id) join profiles p on p.id = c.id where p.resting_at < now() - interval '5 minutes')
     when p_event = 'late' then case when exists (select 1 from orders o join stores s on s.id = o.store_id join tg_links l on l.user_id = s.owner_id where o.id = p_order)
            or exists (select 1 from orders o join stores s on s.id = o.store_id join push_devices x on x.user_id = s.owner_id where o.id = p_order)
       then d.user_id = (select s.owner_id from orders o join stores s on s.id = o.store_id where o.id = p_order) else d.user_id in (select id from profiles where role = 'super_admin') end
     when p_event in ('app_new', 'courier_new') then d.user_id in (select id from profiles where role = 'super_admin')
     when p_event = 'courier_app' then d.user_id in (select id from profiles where store_id = p_store and role = 'manager' and panel = 'admin' union select owner_id from stores where id = p_store)
     when p_event in ('app_ok', 'app_no', 'plan') then d.user_id = (select owner_id from stores where id = p_store)
     when p_event = 'stopped' then d.user_id = (select courier_id from orders where id = p_order)
     else false end
$function$;
CREATE OR REPLACE FUNCTION public.loyalty_status(p_store uuid, p_tokens uuid[] DEFAULT '{}'::uuid[], p_phone text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s record; v_phone text; v_ask text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'); v_from bigint; n int;
begin
  select loyalty_every as every, loyalty_pct as pct into s from stores where id = p_store and status = 'APPROVED';
  if not found or s.every is null then return null; end if;
  if v_ask <> '' then
    v_phone := '+998' || right(v_ask, 9);
  else
    select o.customer_phone into v_phone from orders o
     where o.store_id = p_store and o.status = 'YETKAZILDI' and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid())
     order by o.id desc limit 1;
  end if;
  if v_phone is null or not (bonus_vouched(p_store, v_phone, p_tokens[1:60]) or exists (select 1 from orders o where o.store_id = p_store and o.status = 'YETKAZILDI' and o.customer_phone = v_phone
       and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid()))) then
    return json_build_object('every', s.every, 'pct', s.pct, 'left', null);
  end if;
  select coalesce(max(b.id), 0) into v_from from orders b
   where b.store_id = p_store and b.customer_phone = v_phone and b.bonus_pct is not null and b.status not in ('BEKOR', 'RAD_ETILDI');
  select count(*) into n from orders o where o.store_id = p_store and o.customer_phone = v_phone and o.status = 'YETKAZILDI' and o.id > v_from
     and (o.tracking_token = any (p_tokens[1:60]) or o.customer_id = auth.uid() or bonus_vouched(p_store, v_phone, p_tokens[1:60]));
  -- left = 0: hozirgi buyurtma bonusli
  return json_build_object('every', s.every, 'pct', s.pct, 'left', greatest(s.every - 1 - n, 0));
end $function$
;
CREATE OR REPLACE FUNCTION public.order_courier_chats(p_order bigint)
 RETURNS bigint[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(distinct l.chat_id), '{}') from orders o join profiles p on p.role = 'courier' and p.store_id = o.store_id join tg_links l on l.user_id = p.id where o.id = p_order and not o.pickup and not courier_quiet(p.id, o.id, l.chat_id, null)
$function$
;

/* 4. Ruxsatlar */
revoke execute on function store_couriers(uuid), store_courier_linked(uuid), set_duty(uuid, boolean, bigint), bot_duty(bigint, boolean), tell_resting(), rest_chats(uuid), courier_quiet(uuid, bigint, bigint, text), store_seller_chats(uuid),
  couriers_left(bigint), decline_core(bigint, uuid, bigint, text), bot_decline(bigint, bigint), bonus_vouched(uuid, text, uuid[]), courier_duty(boolean), courier_decline(bigint, text), bonus_lost(bigint[]), restore_bonus(bigint) from public, anon, authenticated;
grant execute on function courier_duty(boolean), courier_decline(bigint, text), bonus_lost(bigint[]), restore_bonus(bigint) to authenticated;
grant execute on function bot_duty(bigint, boolean), rest_chats(uuid), couriers_left(bigint), bot_decline(bigint, bigint), store_seller_chats(uuid) to service_role;

/* 5. So'zlar: do'konda faqat taom emas */
update plans set description = replace(replace(description, 'Ko‘proq taom', 'Ko‘proq mahsulot'), 'tagacha taom', 'tagacha mahsulot') where description ~ 'taom';

select refresh_couriers();

-- ===== 076_kodsiz.sql =====
-- 076 (31-dekabr): 4 xonali topshirish kodi butunlay olib tashlandi (egasi tanladi). Kuryer "Yetkazildi"ni bosadi, tamom.
-- order_codes jadvali va no_code ustuni eski yozuvlar uchun qoladi, yangi kod yaratilmaydi.
do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('place_order', $a$  if not v_pickup then insert into order_codes(order_id, code) values (v_order_id, lpad((floor(random() * 10000))::int::text, 4, '0')); end if;
$a$, ''),
    ('set_order_status', 'uni kuryer mijozdagi kod bilan topshiradi. Kuryer topshirmasa', 'uni kuryer topshiradi. Kuryer topshirmasa')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    continue when n = 0 and d !~ 'order_codes\(order_id, code\) values|mijozdagi kod'; -- qayta ishga tushirilgan
    if n <> 1 then raise exception '076: % ichida kutilgan joy % marta topildi', r.fn, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

-- Ochiq turgan eski oyna kod bilan chaqirsa ham ishlaydi: kod tekshirilmaydi
create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.courier_id is distinct from live_uid() then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status = 'YETKAZILDI' then return json_build_object('ok', true); end if;
  perform set_order_status(o.id, 'YETKAZILDI');
  return json_build_object('ok', true);
end $$;

-- Hozir yo'ldagi zakazlarda ham kod so'ralmaydi
update order_codes set how = 'bekor' where how is null;

-- ===== 077_kuryer_dokoni.sql =====
-- 077 (1-yanvar): kuryer o'z do'konini ko'radi. 074 dan keyin stores_full() kuryerga bo'sh qaytardi:
-- panel tepasida do'kon nomi yo'q edi va do'kon muzlasa kuryer buni ko'rmasdi.
create or replace function stores_full() returns setof stores language sql stable security definer set search_path to 'public' as $$
  select * from stores where (select is_admin()) or owner_id = (select auth.uid()) or id = (select auth_store_id())
    or id = (select p.store_id from profiles p where p.id = (select live_uid()) and p.role = 'courier')
$$;
-- Dam olayotgan kuryerning qo'lida tugamagan zakaz bo'lsa, bot buni eslatadi
create or replace function chat_open_orders(p_chat bigint) returns int language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from orders o where o.courier_id in (select user_id from tg_links where chat_id = p_chat) and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
$$;
revoke execute on function chat_open_orders(bigint) from public, anon, authenticated;
grant execute on function chat_open_orders(bigint) to service_role;

-- ===== 078_tarif_122.sql =====
-- 078 (1-yanvar 2027, egasi belgiladi): sinovdan keyingi birinchi oy 122 000 (har do'konga 1 marta), keyin har oy 199 000, 3 oylik 499 000 (birinchi oydan keyin).
-- Sinov tasdiqlangan kundan emas, do'kon tayyor bo'lganda (mahsulot bor, kuryer ulangan) boshlanadi; ko'pi bilan 7 kun kutiladi. To'langan muddatlar o'zgarmaydi.
alter table plans add column if not exists months int not null default 1 check (months between 1 and 24);
alter table plans add column if not exists first_price int check (first_price is null or first_price >= 0);
alter table stores add column if not exists first_used boolean not null default false;
alter table stores add column if not exists trial_wait_until timestamptz;

-- Narxlar faqat birinchi marta qo'yiladi: keyin admin o'zgartirsa, qayta ishga tushirish buzmaydi
do $$
begin
  if not exists (select 1 from plans where id = 'UCHOY') then
    update settings set launch_closed_at = coalesce(launch_closed_at, now()) where id = 1; -- eski "ochilish narxi" tugagan
    update plans set price = 199000, first_price = 122000, sort = 3 where id = 'START';
    update plans set price = 77000, period_days = 15 where id = 'SINOV15';
    update plans set price = 0, period_days = 7 where id = 'TRIAL';
    update plans set sort = 5 where id = 'INDIVIDUAL';
    insert into plans (id, name, price, max_products, max_staff, description, sort, period_days, is_trial, is_custom, months)
      select 'UCHOY', '3 oylik', 499000, max_products, max_staff, 'Birinchi oydan keyin tanlanadi. 3 oy uchun bir marta to‘laysiz.', 4, null, false, false, 3 from plans where id = 'START';
    -- Oylik to'lovi bor do'konlar birinchi oyidan o'tgan
    update stores s set first_used = true where s.plan_paid_until is not null and exists (select 1 from plans p where p.id = s.plan_id and not p.is_trial);
  end if;
end $$;

/* 1. Shu do'kon keyingi to'lovi. Saytdagi planDue() bilan bir xil hisob */
create or replace function store_due(p_store uuid, out amount int, out kind text) language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where id = p_store;
  select * into p from plans where id = s.plan_id;
  if p.is_trial then
    if s.status = 'PENDING' and not s.trial_used then amount := coalesce(s.custom_price, p.price); kind := 'sinov'; return; end if;
    select * into p from plans where not is_trial and not is_custom and months = 1 order by sort limit 1;
  end if;
  if s.custom_price is not null or p.is_custom then amount := s.custom_price; kind := '1 oy'; return; end if;
  if p.months > 1 then amount := p.price; kind := p.months || ' oylik'; return; end if;
  if s.trial_used and not s.first_used and p.first_price is not null then amount := p.first_price; kind := 'birinchi oy'; return; end if;
  amount := coalesce(s.launch_price, p.price); kind := '1 oy';
end $$;

/* 2. Eslatma matnida aniq summa */
create or replace function plan_notice(p_store uuid) returns text language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; d record; v_sum text;
begin
  select * into s from stores where id = p_store;
  if s.trial_wait_until > now() then
    return left('«' || s.name || '»: sinov hali boshlanmadi. Mahsulot joylang va kuryerni ulang. ' || uz_when(s.trial_wait_until) || ' gacha kutamiz, keyin o''zi boshlanadi.', 400);
  end if;
  select * into d from store_due(p_store);
  if d.amount is null then return plan_notice_text(s.name, s.plan_paid_until); end if;
  v_sum := replace(to_char(d.amount, 'FM999,999,999'), ',', ' ') || ' so''m (' || d.kind || '). Chek: @ozodbekvaliyevv';
  return left('«' || s.name || '»: ' || case
    when s.plan_paid_until is null then 'tarif hali to''lanmagan. To''lov: ' || v_sum
    when s.plan_paid_until <= now() then 'tarif muddati tugadi (' || uz_when(s.plan_paid_until) || '), do''kon mijozlarga ko''rinmayapti. To''lov: ' || v_sum
    else 'tarif ' || uz_when(s.plan_paid_until) || ' da tugaydi. Uzaytirish: ' || v_sum end, 400);
end $$;

/* 3. Sinov: do'kon tayyor bo'lishi bilan boshlanadi. Kutish qancha qolgan bo'lsa, tugash kuni shuncha oldinga suriladi */
create or replace function trial_start(p_store uuid) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_ready boolean;
begin
  select * into s from stores where id = p_store for update;
  if s.trial_wait_until is null or s.status <> 'APPROVED' then return false; end if;
  v_ready := s.courier_ready and exists (select 1 from products where store_id = p_store and is_active);
  if not v_ready and s.trial_wait_until > now() then return false; end if;
  update stores set plan_paid_until = plan_paid_until - greatest(s.trial_wait_until - now(), interval '0'), trial_wait_until = null where id = p_store returning * into s;
  insert into store_notices(store_id, kind, body, until) values (p_store, 'admin', left('«' || s.name || '»: sinov boshlandi. ' || uz_when(s.plan_paid_until) || ' gacha ishlaydi.', 400), s.plan_paid_until);
  perform notify_call(jsonb_build_object('event', 'plan', 'store_id', p_store));
  perform log_audit('YETKAZ', s.name || ': sinov boshlandi');
  return true;
end $$;
create or replace function trial_on_courier() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin perform trial_start(new.id); return null; end $$;
create or replace function trial_on_product() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if exists (select 1 from stores where id = new.store_id and trial_wait_until is not null) then perform trial_start(new.store_id); end if;
  return null;
end $$;
create or replace trigger stores_trial_start after update of courier_ready on stores for each row when (new.courier_ready and new.trial_wait_until is not null) execute function trial_on_courier();
create or replace trigger products_trial_start after insert or update of is_active on products for each row when (new.is_active) execute function trial_on_product();

/* 4. Tasdiqlash va to'lov */
create or replace function admin_set_store_status(p_store uuid, p_status store_status, p_months int default 0)
returns void language plpgsql security definer set search_path = public as $$
-- p_months — to'langan oylar; sinovda faqat 1 (marta)
declare s stores%rowtype; v_plan plans%rowtype; v_from timestamptz; v_until timestamptz; v_phones text[]; n int; v_wait constant interval := interval '7 days';
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months < 0 or p_months > 24 then raise exception 'Oy soni 0–24' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  select * into v_plan from plans where id = s.plan_id;

  if p_months > 0 then
    v_from := greatest(coalesce(s.plan_paid_until, now()), now());
    if v_plan.is_trial then
      if s.trial_used then raise exception 'Bu kafe sinovdan foydalangan — oylik to''lov kerak' using errcode = 'P0001'; end if;
      if p_months <> 1 then raise exception 'Sinov faqat 1 marta beriladi' using errcode = 'P0001'; end if;
      v_phones := trial_phones(s.owner_id, s.phone);
      insert into free_trials(phone, store_id, store_name) select unnest(v_phones), s.id, s.name on conflict (phone) do nothing;
      get diagnostics n = row_count;
      if n <> cardinality(v_phones) then
        raise exception 'Bu raqam bilan bepul sinov ishlatilgan — oylik to''lov kerak' using errcode = 'P0001';
      end if;
      v_until := v_from + make_interval(days => coalesce(v_plan.period_days, 7)) + v_wait;
    else
      -- oy 30 kundan kam bo'lmaydi (fevral)
      v_until := greatest(v_from + make_interval(months => p_months), v_from + make_interval(days => 30 * p_months));
    end if;
  end if;

  update stores set status = p_status,
         plan_paid_until = coalesce(v_until, plan_paid_until),
         trial_used = trial_used or (p_months > 0 and v_plan.is_trial),
         trial_wait_until = case when p_months > 0 and v_plan.is_trial then now() + v_wait else trial_wait_until end,
         first_used = first_used or (p_months > 0 and not v_plan.is_trial),
         approved_at = case when p_status = 'APPROVED' then coalesce(approved_at, now()) else approved_at end
   where id = p_store;

  if p_status = 'APPROVED' then
    update profiles set role = case when role = 'customer' then 'seller'::user_role else role end, store_id = p_store
     where id = s.owner_id;
  end if;
  perform log_audit('Super Admin', s.name || ' → ' || p_status || case when p_months > 0
    then ' (+' || case when v_plan.is_trial then coalesce(v_plan.period_days, 7) || ' kun' || case when v_plan.price = 0 then ' bepul' else '' end || ', tayyor bo''lgach' else p_months || ' oy' end || ')' else '' end);
  if p_status = 'APPROVED' and p_months > 0 and v_plan.is_trial then perform trial_start(p_store); end if; -- mahsuloti va kuryeri allaqachon bor bo'lsa
end $$;

create or replace function admin_paid_months(p_store uuid, p_months int) returns void
language plpgsql security definer set search_path = public as $$
declare v_plan text; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months is null or p_months not between 1 and 24 then raise exception 'Oy soni 1–24' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if exists (select 1 from plans where id = s.plan_id and not is_custom) then
    -- 3, 6, 12 oy birinchi oydan keyin — 3 oylik narxida; qolgani oylik
    if s.first_used and s.custom_price is null then select id into v_plan from plans where not is_trial and not is_custom and months > 1 and p_months % months = 0 order by months desc limit 1; end if;
    if v_plan is null then select id into v_plan from plans where not is_trial and not is_custom and months = 1 order by sort limit 1; end if;
    if v_plan is null then raise exception 'Oylik tarif topilmadi' using errcode = 'P0001'; end if;
    update stores set plan_id = v_plan where id = p_store and plan_id <> v_plan;
  end if;
  perform admin_set_store_status(p_store, 'APPROVED', p_months);
end $$;

/* 5. Do'kon egasi: oylik yoki 3 oylik */
create or replace function choose_plan(p_plan text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where owner_id = live_uid() for update;
  if not found or s.status <> 'APPROVED' then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into p from plans where id = p_plan and not is_trial and not is_custom;
  if not found or exists (select 1 from plans where id = s.plan_id and is_custom) then raise exception 'Bu tarifni tanlab bo''lmaydi' using errcode = 'P0001'; end if;
  if p.months > 1 and not s.first_used then raise exception '3 oylik tarif birinchi oydan keyin tanlanadi' using errcode = 'P0001'; end if;
  if s.plan_id = p.id then return; end if;
  update stores set plan_id = p.id where id = s.id;
  perform log_audit('Egasi', s.name || ': keyingi to''lov → ' || p.name);
end $$;

/* 6. Ariza 3 oylik bilan yuborilmaydi; eslatmalar yangi matnda; kutish tugasa sinov o'zi boshlanadi */
create or replace function plan_first_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if not new.first_used and exists (select 1 from plans where id = new.plan_id and months > 1) then raise exception '3 oylik tarif birinchi oydan keyin tanlanadi' using errcode = 'P0001'; end if;
  return new;
end $$;
create or replace trigger stores_plan_first before insert or update of plan_id on stores for each row execute function plan_first_guard();

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('remind_plans', 'plan_notice_text(r.name, r.plan_paid_until)', 'plan_notice(r.id)'),
    ('remind_plans', 'declare r record; n int := 0; v_id bigint;
begin
', 'declare r record; n int := 0; v_id bigint;
begin
  for r in select id from stores where trial_wait_until <= now() and status = ''APPROVED'' limit 500 loop perform trial_start(r.id); end loop;
'),
    ('admin_remind_store', 'plan_notice_text(s.name, s.plan_paid_until)', 'plan_notice(s.id)'),
    ('bot_today', '''until'', s.plan_paid_until', '''until'', case when s.trial_wait_until > now() then null else s.plan_paid_until end')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '078: % ichida kutilgan joy % marta topildi', r.fn, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

revoke all on function store_due(uuid), plan_notice(uuid), trial_start(uuid), trial_on_courier(), trial_on_product(), plan_first_guard(), choose_plan(text) from public, anon, authenticated;
grant execute on function choose_plan(text) to authenticated;
grant execute on function store_due(uuid), plan_notice(uuid), trial_start(uuid) to service_role;

-- ===== 079_olti_oy_122.sql =====
-- 079 (1-yanvar 2027, egasi belgiladi): Oylik — birinchi 6 oy 122 000 dan, 7-oydan 199 000. 3 oylik — doim 399 000, xohlagan payt (arizada ham, sinovdan keyin ham).
-- To'langan muddatlar o'zgarmaydi.
alter table stores add column if not exists paid_months int not null default 0 check (paid_months >= 0); -- jami to'langan oylar (sinov kirmaydi)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'plans' and column_name = 'first_months') then
    alter table plans add column first_months int not null default 6 check (first_months between 0 and 24);
    update plans set price = 199000, first_price = 122000, first_months = 6 where id = 'START';
    update plans set price = 399000, description = 'Narxi o‘zgarmaydi. Xohlagan payt tanlaysiz.' where id = 'UCHOY';
    update stores set paid_months = greatest(1, round(extract(epoch from plan_paid_until - coalesce(approved_at, created_at)) / 2592000)::int) where first_used and paid_months = 0 and plan_paid_until is not null;
  end if;
end $$;

create or replace function store_due(p_store uuid, out amount int, out kind text) language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where id = p_store;
  select * into p from plans where id = s.plan_id;
  if p.is_trial then
    if s.status = 'PENDING' and not s.trial_used then amount := coalesce(s.custom_price, p.price); kind := 'sinov'; return; end if;
    select * into p from plans where not is_trial and not is_custom and months = 1 order by sort limit 1;
  end if;
  kind := case when p.months > 1 and s.custom_price is null then p.months || ' oylik' else '1 oy' end;
  amount := case when s.custom_price is not null or p.is_custom then s.custom_price when p.months > 1 then p.price
                 when s.paid_months < p.first_months and p.first_price is not null then p.first_price else coalesce(s.launch_price, p.price) end;
end $$;

-- 078 dagi "birinchi oydan keyin" sharti yo'q
create or replace function plan_first_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$ begin return new; end $$;

/* To'lov: qaysi tarif va necha oy. p_plan bo'sh bo'lsa — do'konning o'z tarifi (oyi to'g'ri kelsa), aks holda oylik */
create or replace function admin_pay(p_store uuid, p_plan text, p_months int) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_plan text; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months is null or p_months not between 1 and 24 then raise exception 'Oy soni 1–24' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if exists (select 1 from plans where id = s.plan_id and not is_custom) then
    select id into v_plan from plans where id = coalesce(p_plan, s.plan_id) and not is_trial and not is_custom and p_months % months = 0;
    if v_plan is null and p_plan is not null then raise exception 'Tarif va oy soni mos emas' using errcode = 'P0001'; end if;
    if v_plan is null then select id into v_plan from plans where not is_trial and not is_custom and months = 1 order by sort limit 1; end if;
    if v_plan is null then raise exception 'Oylik tarif topilmadi' using errcode = 'P0001'; end if;
    update stores set plan_id = v_plan where id = p_store and plan_id <> v_plan;
  end if;
  perform admin_set_store_status(p_store, 'APPROVED', p_months);
end $$;
create or replace function admin_paid_months(p_store uuid, p_months int) returns void language sql security definer set search_path to 'public' as $$ select admin_pay(p_store, null, p_months) $$;

create or replace function choose_plan(p_plan text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where owner_id = live_uid() for update;
  if not found or s.status <> 'APPROVED' then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into p from plans where id = p_plan and not is_trial and not is_custom;
  if not found or s.trial_wait_until > now() or exists (select 1 from plans where id = s.plan_id and is_custom) then raise exception 'Bu tarifni tanlab bo''lmaydi' using errcode = 'P0001'; end if;
  if s.plan_id = p.id then return; end if;
  update stores set plan_id = p.id where id = s.id;
  perform log_audit('Egasi', s.name || ': keyingi to''lov → ' || p.name);
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('admin_set_store_status', 'first_used = first_used or (p_months > 0 and not v_plan.is_trial),', 'first_used = first_used or (p_months > 0 and not v_plan.is_trial),
         paid_months = paid_months + case when v_plan.is_trial then 0 else p_months end,'),
    -- botdan tasdiqlansa, 3 oylik ariza 3 oyga ochiladi
    ('bot_set_store_status', 'admin_set_store_status(p_store, ''APPROVED'', 1)', 'admin_set_store_status(p_store, ''APPROVED'', (select p.months from stores s join plans p on p.id = s.plan_id where s.id = p_store))'),
    ('store_app_payload', 'else coalesce(s.custom_price, s.launch_price, pl.price) end', 'else (select t.amount from store_due(s.id) t) end')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '079: % ichida kutilgan joy % marta topildi', r.fn, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

revoke all on function admin_pay(uuid, text, int) from public, anon;
grant execute on function admin_pay(uuid, text, int) to authenticated;

-- ===== 080_tarif_10_15_30_90.sql =====
-- 080 (1-yanvar 2027, egasi belgiladi): birinchi 5 ta do'konga 10 kun bepul; joy to'lgach 15 kunlik 89 000 (har do'konga 1 marta); keyin faqat 30 kunlik 149 000 yoki 90 kunlik 399 000.
-- Muddat birinchi mahsulot joylangan paytdan (kuryer kutilmaydi, ko'pi bilan 7 kun). Eslatma 3 kun oldin. To'langan muddatlar o'zgarmaydi.
alter table stores add column if not exists next_plan text references plans(id); -- egasi tanlagan keyingi tarif: admin to'lovni tasdiqlagach amalga oshadi
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stores' and column_name = 'used15') then
    alter table stores add column used15 boolean not null default false; -- "15 kunlik ishlatilgan"
    update stores s set used15 = true where exists (select 1 from free_trials f where f.store_id = s.id and f.paid);
    update plans set name = 'Bepul — 10 kun', price = 0, period_days = 10, description = '10 kun to‘liq ishlaysiz, to‘lovsiz. Joylar soni cheklangan.' where id = 'TRIAL';
    update plans set name = '15 kunlik', price = 89000, period_days = 15, description = '15 kunlik tarif faqat birinchi marta ulanadigan do‘konlar uchun.' where id = 'SINOV15';
    update plans set name = '30 kunlik', price = 149000, period_days = 30, first_price = null, description = '30 kun to‘liq ishlaysiz. 100 tagacha mahsulot.' where id = 'START';
    update plans set name = '90 kunlik', price = 399000, period_days = 90, first_price = null, description = '90 kun uchun bir marta to‘laysiz. 100 tagacha mahsulot.' where id = 'UCHOY';
    update settings set trial_slots = 5 where id = 1;
  end if;
end $$;

create or replace function store_due(p_store uuid, out amount int, out kind text) language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where id = p_store;
  select * into p from plans where id = coalesce(s.next_plan, s.plan_id);
  if p.is_trial then
    if s.status = 'PENDING' and not s.trial_used then amount := coalesce(s.custom_price, p.price); kind := 'sinov'; return; end if;
    select * into p from plans where not is_trial and not is_custom and months = 1 order by sort limit 1;
  end if;
  kind := case when s.custom_price is null and not p.is_custom then p.name else '1 oy' end;
  amount := case when s.custom_price is not null or p.is_custom then s.custom_price when p.months > 1 then p.price
                 when s.paid_months < p.first_months and p.first_price is not null then p.first_price else coalesce(s.launch_price, p.price) end;
end $$;

-- Egasi tanlaydi: hozirgi tarif va muddat o'zgarmaydi, admin to'lovni tasdiqlagach yangisi boshlanadi
create or replace function choose_plan(p_plan text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where owner_id = live_uid() for update;
  if not found or s.status <> 'APPROVED' then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into p from plans where id = p_plan and not is_trial and not is_custom;
  if not found or s.trial_wait_until > now() or exists (select 1 from plans where id = s.plan_id and is_custom) then raise exception 'Bu tarifni tanlab bo''lmaydi' using errcode = 'P0001'; end if;
  if coalesce(s.next_plan, s.plan_id) = p.id then return; end if;
  update stores set next_plan = p.id where id = s.id;
  perform log_audit('Egasi', s.name || ': keyingi to''lov → ' || p.name);
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    -- to'lov tasdiqlandi: tanlangan tarif endi amalda
    ('admin_pay', 'coalesce(p_plan, s.plan_id)', 'coalesce(p_plan, s.next_plan, s.plan_id)'),
    ('admin_pay', 'update stores set plan_id = v_plan where id = p_store and plan_id <> v_plan;', 'update stores set plan_id = v_plan, next_plan = null where id = p_store;'),
    ('admin_change_plan', 'update stores set plan_id = p_plan,', 'update stores set plan_id = p_plan, next_plan = null,'),
    ('admin_change_plan', '(s.trial_used or exists', '(s.trial_used or s.first_used or exists'),
    ('admin_trial_free', 'return not s.trial_used and', 'return not s.trial_used and not s.first_used and'),
    -- 30 va 90 kunlik: aniq 30 va 90 kun; individual — oy
    ('admin_set_store_status', 'if s.trial_used then raise exception ''Bu kafe sinovdan foydalangan — oylik to''''lov kerak''', 'if s.trial_used or s.first_used then raise exception ''Bu do''''kon kirish tarifidan foydalangan. 30 yoki 90 kunlik to''''lov kerak'''),
    ('admin_set_store_status', 'raise exception ''Bu raqam bilan bepul sinov ishlatilgan — oylik to''''lov kerak''', 'raise exception ''Bu raqam bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik to''''lov kerak'''),
    ('admin_set_store_status', 'v_until := greatest(v_from + make_interval(months => p_months), v_from + make_interval(days => 30 * p_months));',
      'v_until := case when v_plan.is_custom then greatest(v_from + make_interval(months => p_months), v_from + make_interval(days => 30 * p_months)) else v_from + make_interval(days => 30 * p_months) end;'),
    ('admin_set_store_status', 'trial_used = trial_used or (p_months > 0 and v_plan.is_trial),', 'trial_used = trial_used or (p_months > 0 and v_plan.is_trial),
         used15 = used15 or (p_months > 0 and v_plan.is_trial and v_plan.price > 0),'),
    ('admin_set_store_status', 'else p_months || '' oy'' end', 'when v_plan.is_custom then p_months || '' oy'' else 30 * p_months || '' kun'' end'),
    ('admin_set_store_status', ''', tayyor bo''''lgach''', ''', mahsulot joylangach'''),
    -- muddat birinchi mahsulotdan
    ('trial_start', 's.courier_ready and exists', 'exists'),
    ('plan_notice', 'sinov hali boshlanmadi. Mahsulot joylang va kuryerni ulang. ', 'muddat hali boshlanmadi. Birinchi mahsulotni joylang. '),
    -- 3 kun oldin
    ('remind_plans', 'interval ''24 hours''', 'interval ''3 days'''),
    ('due_plan_reminders', 'interval ''24 hours''', 'interval ''3 days'''),
    ('store_trial_guard', 'Bu raqam bilan sinov ishlatilgan. “Oylik” tarifni tanlang', 'Bu raqam bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang'),
    ('store_trial_guard', 'Bepul joylar tugagan. “Sinov — 15 kun” yoki “Oylik” tarifni tanlang', 'Bepul joylar tugagan. 15, 30 yoki 90 kunlik tarifni tanlang'),
    ('store_trial_guard', 'Hozir bepul joy bor: 7 kunlik bepul sinovni tanlang', 'Hozir bepul joy bor: bepul tarifni tanlang'),
    ('trial_slot_guard', 'Bepul sinov joylari tugagan. Do''''konni 15 kunlik sinov yoki oylik tarif bilan oching', 'Bepul joylar tugagan. Do''''konni 15, 30 yoki 90 kunlik tarif bilan oching'),
    ('trial_move_pending', 'kunlik sinovga o''''tdi', 'kunlik tarifga o''''tdi'),
    ('trial_move_pending', 'kunlik bepul sinovga qaytdi', 'kunlik bepul tarifga qaytdi'),
    ('pay_referral', '2 ta do''''kon oylikni to''''ladi', '2 ta do''''kon tarifni to''''ladi'),
    ('pay_referral', '» oylikni to''''ladi', '» tarifni to''''ladi'),
    -- do'konning tarif ma'lumoti mijozlarga yuborilmaydi
    ('home_stores', '''card_agreed_at'', ''qr_done'']', '''card_agreed_at'', ''qr_done'', ''first_used'', ''paid_months'', ''trial_wait_until'', ''next_plan'', ''used15'']'),
    ('store_page', '''card_agreed_at'', ''qr_done'']', '''card_agreed_at'', ''qr_done'', ''first_used'', ''paid_months'', ''trial_wait_until'', ''next_plan'', ''used15'']')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0 and position(r.a in replace(d, r.b, '')) = 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '080: % ichida «%» % marta topildi', r.fn, r.a, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

-- Tarif ma'lumoti faqat egasi va adminga (stores_full): mijoz ko'rmaydi
revoke select (first_used, paid_months, trial_wait_until, next_plan, used15) on public.stores from anon, authenticated;

-- ===== 081_yagona_qoida.sql =====
-- 081 (1-yanvar 2027, egasi belgiladi): alohida hisoblar, bitta zakaz zanjiri, topshirish kodi, to'lov belgisi, soxta zakaz va bepul tarifni aldashdan himoya, tarif chekini tekshirish, referal.
alter type payment_status add value if not exists 'NAQD_OLINDI';

/* 0. Nomlar: YANGI → TASDIQLANDI → TAYYORLANMOQDA → KURYERDA → YETKAZILDI; to'lov: TOLANMADI / NAQD_OLINDI / KARTA_KELDI */
do $$
begin
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'order_status' and e.enumlabel = 'ON_THE_WAY') then
    alter type order_status rename value 'ON_THE_WAY' to 'KURYERDA';
  end if;
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'payment_status' and e.enumlabel = 'PENDING') then
    alter type payment_status rename value 'PENDING' to 'TOLANMADI';
    alter type payment_status rename value 'PAID' to 'KARTA_KELDI';
  end if;
end $$;

alter table orders add column if not exists ready_at timestamptz;      -- olib ketish: do'kon "Tayyor" dedi
alter table orders add column if not exists seek_at timestamptz;       -- kuryer qaytardi yoki almashtirildi: boshqa kuryer kutilyapti
alter table orders add column if not exists held boolean not null default true; -- mahsulot soni band qilinganmi (yangi raqamda qabul qilinganda)
alter table orders add column if not exists find_token uuid not null default gen_random_uuid(); -- "telefon va raqam bilan topish" kaliti: kod ko'rinmaydi
alter table orders add column if not exists accepted_at timestamptz;
alter table orders add column if not exists accepted_by uuid;
alter table orders add column if not exists accepted_name text;
alter table orders add column if not exists delivered_at timestamptz;
alter table orders add column if not exists delivered_by uuid;
alter table orders add column if not exists delivered_name text;
alter table orders add column if not exists paid_at timestamptz;
alter table orders add column if not exists paid_name text;
create unique index if not exists orders_find_token on orders(find_token);
alter table order_codes add column if not exists try_at timestamptz;
alter table phone_flags add column if not exists reason text;
alter table profiles add column if not exists made_by uuid;            -- hisobni do'kon egasi ochgan
alter table stores add column if not exists owner_rides boolean not null default false; -- egasi o'zi yetkazadi

/* Umumiy matn almashtirish: hamma funksiyada bir xil nom */
do $m$
declare r record; d text; o text;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
             and p.prosrc ~ '''(ON_THE_WAY|TAYYOR|AWAITING_PAYMENT|PAID)''|payment_status\s*(=|<>|:=)\s*''PENDING''|''PENDING''::payment_status' loop
    d := pg_get_functiondef(r.oid); o := d;
    if r.proname = 'place_order' then
      d := replace(d, 'v_status := case when p_payment in (''CASH'', ''TRANSFER'') then ''YANGI''::order_status else ''AWAITING_PAYMENT''::order_status end;',
        'if p_payment not in (''CASH'', ''TRANSFER'') then raise exception ''Bu to''''lov turi yoqilmagan. Naqd yoki kartani tanlang'' using errcode = ''P0001''; end if;
  v_status := ''YANGI'';');
    end if;
    d := regexp_replace(d, '(\w+\.)?status <> ''AWAITING_PAYMENT'' and not', 'not', 'g');
    d := regexp_replace(d, '(\w+\.)?status <> ''AWAITING_PAYMENT''', 'true', 'g');
    d := replace(d, '''ON_THE_WAY''', '''KURYERDA''');
    d := regexp_replace(d, ',\s*''(TAYYOR|AWAITING_PAYMENT)''', '', 'g');
    d := regexp_replace(d, '''(TAYYOR|AWAITING_PAYMENT)'',\s*', '', 'g');
    d := replace(d, '''PAID''', '''KARTA_KELDI''');
    d := regexp_replace(d, '(payment_status\s*(?:=|<>|:=)\s*)''PENDING''', '\1''TOLANMADI''', 'g');
    d := replace(d, '''PENDING''::payment_status', '''TOLANMADI''::payment_status');
    if r.proname = 'bot_open_orders' then d := replace(d, 'not x.pickup and x.status in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'')', 'not x.pickup and (x.seek_at is not null or x.status in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA''))'); end if;
    if r.proname = 'bot_open_orders' then d := replace(d, 'q.payment_status = ''KARTA_KELDI''', 'q.payment_status::text in (''KARTA_KELDI'', ''NAQD_OLINDI'')'); end if;
    if d <> o then execute d; end if;
  end loop;
end $m$;

/* Eski yozuvlar */
do $$
begin
  perform set_config('yetkaz.quiet', '1', true);
  update orders set ready_at = coalesce(ready_at, status_at, now()), status = 'TAYYORLANMOQDA' where status::text = 'TAYYOR' and pickup;
  update orders set seek_at = case when courier_id is null then coalesce(status_at, now()) end, status = 'TAYYORLANMOQDA' where status::text = 'TAYYOR';
  update orders set status = 'TAYYORLANMOQDA' where status = 'TASDIQLANDI' and courier_id is not null;
  update orders set status = 'BEKOR' where status::text = 'AWAITING_PAYMENT';
  if exists (select 1 from orders where payment_method = 'CASH' and payment_status::text = 'KARTA_KELDI') then
    begin
      execute 'update orders set payment_status = ''NAQD_OLINDI'' where payment_method = ''CASH'' and payment_status::text = ''KARTA_KELDI''';
    exception when unsafe_new_enum_value_usage then null; -- yangi nom shu bosishning o'zida qo'shilgan: fayl ikkinchi marta bosilganda yangilanadi
    end;
  end if;
  perform set_config('yetkaz.quiet', '0', true);
  if not exists (select 1 from pg_constraint where conname = 'orders_bitta_zanjir') then
    alter table orders add constraint orders_bitta_zanjir check (status::text not in ('AWAITING_PAYMENT', 'TAYYOR'));
  end if;
end $$;

insert into order_codes(order_id, code)
  select o.id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int) % 10000)::text, 4, '0') from orders o
   where o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and not exists (select 1 from order_codes c where c.order_id = o.id);

/* ============ 1. HISOB VA ROLLAR ============ */
-- Umumiy panel parollari yopildi: har kim o'z telefoni va paroli bilan kiradi
do $$
begin
  delete from auth.sessions where user_id in (select id from profiles where panel is not null);
  delete from push_devices where user_id in (select id from profiles where panel is not null);
  delete from tg_links where user_id in (select id from profiles where panel is not null);
  update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf', 10)) where id in (select id from profiles where panel is not null and role <> 'customer');
  update profiles set role = 'customer', store_id = null, region_id = null where panel is not null and role <> 'customer';
end $$;
create or replace function panel_password_core(p_store uuid, p_panel text, p_password text, p_owner boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin raise exception 'Umumiy parol endi yo''q. “Jamoa”da har bir odamga alohida hisob oching' using errcode = 'P0001'; end $$;
create or replace function check_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void language sql security definer set search_path to 'public' as $$ select $$;
create or replace function set_panel_passwords(p_admin text, p_sotuvchi text, p_kuryer text) returns void language sql security definer set search_path to 'public' as $$ select $$;

-- Bosh odam — faqat egasining o'zi
create or replace function my_boss_store() returns uuid language sql stable security definer set search_path to 'public' as $$ select my_own_store() $$;

create or replace function temp_password() returns text language plpgsql volatile security definer set search_path to 'public' as $$
declare a constant text := 'abcdefghjkmnpqrstuvwxyz23456789'; v text;
begin
  loop
    select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '') into v from generate_series(1, 10) i where i > 0;
    exit when v ~ '[0-9]' and v ~ '[a-z]';
  end loop;
  return v;
end $$;

/* Egasi odam qo'shadi: ism, telefon, rol. Yangi raqamga hisob ochiladi (vaqtinchalik parol bir marta ko'rinadi), hisobi borga taklif kodi beriladi */
create or replace function staff_add(p_name text, p_phone text, p_role user_role) returns json language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_phone text := uz_phone(p_phone); v_mail text; v_id uuid; p profiles%rowtype; v_pass text; v_name text := trim(coalesce(p_name, ''));
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if s.status <> 'APPROVED' then raise exception 'Avval do''kon tasdiqlanishi kerak' using errcode = 'P0001'; end if;
  if p_role is null or p_role not in ('manager', 'courier') then raise exception 'Sotuvchi yoki kuryerni tanlang' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 2 and 80 then raise exception 'Ismini yozing' using errcode = 'P0001'; end if;
  if v_phone is null then raise exception 'Telefon raqami +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('jamoa' || v_phone));
  if (select count(*) from profiles where store_id = s.id and role in ('manager', 'courier')) >= 50 then raise exception 'Jamoada odam ko''p. Keraksizini o''chiring' using errcode = 'P0001'; end if;
  v_mail := substr(v_phone, 2) || '@tel.yetkaz.invalid';
  select u.id into v_id from auth.users u where u.email = v_mail;
  v_pass := temp_password();
  if v_id is not null then
    select * into p from profiles where id = v_id for update;
    if p.store_id = s.id and p.role in ('manager', 'courier') then raise exception 'Bu raqam jamoangizda bor: %', p.full_name using errcode = 'P0001'; end if;
    if v_id = s.owner_id then raise exception 'Bu sizning raqamingiz. Odamning o''z raqamini yozing' using errcode = 'P0001'; end if;
    if p.role <> 'customer' or exists (select 1 from stores where owner_id = v_id) then raise exception 'Bu raqam boshqa do''konda ishlaydi. Boshqa raqam yozing' using errcode = 'P0001'; end if;
    -- odam hisobini o'zi ochgan: parolini biz almashtirmaymiz, roziligini taklif kodi bilan beradi
    if p.made_by is null then return json_build_object('have', true, 'code', create_invite(p_role, v_name)); end if;
    update auth.users set encrypted_password = extensions.crypt(v_pass, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_id;
    delete from auth.sessions where user_id = v_id;
  else
    v_id := gen_random_uuid();
    insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                           confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_mail, extensions.crypt(v_pass, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', v_name), now(), now(), '', '', '', '');
    insert into auth.identities(id, provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (gen_random_uuid(), v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_mail, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
  end if;
  update profiles set role = p_role, store_id = s.id, region_id = s.region_id, full_name = v_name, phone = v_phone, made_by = s.id, panel = null, resting_at = null, password_set_at = null where id = v_id;
  if not found then raise exception 'Hisob ochilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Jamoa', s.name || ': ' || v_name || case when p_role = 'courier' then ' kuryer' else ' sotuvchi' end || ' qilib qo''shildi');
  return json_build_object('id', v_id, 'phone', v_phone, 'pass', v_pass);
end $$;

/* Egasi o'chirdi: shu zahoti chiqib ketadi, parol ishlamaydi, qo'lidagi zakaz boshqa kuryerga o'tadi */
create or replace function remove_staff(p_user uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p profiles%rowtype; r record;
begin
  select * into s from stores where id = my_boss_store();
  if not found then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user and store_id = s.id and role in ('manager', 'courier') for update;
  if not found then raise exception 'Xodim topilmadi' using errcode = 'P0001'; end if;
  for r in select id, status from orders where courier_id = p.id and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') for update loop
    update orders set courier_id = null, courier_name = null, courier_phone = null, seek_at = now(), nag = 0 where id = r.id;
    insert into order_events(order_id, status, note) values (r.id, r.status, 'Kuryer almashtirildi: ' || p.full_name);
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', r.id, 'status', r.status));
  end loop;
  update profiles set role = 'customer', store_id = null, region_id = null where id = p.id;
  delete from auth.sessions where user_id = p.id;
  delete from push_devices where user_id = p.id;
  delete from tg_links where user_id = p.id;
  if p.made_by is not null then update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id; end if;
  perform log_audit('Jamoa', s.name || ': ' || p.full_name || ' jamoadan o''chirildi');
end $$;

/* Egasi o'zi yetkazsa: zakaz uning telefoniga keladi, "O'zim yetkazaman"da bajaradi */
create or replace function set_owner_rides(p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare v uuid := my_own_store();
begin
  if v is null then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  update stores set owner_rides = coalesce(p_on, false) where id = v;
  perform refresh_couriers(v);
end $$;
create or replace function store_courier_ok(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from (select p.id from store_couriers(p_store) c(id) join profiles p on p.id = c.id where p.resting_at is null
                                union select s.owner_id from stores s where s.id = p_store and s.owner_rides) w
                  where exists (select 1 from tg_links l where l.user_id = w.id and l.off_at is null) or exists (select 1 from push_devices d where d.user_id = w.id))
$$;
create or replace function store_courier_linked(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from (select c.id from store_couriers(p_store) c(id) union select s.owner_id from stores s where s.id = p_store and s.owner_rides) w
                  where exists (select 1 from tg_links l where l.user_id = w.id) or exists (select 1 from push_devices d where d.user_id = w.id))
$$;

/* ============ 2–3. ZANJIR, KOD, TO'LOV ============ */
create or replace function orders_state() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid := live_uid(); v_name text;
begin
  if new.status is distinct from old.status then
    -- zanjir faqat oldinga yuradi
    if old.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') or (new.status not in ('BEKOR', 'RAD_ETILDI')
       and array_position(array['YANGI','TASDIQLANDI','TAYYORLANMOQDA','KURYERDA','YETKAZILDI'], new.status::text) < array_position(array['YANGI','TASDIQLANDI','TAYYORLANMOQDA','KURYERDA','YETKAZILDI'], old.status::text)) then
      raise exception 'Zakaz holati orqaga qaytmaydi' using errcode = 'P0001';
    end if;
    new.status_at := now(); new.stuck_nag := 0;
    if new.status in ('TASDIQLANDI', 'YETKAZILDI') then
      select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = v;
      if new.status = 'TASDIQLANDI' then new.accepted_at := now(); new.accepted_by := v; new.accepted_name := v_name;
      else new.delivered_at := now(); new.delivered_by := v; new.delivered_name := v_name; end if;
    end if;
    if new.status in ('KURYERDA', 'YETKAZILDI', 'BEKOR', 'RAD_ETILDI') then new.seek_at := null; end if;
    if new.payment_method = 'TRANSFER' and new.transfer_ok_at is null then
      if new.status in ('BEKOR', 'RAD_ETILDI') and new.transfer_at is not null and new.transfer_no_at is null and new.payment_status = 'TOLANMADI' then new.payment_status := 'REFUND_NEEDED'; end if;
    end if;
  elsif new.courier_id is distinct from old.courier_id or (new.ready_at is distinct from old.ready_at) then
    new.status_at := now(); new.stuck_nag := 0;
  end if;
  return new;
end $$;
create or replace trigger orders_state_trg before update of status, courier_id, ready_at on orders for each row execute function orders_state();

-- Yangi raqam: mahsulot soni do'kon qo'ng'iroq qilib tasdiqlagandagina kamayadi
create or replace function orders_hold() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  if old.status <> 'YANGI' or new.status <> 'TASDIQLANDI' or new.held then return new; end if;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, max(name) as name, sum(qty)::int as qty from order_items where order_id = new.id and product_id is not null group by product_id order by product_id loop
    update products set stock = stock - r.qty where id = r.product_id and stock >= r.qty;
    if not found then raise exception '"%" endi yetarli emas. Mijozga ayting yoki zakazni rad eting', r.name using errcode = 'P0001'; end if;
    insert into inventory_logs(store_id, type, text) values (new.store_id, 'BAND', r.name || ': -' || r.qty || ' (#' || new.id || ')');
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
  new.held := true;
  return new;
end $$;
create or replace trigger orders_hold_trg before update of status on orders for each row execute function orders_hold();

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('place_order', 'v_bonus int := 0;', 'v_hold boolean := false; v_bonus int := 0;'),
    ('place_order', '  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);
', '  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);
  -- 081: yangi raqamda son band qilinmaydi, do''kon tasdiqlaganda kamayadi
  v_hold := not exists (select 1 from phone_flags f where f.phone = v_phone) and exists (select 1 from orders h where h.customer_phone = v_phone and h.status = ''YETKAZILDI''
    and (h.tracking_token = any (coalesce(nullif(current_setting(''yetkaz.proof'', true), ''''), ''{}'')::uuid[]) or (v_uid is not null and h.customer_id = v_uid)));
'),
    ('place_order', 'update products set stock = stock - v_qty where id = v_prod.id;
    insert into inventory_logs(store_id, type, text) values (v_store.id, ''BAND'', v_name || '': -'' || v_qty || '' (#'' || v_order_id || '')'');', 'if v_hold then
      update products set stock = stock - v_qty where id = v_prod.id;
      insert into inventory_logs(store_id, type, text) values (v_store.id, ''BAND'', v_name || '': -'' || v_qty || '' (#'' || v_order_id || '')'');
    end if;'),
    ('place_order', 'if v_prod.stock < v_qty then', 'if v_prod.stock < v_qty + (case when v_hold then 0 else (select coalesce(sum(i.qty), 0) from order_items i where i.order_id = v_order_id and i.product_id = v_prod.id) end) then'),
    ('place_order', 'promo_code = v_code, bonus_pct = v_bonus_pct,', 'promo_code = v_code, bonus_pct = v_bonus_pct, held = v_hold,'),
    ('place_order', '  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);', '  insert into order_costs(order_id, cost_total) values (v_order_id, v_cost_total);
  insert into order_codes(order_id, code) values (v_order_id, lpad((((''x'' || substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, 7))::bit(28)::int) % 10000)::text, 4, ''0''));'),
    ('restock_order', '  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);', '  if not (select held from orders where id = p_order_id) then return; end if; -- 081: son band qilinmagan edi
  perform set_config(''yetkaz.skip_stock_log'', ''1'', true);'),
    ('cash_open', 'o.payment_method = ''CASH'' and not o.pickup', 'o.payment_method = ''CASH'' and o.payment_status::text = ''NAQD_OLINDI'' and not o.pickup'),
    ('find_order', 'select tracking_token into v_token', 'select find_token into v_token'),
    ('cancel_order_by_token', 'where tracking_token = p_token', 'where tracking_token = p_token or find_token = p_token'),
    ('rate_order_by_token', 'where tracking_token = p_token', 'where tracking_token = p_token or find_token = p_token'),
    ('customer_transferred', 'where tracking_token = p_token', 'where (tracking_token = p_token or find_token = p_token)'),
    ('claim_order', 'not in (''TASDIQLANDI'', ''TAYYORLANMOQDA'') or', 'not in (''TASDIQLANDI'', ''TAYYORLANMOQDA'') and not (o.status = ''KURYERDA'' and o.seek_at is not null) or'),
    ('claim_order', 'courier_phone = me.phone where', 'courier_phone = me.phone, seek_at = null where'),
    ('claim_order', '  perform log_audit(''Kuryer'', me.full_name', '  if o.status = ''TASDIQLANDI'' then -- do''kon qo''ng''iroq qilib tasdiqlagan zakaz
    update orders set status = ''TAYYORLANMOQDA'' where id = p_order_id;
    insert into order_events(order_id, status) values (p_order_id, ''TAYYORLANMOQDA'');
  end if;
  perform log_audit(''Kuryer'', me.full_name'),
    ('push_targets', '(p_event = ''new'' or not store_seller_reached(s.id))', '(p_event = ''new'' or s.owner_rides or not store_seller_reached(s.id))'),
    ('order_notify_payload', '(p_event = ''new'' or not store_seller_reached(s.id))', '(p_event = ''new'' or s.owner_rides or not store_seller_reached(s.id))'),
    ('order_courier_reached', 'select o.pickup or exists', 'select o.pickup or store_courier_ok(o.store_id) or exists'),
    ('blacklist', '           count(*)::int as marks,', '           (array_agg(f.reason order by f.created_at desc) filter (where f.reason is not null))[1] as reason, count(*)::int as marks,'),
    ('courier_accept', 'or o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') then', 'or (o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') and not (o.status = ''KURYERDA'' and o.seek_at is not null)) then'),
    ('decline_core', 'or o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') then', 'or (o.status not in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'') and not (o.status = ''KURYERDA'' and o.seek_at is not null)) then')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '081: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

/* Kim nimani bosadi:
   YANGI → TASDIQLANDI: kuryer (olib ketishda va o'zi yetkazsa — do'kon); TASDIQLANDI → TAYYORLANMOQDA: kuryer olsa o'zi o'tadi, aks holda do'kon;
   TAYYORLANMOQDA → KURYERDA: zakazni olgan kuryer (kuryersiz — do'kon); KURYERDA → YETKAZILDI: o'sha odam, mijozning kodi bilan. Orqaga yo'l yo'q */
create or replace function set_order_status(p_order_id bigint, p_status order_status, p_reason text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_role user_role := auth_role(); v_ok boolean := false; v_label text; v_mine boolean; v_store boolean; v_self boolean; v_noshow boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_store := coalesce(is_store_seller(o.store_id), false);
  v_mine := v_store or (v_role = 'courier' and o.courier_id is not null and o.courier_id = live_uid());
  if v_mine and o.status = p_status then return; end if; -- ikki marta bosildi
  v_self := not o.pickup and o.courier_id is null and o.seek_at is null; -- do'kon o'zi yetkazyapti
  if v_store then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (not o.pickup and o.status = 'TAYYORLANMOQDA' and o.courier_id is null and p_status = 'KURYERDA')
         or (o.pickup and o.status = 'TAYYORLANMOQDA' and p_status = 'YETKAZILDI')
         or (not o.pickup and o.status = 'KURYERDA' and (p_status = 'RAD_ETILDI' or (p_status = 'YETKAZILDI' and v_self)));
    if not o.pickup and o.status = 'KURYERDA' and p_status = 'YETKAZILDI' and not v_self and o.courier_id is distinct from live_uid() then
      raise exception 'Zakaz kuryerda: uni kuryer mijozning kodi bilan topshiradi' using errcode = 'P0001';
    end if;
    v_label := 'Do''kon';
  end if;
  if not v_ok and v_role = 'courier' and o.courier_id = live_uid() then
    v_ok := (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA') and p_status = 'RAD_ETILDI') or (o.status = 'TAYYORLANMOQDA' and p_status = 'KURYERDA')
         or (o.status = 'KURYERDA' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;
  -- do'konning o'z kuryeri hali olinmagan yangi zakazni ham rad eta oladi (mahsulot tugagan)
  if not v_ok and v_role = 'courier' and not o.pickup and o.courier_id is null and o.status = 'YANGI' and p_status = 'RAD_ETILDI'
     and exists (select 1 from profiles p where p.id = live_uid() and p.store_id = o.store_id and p.role = 'courier') then
    v_ok := true; v_label := 'Kuryer';
  end if;
  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;
  if not v_ok and v_mine then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  if not v_ok then raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001'; end if;
  -- kodsiz topshirib bo'lmaydi (courier_deliver tekshiradi)
  if p_status = 'YETKAZILDI' and coalesce(current_setting('yetkaz.code', true), '') <> o.id::text then
    raise exception 'Mijozdan 4 xonali kodni so''rab, yozing' using errcode = 'P0001';
  end if;
  v_noshow := p_status = 'RAD_ETILDI' and (o.status = 'KURYERDA' or (o.pickup and o.ready_at is not null)); -- mahsulot tayyor edi: son qaytmaydi
  if v_noshow then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), case when o.pickup then 'Mijoz buyurtmani olib ketmadi' else 'Mijoz buyurtmani olmadi' end); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Rad etish sababini yozing' using errcode = 'P0001'; end if;
  update orders set status = p_status,
         courier_name = case when p_status = 'KURYERDA' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'KURYERDA' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case when p_status in ('RAD_ETILDI', 'BEKOR') and payment_status = 'KARTA_KELDI' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  if p_status in ('RAD_ETILDI', 'BEKOR') and not v_noshow then perform restock_order(p_order_id); end if;
  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and v_noshow then 'Mijoz kelmadi' else p_status::text end);
end $$;

/* Topshirish: faqat mijozdagi kod bilan. Zakazni olgan kuryer; olib ketish va o'zi yetkazganda — do'kon */
create or replace function courier_deliver(p_order_id bigint, p_code text default null, p_nocode boolean default false) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; c order_codes%rowtype; v_store boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_store := coalesce(is_store_seller(o.store_id), false) and (o.pickup or (o.courier_id is null and o.seek_at is null));
  if not v_store and (o.courier_id is null or o.courier_id is distinct from live_uid() or auth_role() is distinct from 'courier') then raise exception 'Bu zakaz sizga berilmagan' using errcode = 'P0001'; end if;
  if o.status = 'YETKAZILDI' then return json_build_object('ok', true); end if;
  if o.status <> (case when o.pickup then 'TAYYORLANMOQDA' else 'KURYERDA' end)::order_status then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  select * into c from order_codes where order_id = o.id for update;
  if not found then -- 081 gacha berilgan zakaz
    insert into order_codes(order_id, code) values (o.id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int) % 10000)::text, 4, '0')) returning * into c;
  end if;
  if c.tries >= 5 and c.try_at > now() - interval '30 minutes' then
    return json_build_object('ok', false, 'left', 0, 'wait', ceil(extract(epoch from c.try_at + interval '30 minutes' - now()) / 60)::int);
  end if;
  if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.code then
    update order_codes set tries = case when c.tries >= 5 then 1 else c.tries + 1 end, try_at = now() where order_id = o.id returning * into c;
    if c.tries = 5 then perform log_audit('Kod', '#' || o.id || ': topshirish kodi 5 marta xato yozildi'); end if;
    return json_build_object('ok', false, 'left', 5 - c.tries);
  end if;
  update order_codes set how = 'kod' where order_id = o.id;
  perform set_config('yetkaz.code', o.id::text, true);
  perform set_order_status(o.id, 'YETKAZILDI');
  perform set_config('yetkaz.code', '', true);
  return json_build_object('ok', true);
end $$;

/* To'lov — holat emas, alohida belgi. Naqdni olgan odam belgilaydi; kartani egasi tasdiqlaydi */
create or replace function courier_paid(p_order_id bigint, p_how text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_name text; v_store boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_store := coalesce(is_store_seller(o.store_id), false) and (o.pickup or o.courier_id is null);
  if not v_store and (o.courier_id is null or o.courier_id is distinct from live_uid()) then raise exception 'Bu zakaz sizga berilmagan' using errcode = 'P0001'; end if;
  if not (o.status in ('KURYERDA', 'YETKAZILDI') or (o.pickup and o.status = 'TAYYORLANMOQDA')) then raise exception 'To''lov topshirishda belgilanadi' using errcode = 'P0001'; end if;
  if o.payment_status <> 'TOLANMADI' then return json_build_object('ok', true, 'pay', o.payment_status); end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = live_uid();
  if p_how = 'NAQD_OLINDI' then
    update orders set payment_method = 'CASH', payment_status = 'NAQD_OLINDI', paid_at = now(), paid_name = v_name, transfer_at = null, transfer_no_at = null where id = o.id;
  elsif p_how = 'KARTA_KELDI' then
    if not exists (select 1 from store_payout where store_id = o.store_id) then raise exception 'Do''kon kartasi yozilmagan. Naqd oling yoki egasiga ayting' using errcode = 'P0001'; end if;
    -- kuryer "kartaga o'tkazdi" dedi: pul tushganini egasi tasdiqlaguncha TOLANMADI turadi
    update orders set payment_method = 'TRANSFER', transfer_at = now(), transfer_no_at = null, paid_name = v_name where id = o.id;
    perform notify_call(jsonb_build_object('event', 'paid', 'order_id', o.id, 'status', o.status));
  else raise exception 'To''lov turini tanlang' using errcode = 'P0001'; end if;
  perform log_audit(case when v_store then 'Do''kon' else 'Kuryer' end, '#' || o.id || ': ' || case p_how when 'NAQD_OLINDI' then 'naqd olindi' else 'mijoz kartaga o''tkazdi, egasi tekshiradi' end || ' — ' || coalesce(v_name, ''));
  return json_build_object('ok', true, 'pay', case p_how when 'NAQD_OLINDI' then 'NAQD_OLINDI' else 'TOLANMADI' end);
end $$;
create or replace function store_transfer(p_order_id bigint, p_act text) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.store_id is distinct from my_own_store() then raise exception 'Karta to''lovini faqat do''kon egasi tasdiqlaydi' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = live_uid();
  if o.payment_method = 'TRANSFER' and p_act = 'keldi' and o.payment_status = 'TOLANMADI' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA', 'YETKAZILDI') then
    update orders set payment_status = 'KARTA_KELDI', transfer_at = coalesce(transfer_at, now()), transfer_no_at = null, transfer_ok_at = now(), paid_at = now(), paid_name = v_name where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'kelmadi' and o.transfer_at is not null and o.transfer_no_at is null and o.transfer_ok_at is null and o.payment_status in ('TOLANMADI', 'REFUND_NEEDED') then
    update orders set payment_status = 'TOLANMADI', transfer_no_at = now() where id = o.id;
  elsif o.payment_method = 'TRANSFER' and p_act = 'qaytardi' and o.payment_status = 'REFUND_NEEDED' then
    update orders set payment_status = 'REFUNDED' where id = o.id;
  else
    raise exception 'Bu buyurtma allaqachon ko''rib chiqilgan' using errcode = 'P0001';
  end if;
  perform log_audit('Egasi', '#' || o.id || ': ' || case p_act when 'keldi' then 'pul kartaga tushdi' when 'kelmadi' then 'pul tushmagan dedi' else 'pul mijozga qaytarildi' end);
end $$;

/* Olib ketish: tayyor — holat emas, belgi. Mijozga xabar ketadi */
create or replace function order_ready(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.ready_at is not null then return; end if;
  if not o.pickup or o.status <> 'TAYYORLANMOQDA' then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  update orders set ready_at = now() where id = o.id;
  insert into order_events(order_id, status, note) values (o.id, 'TAYYORLANMOQDA', 'Tayyor');
  perform notify_call(jsonb_build_object('event', 'customer', 'order_id', o.id, 'status', 'TAYYOR'));
  perform log_audit('Do''kon', '#' || o.id || ': tayyor');
end $$;

/* Yangi raqam: do'kon (egasi yoki sotuvchi) qo'ng'iroq qilib tasdiqladi — son kamayadi, zakaz kuryerlarga jiringlaydi */
create or replace function store_confirm(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_pickup boolean;
begin
  perform confirm_call(p_order_id); -- huquqni o'zi tekshiradi
  select pickup into v_pickup from orders where id = p_order_id;
  if v_pickup then return; end if;
  update orders set seek_at = now() where id = p_order_id;
  perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', 'TASDIQLANDI'));
end $$;

/* Kuryer almashadi: holat o'zgarmaydi, zakaz boshqa kuryerlarga jiringlaydi */
create or replace function release_order(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := coalesce(auth_role() = 'courier' and o.courier_id = live_uid(), false);
  if not v_me and not coalesce(is_store_seller(o.store_id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.pickup or o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') or (o.status <> 'KURYERDA' and o.courier_id is null) then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set courier_id = null, courier_name = null, courier_phone = null, nag = 0, seek_at = now() where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, o.status, v_note);
  if not v_me and o.courier_id is not null then perform notify_call(jsonb_build_object('event', 'released', 'order_id', p_order_id, 'user_id', o.courier_id)); end if;
  perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', o.status));
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $$;

-- "Yetkazilgan edi" deb orqaga qaytarish yo'q
create or replace function fix_auto_closed(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
begin raise exception 'Yopilgan zakaz holati orqaga qaytmaydi' using errcode = 'P0001'; end $$;
create or replace function drop_unpaid() returns integer language sql security definer set search_path to 'public' as $$ select 0 $$;
create or replace function payment_mark_paid(p_order bigint) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update orders set payment_status = 'KARTA_KELDI', paid_at = now() where id = p_order and payment_status = 'TOLANMADI';
  if found then insert into audit_logs(role, text) values ('To''lov', '#' || p_order || ' to''landi'); end if;
end $$;

create or replace function notify_order_event() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_changed boolean := tg_op = 'INSERT' or old.status is distinct from new.status;
begin
  if not v_changed or current_setting('yetkaz.quiet', true) = '1' then return new; end if;
  if new.status = 'YANGI' then perform notify_call(jsonb_build_object('event', 'new', 'order_id', new.id, 'status', new.status)); end if;
  if tg_op = 'UPDATE' and new.status in ('TASDIQLANDI', 'KURYERDA', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR')
     -- eshikda olmagan mijozga "do'kon qabul qila olmadi" degan xabar ketmasin
     and not (new.status = 'RAD_ETILDI' and old.status = 'KURYERDA')
     -- mijozning o'zi bekor qilsa, unga xabar kerak emas
     and not (new.status = 'BEKOR' and (v_uid is null or v_uid = new.customer_id))
     and (exists (select 1 from push_orders where order_id = new.id) or exists (select 1 from order_chats where order_id = new.id)
          or exists (select 1 from profiles p where p.id = new.customer_id)) then
    perform notify_call(jsonb_build_object('event', 'customer', 'order_id', new.id, 'status', new.status));
  end if;
  if tg_op = 'UPDATE' and new.status = 'BEKOR' and not coalesce(is_store_staff(new.store_id), false) then
    perform notify_call(jsonb_build_object('event', 'cancelled', 'order_id', new.id, 'status', new.status));
  end if;
  return new;
end $$;

/* Jiringlash: 'ready' endi "kuryer kutilyapti" degani (seek_at) */
create or replace function order_seeks(o orders) returns boolean language sql immutable set search_path to 'public' as $$
  select o.seek_at is not null and o.courier_id is null and not o.pickup and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')
$$;
create or replace function ring_claim(p_order bigint, p_kind text) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v uuid;
begin
  select store_id into v from orders where id = p_order;
  perform pg_advisory_xact_lock(hashtext('ring' || v::text || p_kind));
  if exists (select 1 from order_rings where order_id = p_order and kind = p_kind and at > now() - interval '10 seconds') then return false; end if;
  insert into order_rings(order_id, kind, sent, tries)
  select o.id, p_kind, 0, 0 from orders o where o.store_id = v and case p_kind when 'new' then o.status = 'YANGI' else order_seeks(o) end
  on conflict (order_id, kind) do update set at = now(), sent = 0;
  return true;
end $$;
create or replace function ring_list() returns table(order_id bigint, kind text, since timestamptz, cnt integer) language sql stable security definer set search_path to 'public' as $$
  with w as (
    select o.id, o.store_id, case o.status when 'YANGI' then 'new' else 'ready' end as kind,
           case when o.status = 'YANGI' then coalesce((select max(e.created_at) from order_events e where e.order_id = o.id and e.status = o.status), o.created_at) else o.seek_at end as since
      from orders o where o.status = 'YANGI' or order_seeks(o)),
  d as (
    select w.*, (count(*) over (partition by w.store_id, w.kind))::int as cnt,
           case when r.order_id is null or r.at < w.since then w.since < now() - interval '12 seconds'
                when r.sent = 0 and r.tries < 4 then r.at < now() - interval '14 seconds'
                else r.at < now() - interval '172 seconds' end as due
      from w left join order_rings r on r.order_id = w.id and r.kind = w.kind
     where w.since > now() - interval '31 minutes')
  select distinct on (d.store_id, d.kind) d.id, d.kind, d.since, d.cnt from d where d.due order by d.store_id, d.kind, d.since
$$;
create or replace function ring_stale() returns table(order_id bigint, chat_id bigint, message_id bigint) language sql stable security definer set search_path to 'public' as $$
  select r.order_id, r.chat_id, r.message_id from tg_rings r join orders o on o.id = r.order_id where not (o.status = 'YANGI' or order_seeks(o)) limit 200
$$;
create or replace function ring_mark(p_order bigint, p_kind text, p_sent integer, p_all boolean default false) returns void language sql security definer set search_path to 'public' as $$
  insert into order_rings(order_id, kind, sent)
  select o.id, p_kind, greatest(p_sent, 0) from orders o, orders me
   where me.id = p_order and p_kind in ('new', 'ready')
     and (o.id = me.id or (p_all and o.store_id = me.store_id and case p_kind when 'new' then o.status = 'YANGI' else order_seeks(o) end))
  on conflict (order_id, kind) do update set at = now(), sent = excluded.sent, tries = order_rings.tries + 1
$$;
create or replace function outbox_take(p_limit integer default 100) returns table(id bigint, chat_id bigint, body jsonb, order_id bigint, need text) language plpgsql security definer set search_path to 'public' as $$
begin
  delete from tg_outbox x where x.expires_at < now() or x.tries >= 60 or (x.need is not null and not exists (select 1 from orders o where o.id = x.order_id and case when x.need = 'KUTADI' then order_seeks(o) else o.status::text = x.need end));
  return query
    update tg_outbox t set tries = t.tries + 1, try_at = now() + least(60, 8 * power(2, t.tries)) * interval '1 second'
     where t.id in (select x.id from tg_outbox x where x.try_at <= now() order by (x.order_id is null), x.id limit p_limit for update skip locked) returning t.id, t.chat_id, t.body, t.order_id, t.need;
end $$;

create or replace function stuck_minutes(p_status order_status, p_pickup boolean, p_courier uuid, p_prep integer) returns integer language sql immutable set search_path to 'public' as $$
  select case p_status when 'TASDIQLANDI' then 10 when 'TAYYORLANMOQDA' then coalesce(p_prep, 30) + 10 when 'KURYERDA' then 60 end
$$;
-- zakazning o'zi emas, ustunlari beriladi: butun qatorni o'qishga xodimda ruxsat yo'q (mijoz kaliti yashirin)
create or replace function order_stuck_after(p_status order_status, p_pickup boolean, p_courier uuid, p_prep integer, p_ready timestamptz, p_seek timestamptz) returns integer language sql immutable set search_path to 'public' as $$
  select case when p_ready is not null then 60 when p_seek is not null and p_courier is null then 15 else stuck_minutes(p_status, p_pickup, p_courier, p_prep) end
$$;
create or replace function order_counts(p_store uuid default null) returns json language sql stable set search_path to 'public' as $$
  select json_build_object(
    'new',    count(*) filter (where status = 'YANGI'),
    'work',   count(*) filter (where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')),
    'done',   count(*) filter (where status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI')),
    'refund', count(*) filter (where payment_status = 'REFUND_NEEDED'),
    'owed',   count(*) filter (where status = 'YETKAZILDI' and payment_status = 'TOLANMADI' and status_at > now() - interval '7 days'),
    'stuck',  count(*) filter (where status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and status_at < now() - make_interval(mins => order_stuck_after(o.status, o.pickup, o.courier_id, o.prep_minutes, o.ready_at, o.seek_at))),
    'today',  count(*) filter (where (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date))
  from orders o where p_store is null or store_id = p_store
$$;
create or replace function nag_orders() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  -- 5 daqiqa javob yo'q: mijozga do'kon raqami bir marta yuboriladi
  for r in update order_rings g set slow_at = now() from orders o
            where o.id = g.order_id and g.kind = 'new' and g.slow_at is null and o.status = 'YANGI'
              and coalesce(o.status_at, o.created_at) < now() - interval '5 minutes' returning o.id loop
    perform notify_call(jsonb_build_object('event', 'slow', 'order_id', r.id));
  end loop;
  for r in select o.id, o.status, o.nag from orders o
            where (o.status = 'YANGI' and o.nag = 0 and o.updated_at < now() - interval '10 minutes')
               or (o.status = 'YANGI' and o.nag >= 1 and o.updated_at < now() - interval '20 minutes')
               or (order_seeks(o) and o.nag < 10 and o.updated_at < now() - interval '5 minutes')
            order by o.id limit 100 for update skip locked loop
    if r.status = 'YANGI' and r.nag = 0 then
      perform notify_call(jsonb_build_object('event', 'late', 'order_id', r.id, 'status', r.status));
      update orders set nag = 1 where id = r.id;
    elsif r.status = 'YANGI' then
      -- 30 daqiqa javob yo'q: yopiladi, mijozga xabar boradi, mahsulot soni qaytadi
      update orders set status = 'RAD_ETILDI', reject_reason = 'Do''kon 30 daqiqa ichida javob bermadi',
             payment_status = case when payment_status = 'KARTA_KELDI' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform restock_order(r.id);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', 'Do''kon 30 daqiqa ichida javob bermadi');
      perform log_audit('YETKAZ', '#' || r.id || ': 30 daqiqa javobsiz qoldi — yopildi');
    else
      perform notify_call(jsonb_build_object('event', 'nocourier', 'order_id', r.id, 'status', r.status));
      update orders set nag = 10 where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
create or replace function nag_stuck() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0; v_why text := 'Do''kon 12 soat ichida natijasini belgilamadi';
begin
  perform refresh_couriers();
  perform tell_resting();
  for r in update orders set wait_told_at = now()
            where not pickup and wait_told_at is null and status in ('TASDIQLANDI', 'TAYYORLANMOQDA')
              and status_at < now() - make_interval(mins => case when seek_at is not null then 30 else coalesce(prep_minutes, 30) + 30 end)
              and status_at > now() - interval '12 hours' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'wait', 'order_id', r.id, 'status', r.status));
  end loop;
  for r in select o.id, o.status, o.status_at from orders o
            where o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')
              and (o.status_at < now() - interval '12 hours' or (o.stuck_nag < 3 and o.status_at < now() - make_interval(mins => order_stuck_after(o.status, o.pickup, o.courier_id, o.prep_minutes, o.ready_at, o.seek_at) + 15 * o.stuck_nag)))
            order by o.status_at limit 100 for update skip locked loop
    if r.status_at < now() - interval '12 hours' then
      -- berilgan-berilmagani noma'lum: mahsulot soni qaytmaydi
      perform set_config('yetkaz.quiet', '1', true);
      update orders set status = 'RAD_ETILDI', reject_reason = v_why, auto_closed = true,
             payment_status = case when payment_status = 'KARTA_KELDI' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform set_config('yetkaz.quiet', '0', true);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', v_why);
      perform notify_call(jsonb_build_object('event', 'closed', 'order_id', r.id, 'status', 'RAD_ETILDI'));
      perform log_audit('YETKAZ', '#' || r.id || ': ' || r.status || ' — 12 soat natijasiz, yopildi');
    else
      update orders set stuck_nag = stuck_nag + 1 where id = r.id;
      perform notify_call(jsonb_build_object('event', 'stuck', 'order_id', r.id, 'status', r.status));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

/* Kuryer: yangi (hali hech kim olmagan) zakazlar va faqat o'zi olgan zakazlar */
alter policy orders_read on orders using (
  customer_id = (select auth.uid()) or (courier_id = (select auth.uid()) and (select auth_role()) = 'courier') or (select is_admin())
  or store_id = any ((select my_store_ids())::uuid[])
  or (not pickup and courier_id is null and (status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA') or seek_at is not null) and status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI')
      and store_id = any ((select my_courier_store_ids())::uuid[])));
-- Mijozning kaliti xodimlarga ko'rinmaydi: u bilan kodni ko'rib bo'lardi
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_cols from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name not in ('tracking_token', 'find_token');
  execute 'revoke select on public.orders from anon, authenticated';
  execute 'revoke select (tracking_token, find_token) on public.orders from anon, authenticated';
  execute 'grant select (' || v_cols || ') on public.orders to anon, authenticated';
end $$;
create or replace function my_order_tokens(p_ids bigint[]) returns table(id bigint, token uuid) language sql stable security definer set search_path to 'public' as $$
  select o.id, o.tracking_token from orders o where o.customer_id = auth.uid() and o.id = any (p_ids[1:200]) and not coalesce(is_store_staff(o.store_id), false) and o.courier_id is distinct from auth.uid()
$$;

create or replace function track_order(p_token uuid) returns json language plpgsql stable security definer set search_path to 'public' as $$
declare o orders%rowtype; r json; v_view boolean;
begin
  select * into o from orders where tracking_token = p_token;
  v_view := not found; -- telefon va raqam bilan topilgan: kod ko'rsatilmaydi
  if v_view then select * into o from orders where find_token = p_token; end if;
  if o.id is null then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' - 'wait_told_at' - 'no_code' - 'phone_ok' - 'bonus_ok'
                - 'held' - 'find_token' - 'accepted_by' - 'accepted_name' - 'delivered_by' - 'delivered_name' - 'paid_name' || jsonb_build_object('tracking_token', p_token) from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'TOLANMADI' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder) from store_payout p where p.store_id = o.store_id) end,
    -- topshirish kodi faqat mijozga; do'kon xodimi va kuryer hisobidan ochilsa ko'rinmaydi
    'code', case when not v_view and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (auth.uid() is null or o.courier_id is distinct from auth.uid()) and not coalesce(is_store_staff(o.store_id), false)
                  and not exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'courier' and p.store_id = o.store_id)
      then (select c.code from order_codes c where c.order_id = o.id and c.how is null) end,
    'view', v_view,
    'need_call', o.status = 'YANGI' and order_needs_call(o),
    'courier', case when o.courier_id is not null and o.status = 'KURYERDA'
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at) from courier_locations c where c.courier_id = o.courier_id) end,
    'told', exists (select 1 from push_orders po where po.order_id = o.id) or exists (select 1 from order_chats oc where oc.order_id = o.id)
         or (o.customer_id is not null and (exists (select 1 from tg_links l where l.user_id = o.customer_id) or exists (select 1 from push_devices d where d.user_id = o.customer_id))),
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $$;

/* ============ 4. SOXTA ZAKAZ ============ */
create or replace function flag_fake_order(p_order_id bigint) returns json language plpgsql security definer set search_path to 'public' as $$
begin raise exception 'Soxta belgisi kuryer borgandan keyin, sababi bilan qo''yiladi' using errcode = 'P0001'; end $$;
create or replace function fake_order(p_order_id bigint, p_reason text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_why text := trim(coalesce(p_reason, '')); v_name text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or (o.courier_id is not null and o.courier_id = live_uid() and auth_role() = 'courier')) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if exists (select 1 from phone_flags where order_id = p_order_id) then return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', true); end if;
  if o.status <> 'KURYERDA' then raise exception 'Soxta belgisi faqat kuryer borgandan keyin qo''yiladi' using errcode = 'P0001'; end if;
  if char_length(v_why) < 5 then raise exception 'Sababini yozing' using errcode = 'P0001'; end if;
  if o.payment_status <> 'TOLANMADI' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = live_uid();
  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by, reason) values (o.customer_phone, o.customer_name, o.store_id, o.id, live_uid(), left(v_why, 300));
  update orders set status = 'RAD_ETILDI', reject_reason = 'Soxta zakaz: ' || left(v_why, 200) where id = o.id; -- mahsulot tayyor edi: son qaytmaydi
  insert into order_events(order_id, status, note) values (o.id, 'RAD_ETILDI', 'Soxta zakaz');
  perform log_audit(case when o.courier_id = live_uid() then 'Kuryer' else 'Do''kon' end, '#' || o.id || ': soxta deb belgilandi — ' || coalesce(v_name, '') || '. Sabab: ' || left(v_why, 200));
  return json_build_object('blocked', phone_block(o.customer_phone, o.store_id), 'already', false);
end $$;
create or replace function close_fake_order(p_order_id bigint, p_why text) returns json language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_text text;
begin
  if p_why = 'soxta' then return flag_fake_order(p_order_id); end if;
  v_text := case p_why when 'begona' then 'Raqam egasi buyurtma bermagan' when 'javobsiz' then 'Mijoz telefonni olmadi' end;
  if v_text is null then raise exception 'Sababini tanlang' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order_id for update;
  if not found or not (coalesce(is_store_seller(o.store_id), false) or exists (select 1 from profiles p where p.id = live_uid() and p.role = 'courier' and p.store_id = o.store_id and (o.courier_id is null or o.courier_id = p.id))) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') then raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001'; end if;
  if o.payment_status <> 'TOLANMADI' then raise exception 'To''langan buyurtmani soxta deb belgilab bo''lmaydi' using errcode = 'P0001'; end if;
  update orders set status = 'RAD_ETILDI', reject_reason = v_text where id = o.id;
  if o.status <> 'KURYERDA' and o.ready_at is null then perform restock_order(o.id); end if;
  insert into order_events(order_id, status, note) values (o.id, 'RAD_ETILDI', v_text);
  perform log_audit('Do''kon', '#' || o.id || ': ' || o.status || ' → ' || v_text || ' (raqam belgilanmadi)');
  if o.courier_id is not null and o.courier_id is distinct from auth.uid() and o.status <> 'KURYERDA' then perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', o.id, 'status', 'RAD_ETILDI')); end if;
  return json_build_object('blocked', null, 'already', false);
end $$;

/* ============ 5–6. TARIF VA BEPULNI ALDASHDAN HIMOYA ============ */
create table if not exists card_salt (id int primary key default 1 check (id = 1), salt uuid not null default gen_random_uuid());
insert into card_salt default values on conflict do nothing;
create table if not exists trial_places (id bigserial primary key, store_id uuid not null, free boolean not null, addr text not null, lat double precision, lng double precision, card text, at timestamptz not null default now());
alter table card_salt enable row level security; alter table trial_places enable row level security;
revoke all on card_salt, trial_places from anon, authenticated;
create index if not exists trial_places_addr on trial_places(addr); create index if not exists trial_places_card on trial_places(card);
alter table store_payout add column if not exists card_key text;

-- Karta raqamining o'zi emas, qaytarib bo'lmaydigan izi solishtiriladi
create or replace function card_key(p text) returns text language sql stable security definer set search_path to 'public' as $$
  select case when regexp_replace(coalesce(p, ''), '\D', '', 'g') ~ '^[0-9]{16}$' then encode(sha256(convert_to((select salt::text from card_salt where id = 1) || regexp_replace(p, '\D', '', 'g'), 'UTF8')), 'hex') end
$$;
-- lotin-kirill, "ko'chasi", "k.", "uy", tinish belgisi va katta-kichik harf farqi yo'qoladi
create or replace function place_key(p_region text, p_district text, p_mfy text, p_address text) returns text language sql immutable set search_path to 'public' as $$
  select coalesce(p_region, '') || '|' || slugify(coalesce(p_district, '')) || '|' || regexp_replace(slugify(coalesce(p_mfy, '')), '-mfy$', '') || '|'
      || coalesce((select string_agg(w, '' order by o) from regexp_split_to_table(slugify(coalesce(p_address, '')), '-') with ordinality t(w, o)
                    where w not in ('kochasi', 'kocha', 'kochada', 'k', 'uy', 'ul', 'ulitsa', 'dom', 'd', 'street')), '')
$$;
/* Shu joyda kirish tarifi ishlatilganmi: manzil, joylashuv (30 metr) yoki karta bo'yicha. Joylashuv faqat bepulga qaraydi (bitta binoda ikki do'kon bo'lishi mumkin) */
create or replace function place_used(p_store uuid, p_free boolean, p_region text, p_district text, p_mfy text, p_address text, p_lat double precision, p_lng double precision, p_card text) returns text language sql stable security definer set search_path to 'public' as $$
  select case
    when exists (select 1 from trial_places t where t.store_id is distinct from p_store and t.addr = place_key(p_region, p_district, p_mfy, p_address)) then 'Bu manzilda'
    when p_card is not null and exists (select 1 from trial_places t where t.store_id is distinct from p_store and t.card = p_card) then 'Bu karta raqami bilan'
    when p_free and p_lat is not null and not exists (select 1 from districts d where d.region_id = p_region and d.name = p_district and abs(d.lat - p_lat) < 0.00001 and abs(d.lng - p_lng) < 0.00001)
         and exists (select 1 from trial_places t where t.store_id is distinct from p_store and t.lat is not null and abs(t.lat - p_lat) < 0.001 and haversine_km(t.lat, t.lng, p_lat, p_lng) < 0.03) then 'Bu joylashuvda' end
$$;
insert into trial_places(store_id, free, addr, lat, lng, card)
  select s.id, not s.used15, place_key(s.region_id, s.district, s.mfy, s.address), null, null, (select card_key from store_payout where store_id = s.id)
    from stores s where s.trial_used and not exists (select 1 from trial_places t where t.store_id = s.id);
-- Ariza oynasi: 2-bosqichdayoq aytadi
create or replace function trial_place_ok(p_plan text, p_region text, p_district text, p_mfy text, p_address text, p_lat double precision, p_lng double precision) returns text language sql stable security definer set search_path to 'public' as $$
  select case when auth.uid() is null then null else (select place_used(null, p.price = 0, p_region, p_district, p_mfy, p_address, p_lat, p_lng, null) || ' kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang' from plans p where p.id = p_plan and p.is_trial) end
$$;
create or replace function trial_mark_place(p_store uuid) returns void language sql security definer set search_path to 'public' as $$
  insert into trial_places(store_id, free, addr, lat, lng, card)
  select s.id, p.price = 0, place_key(s.region_id, s.district, s.mfy, s.address),
         case when exists (select 1 from districts d where d.region_id = s.region_id and d.name = s.district and abs(d.lat - s.lat) < 0.00001 and abs(d.lng - s.lng) < 0.00001) then null else s.lat end,
         case when exists (select 1 from districts d where d.region_id = s.region_id and d.name = s.district and abs(d.lat - s.lat) < 0.00001 and abs(d.lng - s.lng) < 0.00001) then null else s.lng end,
         (select card_key from store_payout where store_id = s.id)
    from stores s join plans p on p.id = s.plan_id where s.id = p_store
$$;
create or replace function payout_card_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  new.card_key := card_key(new.card_number);
  select * into s from stores where id = new.store_id; select * into p from plans where id = s.plan_id;
  if p.is_trial and exists (select 1 from trial_places t where t.store_id <> new.store_id and t.card = new.card_key) then
    raise exception 'Bu karta boshqa do''konning kirish tarifida ishlatilgan. Boshqa karta yozing yoki 30/90 kunlik tarifga o''ting' using errcode = 'P0001';
  end if;
  update trial_places set card = new.card_key where store_id = new.store_id;
  return new;
end $$;
create or replace trigger payout_card_trg before insert or update of card_number on store_payout for each row execute function payout_card_guard();
update store_payout set card_key = card_key(card_number) where card_key is null;
update trial_places t set card = p.card_key from store_payout p where p.store_id = t.store_id and t.card is null;
-- Tasdiqdan keyin manzilni almashtirib aldab bo'lmaydi
create or replace function stores_place_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare p plans%rowtype; v text;
begin
  if (new.region_id, new.district, new.mfy, new.address, new.lat, new.lng) is not distinct from (old.region_id, old.district, old.mfy, old.address, old.lat, old.lng) then return new; end if;
  select * into p from plans where id = new.plan_id;
  if not p.is_trial or not (new.status = 'PENDING' or new.plan_paid_until > now()) then return new; end if;
  v := place_used(new.id, p.price = 0, new.region_id, new.district, new.mfy, new.address, new.lat, new.lng, null);
  if v is not null then raise exception '% kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifga o''ting', v using errcode = 'P0001'; end if;
  return new;
end $$;
create or replace trigger stores_place_trg before update of region_id, district, mfy, address, lat, lng on stores for each row execute function stores_place_guard();

-- Muddat tasdiqdan keyin ko'pi bilan 3 kunda boshlanadi: mahsulot joylasa darrov, joylamasa 3 kundan keyin o'zi
create or replace function trial_start(p_store uuid) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype;
begin
  select * into s from stores where id = p_store for update;
  if s.trial_wait_until is null or s.status <> 'APPROVED' then return false; end if;
  if s.trial_wait_until > now() and not exists (select 1 from products where store_id = p_store and is_active) then return false; end if;
  update stores set plan_paid_until = plan_paid_until - greatest(s.trial_wait_until - now(), interval '0'), trial_wait_until = null where id = p_store returning * into s;
  insert into store_notices(store_id, kind, body, until) values (p_store, 'admin', left('«' || s.name || '»: sinov boshlandi. ' || uz_when(s.plan_paid_until) || ' gacha ishlaydi.', 400), s.plan_paid_until);
  perform notify_call(jsonb_build_object('event', 'plan', 'store_id', p_store));
  perform log_audit('YETKAZ', s.name || ': sinov boshlandi');
  return true;
end $$;

/* ============ 7. TARIF TO'LOVINI TEKSHIRISH ============ */
create table if not exists plan_payments (
  id bigserial primary key, store_id uuid references stores(id) on delete set null, store_name text not null, plan_id text, amount int not null check (amount between 1000 and 1000000000),
  paid_at timestamptz not null, card_mask text not null, card_key text not null, check_path text, state text not null default 'YANGI' check (state in ('YANGI', 'TASDIQLANDI', 'RAD_ETILDI', 'ALMASHDI')),
  months int, created_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid, decided_name text, note text);
create index if not exists plan_payments_store on plan_payments(store_id, id desc);
alter table plan_payments enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'plan_payments' and policyname = 'plan_payments_read') then
    create policy plan_payments_read on plan_payments for select to authenticated using ((select is_super_admin()) or exists (select 1 from stores s where s.id = plan_payments.store_id and s.owner_id = (select auth.uid())));
  end if;
end $$;
revoke all on plan_payments from anon, authenticated;
grant select (id, store_id, store_name, plan_id, amount, paid_at, card_mask, check_path, state, months, created_at, decided_at, decided_name, note) on plan_payments to authenticated;

create or replace function plan_pay_row(p_store uuid, p_amount int, p_at timestamptz, p_card text, p_check text) returns bigint language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_card text := regexp_replace(coalesce(p_card, ''), '\D', '', 'g'); v_id bigint; p plans%rowtype;
begin
  select * into s from stores where id = p_store for update;
  if p_amount is null or p_amount < 1000 then raise exception 'O''tkazgan summangizni yozing' using errcode = 'P0001'; end if;
  if p_at is null or p_at > now() + interval '10 minutes' or p_at < now() - interval '30 days' then raise exception 'To''lov vaqtini chekdagidek yozing' using errcode = 'P0001'; end if;
  if v_card !~ '^[0-9]{16}$' then raise exception 'Karta raqami 16 ta raqam bo''lsin' using errcode = 'P0001'; end if;
  select * into p from plans where id = coalesce(s.next_plan, s.plan_id);
  if p.is_trial and s.status = 'PENDING' and exists (select 1 from trial_places t where t.store_id <> s.id and t.card = card_key(v_card)) then
    raise exception 'Bu karta raqami bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang' using errcode = 'P0001';
  end if;
  update plan_payments set state = 'ALMASHDI' where store_id = s.id and state = 'YANGI';
  insert into plan_payments(store_id, store_name, plan_id, amount, paid_at, card_mask, card_key, check_path)
    values (s.id, s.name, p.id, p_amount, p_at, substr(v_card, 1, 4) || ' •••• •••• ' || right(v_card, 4), card_key(v_card), nullif(p_check, '')) returning id into v_id;
  return v_id;
end $$;
/* Egasi chekni yuboradi */
create or replace function plan_pay_send(p_amount int, p_at timestamptz, p_card text, p_check text) returns bigint language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; v_id bigint;
begin
  select * into s from stores where owner_id = auth.uid();
  if not found or s.status = 'BLOCKED' then raise exception 'Faqat do''kon egasi uchun' using errcode = 'P0001'; end if;
  if coalesce(p_check, '') !~ ('^' || auth.uid()::text || '/chek-[A-Za-z0-9-]+\.(webp|jpg|jpeg|png)$') then raise exception 'Chek rasmini yuklang' using errcode = 'P0001'; end if;
  if (select count(*) from plan_payments where store_id = s.id and created_at > now() - interval '1 day') >= 10 then raise exception 'Bugun juda ko''p chek yuborildi. Adminga yozing' using errcode = 'P0001'; end if;
  v_id := plan_pay_row(s.id, p_amount, p_at, p_card, p_check);
  perform log_audit('Egasi', s.name || ': tarif to''lovi chekini yubordi — ' || p_amount || ' so''m');
  perform notify_call(jsonb_build_object('event', 'plan_check', 'store_id', s.id), 'admin-bot');
  return v_id;
end $$;
/* Admin summa, vaqt va kartani solishtirib tasdiqlaydi. Chek bo'lmasa (naqd berdi yoki Telegramda yubordi) uchalasini o'zi yozadi */
create or replace function admin_confirm_pay(p_store uuid, p_plan text, p_months int, p_payment bigint default null, p_amount int default null, p_at timestamptz default null, p_card text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare y plan_payments%rowtype; v_id bigint := p_payment; v_name text; v_trial boolean; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if v_id is null then v_id := plan_pay_row(p_store, p_amount, p_at, p_card, null); end if;
  select * into y from plan_payments where id = v_id and store_id = p_store for update;
  if not found or y.state <> 'YANGI' then raise exception 'Bu chek allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  select is_trial into v_trial from plans where id = coalesce(p_plan, s.next_plan, s.plan_id);
  perform set_config('yetkaz.pay', '1', true);
  if coalesce(v_trial, false) then perform admin_set_store_status(p_store, 'APPROVED', 1); else perform admin_pay(p_store, p_plan, p_months); end if;
  perform set_config('yetkaz.pay', '', true);
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update plan_payments set state = 'TASDIQLANDI', months = p_months, plan_id = (select plan_id from stores where id = p_store), decided_at = now(), decided_by = auth.uid(), decided_name = v_name where id = v_id;
  perform log_audit('Super Admin', s.name || ': to''lov tasdiqlandi — ' || y.amount || ' so''m, ' || y.card_mask || ', ' || to_char(y.paid_at at time zone 'Asia/Tashkent', 'DD.MM.YYYY HH24:MI') || '. Tasdiqladi: ' || coalesce(v_name, ''));
end $$;
create or replace function admin_reject_pay(p_payment bigint, p_reason text) returns void language plpgsql security definer set search_path to 'public' as $$
declare y plan_payments%rowtype; v_name text; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Sababini yozing' using errcode = 'P0001'; end if;
  select * into y from plan_payments where id = p_payment for update;
  if not found or y.state <> 'YANGI' then raise exception 'Bu chek allaqachon ko''rib chiqilgan' using errcode = 'P0001'; end if;
  select coalesce(nullif(full_name, ''), phone) into v_name from profiles where id = auth.uid();
  update plan_payments set state = 'RAD_ETILDI', note = left(trim(p_reason), 200), decided_at = now(), decided_by = auth.uid(), decided_name = v_name where id = y.id;
  select * into s from stores where id = y.store_id;
  if found then
    insert into store_notices(store_id, kind, body, until) values (s.id, 'admin', left('«' || s.name || '»: to''lov tasdiqlanmadi. Sabab: ' || trim(p_reason) || '. Chekni qayta yuboring.', 400), s.plan_paid_until);
    perform notify_call(jsonb_build_object('event', 'plan', 'store_id', s.id));
  end if;
  perform log_audit('Super Admin', y.store_name || ': to''lov rad etildi — ' || trim(p_reason) || '. ' || coalesce(v_name, ''));
end $$;
create or replace function bot_set_store_status(p_admin_tg bigint, p_store uuid, p_action text) returns text language plpgsql security definer set search_path to 'public' as $$
declare v_admin uuid; s stores%rowtype; p plans%rowtype; v_pay bigint;
begin
  select pr.id into v_admin from tg_links l join profiles pr on pr.id = l.user_id where l.chat_id = p_admin_tg and pr.role = 'super_admin' limit 1;
  if v_admin is null then return 'forbidden'; end if;
  select * into s from stores where id = p_store for update;
  if not found then return 'not_found'; end if;
  if s.status <> 'PENDING' then return 'already_' || lower(s.status::text); end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  if p_action = 'approve' then
    select * into p from plans where id = s.plan_id;
    if p.is_trial and p.price = 0 then perform admin_set_store_status(p_store, 'APPROVED', 1); return 'approved'; end if;
    select id into v_pay from plan_payments where store_id = p_store and state = 'YANGI' order by id desc limit 1;
    if v_pay is null then raise exception 'Chek hali kelmagan: egasi saytda chek, summa, vaqt va kartani yuboradi' using errcode = 'P0001'; end if;
    perform admin_confirm_pay(p_store, p.id, p.months, v_pay);
    return 'approved';
  elsif p_action = 'reject' then
    perform admin_set_store_status(p_store, 'BLOCKED', 0);
    return 'rejected';
  end if;
  return 'bad_action';
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('admin_set_store_status', 'v_wait constant interval := interval ''7 days'';', 'v_wait constant interval := interval ''3 days''; v_used text;'),
    ('admin_set_store_status', '  if p_months > 0 then
    v_from :=', '  if p_months > 0 and (v_plan.price > 0 or v_plan.is_custom) and coalesce(current_setting(''yetkaz.pay'', true), '''') <> ''1'' then
    raise exception ''Avval to''''lovni tekshiring: summa, vaqt va karta raqami'' using errcode = ''P0001'';
  end if;
  if p_months > 0 then
    v_from :='),
    ('admin_set_store_status', '      v_phones := trial_phones(s.owner_id, s.phone);', '      v_used := place_used(s.id, v_plan.price = 0, s.region_id, s.district, s.mfy, s.address, s.lat, s.lng, (select card_key from store_payout where store_id = s.id));
      if v_used is not null then raise exception ''% kirish tarifi ishlatilgan. 30 yoki 90 kunlik to''''lov kerak'', v_used using errcode = ''P0001''; end if;
      perform trial_mark_place(s.id);
      v_phones := trial_phones(s.owner_id, s.phone);'),
    ('store_trial_guard', '  if tg_op = ''INSERT'' then', '  if place_used(new.id, v_price = 0, new.region_id, new.district, new.mfy, new.address, new.lat, new.lng, null) is not null then
    raise exception ''% kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang'', place_used(new.id, v_price = 0, new.region_id, new.district, new.mfy, new.address, new.lat, new.lng, null) using errcode = ''P0001'';
  end if;
  if tg_op = ''INSERT'' then'),
    ('admin_trial_free', '     and not exists (select 1 from free_trials', '     and place_used(s.id, coalesce(v_price, 0) = 0, s.region_id, s.district, s.mfy, s.address, s.lat, s.lng, (select card_key from store_payout where store_id = s.id)) is null
     and not exists (select 1 from free_trials')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '081: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

/* ============ 8. REFERAL ============ */
-- Bir odamning ikki do'koni: telefon, manzil yoki karta bir xil
create or replace function same_shop(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from stores a join stores b on b.id = p_b where a.id = p_a and (
    a.owner_id = b.owner_id
    or trial_phones(a.owner_id, a.phone) && trial_phones(b.owner_id, b.phone)
    or place_key(a.region_id, a.district, a.mfy, a.address) = place_key(b.region_id, b.district, b.mfy, b.address)
    or exists (select 1 from (select card_key k from store_payout where store_id = a.id union select card_key from plan_payments where store_id = a.id) x
                 join (select card_key k from store_payout where store_id = b.id union select card_key from plan_payments where store_id = b.id) y on y.k = x.k and x.k is not null)))
$$;
create or replace function set_referrer(p_slug text) returns text language plpgsql security definer set search_path to 'public' as $$
declare n stores%rowtype; b stores%rowtype;
begin
  select * into n from stores where owner_id = live_uid();
  if not found or n.status <> 'PENDING' then return null; end if;
  select * into b from stores where slug = lower(trim(coalesce(p_slug, ''))) and status = 'APPROVED';
  if not found or b.id = n.id or same_shop(n.id, b.id) then return null; end if;
  insert into store_referrals(new_store, by_store, by_name, new_name) values (n.id, b.id, b.name, n.name) on conflict (new_store) do nothing;
  return (select by_name from store_referrals where new_store = n.id);
end $$;
-- Olib kelingan do'kon jami 2 oy to'lagach hisobga kiradi; to'lov payti yana bir marta tekshiriladi
create or replace function referral_on_pay() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_by uuid;
begin
  if pg_trigger_depth() <> 1 or new.status <> 'APPROVED' or new.paid_months < 2 or new.paid_months = old.paid_months then return null; end if;
  select by_store into v_by from store_referrals where new_store = new.id and paid_at is null;
  if v_by is null or same_shop(new.id, v_by) then return null; end if;
  perform pay_referral(new.id);
  return null;
end $$;
create or replace trigger stores_referral after update of plan_paid_until, paid_months on stores for each row execute function referral_on_pay();
do $m$
declare d text;
begin
  select pg_get_functiondef('pay_referral(uuid)'::regprocedure) into d;
  d := replace(replace(d, '2 ta do''''kon tarifni to''''ladi', '2 ta do''''kon 2 oydan to''''ladi'), '» tarifni to''''ladi. Yana 1 ta do''''kon to''''lasa', '» 2 oy to''''ladi. Yana 1 ta do''''kon 2 oy to''''lasa');
  execute d;
end $m$;

/* ============ Ruxsatlar ============ */
revoke all on function temp_password(), staff_add(text, text, user_role), set_owner_rides(boolean), orders_hold(), courier_paid(bigint, text), order_ready(bigint), store_confirm(bigint), order_seeks(orders), order_stuck_after(order_status, boolean, uuid, integer, timestamptz, timestamptz), my_order_tokens(bigint[]),
  fake_order(bigint, text), card_key(text), place_key(text, text, text, text), place_used(uuid, boolean, text, text, text, text, double precision, double precision, text), trial_place_ok(text, text, text, text, text, double precision, double precision),
  trial_mark_place(uuid), payout_card_guard(), stores_place_guard(), plan_pay_row(uuid, int, timestamptz, text, text), plan_pay_send(int, timestamptz, text, text), admin_confirm_pay(uuid, text, int, bigint, int, timestamptz, text), admin_reject_pay(bigint, text), same_shop(uuid, uuid)
  from public, anon, authenticated;
grant execute on function staff_add(text, text, user_role), set_owner_rides(boolean), courier_paid(bigint, text), order_ready(bigint), store_confirm(bigint), order_stuck_after(order_status, boolean, uuid, integer, timestamptz, timestamptz), my_order_tokens(bigint[]), fake_order(bigint, text),
  trial_place_ok(text, text, text, text, text, double precision, double precision), plan_pay_send(int, timestamptz, text, text), admin_confirm_pay(uuid, text, int, bigint, int, timestamptz, text), admin_reject_pay(bigint, text) to authenticated;
revoke select (owner_rides) on stores from anon, authenticated;

/* Eski nom qolmaganini tekshirish */
do $$
declare v text;
begin
  select string_agg(proname, ', ') into v from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ '''(ON_THE_WAY|AWAITING_PAYMENT|PAID)''|status\s*=\s*''TAYYOR''' and proname not in ('orders_bitta_zanjir');
  if v is not null then raise exception '081: eski holat nomi qoldi: %', v; end if;
end $$;

-- ===== 082_audit.sql =====
-- 082 (1-yanvar 2027): mustaqil audit topgan xatolar. Chekdagi summa kam bo'lsa tarif ochilmaydi, bitta chek ikki marta ishlamaydi, 15 kunlik qayta berilmaydi, 2 daqiqani raqamni ozgina o'zgartirib aylanib bo'lmaydi.

/* 1. Ikki zakaz orasidagi vaqt: raqam (yoki hisob), yoki o'sha internetdan deyarli o'sha raqam (2 tagacha raqami farqli) yoki o'sha manzil */
create or replace function phone_near(a text, b text) returns boolean language sql immutable set search_path to 'public' as $$
  select (select count(*) from generate_series(5, 13) i where substr(a, i, 1) is distinct from substr(b, i, 1)) <= 2
$$;
create or replace function orders_gap() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_gap int; v_last timestamptz; v_left int; v_ip text := request_ip(); v_near timestamptz;
begin
  select order_gap_seconds into v_gap from settings where id = 1;
  if coalesce(v_gap, 0) = 0 then return new; end if;
  -- Bir vaqtda ikki marta bosilsa ham bittasi o'tadi
  if v_ip is not null then perform pg_advisory_xact_lock(hashtextextended('ip:' || v_ip, 0)); end if;
  perform pg_advisory_xact_lock(hashtextextended('order:' || new.customer_phone, 0));
  if new.customer_id is not null then perform pg_advisory_xact_lock(hashtextextended('order:' || new.customer_id::text, 0)); end if;
  select max(t) into v_last from (
    select max(created_at) t from orders where customer_phone = new.customer_phone
    union all select max(created_at) from orders where new.customer_id is not null and customer_id = new.customer_id) x;
  if v_ip is not null then
    select max(o.created_at) into v_near from order_ips i join orders o on o.id = i.order_id
     where i.ip = v_ip and i.created_at > now() - make_interval(secs => v_gap)
       and (phone_near(o.customer_phone, new.customer_phone)
         or (not new.pickup and not o.pickup and place_key(o.region_id, o.district, o.mfy, o.address) = place_key(new.region_id, new.district, new.mfy, new.address)));
    v_last := greatest(v_last, v_near);
  end if;
  v_left := ceil(extract(epoch from v_last + make_interval(secs => v_gap) - clock_timestamp()));
  if v_left > 0 then
    raise exception 'Xavfsizlik uchun keyingi buyurtmani % dan keyin bera olasiz', (v_left / 60) || ':' || lpad((v_left % 60)::text, 2, '0') using errcode = 'P0001';
  end if;
  return new;
end $$;

/* 2. Tarif uchun to'lanishi kerak summa: saytdagi payTotal() bilan bir xil */
create or replace function plan_must(p_store uuid, p_plan text, p_months int) returns int language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype; n int;
begin
  select * into s from stores where id = p_store;
  select * into p from plans where id = s.plan_id and is_custom;
  if not found then
    select * into p from plans where id = coalesce(p_plan, s.next_plan, s.plan_id);
    if p.is_trial and (s.status <> 'PENDING' or s.trial_used or s.first_used) then select * into p from plans where not is_trial and not is_custom and months = 1 order by sort limit 1; end if;
  end if;
  if p.is_trial then return coalesce(s.custom_price, p.price); end if;
  if p.is_custom or s.custom_price is not null then return coalesce(s.custom_price, 0) * p_months; end if;
  if coalesce(p.months, 1) > 1 then return p.price * p_months / p.months; end if;
  n := case when p.first_price is not null then least(p_months, greatest(coalesce(p.first_months, 0) - s.paid_months, 0)) else 0 end;
  return n * coalesce(p.first_price, 0) + (p_months - n) * coalesce(s.launch_price, p.price);
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('admin_confirm_pay', 'v_trial boolean; s stores%rowtype;', 'v_trial boolean; s stores%rowtype; v_must int;'),
    ('admin_confirm_pay', '  perform set_config(''yetkaz.pay'', ''1'', true);', '  -- 082: kirish tarifi faqat arizada, 1 marta; summa tarifdan kam bo''lsa ochilmaydi
  if coalesce(v_trial, false) and (s.status <> ''PENDING'' or s.trial_used or s.first_used or s.plan_id is distinct from coalesce(p_plan, s.plan_id)) then
    raise exception ''Bu do''''kon kirish tarifidan foydalangan. 30 yoki 90 kunlik to''''lov kerak'' using errcode = ''P0001'';
  end if;
  v_must := plan_must(p_store, p_plan, greatest(coalesce(p_months, 1), 1));
  if y.amount < v_must then
    raise exception ''Chekdagi summa kam: % so''''m, tarif narxi % so''''m. Chekni rad eting'', replace(to_char(y.amount, ''FM999,999,999''), '','', '' ''), replace(to_char(v_must, ''FM999,999,999''), '','', '' '') using errcode = ''P0001'';
  end if;
  perform set_config(''yetkaz.pay'', ''1'', true);'),
    ('plan_pay_row', '  update plan_payments set state = ''ALMASHDI''', '  -- 082: bitta chek bir marta ishlaydi (o''sha karta, summa va daqiqa yoki o''sha rasm)
  if exists (select 1 from plan_payments y where (y.state = ''TASDIQLANDI'' or (y.state = ''YANGI'' and y.store_id is distinct from s.id))
              and ((y.card_key = card_key(v_card) and y.amount = p_amount and abs(extract(epoch from y.paid_at - p_at)) < 60) or (nullif(p_check, '''') is not null and y.check_path = p_check))) then
    raise exception ''Bu chek allaqachon ishlatilgan. Yangi to''''lov chekini yuboring'' using errcode = ''P0001'';
  end if;
  update plan_payments set state = ''ALMASHDI'''),
    ('admin_set_store_status', '  select * into s from stores where id = p_store for update;', '  -- 082: ikki bepul do''kon bir vaqtda tasdiqlansa navbat bilan o''tadi
  if p_months > 0 and exists (select 1 from stores x join plans q on q.id = x.plan_id where x.id = p_store and q.is_trial and q.price = 0) then perform pg_advisory_xact_lock(hashtextextended(''trial_slots'', 0)); end if;
  select * into s from stores where id = p_store for update;')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '082: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

revoke all on function phone_near(text, text), plan_must(uuid, text, int), orders_gap() from public, anon, authenticated;

-- ===== 083_mustahkam.sql =====
-- 083 (1-yanvar 2027): audit 2-bosqich. Chek rasmi o'chirilmaydi va almashtirilmaydi, fayl ombori to'ldirib yuborilmaydi, o'xshash manzil bilan bepul qayta olinmaydi, bitta Telegramdagi ikki do'kon referal emas, yangi raqamlardan ko'p zakaz yog'dirilmaydi.

/* 1. Fayllar: yuborilgan chek rasmi dalil — egasi uni o'chira olmaydi; bir hisobdan ko'pi bilan 60 ta hujjat, do'kondan 4000 ta rasm */
create or replace function file_room(p_bucket text, p_prefix text, p_max int) returns boolean language sql stable security definer set search_path to 'public' as $$
  select (select count(*) from storage.objects where bucket_id = p_bucket and name like p_prefix || '/%') < p_max
$$;
create or replace function docs_room() returns boolean language sql stable security definer set search_path to 'public' as $$ select auth.uid() is not null and file_room('docs', auth.uid()::text, 60) $$;
create or replace function store_image_room() returns boolean language sql stable security definer set search_path to 'public' as $$ select auth_store_id() is not null and file_room('images', auth_store_id()::text, 4000) $$;
create or replace function doc_in_use(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from plan_payments where check_path = p_name and state <> 'ALMASHDI')
$$;
revoke all on function file_room(text, text, int), docs_room(), store_image_room(), doc_in_use(text) from public, anon, authenticated;
grant execute on function docs_room(), store_image_room(), doc_in_use(text) to authenticated;
alter policy docs_owner_write on storage.objects with check (bucket_id = 'docs' and (storage.foldername(name))[1] = (auth.uid())::text and public.docs_room());
alter policy docs_owner_delete on storage.objects using (bucket_id = 'docs' and (storage.foldername(name))[1] = (auth.uid())::text and not public.doc_in_use(name));
alter policy images_staff_write on storage.objects with check (bucket_id = 'images' and (storage.foldername(name))[1] = (public.auth_store_id())::text and public.is_store_staff(public.auth_store_id()) and public.store_image_room());

/* 2. Do'kon sahifasi ichki belgini (egasi o'zi yetkazadimi) bermaydi */
do $m$
declare r record; d text;
begin
  for r in select oid from pg_proc where pronamespace = 'public'::regnamespace and proname in ('store_page', 'home_stores') loop
    d := pg_get_functiondef(r.oid);
    if position('''owner_rides'']' in d) = 0 then
      if position('''used15'']' in d) = 0 then raise exception '083: do''kon maydonlari ro''yxati topilmadi'; end if;
      execute replace(d, '''used15'']', '''used15'', ''owner_rides'']');
    end if;
  end loop;
end $m$;

/* 3. Yangi raqamlar: bitta internetdan bitta do'konga ko'pi bilan 8 ta tasdiqlanmagan zakaz. Tanish mijozga (zakazi yetkazilgan telefon) bu chek qo'yilmaydi */
do $m$
declare d text; a text := '    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc where pronamespace = 'public'::regnamespace and proname = 'order_flood_guard';
  if position('083:' in d) = 0 then
    if position(a in d) = 0 then raise exception '083: order_flood_guard topilmadi'; end if;
    execute replace(d, a, '    -- 083: yangi raqamlar
    if not exists (select 1 from orders h where h.customer_phone = new.customer_phone and h.status = ''YETKAZILDI''
                     and (h.tracking_token = any (coalesce(nullif(current_setting(''yetkaz.proof'', true), ''''), ''{}'')::uuid[]) or (new.customer_id is not null and h.customer_id = new.customer_id)))
       and (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval ''1 hour'' and o.status = ''YANGI'' and not o.phone_ok and o.store_id = new.store_id) >= 8 then
      raise exception ''Bu internetdan do''''konga ko''''p zakaz berildi, ular hali tasdiqlanmagan. Birozdan keyin urinib ko''''ring yoki do''''konga qo''''ng''''iroq qiling'' using errcode = ''P0001'';
    end if;
' || a);
  end if;
end $m$;

/* 4. O'xshash manzil: "Navoiy 1" va "Navoi 1", "1A", "Alisher Navoiy 1" — bepul uchun bitta joy */
create or replace function near_word(a text, b text, p_max int) returns boolean language plpgsql immutable set search_path to 'public' as $$
declare m int := char_length(a); n int := char_length(b); p int[]; c int[]; i int; j int;
begin
  if abs(m - n) > p_max then return false; end if;
  p := array(select generate_series(0, n));
  for i in 1..m loop
    c := array[i];
    for j in 1..n loop c := c || least(p[j + 1] + 1, c[j] + 1, p[j] + (substr(a, i, 1) <> substr(b, j, 1))::int); end loop;
    p := c;
  end loop;
  return p[n + 1] <= p_max;
end $$;
create or replace function near_place(p_a text, p_b text) returns boolean language sql immutable set search_path to 'public' as $$
  select split_part(p_a, '|', 1) = split_part(p_b, '|', 1) and split_part(p_a, '|', 2) = split_part(p_b, '|', 2) and split_part(p_a, '|', 3) = split_part(p_b, '|', 3)
     and x.da <> '' and x.da = x.db
     and (near_word(x.a, x.b, case when least(char_length(x.a), char_length(x.b)) >= 8 then 2 else 1 end)
       or (least(char_length(x.wa), char_length(x.wb)) >= 5 and (position(x.wa in x.wb) > 0 or position(x.wb in x.wa) > 0)))
    from (select left(split_part(p_a, '|', 4), 60) as a, left(split_part(p_b, '|', 4), 60) as b, regexp_replace(split_part(p_a, '|', 4), '\D', '', 'g') as da, regexp_replace(split_part(p_b, '|', 4), '\D', '', 'g') as db,
                 regexp_replace(split_part(p_a, '|', 4), '[0-9].*$', '') as wa, regexp_replace(split_part(p_b, '|', 4), '[0-9].*$', '') as wb) x
$$;
do $m$
declare d text; a text := '    when p_card is not null and exists';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_used';
  if position('near_place' in d) = 0 then
    if position(a in d) = 0 then raise exception '083: place_used topilmadi'; end if;
    execute replace(d, a, '    when p_free and exists (select 1 from trial_places t where t.store_id is distinct from p_store and near_place(t.addr, place_key(p_region, p_district, p_mfy, p_address))) then ''Bu manzilda''
' || a);
  end if;
end $m$;

/* 5. Referal: ikki do'kon egasi bitta Telegramga ulangan bo'lsa — bitta odam */
do $m$
declare d text; a text := '    a.owner_id = b.owner_id';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc where pronamespace = 'public'::regnamespace and proname = 'same_shop';
  if position('tg_links' in d) = 0 then
    if position(a in d) = 0 then raise exception '083: same_shop topilmadi'; end if;
    execute replace(d, a, a || '
    or exists (select 1 from tg_links x join tg_links y on y.chat_id = x.chat_id where x.user_id = a.owner_id and y.user_id = b.owner_id)');
  end if;
end $m$;

/* 6. Yordamchi tekshiruv funksiyalari faqat o'z sxemasidan o'qiydi */
alter function promos_limit() set search_path to 'public';
alter function stores_validate() set search_path to 'public';
alter function touch_updated_at() set search_path to 'public';
alter function valid_areas(jsonb) set search_path to 'public';
alter function valid_schedule(jsonb) set search_path to 'public';
revoke all on function near_word(text, text, int), near_place(text, text) from public, anon, authenticated;

-- ===== 084_zakaz_qoidalari.sql =====
-- 084 (1-yanvar 2027, egasi belgiladi): kuryerda ko'pi bilan 3 ta zakaz, "Yo'lga chiqdim", olinmagan zakaz belgisi, mijoz cheki, raqam faqat faol zakazda, zaxirani oyda 1 marta tiklab ko'rish, Instagram/Telegram havolasi sharti.
alter table orders add column if not exists go_at timestamptz;       -- kuryer do'konga yo'lga chiqdi (holat emas, belgi)
alter table orders add column if not exists go_told_at timestamptz;  -- "5 daqiqada tayyor" xabari ketdi
alter table orders add column if not exists check_path text;         -- mijoz yuborgan chek rasmi (faqat egasi ochadi)
alter table orders add column if not exists check_nag_at timestamptz;
grant select (go_at, check_path) on orders to anon, authenticated;

/* 8. Bitta kuryerda ko'pi bilan 3 ta faol zakaz. Hamma yo'l (panel, bot, almashtirish) shu yerdan o'tadi */
create or replace function courier_load() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.courier_id is null or new.courier_id is not distinct from old.courier_id then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('kuryer:' || new.courier_id::text, 0));
  if (select count(*) from orders where courier_id = new.courier_id and id <> new.id and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')) >= 3 then
    raise exception 'Qo''lingizda 3 ta zakaz bor. Avval bittasini yetkazing' using errcode = 'P0001';
  end if;
  new.go_at := null; new.go_told_at := null;
  return new;
end $$;
create or replace trigger orders_courier_load before update of courier_id on orders for each row execute function courier_load();

/* 9. Tayyor bo'lishiga 5 daqiqa qolganda kuryer do'konga yo'lga chiqadi */
create or replace function order_due(p_accepted timestamptz, p_prep int) returns timestamptz language sql immutable set search_path to 'public' as $$ select p_accepted + make_interval(mins => p_prep) $$;
create or replace function courier_go(p_order_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_at timestamptz;
begin
  select * into o from orders where id = p_order_id for update;
  if not found or o.courier_id is null or o.courier_id is distinct from live_uid() or auth_role() is distinct from 'courier' then raise exception 'Bu zakaz sizga berilmagan' using errcode = 'P0001'; end if;
  if o.go_at is not null then return; end if;
  if o.status not in ('TASDIQLANDI', 'TAYYORLANMOQDA') then raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001'; end if;
  v_at := order_due(o.accepted_at, o.prep_minutes) - interval '5 minutes';
  if v_at > now() then raise exception 'Hali erta: mahsulot tayyor bo''lishiga 5 daqiqa qolganda chiqasiz (%)', to_char(v_at at time zone 'Asia/Tashkent', 'HH24:MI') using errcode = 'P0001'; end if;
  update orders set go_at = now() where id = o.id;
  insert into order_events(order_id, status, note) values (o.id, o.status, 'Kuryer do''konga yo''lga chiqdi');
end $$;

/* 10. Tayyor ovqatni olmagan mijozning raqami belgilanadi (to'lamagan bo'lsa) */
create or replace function flag_noshow(p_order bigint, p_why text) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order;
  if not found or o.payment_status <> 'TOLANMADI' or (o.transfer_at is not null and o.transfer_no_at is null) or exists (select 1 from phone_flags where order_id = p_order) then return false; end if;
  insert into phone_flags(phone, customer_name, store_id, order_id, flagged_by, reason) values (o.customer_phone, o.customer_name, o.store_id, o.id, live_uid(), left(p_why, 300));
  return true;
end $$;
do $m$
declare r record; d text; n int;
begin
  for r in select * from (values
    ('set_order_status', '  update orders set status = p_status,
         courier_name', '  if v_noshow then perform flag_noshow(p_order_id, p_reason); end if; -- 084
  update orders set status = p_status,
         courier_name'),
    ('close_fake_order', '  update orders set status = ''RAD_ETILDI'', reject_reason = v_text where id = o.id;', '  if p_why = ''javobsiz'' and (o.status = ''KURYERDA'' or o.ready_at is not null) then perform flag_noshow(o.id, v_text); end if; -- 084
  update orders set status = ''RAD_ETILDI'', reject_reason = v_text where id = o.id;'),
    ('close_fake_order', '|| v_text || '' (raqam belgilanmadi)''', '|| v_text'),
    ('close_fake_order', 'return json_build_object(''blocked'', null, ''already'', false);', 'return json_build_object(''blocked'', phone_block(o.customer_phone, o.store_id), ''already'', false, ''flagged'', exists (select 1 from phone_flags where order_id = o.id));'),
    ('store_qr_done', 'p_key not in (''joy'', ''stol'', ''vizitka'')', 'p_key not in (''joy'', ''stol'', ''vizitka'', ''havola'')'),
    ('nag_stuck', '  perform tell_resting();', '  perform tell_resting();
  perform nag_courier();'),
    ('order_notify_payload', 'when p_event = ''stopped'' then', 'when p_event in (''stopped'', ''go'') then'),
    ('push_targets', 'when p_event = ''stopped'' then', 'when p_event in (''stopped'', ''go'') then')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0 and (r.b <> '|| v_text' or position('raqam belgilanmadi' in d) = 0);
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '084: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

/* Har daqiqada: kuryerga "yo'lga chiqing", egasiga 10 daqiqa tekshirilmagan chek */
create or replace function nag_courier() returns void language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  for r in update orders set go_told_at = now() where status = 'TAYYORLANMOQDA' and not pickup and courier_id is not null and go_at is null and go_told_at is null and prep_minutes > 7
              and order_due(accepted_at, prep_minutes) - interval '5 minutes' <= now() and order_due(accepted_at, prep_minutes) > now() - interval '30 minutes' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'go', 'order_id', r.id, 'status', r.status));
  end loop;
  for r in update orders set check_nag_at = now() where payment_method = 'TRANSFER' and payment_status = 'TOLANMADI' and transfer_at is not null and transfer_no_at is null and check_nag_at is null
              and status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA', 'YETKAZILDI') and transfer_at < now() - interval '10 minutes' and transfer_at > now() - interval '1 day' returning id, status loop
    perform notify_call(jsonb_build_object('event', 'paid', 'order_id', r.id, 'status', r.status));
  end loop;
end $$;

/* 11. Mijoz chek rasmini yuklaydi. Joy nomi tasodifiy: kuzatish kaliti fayl nomida turmaydi */
create table if not exists order_checks (id uuid primary key default gen_random_uuid(), order_id bigint not null references orders(id) on delete cascade, path text not null unique, created_at timestamptz not null default now(), sent_at timestamptz);
create index if not exists order_checks_order on order_checks(order_id);
alter table order_checks enable row level security;
revoke all on order_checks from anon, authenticated;
create or replace function order_check_new(p_token uuid, p_ext text default 'webp') returns text language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v text;
begin
  select * into o from orders where tracking_token = p_token or find_token = p_token for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'TOLANMADI' or not (o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') or (o.status = 'YETKAZILDI' and o.status_at > now() - interval '7 days')) then
    raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001';
  end if;
  if (select count(*) from order_checks where order_id = o.id) >= 8 then raise exception 'Chek juda ko''p yuborildi. Do''konga qo''ng''iroq qiling' using errcode = 'P0001'; end if;
  v := 'zakaz/' || gen_random_uuid() || '.' || case when p_ext in ('webp', 'jpg', 'jpeg', 'png') then p_ext else 'webp' end;
  insert into order_checks(order_id, path) values (o.id, v);
  return v;
end $$;
create or replace function order_check_open(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from order_checks where path = p_name and sent_at is null and created_at > now() - interval '15 minutes')
$$;
create or replace function order_check_mine(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from order_checks c join orders o on o.id = c.order_id where c.path = p_name and c.sent_at is not null and o.store_id = my_own_store())
$$;
create or replace function order_check_done(p_token uuid, p_path text) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype;
begin
  select * into o from orders where tracking_token = p_token or find_token = p_token for update;
  if not found or not exists (select 1 from order_checks where order_id = o.id and path = p_path and sent_at is null) then raise exception 'Chek topilmadi. Qayta yuklang' using errcode = 'P0001'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'docs' and name = p_path) then raise exception 'Chek rasmi yetib bormadi. Qayta yuklang' using errcode = 'P0001'; end if;
  if o.payment_method <> 'TRANSFER' or o.payment_status <> 'TOLANMADI' then raise exception 'Bu buyurtmada o''tkazma kutilmayapti' using errcode = 'P0001'; end if;
  update order_checks set sent_at = now() where path = p_path;
  update orders set check_path = p_path, check_nag_at = null, transfer_at = null, transfer_no_at = null where id = o.id; -- "tushmagan" deyilgan bo'lsa ham yangi chek qayta tekshiriladi
  perform customer_transferred(p_token);
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'docs_mijoz_chek') then
    create policy docs_mijoz_chek on storage.objects for insert to anon, authenticated with check (bucket_id = 'docs' and public.order_check_open(name));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'docs_egasi_chek') then
    create policy docs_egasi_chek on storage.objects for select to authenticated using (bucket_id = 'docs' and public.order_check_mine(name));
  end if;
end $$;
-- 60 kundan eski cheklar: zaxira funksiyasi har kecha o'chiradi
create or replace function old_order_checks(p_limit int default 200) returns text[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(path), '{}') from (select c.path from order_checks c join orders o on o.id = c.order_id
    where c.created_at < now() - interval '60 days' and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.payment_status <> 'REFUND_NEEDED' order by c.created_at limit p_limit) x
$$;

/* 12. Mijoz raqami: faol zakazda — shu zakaz bilan ishlayotganlarga, tugagach — faqat egasiga */
create or replace function order_phones(p_ids bigint[]) returns table(id bigint, phone text) language sql stable security definer set search_path to 'public' as $$
  with me as (select live_uid() as uid, my_own_store() as own, coalesce(is_admin(), false) as adm, auth_role() as role, my_store_ids() as st, my_courier_store_ids() as kst)
  select o.id, o.customer_phone from orders o, me where o.id = any (p_ids[1:1000]) and me.uid is not null and (
    me.adm or o.store_id = me.own or o.customer_id = me.uid
    or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (
         o.store_id = any (me.st)
      or (me.role = 'courier' and (o.courier_id = me.uid or (o.courier_id is null and not o.pickup and o.store_id = any (me.kst)))))))
$$;
create or replace function order_find_phone(p_digits text, p_store uuid default null) returns bigint[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(x.id), '{}') from (
    select o.id from orders o where live_uid() is not null and length(regexp_replace(coalesce(p_digits, ''), '\D', '', 'g')) between 4 and 12
       and o.customer_phone like '%' || regexp_replace(p_digits, '\D', '', 'g') || '%'
       and (p_store is null or o.store_id = p_store)
       and (coalesce(is_admin(), false) or o.store_id = my_own_store() or (o.store_id = any (my_store_ids()) and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA')))
     order by o.id desc limit 200) x
$$;

/* 14. Zaxirani tiklab ko'rish: alohida sxemaga, jonli jadvallarga tegmasdan */
create table if not exists backup_tests (id bigserial primary key, at timestamptz not null default now(), file text not null, ok boolean not null, tables int not null, rows int not null, note text not null default '');
alter table backup_tests enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'backup_tests' and policyname = 'backup_tests_read') then
    create policy backup_tests_read on backup_tests for select to authenticated using ((select is_super_admin()));
  end if;
end $$;
revoke all on backup_tests from anon, authenticated; grant select on backup_tests to authenticated;
create or replace function backup_test_start() returns void language plpgsql security definer set search_path to 'public' as $$
declare t text;
begin
  execute 'drop schema if exists zaxira_sinov cascade'; execute 'create schema zaxira_sinov';
  foreach t in array backup_tables() loop execute format('create table zaxira_sinov.%I (like public.%I including defaults including constraints including indexes)', t, t); end loop;
end $$;
create or replace function backup_test_load(p_table text, p_rows jsonb) returns int language plpgsql security definer set search_path to 'public' as $$
declare c text; n int;
begin
  if not (p_table = any (backup_tables())) then raise exception 'jadval yo''q: %', p_table; end if;
  if jsonb_array_length(p_rows) = 0 then return 0; end if;
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into c from pg_attribute a
   where a.attrelid = format('public.%I', p_table)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and p_rows->0 ? a.attname;
  execute format('insert into zaxira_sinov.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)', p_table, c, c, p_table) using p_rows;
  get diagnostics n = row_count; return n;
end $$;
-- p_want: fayldagi qatorlar soni; p_users: hisoblar faylidagi id lar
create or replace function backup_test_finish(p_file text, p_want jsonb, p_users uuid[]) returns json language plpgsql security definer set search_path to 'public' as $$
declare r record; n bigint; bad text := ''; v_rows int := 0; v_tables int := 0; v_ok boolean;
begin
  if p_want = '{}'::jsonb or to_regclass('zaxira_sinov.profiles') is null then -- nusxa ochilmadi: shu ham yoziladi
    perform backup_test_start(); bad := p_file || '; ';
  end if;
  for r in select key as t, value::int as want from jsonb_each_text(p_want) loop
    execute format('select count(*) from zaxira_sinov.%I', r.t) into n;
    v_tables := v_tables + 1; v_rows := v_rows + n::int;
    if n <> r.want then bad := bad || r.t || ': ' || r.want || ' o''rniga ' || n || '; '; end if;
  end loop;
  -- bog'lanishlar: har zakazning do'koni, har mahsulotning do'koni va h.k. joyidami
  for r in select c.conrelid::regclass::text as t, c.confrelid::regclass::text as p, a.attname as col, b.attname as pcol from pg_constraint c
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
            where c.contype = 'f' and c.connamespace = 'public'::regnamespace and cardinality(c.conkey) = 1 and c.conrelid::regclass::text = any (backup_tables()) and c.confrelid::regclass::text = any (backup_tables()) loop
    execute format('select count(*) from zaxira_sinov.%I x where x.%I is not null and not exists (select 1 from zaxira_sinov.%I y where y.%I = x.%I)', r.t, r.col, r.p, r.pcol, r.col) into n;
    if n > 0 then bad := bad || r.t || '.' || r.col || ': ' || n || ' tasi egasiz; '; end if;
  end loop;
  execute 'select count(*) from zaxira_sinov.profiles where not (id = any ($1))' into n using p_users;
  if n > 0 then bad := bad || 'kirish hisobi yo''q: ' || n || '; '; end if;
  v_ok := bad = '' and v_tables > 0 and cardinality(p_users) > 0;
  insert into backup_tests(file, ok, tables, rows, note) values (p_file, v_ok, v_tables, v_rows, left(bad, 500));
  execute 'drop schema if exists zaxira_sinov cascade';
  if not v_ok then perform notify_call(jsonb_build_object('event', 'site_error', 'msg', 'Zaxira tiklash sinovi o''tmadi: ' || left(bad, 180), 'page', '/admin/', 'device', ''), 'admin-bot'); end if;
  return json_build_object('ok', v_ok, 'file', p_file, 'tables', v_tables, 'rows', v_rows, 'note', bad);
end $$;
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-zaxira-sinov', '0 22 1 * *', $c$select public.notify_call('{"event":"check"}'::jsonb, 'zaxira')$c$); -- har oyning 2-kuni 03:00 Toshkent
  end if;
end $$;

revoke all on function courier_load(), order_due(timestamptz, int), courier_go(bigint), flag_noshow(bigint, text), nag_courier(), order_check_new(uuid, text), order_check_open(text), order_check_mine(text), order_check_done(uuid, text), old_order_checks(int),
  order_phones(bigint[]), order_find_phone(text, uuid), backup_test_start(), backup_test_load(text, jsonb), backup_test_finish(text, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function courier_go(bigint), order_phones(bigint[]), order_find_phone(text, uuid), order_check_mine(text) to authenticated;
grant execute on function order_check_new(uuid, text), order_check_open(text), order_check_done(uuid, text) to anon, authenticated;
grant execute on function old_order_checks(int), backup_test_start(), backup_test_load(text, jsonb), backup_test_finish(text, jsonb, uuid[]) to service_role;
grant select, delete on order_checks to service_role;

-- ===== 085_raqam_yashirin.sql =====
-- 085 (1-yanvar 2027): mijoz raqami to'g'ridan-to'g'ri so'rov bilan ham o'qilmaydi. Panel uni order_phones() dan oladi: faol zakazda ishlayotganlar, tugagach faqat egasi.
revoke select (customer_phone) on orders from anon, authenticated;

-- ===== 086_qanday_sahifa.sql =====
-- 086 (1-yanvar 2027): /qanday/ sahifasi bor, do'kon qisqa havolasi bu nomni olmaydi
do $$ declare d text; begin
  select pg_get_functiondef('slug_reserved(text)'::regprocedure) into d;
  if position('''qanday''' in d) = 0 then execute replace(d, 'array[''admin'',', 'array[''admin'',''qanday'','); end if;
  if not slug_reserved('qanday') then raise exception '086: slug_reserved yangilanmadi'; end if;
end $$;

-- ===== 087_lokatsiya.sql =====
-- 087 (1-yanvar 2027): mijoz joylashuvi xaritada. Do'konma-do'kon: admin yoqadi, standart holat — o'chirilgan.
-- Nuqta alohida ustunda turadi (point_lat/point_lng), uni to'g'ridan-to'g'ri hech kim o'qiy olmaydi: order_points() faqat zakaz faol paytda beradi.
alter table stores add column if not exists geo_enabled boolean not null default false;
grant select (geo_enabled) on stores to anon, authenticated;
alter table settings add column if not exists yandex_key text; -- brauzerda ochiq turadigan JavaScript API kaliti (sayt nomi bilan cheklanadi)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'settings_yandex_key_chk') then
    alter table settings add constraint settings_yandex_key_chk check (yandex_key is null or yandex_key ~ '^[0-9A-Za-z-]{20,80}$');
  end if;
end $$;
grant select (yandex_key), update (yandex_key) on settings to authenticated;
grant select (yandex_key) on settings to anon;
alter table orders add column if not exists point_lat double precision, add column if not exists point_lng double precision; -- bo'sh: nuqta qo'yilmagan
revoke select (point_lat, point_lng) on orders from anon, authenticated; -- oldingi fayllar qayta yurgizilsa ham yopiq qoladi

/* Yangi zakaz: nuqta faqat lokatsiya yoqilgan do'konda saqlanadi. cust_lat/cust_lng hozirgidek tuman markazi bo'lib qoladi */
create or replace function order_point_set() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare d record;
begin
  new.point_lat := null; new.point_lng := null;
  if new.pickup then return new; end if;
  select lat, lng into d from districts where region_id = new.region_id and name = new.district;
  if not found then return new; end if;
  if (select geo_enabled from stores where id = new.store_id)
     and new.cust_lat between 37 and 46 and new.cust_lng between 55.5 and 73.5
     and not (abs(new.cust_lat - d.lat) < 0.00001 and abs(new.cust_lng - d.lng) < 0.00001)
     and not (abs(new.cust_lat - 40.3842) < 0.00001 and abs(new.cust_lng - 71.7843) < 0.00001) then
    new.point_lat := new.cust_lat; new.point_lng := new.cust_lng;
  end if;
  new.cust_lat := d.lat; new.cust_lng := d.lng;
  new.distance_km := round(haversine_km(new.store_lat, new.store_lng, d.lat, d.lng)::numeric, 2);
  return new;
end $$;
create or replace trigger orders_a_point_trg before insert on orders for each row execute function order_point_set();

/* Nuqta: zakaz faol paytda shu zakaz bilan ishlayotganlarga. Yetkazilgach yoki yopilgach — faqat admin */
create or replace function order_points(p_ids bigint[]) returns table(id bigint, lat double precision, lng double precision) language sql stable security definer set search_path to 'public' as $$
  with me as (select live_uid() as uid, my_own_store() as own, coalesce(is_admin(), false) as adm, auth_role() as role, my_store_ids() as st, my_courier_store_ids() as kst)
  select o.id, o.point_lat, o.point_lng from orders o, me where o.id = any (p_ids[1:1000]) and o.point_lat is not null and me.uid is not null and (
    me.adm or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (
         o.store_id = me.own or o.store_id = any (me.st)
      or (me.role = 'courier' and (o.courier_id = me.uid or (o.courier_id is null and not o.pickup and o.store_id = any (me.kst)))))))
$$;

/* Faqat super admin yoqadi */
create or replace function admin_set_geo(p_store uuid, p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_name text;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_on and not exists (select 1 from settings where id = 1 and yandex_key is not null) then raise exception 'Avval Yandex xarita kalitini saqlang' using errcode = 'P0001'; end if;
  update stores set geo_enabled = coalesce(p_on, false) where id = p_store returning name into v_name;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', v_name || ': lokatsiya ' || case when p_on then 'yoqildi' else 'o''chirildi' end);
end $$;

do $m$
declare r record; d text; n int;
begin
  for r in select * from (values
    -- lokatsiya yoqilgan do'konda mo'ljal majburiy emas
    ('address_guard', 'if new.pickup then return new; end if;', 'if new.pickup then return new; end if;
    if new.address ~* ''uy raqamsiz'' and char_length(trim(new.address)) >= 3 and (select geo_enabled from stores where id = new.store_id) then return new; end if; -- 087'),
    ('clean_old_logs', 'cust_lng = store_lng, distance_km = 0', 'cust_lng = store_lng, distance_km = 0, point_lat = null, point_lng = null'),
    ('track_order', '- ''held'' - ''find_token''', '- ''held'' - ''point_lat'' - ''point_lng'' - ''find_token'''),
    ('track_order', '    ''view'', v_view,', '    -- 087: mijoz o''z nuqtasini zakaz faol paytda ko''radi
    ''point'', case when not v_view and o.point_lat is not null and o.status in (''YANGI'', ''TASDIQLANDI'', ''TAYYORLANMOQDA'', ''KURYERDA'') and (auth.uid() is null or o.courier_id is distinct from auth.uid())
      then json_build_object(''lat'', o.point_lat, ''lng'', o.point_lng) end,
    ''view'', v_view,')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '087: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;
revoke all on function order_point_set(), order_points(bigint[]), admin_set_geo(uuid, boolean) from public, anon, authenticated;
grant execute on function order_points(bigint[]), admin_set_geo(uuid, boolean) to authenticated;

-- ===== 088_oz_xaritamiz.sql =====
-- 088 (2-yanvar 2027): Yandex o'rniga o'z xaritamiz (Leaflet + OpenStreetMap). Mijoz uyini belgilaydi yoki zakazni manzilsiz yuboradi,
-- kuryer yetib borgach nuqtani tasdiqlaydi yoki to'g'rilaydi, keyingi zakazda o'sha aniq joy chiqadi.
alter table orders add column if not exists point_name text,   -- xaritadagi manzil nomi (topilmasa bo'sh)
  add column if not exists point_src text,                     -- gps: ruxsat bilan topildi, qol: qo'lda belgilandi, kuryer: kuryer qo'ydi, oldin: avvalgi tasdiqlangan joy
  add column if not exists point_ok_at timestamptz,            -- kuryer tasdiqlagan vaqt
  add column if not exists no_address boolean not null default false; -- mijoz "do'kon qo'ng'iroq qilsin" dedi
revoke select (point_lat, point_lng, point_name, point_src, point_ok_at) on orders from anon, authenticated;
grant select (no_address) on orders to anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_point_src_chk') then
    alter table orders add constraint orders_point_src_chk check (point_src is null or point_src in ('gps', 'qol', 'kuryer', 'oldin'));
  end if;
end $$;

/* Kuryer tasdiqlagan joylar: raqam + mahalla bo'yicha. To'g'ridan hech kim o'qimaydi; raqamni bilgan begona odamga ham ko'rsatilmaydi */
create table if not exists customer_points (
  phone text not null, region_id text not null, district text not null, mfy text not null,
  lat double precision not null, lng double precision not null, name text, order_id bigint, updated_at timestamptz not null default now(),
  primary key (phone, region_id, district, mfy));
alter table customer_points enable row level security;
revoke all on customer_points from public, anon, authenticated;

/* Zakaz: sayt avval nuqtani aytadi, keyin odatdagi place_order_proof ishlaydi */
create or replace function place_order_map(p_point jsonb, p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision, p_region text, p_district text, p_mfy text, p_address text, p_landmark text, p_comment text, p_name text, p_phone text, p_payment payment_method, p_promo text, p_pickup boolean default false, p_tokens uuid[] default '{}')
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  perform set_config('yetkaz.point', coalesce(p_point::text, ''), true);
  return place_order_proof(p_key, p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo, p_pickup, p_tokens);
end $$;

create or replace function order_point_set() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare d record; v jsonb; v_name text;
begin
  new.point_lat := null; new.point_lng := null; new.point_name := null; new.point_src := null; new.point_ok_at := null; new.no_address := false;
  if new.pickup then return new; end if;
  select lat, lng into d from districts where region_id = new.region_id and name = new.district;
  if not found then return new; end if;
  if (select geo_enabled from stores where id = new.store_id) then
    begin v := nullif(current_setting('yetkaz.point', true), '')::jsonb; exception when others then v := null; end;
    if coalesce(v->>'src', '') <> 'yoq' and new.cust_lat between 37 and 46 and new.cust_lng between 55.5 and 73.5
       and not (abs(new.cust_lat - d.lat) < 0.00001 and abs(new.cust_lng - d.lng) < 0.00001)
       and not (abs(new.cust_lat - 40.3842) < 0.00001 and abs(new.cust_lng - 71.7843) < 0.00001) then
      new.point_lat := new.cust_lat; new.point_lng := new.cust_lng;
      if v is not null then
        v_name := nullif(left(trim(regexp_replace(coalesce(v->>'name', ''), '\s+', ' ', 'g')), 200), '');
        new.point_name := v_name;
        new.point_src := case when v->>'src' in ('gps', 'qol', 'oldin') then v->>'src' else 'qol' end;
        new.address := coalesce(v_name, 'Xaritada belgilangan');
      end if;
    elsif v is not null then
      new.no_address := true; new.address := 'Manzil aytilmagan';
    end if;
  end if;
  new.cust_lat := d.lat; new.cust_lng := d.lng;
  new.distance_km := round(haversine_km(new.store_lat, new.store_lng, d.lat, d.lng)::numeric, 2);
  return new;
end $$;

/* Shu zakazni ko'rishga haqqi bormi: do'kon, sotuvchi, zakaz kuryeri (olinmagan bo'lsa do'kon kuryerlari). Faqat faol zakaz; admin doim */
create or replace function order_map(p_ids bigint[]) returns table(id bigint, lat double precision, lng double precision, name text, src text, sure boolean) language sql stable security definer set search_path to 'public' as $$
  with me as (select live_uid() as uid, my_own_store() as own, coalesce(is_admin(), false) as adm, auth_role() as role, my_store_ids() as st, my_courier_store_ids() as kst)
  select o.id, coalesce(c.lat, o.point_lat), coalesce(c.lng, o.point_lng), case when c.lat is null then o.point_name else coalesce(c.name, o.point_name) end,
         case when o.point_lat is null then 'kuryer' else o.point_src end, o.point_ok_at is not null or c.lat is not null
    from me, orders o join stores s on s.id = o.store_id
    -- shu raqamning shu mahalladagi tasdiqlangan joyi: nuqta qo'yilmagan bo'lsa yoki 150 metr ichida bo'lsa, tasdiqlangani aniqroq
    left join lateral (select p.lat, p.lng, p.name from customer_points p
       where s.geo_enabled and not o.pickup and o.point_ok_at is null and p.phone = o.customer_phone and p.region_id = o.region_id and p.district = o.district and p.mfy = o.mfy
         and (o.point_lat is null or haversine_km(p.lat, p.lng, o.point_lat, o.point_lng) < 0.15)) c on true
   where o.id = any (p_ids[1:1000]) and (o.point_lat is not null or c.lat is not null) and me.uid is not null and (
    me.adm or (o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') and (
         o.store_id = me.own or o.store_id = any (me.st)
      or (me.role = 'courier' and (o.courier_id = me.uid or (o.courier_id is null and not o.pickup and o.store_id = any (me.kst)))))))
$$;

/* Kuryer yetib bordi: nuqta tasdiqlanadi yoki to'g'rilangani saqlanadi */
create or replace function courier_point_ok(p_order bigint, p_lat double precision, p_lng double precision, p_name text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; d record; v_uid uuid := live_uid(); v_km double precision; v_name text := nullif(left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 200), '');
begin
  if v_uid is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.courier_id is distinct from v_uid or o.pickup then raise exception 'Bu buyurtma sizda emas' using errcode = 'P0001'; end if;
  if o.status <> 'KURYERDA' then raise exception 'Joyni yetib borganda tasdiqlaysiz' using errcode = 'P0001'; end if;
  if not exists (select 1 from stores where id = o.store_id and geo_enabled) and o.point_lat is null then raise exception 'Bu do''konda xarita yoqilmagan' using errcode = 'P0001'; end if;
  select lat, lng into d from districts where region_id = o.region_id and name = o.district;
  if p_lat is null or p_lng is null or p_lat <> p_lat or p_lng <> p_lng or haversine_km(d.lat, d.lng, p_lat, p_lng) > 120 then raise exception 'Nuqta mijozning tumanidan juda uzoqda' using errcode = 'P0001'; end if;
  v_km := case when o.point_lat is null then null else haversine_km(o.point_lat, o.point_lng, p_lat, p_lng) end;
  v_name := coalesce(v_name, case when v_km < 0.03 then o.point_name end);
  update orders set point_lat = p_lat, point_lng = p_lng, point_name = v_name, point_src = coalesce(point_src, 'kuryer'), point_ok_at = now() where id = o.id;
  if o.customer_phone <> '' then
    insert into customer_points(phone, region_id, district, mfy, lat, lng, name, order_id) values (o.customer_phone, o.region_id, o.district, o.mfy, p_lat, p_lng, v_name, o.id)
      on conflict (phone, region_id, district, mfy) do update set lat = excluded.lat, lng = excluded.lng, name = excluded.name, order_id = excluded.order_id, updated_at = now();
  end if;
  perform log_audit('Kuryer', '#' || o.id || ': joy tasdiqlandi' || case when v_km >= 0.01 then ' (' || round(v_km * 1000) || ' m to''g''rilandi)' else '' end);
end $$;

/* Mijozning o'z telefoni: shu telefondan berilgan (kaliti bor) zakazlarda kuryer tasdiqlagan joylar */
create or replace function my_sure_points(p_tokens uuid[]) returns table(region_id text, district text, mfy text, lat double precision, lng double precision, name text) language sql stable security definer set search_path to 'public' as $$
  select distinct on (o.region_id, o.district, o.mfy) o.region_id, o.district, o.mfy, o.point_lat, o.point_lng, o.point_name
    from orders o where o.tracking_token = any (p_tokens[1:60]) and o.point_ok_at is not null and o.point_lat is not null and o.status = 'YETKAZILDI'
   order by o.region_id, o.district, o.mfy, o.point_ok_at desc
$$;

/* Manzilsiz zakaz: qo'ng'iroqda aytilgan manzil yoziladi */
create or replace function order_address_add(p_order bigint, p_address text) returns void language plpgsql security definer set search_path to 'public' as $$
declare o orders%rowtype; v_uid uuid := live_uid(); v text := trim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g'));
begin
  select * into o from orders where id = p_order for update;
  if not found or v_uid is null or not (coalesce(is_admin(), false) or o.store_id = my_own_store() or o.store_id = any (my_store_ids())
       or (auth_role() = 'courier' and (o.courier_id = v_uid or (o.courier_id is null and o.store_id = any (my_courier_store_ids()))))) then
    raise exception 'Bu buyurtma sizga tegishli emas' using errcode = 'P0001'; end if;
  if not o.no_address or o.status not in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA') then raise exception 'Bu zakazda manzil bor' using errcode = 'P0001'; end if;
  if char_length(v) < 3 then raise exception 'Mijoz aytgan manzilni yozing' using errcode = 'P0001'; end if;
  update orders set address = left(v, 200), no_address = false where id = o.id;
  perform log_audit('Xodim', '#' || o.id || ': manzil yozildi');
end $$;

create or replace function admin_set_geo(p_store uuid, p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_name text;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  update stores set geo_enabled = coalesce(p_on, false) where id = p_store returning name into v_name;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', v_name || ': lokatsiya ' || case when p_on then 'yoqildi' else 'o''chirildi' end);
end $$;

do $m$
declare r record; d text; n int;
begin
  for r in select * from (values
    ('address_guard', 'if new.address ~* ''uy raqamsiz'' and', 'if new.no_address or new.point_src is not null then return new; end if; -- 088: xaritadan yoki qo''ng''iroq bilan
    if new.address ~* ''uy raqamsiz'' and'),
    ('order_needs_call', 'and (not o.phone_ok or', 'and (o.no_address or not o.phone_ok or'),
    ('orders_gap', 'or (not new.pickup and not o.pickup and', 'or (not new.pickup and not o.pickup and new.address not in (''Xaritada belgilangan'', ''Manzil aytilmagan'') and'),
    ('clean_old_logs', 'point_lat = null, point_lng = null', 'point_lat = null, point_lng = null, point_name = null, point_src = null, point_ok_at = null'),
    ('clean_old_logs', '  delete from phone_flags where', '  delete from customer_points where updated_at < now() - interval ''1 year'';
  delete from phone_flags where'),
    ('delete_my_account', '  delete from courier_applications where user_id', '  delete from customer_points where me.phone <> '''' and phone = me.phone;
  delete from courier_applications where user_id'),
    ('track_order', '- ''point_lat'' - ''point_lng'' -', '- ''point_lat'' - ''point_lng'' - ''point_name'' - ''point_src'' - ''point_ok_at'' -')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '088: % ichida «%» % marta topildi', r.fn, left(r.a, 60), n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

revoke all on function order_map(bigint[]), courier_point_ok(bigint, double precision, double precision, text), my_sure_points(uuid[]), order_address_add(bigint, text), order_point_set(), admin_set_geo(uuid, boolean),
  place_order_map(jsonb, uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean, uuid[]) from public, anon, authenticated;
grant execute on function order_map(bigint[]), courier_point_ok(bigint, double precision, double precision, text), order_address_add(bigint, text), admin_set_geo(uuid, boolean) to authenticated;
grant execute on function my_sure_points(uuid[]), place_order_map(jsonb, uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text, boolean, uuid[]) to anon, authenticated;

-- Yandex kaliti endi kerak emas (hech qachon yozilmagan)
alter table settings drop column if exists yandex_key;

-- ===== 089_bot_toplam.sql =====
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

-- ===== 090_egasi_kuryer.sql =====
-- 090 (2-yanvar): "O'zim yetkazaman" yoqilgan do'kon egasi telefonini ulasa yoki uzsa (paneldan chiqsa ham), do'kon holati shu zahoti yangilanadi.
-- Oldin faqat kuryerniki darrov, egasiniki daqiqada bir yangilanardi: do'kon "ochiq" ko'rinib, zakaz "kuryer yo'q" deb rad etilardi.
create or replace function courier_link_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid; u uuid[] := '{}';
begin
  if tg_table_name = 'profiles' then
    if tg_op <> 'INSERT' then u := u || old.store_id; end if;
    if tg_op <> 'DELETE' then u := u || new.store_id; end if;
  else
    -- Telegramini ulagan kuryer ishga tayyor
    if tg_table_name = 'tg_links' and tg_op = 'INSERT' then update profiles set resting_at = null where id = new.user_id and role = 'courier' and resting_at is not null; end if;
    if tg_op <> 'INSERT' then u := u || (select store_id from profiles where id = old.user_id and role = 'courier') || array(select id from stores where owner_id = old.user_id and owner_rides); end if;
    if tg_op <> 'DELETE' then u := u || (select store_id from profiles where id = new.user_id and role = 'courier') || array(select id from stores where owner_id = new.user_id and owner_rides); end if;
  end if;
  foreach v in array array(select distinct x from unnest(u) x where x is not null) loop perform refresh_couriers(v); end loop;
  return null;
end $$;

-- Ish vaqti 00:00–23:59 yozilgan do'kon yarim tunda bir daqiqa "yopiq" bo'lib qolmaydi: store_minutes_left() dagi kabi 23:55 va 00:05 orasi uzilish emas
create or replace function store_open_at(p_schedule jsonb, p_is_open boolean, p_at timestamp with time zone default now()) returns boolean language plpgsql stable as $$
declare
  loc timestamp := p_at at time zone 'Asia/Tashkent';
  t text := to_char(loc, 'HH24:MI');
  i int := extract(isodow from loc)::int - 1;
  d jsonb := p_schedule->i;
  y jsonb := p_schedule->((i + 6) % 7);
  x jsonb := p_schedule->((i + 1) % 7);
begin
  if not p_is_open or not valid_schedule(p_schedule) then return false; end if;
  -- kechagi tungi smenaning davomi (masalan 18:00–03:00)
  if not (y->>'off')::boolean and y->>'close' < y->>'open' and t < y->>'close' then return true; end if;
  if (d->>'off')::boolean then return false; end if;
  if coalesce(d->>'break_from', '') <> '' and t >= d->>'break_from' and t < d->>'break_to' then return false; end if;
  if d->>'open' = d->>'close' then return true; end if;          -- 24 soat
  if d->>'open' < d->>'close' then
    if t >= d->>'close' then return d->>'close' >= '23:55' and not (x->>'off')::boolean and x->>'open' <= '00:05'; end if;
    if t < d->>'open' then return d->>'open' <= '00:05' and not (y->>'off')::boolean and y->>'open' <= y->>'close' and (y->>'close' >= '23:55' or y->>'open' = y->>'close'); end if;
    return true;
  end if;
  return t >= d->>'open';                                          -- tungi smena, yarim tungacha
end $$;
