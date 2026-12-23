-- =====================================================================
-- 024: Katta hajmda ham tez. 023 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   Kim nimani ko'rishi O'ZGARMAYDI. Faqat huquq har qatorga alohida emas, so'rov boshida bir marta aniqlanadi
-- =====================================================================
-- Men xodimi yoki egasi bo'lgan do'konlar (is_store_staff bilan bir xil qoida)
create or replace function my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.id), '{}') from (
    select s.id from stores s where s.owner_id = auth.uid()
    union
    select p.store_id from profiles p where p.id = auth.uid() and p.store_id is not null and p.role in ('seller', 'manager')) x
$$;
-- Kuryer sifatida zakazini ola oladigan do'konlarim (courier_can_take bilan bir xil qoida)
create or replace function my_courier_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id), '{}') from profiles me join stores s
      on s.id = me.store_id or (me.store_id is null and s.region_id = me.region_id and store_needs_platform_courier(s.id))
   where me.id = auth.uid() and me.role = 'courier'
$$;
revoke all on function my_store_ids(), my_courier_store_ids() from public;
grant execute on function my_store_ids(), my_courier_store_ids() to anon, authenticated;

drop policy if exists orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = (select auth.uid())
  or courier_id = (select auth.uid())
  or (select is_admin())
  or (status <> 'AWAITING_PAYMENT' and store_id = any ((select my_store_ids())::uuid[]))
  or (status = 'TAYYOR' and courier_id is null and store_id = any ((select my_courier_store_ids())::uuid[]))
);
drop policy if exists order_costs_read on order_costs;
create policy order_costs_read on order_costs for select using (
  (select is_admin()) or exists (select 1 from orders o where o.id = order_costs.order_id and o.status <> 'AWAITING_PAYMENT' and o.store_id = any ((select my_store_ids())::uuid[]))
);
drop policy if exists inventory_read on inventory_logs;
create policy inventory_read on inventory_logs for select using (store_id = any ((select my_store_ids())::uuid[]) or (select is_admin()));
drop policy if exists audit_read on audit_logs;
create policy audit_read on audit_logs for select using ((select is_admin()));
drop policy if exists products_read on products;
create policy products_read on products for select using (
  (is_active and exists (select 1 from stores s where s.id = products.store_id and s.status = 'APPROVED' and s.plan_paid_until >= now()))
  or store_id = any ((select my_store_ids())::uuid[])
  or (select is_admin())
);
drop policy if exists stores_read on stores;
create policy stores_read on stores for select using (
  (status = 'APPROVED' and plan_paid_until >= now())
  or owner_id = (select auth.uid())
  or (select is_admin())
  or id = (select auth_store_id())
);
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select using (
  id = (select auth.uid())
  or (select is_admin())
  or (store_id is not null and exists (select 1 from stores s where s.id = profiles.store_id and s.owner_id = (select auth.uid())))
);

create index if not exists orders_time_idx on orders(created_at desc);
create index if not exists orders_ready_idx on orders(created_at) where status = 'TAYYOR' and courier_id is null;
create index if not exists orders_refund_idx on orders(created_at desc) where payment_status = 'REFUND_NEEDED';
create index if not exists audit_logs_time_idx on audit_logs(created_at desc);
create index if not exists inventory_logs_time_idx on inventory_logs(store_id, id desc);
