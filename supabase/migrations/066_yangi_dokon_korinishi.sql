-- 066 (egasi tanladi, 30-dekabr): yangi do'kon menyusi qatorda 2 tadan ochiladi — taomlar birinchi ekranda. Egasi "Rasm va ko'rinish"da almashtiradi, ochiq do'konlarga tegmaydi
create or replace function public.store_first_layout() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'APPROVED' and old.status is distinct from 'APPROVED' and old.approved_at is null and new.layout is null then new.layout := 'B'; end if;
  return new;
end $$;
revoke all on function public.store_first_layout() from public, anon, authenticated;
