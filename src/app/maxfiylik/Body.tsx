'use client';

import { tj } from '@/lib/i18n';
import Link from 'next/link';
import { Legal, LegalLine } from '@/components/Legal';

export function Body() {
  return (
    <Legal title="Maxfiylik siyosati" date="01.01.2027">
      <p>YETKAZGO — do‘kon va oshxonalardan mahsulot yetkazib berish xizmati. Bu yerda qaysi ma’lumotni olishimiz, nima uchun kerakligi va uni qanday o‘chirish yozilgan.</p>
      <h2>Qanday ma’lumot olamiz</h2>
      <ul>
        <li>{tj('{0} ism, telefon, yetkazish manzili va buyurtma tarkibi. Buyurtma uchun hisob ochish kerak emas.', <strong>Mijoz:</strong>)}</li>
        <li>{tj('{0} ism, telefon, do‘kon nomi, manzili, suratlari, mahsulotlari, ish vaqti va yetkazish narxlari. Do‘kon xohlasa, pul o‘tkaziladigan karta raqami. Tarif to‘lovida: chek rasmi, summa, vaqt va kartaning boshi bilan oxirgi 4 raqami. Bepul tarif takror olinmasligi uchun manzil, joylashuv va kartaning qaytarib bo‘lmaydigan izi saqlanadi.', <strong>Do‘kon egasi va sotuvchi:</strong>)}</li>
        <li>{tj('{0} ism, telefon, yosh, hudud, transport turi va bo‘sh vaqti. Arizani faqat siz tanlagan do‘konning administratori va YETKAZGO administratori ko‘radi.', <strong>Kuryer:</strong>)}</li>
        <li>{tj('{0} ism, xabar matni va xohlasangiz telefon. Faqat siz va YETKAZGO administratori ko‘radi.', <strong>YETKAZGO’ga yozganlar:</strong>)}</li>
        <li>{tj('{0} faqat o‘zingiz ulasangiz — bildirishnoma yuborish uchun Telegram raqamli belgisi (ID).', <strong>Telegram:</strong>)}</li>
      </ul>
      <p>Joylashuvingiz (GPS) faqat uyingizni belgilash xaritasini ochganingizda so‘raladi, ruxsat bermasangiz ham buyurtma bera olasiz. Nuqtani buyurtma yetkazilguncha do‘kon va kuryer ko‘radi. Kuryer yetib borib tasdiqlagan joy keyingi buyurtmangiz uchun 1 yil saqlanadi. Xarita va manzil nomi OpenStreetMap xizmatidan olinadi, unga ismingiz va raqamingiz yuborilmaydi. Kuryer yo‘lni Google Maps’da ochadi. Email so‘ramaymiz, reklama kuzatuvchilari ishlatmaymiz.</p>
      <h2>Nima uchun ishlatamiz</h2>
      <ul>
        <li>Buyurtmani do‘konga yetkazish va sizga olib borish uchun.</li>
        <li>Buyurtma holatini ko‘rsatish va bildirishnoma yuborish uchun.</li>
        <li>Do‘kon hisoboti, firibgarlikning oldini olish va nizolarni hal qilish uchun.</li>
      </ul>
      <h2>Soxta buyurtmadan himoya</h2>
      <p>Do‘kon yangi raqamga buyurtmani tasdiqlash uchun qo‘ng‘iroq qiladi va kim, qachon gaplashgani saqlanadi. Kuryer borganda buyurtma soxta chiqsa yoki tayyor buyurtmani olmasangiz, raqam belgilanadi: telefon, ism, buyurtma, sabab va sana qora ro‘yxatda turadi. Bitta do‘kon 2 marta belgilasa, raqam shu do‘konda, 2 ta har xil do‘kon belgilasa, hamma do‘konda bloklanadi.</p>
      <p>Bu ro‘yxatni faqat belgilagan do‘konning administratori (o‘zinikini) va YETKAZGO administratori ko‘radi. Raqamingiz xato bloklangan bo‘lsa, do‘konga qo‘ng‘iroq qiling yoki bizga yozing — chiqaramiz.</p>
      <h2>Kim ko‘radi</h2>
      <p>Ism, telefon va manzilingizni faqat buyurtma bergan do‘koningiz, kuryer va YETKAZGO administratori ko‘radi. Buyurtma tugagach, raqamingiz sotuvchi va kuryerdan yashiriladi: uni do‘kon egasi va administrator ko‘radi. Ma’lumotni sotmaymiz.</p>
      <p>Ma’lumotlar Supabase bulutli bazasida, Yevropadagi (Germaniya) serverda saqlanadi. Sayt va zaxira nusxa Cloudflare’da turadi. Bildirishnomalar o‘zingiz yoqsangiz telefoningizga yoki Telegram orqali boradi. Onlayn to‘lov tanlansa, to‘lov Click yoki Payme sahifasida bo‘ladi — karta ma’lumotingiz bizga kelmaydi.</p>
      <p>Sayt telefoningizda xato bersa, xato matni, sahifa nomi va telefon turi bizga yuboriladi. Ismingiz, raqamingiz va manzilingiz yuborilmaydi. Bu yozuv 30 kunda o‘chadi.</p>
      <p>Saytga nechta odam kirganini Cloudflare Web Analytics hisoblaydi. U cookie ishlatmaydi, ism, raqam va buyurtmangiz yuborilmaydi.</p>
      <h2>Qancha saqlaymiz</h2>
      <ul>
        <li>O‘tkazma cheki rasmi: uni faqat do‘kon egasi va administrator ko‘radi, 60 kundan keyin o‘chadi.</li>
        <li>Buyurtmadagi ism, telefon va manzil: 1 yil. Keyin o‘zi o‘chadi, do‘kon hisoboti uchun faqat summasi va mahsulotlari qoladi.</li>
        <li>Kuryer arizasi va qora ro‘yxatdagi raqam: 1 yil.</li>
        <li>Bazaning zaxira nusxasi: 14 kun.</li>
        <li>Do‘kon va xodim hisobi: o‘chirguningizcha.</li>
      </ul>
      <h2>Telefoningizda nima saqlanadi</h2>
      <p>Savat, manzil, tanlangan til, buyurtmalaringiz ro‘yxati, oxirgi ochgan sahifangiz va yozib tugatmagan ma’lumotlaringiz shu qurilmaning o‘zida turadi. Parol saqlanmaydi (yangi do‘kon parollari egasi “Saqlab oldim” deguncha turadi). Brauzer yoki ilova ma’lumotlarini tozalasangiz, ular o‘chadi.</p>
      <h2>O‘chirish va o‘zgartirish</h2>
      <p>{tj('Hisobingizni istalgan payt o‘zingiz o‘chirasiz: {0}. Yakunlangan buyurtmalar hisob-kitob va qonun talablari uchun qoladi. Bepul yoki 15 kunlik tarif olgan do‘kon raqami ham qoladi: ular bitta raqamga 1 marta beriladi.', <Link href="/hisobni-ochirish/">Hisobni o‘chirish</Link>)}</p>
      <p>Hisobsiz buyurtma bergan bo‘lsangiz, ma’lumotingizni ko‘rish, tuzatish yoki o‘chirishni bizga yozib so‘rang.</p>
      <h2>Aloqa</h2>
      <LegalLine />
      <p>{tj('Mas’ul: Ozodbek Valiyev. Savolingizni {0} sahifasidagi chatga yozing.', <Link href="/yordam/#yozish">Yordam va aloqa</Link>)}</p>
    </Legal>
  );
}
