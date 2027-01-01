-- Qayta o'rnatishda: 081 holat nomlarini almashtirgan, eski fayllar esa eski nomlarni biladi. Shuning uchun boshida eski nomga qaytadi, 081 oxirida yana yangilaydi.
do $$
begin
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'order_status' and e.enumlabel = 'KURYERDA') then
    alter table public.orders drop constraint if exists orders_bitta_zanjir;
    alter type public.order_status rename value 'KURYERDA' to 'ON_THE_WAY';
  end if;
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'payment_status' and e.enumlabel = 'TOLANMADI') then
    alter type public.payment_status rename value 'TOLANMADI' to 'PENDING';
    alter type public.payment_status rename value 'KARTA_KELDI' to 'PAID';
  end if;
end $$;
