-- 061: savatdan keyin "Yoniga nima olasiz?" — qaysi bo'limga qaysi bo'limlar taklif qilinishini sotuvchi belgilaydi
--   stores.pairs: {"Kaboblar": ["Non va somsa", "Ichimliklar"]}; bo'sh (null) — sayt o'zi mosini taklif qiladi (src/lib/pairs.ts)
alter table public.stores add column if not exists pairs jsonb;
grant select (pairs) on public.stores to anon, authenticated;

create or replace function public.store_set_pairs(p_pairs jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  select s.id, s.name into v_id, v_name from stores s
   where s.owner_id = live_uid() or s.id = my_boss_store() or is_store_seller(s.id) limit 1;
  if v_id is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_pairs is not null and (jsonb_typeof(p_pairs) <> 'object' or length(p_pairs::text) > 6000
     or exists (select 1 from jsonb_each(p_pairs) e where length(e.key) not between 1 and 60 or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) > 8)
     or jsonb_path_exists(p_pairs, '$.*[*] ? (@.type() != "string" || @ == "")')) then
    raise exception 'Taklif ro''yxati noto''g''ri yuborildi' using errcode = 'P0001';
  end if;
  update stores set pairs = p_pairs where id = v_id;
  perform log_audit('Do''kon', v_name || ': yoniga taklif o''zgardi');
end $$;
revoke all on function public.store_set_pairs(jsonb) from public, anon;
grant execute on function public.store_set_pairs(jsonb) to authenticated;
