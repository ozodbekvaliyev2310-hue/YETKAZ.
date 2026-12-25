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
