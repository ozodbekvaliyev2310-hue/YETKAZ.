'use client';

import { tj } from '@/lib/i18n';
import Link from 'next/link';
import { Legal } from '@/components/Legal';

export function Body() {
  return (
    <Legal title="YETKAZGO hisobini o‘chirish" date="23.12.2026">
      <h2>Qanday o‘chiriladi</h2>
      <ol>
        <li>Telefon raqamingiz va parolingiz bilan kiring.</li>
        <li>Profil sahifasining eng pastida “Hisobni o‘chirish”ni bosing.</li>
        <li>Parolingizni yozib tasdiqlang. Hisob shu zahoti o‘chadi.</li>
      </ol>
      <Link href="/profile/" className="btn btn-primary">Profilni ochish</Link>
      <h2>Nima o‘chadi</h2>
      <p>Ism, telefon, kirish ma’lumoti, rasm, Telegram bog‘lanishi, saqlangan manzillar va karta raqami. Do‘kon egasi bo‘lsangiz, do‘kon va mahsulotlar mijozlarga ko‘rinmaydi, jamoangiz do‘kondan ajratiladi.</p>
      <h2>Nima qoladi</h2>
      <p>Yakunlangan buyurtmalar hisob-kitob va qonun talablari uchun qoladi, lekin hisobingizga bog‘lanmaydi. Yakunlanmagan buyurtma bo‘lsa, avval uni tugatish kerak.</p>
      <h2>Kira olmasangiz yoki hisobingiz bo‘lmasa</h2>
      <p>{tj('Hisobsiz buyurtma bergan bo‘lsangiz yoki parolni unutsangiz, telefon raqamingizni yozib so‘rang: Telegram {0}', <a href="https://t.me/ozodbekvaliyevv" target="_blank" rel="noopener noreferrer">@ozodbekvaliyevv</a>)}</p>
    </Legal>
  );
}
