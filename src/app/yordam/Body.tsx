'use client';

import { tj } from '@/lib/i18n';
import Link from 'next/link';
import { HelpChat } from '@/components/HelpChat';
import { FeeNote } from '@/components/FeeNote';
import { TIcon } from '@/components/Icons';
import { SUPPORT_PHONE, SUPPORT_TG, SUPPORT_TG_URL, prettyPhone } from '@/lib/format';

const Q = ({ q, children }: { q: string; children: React.ReactNode }) => <details className="faq"><summary>{q}</summary><div>{children}</div></details>;

export function Body() {
  return (
    <div className="col g-4 help">
      <h1>Yordam va aloqa</h1>
      <a className="card help-tel" href={'tel:' + SUPPORT_PHONE}><span><TIcon name="phone" size={22} sw={2} /></span><div><strong className="tabular" data-raw="">{prettyPhone(SUPPORT_PHONE)}</strong><small>YETKAZGO telefoni</small></div></a>
      <HelpChat />
      <section className="card help-tg">
        <div><strong>Zakaz bo‘yicha savolmi?</strong><span>Zakaz bergan do‘koningizga qo‘ng‘iroq qiling, raqami buyurtma sahifasida.</span></div>
        <Link className="btn btn-primary" href="/orders/">{tj('{0}Buyurtmalarim', <TIcon name="phone" size={18} />)}</Link>
      </section>

      <section className="card help-list">
        <h2>Buyurtma beruvchiga</h2>
        <Q q="Qanday buyurtma beraman?">Do‘konni tanlaysiz, mahsulotlarni savatga qo‘shasiz, ism, telefon va manzilingizni yozasiz. Ro‘yxatdan o‘tish shart emas.</Q>
        <Q q="Qanday to‘layman?">Naqd pulni kuryerga berasiz. Do‘kon yoqqan bo‘lsa, uning kartasiga o‘tkazsangiz ham bo‘ladi: karta raqami do‘kon buyurtmani qabul qilgach chiqadi. O‘tkazgach “Pulni o‘tkazdim”ni bosing: buyurtma yopilsa, pulni do‘kon qaytaradi.</Q>
        <Q q="Yetkazish qancha turadi?">{tj('Narxni har bir do‘kon o‘zi belgilaydi. {0}', <FeeNote />)}</Q>
        <Q q="O‘zim olib ketsam bo‘ladimi?">Do‘kon yoqqan bo‘lsa — ha. Savatda “O‘zim olib ketaman”ni tanlaysiz, yetkazish puli olinmaydi. Buyurtma tayyor bo‘lganda holatida ko‘rinadi.</Q>
        <Q q="Buyurtmam qayerda ekanini qanday bilaman?">{tj('{0} sahifasida holati ko‘rinadi: qabul qilindi, tayyorlanmoqda, kuryerda, yetkazildi. Boshqa telefondan telefon va buyurtma raqami bilan topasiz.', <Link href="/orders/">Buyurtmalar</Link>)}</Q>
        <Q q="Buyurtmani bekor qilsam bo‘ladimi?">Do‘kon 10 daqiqa ichida javob bermasa, buyurtma sahifasida “Bekor qilish” chiqadi. Qabul qilingan buyurtma bekor bo‘lmaydi: do‘konga qo‘ng‘iroq qiling.</Q>
        <Q q="Buyurtma noto‘g‘ri keldi yoki kechikdi">Zakaz bergan do‘koningizga qo‘ng‘iroq qiling: raqami buyurtma sahifasida va do‘kon sahifasida turadi.</Q>
      </section>

      <section className="card help-list" id="kafe">
        <h2>Do‘kon egasiga</h2>
        <p>Savolingiz bo‘lsa Telegramda yozing.</p>
        <a className="btn btn-telegram" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer"><TIcon name="brand-telegram" size={18} />{SUPPORT_TG}</a>
        <Q q="Do‘konimni qanday qo‘shaman?">{tj('{0} sahifasidan ariza yuborasiz: nom, manzil, suratlar va yetkazish narxi. Biz ko‘rib chiqib, tasdiqlaymiz.', <Link href="/pricing/">Tariflar</Link>)}</Q>
        <Q q="Narxi qancha?">{tj('Narxlar va sinov muddati {0} sahifasida yozilgan.', <Link href="/pricing/">Tariflar</Link>)}</Q>
        <Q q="Panelga qanday kiraman?">{tj('{0} bo‘limidan telefon raqamingiz va parolingiz bilan. Egasi paneli ochiladi: do‘kon ma’lumoti, tushum va zakazlar. Sotuvchi (mahsulot joylaydi) va kuryer (zakazni qabul qiladi, yetkazadi) do‘kon sahifasidagi “Panel” tugmasidan o‘z paroli bilan kiradi.', <Link href="/login/">Do‘kon uchun</Link>)}</Q>
        <Q q="Parolni unutdim">Egasining paroli bo‘lsa, yuqoridagi Telegramga yozing: do‘kon egasi ekaningizni tekshirib, vaqtinchalik parol beramiz. Sotuvchi va kuryer parolini egasi o‘z panelida, “Do‘kon” → “Parollar”da almashtiradi.</Q>
      </section>

      <section className="card help-list">
        <h2>Biz haqimizda</h2>
        <p>YETKAZGO — do‘kon va oshxonalar o‘z mahsulotlarini qo‘yib, buyurtmani to‘g‘ridan-to‘g‘ri qabul qiladigan o‘zbek platformasi. Mahsulotni do‘kon tayyorlaydi va yetkazadi, biz esa mijozni do‘kon bilan bog‘laymiz.</p>
        <p>Mas’ul: Ozodbek Valiyev.</p>
        <p><Link href="/shartlar/">Foydalanish shartlari</Link> • <Link href="/maxfiylik/">Maxfiylik siyosati</Link></p>
      </section>
    </div>
  );
}
