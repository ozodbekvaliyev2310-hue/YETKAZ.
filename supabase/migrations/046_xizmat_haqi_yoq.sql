-- 046: mijozdan xizmat haqi olinmaydi. Platforma daromadi faqat do'kon tarifi.
-- Bir marta ishlaydi: keyin admin Sozlamalarda o'zi yoqsa, qayta o'rnatish uni o'chirib yubormaydi.
do $$
begin
  if (select column_default from information_schema.columns
      where table_schema='public' and table_name='settings' and column_name='service_fee_enabled') = 'true' then
    alter table public.settings alter column service_fee_enabled set default false;
    alter table public.settings alter column service_fee_amount set default 0;
    update public.settings set service_fee_enabled = false, service_fee_amount = 0 where id = 1;
  end if;
end $$;
