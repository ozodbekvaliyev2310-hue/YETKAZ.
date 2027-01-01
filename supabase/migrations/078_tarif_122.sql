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
