import type { Metadata } from 'next';
import Link from 'next/link';
import { FeeNote } from '@/components/FeeNote';
import { TIcon } from '@/components/Icons';
import { SUPPORT_TG, SUPPORT_TG_URL } from '@/lib/format';

export const metadata: Metadata = { title: 'Yordam va aloqa — YETKAZ', description: 'Buyurtma berish, to‘lov, bekor qilish va kafe ulash bo‘yicha savollarga javoblar. YETKAZ bilan aloqa.' };

const Q = ({ q, children }: { q: string; children: React.ReactNode }) => <details className="faq"><summary>{q}</summary><div>{children}</div></details>;

export default function HelpPage() {
  return (
    <div className="col g-4 help">
      <h1>Yordam va aloqa</h1>
      <section className="card help-tg">
        <div><strong>Savolingiz bormi?</strong><span>Savolingiz bo‘lsa, zakaz bergan do‘koningizga qo‘ng‘iroq qiling, raqami buyurtma sahifasida.</span></div>
        <Link className="btn btn-primary" href="/orders/"><TIcon name="phone" size={18} />Buyurtmalarim</Link>
      </section>

      <section className="card help-list">
        <h2>Buyurtma beruvchiga</h2>
        <Q q="Qanday buyurtma beraman?">Kafeni tanlaysiz, taomlarni savatga qo‘shasiz, ism, telefon va manzilingizni yozasiz. Ro‘yxatdan o‘tish shart emas.</Q>
        <Q q="Qanday to‘layman?">Naqd pulni kuryerga berasiz. Kafe yoqqan bo‘lsa, uning kartasiga o‘tkazsangiz ham bo‘ladi: karta raqami buyurtmadan keyin chiqadi.</Q>
        <Q q="Yetkazish qancha turadi?">Narxni har bir kafe o‘zi belgilaydi. <FeeNote /></Q>
        <Q q="O‘zim olib ketsam bo‘ladimi?">Kafe yoqqan bo‘lsa — ha. Savatda “O‘zim olib ketaman”ni tanlaysiz, yetkazish puli olinmaydi. Taom tayyor bo‘lganda holatida ko‘rinadi.</Q>
        <Q q="Buyurtmam qayerda ekanini qanday bilaman?"><Link href="/orders/">Buyurtmalar</Link> sahifasida holati ko‘rinadi: qabul qilindi, tayyorlanmoqda, kuryerda, yetkazildi. Boshqa telefondan telefon va buyurtma raqami bilan topasiz.</Q>
        <Q q="Buyurtmani bekor qilsam bo‘ladimi?">Ha, kafe tayyorlashni boshlaguncha. Buyurtma sahifasida “Bekor qilish”ni bosasiz.</Q>
        <Q q="Taom noto‘g‘ri keldi yoki kechikdi">Zakaz bergan do‘koningizga qo‘ng‘iroq qiling: raqami buyurtma sahifasida va do‘kon sahifasida turadi.</Q>
      </section>

      <section className="card help-list" id="kafe">
        <h2>Kafe egasiga</h2>
        <p>Savolingiz bo‘lsa Telegramda yozing.</p>
        <a className="btn btn-telegram" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer"><TIcon name="brand-telegram" size={18} />{SUPPORT_TG}</a>
        <Q q="Kafemni qanday qo‘shaman?"><Link href="/pricing/">Tariflar</Link> sahifasidan ariza yuborasiz: nom, manzil, suratlar va yetkazish narxi. Biz ko‘rib chiqib, tasdiqlaymiz.</Q>
        <Q q="Narxi qancha?">Narxlar va bepul sinov muddati <Link href="/pricing/">Tariflar</Link> sahifasida yozilgan.</Q>
        <Q q="Panelga qanday kiraman?"><Link href="/login/">Kafe uchun</Link> bo‘limidan telefon raqamingiz va parolingiz bilan. Raqam bilan PRO panel ochiladi: tushum va karta. Taom va buyurtmalar Sotuvchi panelida, sozlamalar Admin panelida. Ular do‘kon sahifasidagi “Panel” tugmasidan o‘z paroli bilan ochiladi.</Q>
        <Q q="Parolni unutdim">PRO paroli bo‘lsa, yuqoridagi Telegramga yozing: do‘kon egasi ekaningizni tekshirib, vaqtinchalik parol beramiz. Admin parolini egasi o‘z profilida, sotuvchi va kuryernikini Admin panel almashtiradi.</Q>
      </section>

      <section className="card help-list">
        <h2>Biz haqimizda</h2>
        <p>YETKAZ — kafe va oshxonalar o‘z menyusini qo‘yib, buyurtmani to‘g‘ridan-to‘g‘ri qabul qiladigan o‘zbek platformasi. Taomni kafe tayyorlaydi va yetkazadi, biz esa mijozni kafe bilan bog‘laymiz.</p>
        <p>Mas’ul: Ozodbek Valiyev.</p>
        <p><Link href="/shartlar/">Foydalanish shartlari</Link> • <Link href="/maxfiylik/">Maxfiylik siyosati</Link></p>
      </section>
    </div>
  );
}
