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
