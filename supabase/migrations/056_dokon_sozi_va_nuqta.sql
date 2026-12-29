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
