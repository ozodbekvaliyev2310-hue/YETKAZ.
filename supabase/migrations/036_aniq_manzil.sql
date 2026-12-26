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
