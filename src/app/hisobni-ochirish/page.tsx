import type { Metadata } from 'next';
import Link from 'next/link';
import { Legal } from '@/components/Legal';

export const metadata: Metadata = { title: 'Hisobni o‘chirish — YETKAZ', description: 'YETKAZ hisobini va ma’lumotlarni qanday o‘chirish.' };

export default function DeletePage() {
  return (
    <Legal title="YETKAZ hisobini o‘chirish" date="23.12.2026">
      <h2>Qanday o‘chiriladi</h2>
      <ol>
        <li>Telefon raqamingiz va parolingiz bilan kiring.</li>
        <li>Profil sahifasining eng pastida “Hisobni o‘chirish”ni bosing.</li>
        <li>Parolingizni yozib tasdiqlang. Hisob shu zahoti o‘chadi.</li>
      </ol>
      <Link href="/profile/" className="btn btn-primary">Profilni ochish</Link>
      <h2>Nima o‘chadi</h2>
      <p>Ism, telefon, kirish ma’lumoti, rasm, Telegram bog‘lanishi, saqlangan manzillar va karta raqami. Kafe egasi bo‘lsangiz, kafe va menyu mijozlarga ko‘rinmaydi, jamoangiz kafedan ajratiladi.</p>
      <h2>Nima qoladi</h2>
      <p>Yakunlangan buyurtmalar hisob-kitob va qonun talablari uchun qoladi, lekin hisobingizga bog‘lanmaydi. Yakunlanmagan buyurtma bo‘lsa, avval uni tugatish kerak.</p>
      <h2>Kira olmasangiz yoki hisobingiz bo‘lmasa</h2>
      <p>Hisobsiz buyurtma bergan bo‘lsangiz yoki parolni unutsangiz, telefon raqamingizni yozib so‘rang: Telegram <a href="https://t.me/ozodbekvaliyevv" target="_blank" rel="noopener noreferrer">@ozodbekvaliyevv</a></p>
    </Legal>
  );
}
