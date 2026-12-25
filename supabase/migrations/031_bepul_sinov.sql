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
