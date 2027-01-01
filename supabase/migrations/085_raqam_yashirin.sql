-- 085 (1-yanvar 2027): mijoz raqami to'g'ridan-to'g'ri so'rov bilan ham o'qilmaydi. Panel uni order_phones() dan oladi: faol zakazda ishlayotganlar, tugagach faqat egasi.
revoke select (customer_phone) on orders from anon, authenticated;
