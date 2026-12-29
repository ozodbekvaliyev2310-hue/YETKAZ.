'use client';

import { tf, tj } from '@/lib/i18n';
import { CARDS_MIN, QR_MIN } from '@/lib/rules';
import Link from 'next/link';
import { FeeNote } from '@/components/FeeNote';
import { Legal } from '@/components/Legal';

export function Body() {
  return (
    <Legal title="Foydalanish shartlari" date="28.12.2026">
      <h2>YETKAZ nima qiladi</h2>
      <p>YETKAZ mijozni kafe bilan bog‘laydi: menyuni ko‘rsatadi, buyurtmani kafega yuboradi va holatini ko‘rsatadi. Taomni kafe tayyorlaydi, uning sifati, tarkibi va narxiga kafe javob beradi.</p>
      <h2>Buyurtma</h2>
      <ul>
        <li>Ism, telefon va manzil to‘g‘ri yozilishi kerak — kuryer shu bo‘yicha topadi.</li>
        <li>Yetkazish narxini har kafe o‘zi belgilaydi. Jami summa buyurtma berishdan oldin ko‘rinadi.</li>
        <li><FeeNote /></li>
        <li>Buyurtmani kafe tayyorlashni boshlaguncha bekor qilish mumkin.</li>
        <li>Allergiyangiz bo‘lsa, buyurtmadan oldin kafega qo‘ng‘iroq qilib tarkibini so‘rang.</li>
      </ul>
      <h2>To‘lov</h2>
      <p>Naqd pul kuryerga beriladi yoki kafe yoqqan bo‘lsa, uning kartasiga o‘tkaziladi. Karta orqali to‘langan, lekin bekor bo‘lgan buyurtma bo‘yicha kafega yoki bizga yozing.</p>
      <h2>Kafelar</h2>
      <ul>
        <li>Ma’lumot, surat va narxlar haqiqiy bo‘lishi kerak.</li>
        <li>Ariza tasdiqlangach kafe mijozlarga ko‘rinadi. Sinov yoki to‘langan tarif muddati tugasa, do‘kon muzlaydi: mijozlarga ko‘rinmaydi va panellari ochilmaydi. Ma’lumotlari o‘chmaydi, to‘lov tasdiqlangach qayta ochiladi.</li>
        <li>Sinov (bepul yoki to‘lovli) bitta telefon raqamiga 1 marta beriladi. Bepul joylar soni cheklangan. Narxlar va qolgan joylar Tariflar sahifasida yozilgan.</li>
        <li>{tf('Hamma tarifda do‘kon o‘z QR kodini chiqaradi: kamida {0} ta (kirish eshigi va kassa), har stolga bittadan va kamida {1} ta vizitka. Tayyor fayllar saytda bepul, chop etish do‘kon hisobidan.', QR_MIN, CARDS_MIN)}</li>
        <li>Taom xavfsizligi, ruxsatnoma va soliq majburiyatlari kafening zimmasida.</li>
        <li>Yolg‘on ma’lumot yoki mijozga zarar yetkazilsa, kafe bloklanadi.</li>
      </ul>
      <h2>Hisob</h2>
      <p>{tj('Parolni hech kimga bermang. Hisobni istalgan payt {0} mumkin. Ma’lumotlaringiz haqida: {1}.', <Link href="/hisobni-ochirish/">o‘chirish</Link>, <Link href="/maxfiylik/">Maxfiylik siyosati</Link>)}</p>
      <h2>Aloqa</h2>
      <p>{tj('{0}. Savol va shikoyat: Telegram {1}', <Link href="/yordam/">Yordam va aloqa</Link>, <a href="https://t.me/ozodbekvaliyevv" target="_blank" rel="noopener noreferrer">@ozodbekvaliyevv</a>)}</p>
    </Legal>
  );
}
