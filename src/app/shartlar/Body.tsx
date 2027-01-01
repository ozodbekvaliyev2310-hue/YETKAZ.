'use client';

import { tf, tj } from '@/lib/i18n';
import { CARDS_MIN, QR_MIN } from '@/lib/rules';
import Link from 'next/link';
import { FeeNote } from '@/components/FeeNote';
import { PlanRuleItems } from '@/components/PlanRules';
import { Legal, LegalLine } from '@/components/Legal';

export function Body() {
  return (
    <Legal title="Foydalanish shartlari" date="01.01.2027">
      <h2>YETKAZGO nima qiladi</h2>
      <p>YETKAZGO mijozni do‘kon bilan bog‘laydi: mahsulotlarni ko‘rsatadi, buyurtmani do‘konga yuboradi va holatini ko‘rsatadi. Mahsulotni do‘kon tayyorlaydi, uning sifati, tarkibi va narxiga do‘kon javob beradi.</p>
      <h2>Buyurtma</h2>
      <ul>
        <li>Ism, telefon va manzil to‘g‘ri yozilishi kerak — kuryer shu bo‘yicha topadi.</li>
        <li>Yetkazish narxini har do‘kon o‘zi belgilaydi. Jami summa buyurtma berishdan oldin ko‘rinadi.</li>
        <li><FeeNote /></li>
        <li>Do‘kon 10 daqiqa ichida javob bermasa, buyurtmani bekor qilasiz. Qabul qilingani bekor bo‘lmaydi: do‘konga qo‘ng‘iroq qiling.</li>
        <li>Tayyor buyurtmani olmasangiz, raqamingiz “soxta” deb belgilanadi. Bir do‘konda 2 marta bo‘lsa, shu do‘kondan buyurtma bera olmaysiz.</li>
        <li>Allergiyangiz bo‘lsa, buyurtmadan oldin do‘konga qo‘ng‘iroq qilib tarkibini so‘rang.</li>
      </ul>
      <h2>To‘lov</h2>
      <p>Naqd pul kuryerga beriladi yoki do‘kon yoqqan bo‘lsa, uning kartasiga o‘tkaziladi. O‘tkazgach, chek rasmini buyurtma sahifasida yuborasiz, do‘kon egasi tekshiradi. Karta orqali to‘langan, lekin bekor bo‘lgan buyurtma bo‘yicha do‘konga yoki bizga yozing.</p>
      <h2>Do‘konlar</h2>
      <ul>
        <li>Ma’lumot, surat va narxlar haqiqiy bo‘lishi kerak.</li>
        <li>Ariza tasdiqlangach do‘kon mijozlarga ko‘rinadi. Bepul yoki to‘langan tarif muddati tugasa, do‘kon muzlaydi: mijozlarga ko‘rinmaydi va panellari ochilmaydi. Ma’lumotlari o‘chmaydi, to‘lov tasdiqlangach qayta ochiladi.</li>
        <PlanRuleItems />
        <li>Bepul va 15 kunlik tarif bitta telefon raqamiga 1 marta beriladi: shulardan biri olinadi. Bepul joylar soni cheklangan. Narxlar va qolgan joylar Tariflar sahifasida yozilgan.</li>
        <li>{tf('Hamma tarifda do‘kon o‘z QR kodini chiqaradi: kamida {0} ta (kirish eshigi va kassa) va har stolga bittadan. 30 va 90 kunlik tarifda yana kamida {1} ta vizitka. Tayyor fayllar saytda bepul, chop etish do‘kon hisobidan.', QR_MIN, CARDS_MIN)}</li>
        <li>Do‘kon sahifasi havolasini do‘kon o‘z Instagram profiliga va Telegram kanaliga qo‘yadi.</li>
        <li>Mahsulot xavfsizligi, ruxsatnoma va soliq majburiyatlari do‘konning zimmasida.</li>
        <li>Yolg‘on ma’lumot yoki mijozga zarar yetkazilsa, do‘kon bloklanadi.</li>
      </ul>
      <h2>Hisob</h2>
      <p>{tj('Parolni hech kimga bermang. Hisobni istalgan payt {0} mumkin. Ma’lumotlaringiz haqida: {1}.', <Link href="/hisobni-ochirish/">o‘chirish</Link>, <Link href="/maxfiylik/">Maxfiylik siyosati</Link>)}</p>
      <h2>Aloqa</h2>
      <LegalLine />
      <p>{tj('Savol, muammo va shikoyatni {0} sahifasidagi chatga yozing.', <Link href="/yordam/#yozish">Yordam va aloqa</Link>)}</p>
    </Legal>
  );
}
