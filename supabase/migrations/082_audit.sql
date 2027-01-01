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
