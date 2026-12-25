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
