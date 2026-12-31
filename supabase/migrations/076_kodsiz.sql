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
