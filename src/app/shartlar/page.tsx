import type { Metadata } from 'next';
import Link from 'next/link';
import { FeeNote } from '@/components/FeeNote';
import { Legal } from '@/components/Legal';

export const metadata: Metadata = { title: 'Foydalanish shartlari — YETKAZ', description: 'YETKAZ xizmatidan foydalanish shartlari.' };

export default function TermsPage() {
  return (
    <Legal title="Foydalanish shartlari" date="25.12.2026">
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
        <li>Ariza tasdiqlangach kafe mijozlarga ko‘rinadi. Bepul sinov yoki to‘langan tarif muddati tugasa, ko‘rinmay qoladi, ma’lumotlari o‘chmaydi.</li>
        <li>Bepul sinov bitta telefon raqamiga 1 marta beriladi.</li>
        <li>Taom xavfsizligi, ruxsatnoma va soliq majburiyatlari kafening zimmasida.</li>
        <li>Yolg‘on ma’lumot yoki mijozga zarar yetkazilsa, kafe bloklanadi.</li>
      </ul>
      <h2>Hisob</h2>
      <p>Parolni hech kimga bermang. Hisobni istalgan payt <Link href="/hisobni-ochirish/">o‘chirish</Link> mumkin. Ma’lumotlaringiz haqida: <Link href="/maxfiylik/">Maxfiylik siyosati</Link>.</p>
      <h2>Aloqa</h2>
      <p><Link href="/yordam/">Yordam va aloqa</Link>. Savol va shikoyat: Telegram <a href="https://t.me/ozodbekvaliyevv" target="_blank" rel="noopener noreferrer">@ozodbekvaliyevv</a></p>
    </Legal>
  );
}
