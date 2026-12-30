-- 068 (egasi aytdi, 31-dekabr): oylik narx hammaga doim 199 000. 299 000 va "birinchi 50 ta do'kon" qoidasi olib tashlandi.
-- launch_closed_at to'lgach launch_left() = 0, launch_lock va launch_close (065) hech narsa qilmaydi: narx faqat "7" panelidagi tarifdan olinadi
update public.settings set launch_closed_at = now() where id = 1 and launch_closed_at is null;
update public.settings set full_price = launch_price where id = 1 and full_price is distinct from launch_price;
update public.plans set price = 199000 where id = 'START' and price = 299000;
