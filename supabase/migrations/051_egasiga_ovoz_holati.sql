-- =====================================================================
-- 051: Do'kon egasi (PRO) ham ko'radi: nechta sotuvchi va kuryer telefoniga yopiq turganda xabar yetadi (faqat son).
-- Oldin bu holat faqat Admin panelida chiqardi. Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.store_alerts() returns json
language sql stable security definer set search_path = public as $$
  with p as (select id, role from profiles where store_id = coalesce(my_boss_store(), (select s.id from stores s join profiles me on me.id = s.owner_id and me.role = 'seller' where s.owner_id = auth.uid()))
                and (role = 'courier' or (role = 'manager' and panel is distinct from 'admin'))),
       ok as (select p.role from p where exists (select 1 from push_devices d where d.user_id = p.id) or exists (select 1 from tg_links l where l.user_id = p.id))
  select json_build_object('seller', (select count(*) from ok where role = 'manager'), 'courier', (select count(*) from ok where role = 'courier'))
$$;
revoke all on function public.store_alerts() from public, anon;
grant execute on function public.store_alerts() to authenticated;
