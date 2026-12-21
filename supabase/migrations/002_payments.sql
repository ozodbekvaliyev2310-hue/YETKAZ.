-- =====================================================================
-- YETKAZ — onlayn to'lov yordamchi funksiyalari (Click / Payme)
-- Faqat Edge Functions (service_role) chaqiradi.
-- =====================================================================

-- To'lov muvaffaqiyatli: buyurtma do'konga ko'rinadi (AWAITING_PAYMENT → YANGI)
create or replace function payment_mark_paid(p_order bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.payment_status = 'PAID' then return; end if;
  update orders set payment_status = 'PAID',
         status = case when status = 'AWAITING_PAYMENT' then 'YANGI'::order_status else status end
   where id = p_order;
  if o.status = 'AWAITING_PAYMENT' then
    insert into order_events(order_id, status, note) values (p_order, 'YANGI', 'Onlayn to''lov qabul qilindi');
  end if;
  insert into audit_logs(role, text) values ('To''lov', '#' || p_order || ' to''landi (' || o.payment_method || ')');
end $$;

-- To'lov bekor qilindi
create or replace function payment_mark_cancelled(p_order bigint, p_was_paid boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found then return; end if;
  if p_was_paid then
    update orders set payment_status = 'REFUNDED' where id = p_order;
  end if;
  if o.status in ('AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA') then
    update orders set status = 'BEKOR' where id = p_order;
    perform restock_order(p_order);
    insert into order_events(order_id, status, note) values (p_order, 'BEKOR', 'To''lov bekor qilindi');
  end if;
  insert into audit_logs(role, text) values ('To''lov', '#' || p_order || ' to''lovi bekor qilindi');
end $$;

revoke all on function payment_mark_paid, payment_mark_cancelled from public, anon, authenticated;
grant execute on function payment_mark_paid, payment_mark_cancelled to service_role;
