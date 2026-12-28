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
