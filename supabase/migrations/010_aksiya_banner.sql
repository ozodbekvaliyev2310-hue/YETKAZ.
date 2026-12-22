-- =====================================================================
-- 009 — Kafe aksiya banneri
-- Egasi "Kafe sozlamalari"da qisqa e'lon yozadi (masalan "Bugun osh -20%") va muddatini tanlaydi.
-- Kafe sahifasida banner, kafe kartasida "Aksiya" belgisi; muddat tugasa o'zi ko'rinmay qoladi.
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

alter table stores add column if not exists promo_text text;
alter table stores add column if not exists promo_until timestamptz;

do $$ begin
  alter table stores add constraint stores_promo_text_len
    check (promo_text is null or char_length(btrim(promo_text)) between 3 and 80);
exception when duplicate_object then null;
end $$;

-- Egasi o'zi yozadi (ustun huquqlari qo'shiladi — oldingilari o'zgarmaydi)
grant update (promo_text, promo_until) on stores to authenticated;
