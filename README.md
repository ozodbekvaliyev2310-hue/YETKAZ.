# YETKAZGO — Har bir do‘kon — bitta platformada

## 🔗 Jonli ko‘rinish (ishlaydigan demo)

**https://ozodbekvaliyev2310-hue.github.io/YETKAZ./**

Ro‘yxatdan o‘tmasdan ham buyurtma berish mumkin. Do‘kon egasi, kuryer va xodim **Kirish → Ro‘yxatdan o‘tish** orqali hisob ochib, parolini o‘zi qo‘yadi. Admin: sahifa pastidagi **7** — birinchi kirishda parolni o‘zingiz qo‘yasiz.
Demo’da baza brauzerning o‘zida ishlaydi — har bir tashrifchida ma’lumotlar alohida. Demo fayllari `gh-pages` tarmog‘ida.


Mahalliy do‘konlardan yetkazib berish platformasi: mijoz, sotuvchi, menejer, kuryer, Pro Admin va Super Admin.
Sayt telefon va noutbukda ishlaydi, keyinchalik shu kod Android va iOS ilovaga o‘raladi.

**Texnologiya:** Next.js 16 (statik eksport) + Supabase (PostgreSQL, Auth, Realtime, Storage, Edge Functions) + OpenStreetMap (Leaflet).

---

## 1. Papka tuzilmasi

```
yetkaz/
├── supabase/
│   ├── migrations/
│   │   ├── 001_schema.sql      ← jadvallar, xavfsizlik (RLS), biznes funksiyalar
│   │   ├── 002_payments.sql    ← to‘lov yordamchi funksiyalari
│   │   ├── 003_seed.sql        ← 14 hudud, tariflar
│   │   └── 004_hududlar_mfy.sql ← 210 tuman/shahar va ~9 800 mahalla (MFY)
│   └── functions/
│       ├── plan-reminders/     ← obuna tugashidan 1 kun oldin Telegram eslatma
│       ├── daily-report/       ← do‘kon egasiga har kechki hisobot (Telegram)
│       ├── notify/             ← yangi buyurtma (do‘konga), tayyor (kuryerga), holat (mijozga) Telegram xabari
│       ├── payme/index.ts      ← Payme Merchant API
│       └── click/index.ts      ← Click Prepare/Complete
├── src/
│   ├── app/                    ← sahifalar: /, /store, /cart, /orders, /pricing, /panel, /login, /profile
│   ├── components/             ← Header, kartalar, panel bo‘limlari
│   └── lib/                    ← Supabase ulanishi, hisob-kitob, geolokatsiya
├── public/                     ← ikonka va PWA manifest
├── .env.example
└── package.json
```

---

## 2. Ishga tushirish (tartib bilan, bir marta)

**A. Baza**
1. https://supabase.com → **New project**. Database parolini o‘zingizda saqlang.
2. **SQL Editor → New query** → `supabase/ORNATISH/1_asosiy.sql` ni to‘liq joylashtiring → **Run**.
3. Yangi so‘rovda `supabase/ORNATISH/2_mahallalar.sql` → **Run**. Ikkala faylni qayta ishga tushirsa ham zarar qilmaydi.
   **Telefondan osoni:** 2 va 3-qadam o‘rniga `supabase/ORNATISH/0_hammasi_telefondan.sql` (qisqa) ni qo‘yib **Run** — katta fayllarni o‘zi yuklaydi va natijani tekshirib ko‘rsatadi.
4. **Authentication → Sign In / Providers → Email**: yoqilgan bo‘lsin, **Confirm email** ni **o‘chiring** — majburiy. Odamlar telefon raqami bilan kiradi, email yozmaydi (18–20 va 21-bo‘lim).
5. **Authentication → URL Configuration**: Site URL — saytingiz manzili; Redirect URLs — `https://SAYTINGIZ/**`.

**B. Sayt (Vercel)**
1. GitHub repo’ni import qilib, **Deploy** bosing. Baza manzili va ochiq kaliti `.env.production` da turibdi, sayt manzilini Vercel’ning o‘zi beradi. Boshqa baza yoki domen kerak bo‘lsa, Environment Variables (ular ustun turadi):
   - `NEXT_PUBLIC_SUPABASE_URL` — Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — `anon public` (yoki `publishable`) kalit. **`service_role` / `sb_secret_` emas!**
   - `NEXT_PUBLIC_SITE_URL` — `https://SAYTINGIZ`
   - `NEXT_PUBLIC_ADMIN_EMAIL` — admin emailingiz (ixtiyoriy)
2. **Deploy**. Sozlama xato bo‘lsa, build to‘xtab sababini yozadi.

**C. Super Admin (siz)**
1. Supabase → **Authentication → Users → Add user → Create new user**: email va parolni o‘zingiz yozing, **Auto Confirm User** belgilansin.
2. **SQL Editor** da (emailni almashtiring):

```sql
update profiles set role = 'super_admin', full_name = 'Ozodbek Valiyev' where email = 'sizning@email.uz';
```

3. Saytda eng pastdagi **7** → parol (`NEXT_PUBLIC_ADMIN_EMAIL` qo‘yilmagan bo‘lsa, login ham) → Arizalar. Email faqat sizning admin hisobingizda bor, boshqa hech kim yozmaydi.

**D. Sinov:** boshqa telefonda Do‘kon uchun → Do‘kon ochish → parol qo‘yib ariza yuboradi → siz tasdiqlaysiz → panel ochiladi → mahsulot qo‘shadi → uchinchi telefondan buyurtma.

---

## 3. Lokal ishga tushirish

```bash
npm install
cp .env.example .env.local     # ichiga Supabase URL va anon key ni yozing
npm run dev                    # http://localhost:3000
```

Super Admin yaratish — 2-bo‘lim, C.

---

## 4. Rollar qanday ishlaydi

| Rol | Kim beradi | Nima qila oladi |
|---|---|---|
| Mehmon | Hech narsa kerak emas | Ro‘yxatdan o‘tmasdan buyurtma beradi: ism, telefon, viloyat, tuman, MFY, manzil. Havola yoki telefon + buyurtma raqami orqali kuzatadi |
| Mijoz | Ixtiyoriy, 6 bosqichli ro‘yxatdan o‘tish (rasm bilan) | Ma’lumotlari avtomatik to‘ldiriladi, barcha buyurtmalari bitta joyda |
| Sotuvchi | Super Admin do‘kon arizasini tasdiqlaganda avtomatik | Buyurtmalar, mahsulotlar, xodimlar, do‘kon sozlamalari, hisobot |
| Menejer | Do‘kon egasi “Jamoa” bo‘limida taklif kodi beradi, odam o‘zi ro‘yxatdan o‘tadi | Buyurtmalar va mahsulotlar |
| Kuryer | Do‘kon egasi “Jamoa”da kod beradi (faqat o‘sha do‘kon) yoki Super Admin arizani qabul qiladi (platforma kuryeri, hududi bo‘yicha) | Tayyor buyurtmalarni oladi; Telegramda xabar oladi |
| Pro Admin | Super Admin | Moliyaviy tahlil, do‘konlar, buyurtmalar (faqat ko‘rish) |
| Super Admin | SQL orqali (yuqorida) | Hammasi: moderatsiya (ariza ko‘rish), rollar, tariflar, xizmat haqi, QR kodlar, MFY ro‘yxati |

**MFY ro‘yxati:** Super Admin → Panel → “MFY ro‘yxati” bo‘limida tuman tanlab, mahalla nomlarini har birini yangi qatorga yozib qo‘shadi. Mijozga ro‘yxat chiqadi; ro‘yxatda bo‘lmasa, o‘zi yozadi.

**Buyurtmani kuzatish:** buyurtmadan keyin mijoz `/track/?t=...` sahifasiga o‘tadi (havola qurilmada saqlanadi). Boshqa qurilmadan: “Buyurtmalar” → telefon raqami + buyurtma raqami. Spamdan himoya: bitta raqamda 3 tadan ortiq faol buyurtma va soatiga 10 tadan ortiq urinish bo‘lmaydi.

**Do‘kon ulash jarayoni (4 bosqich, /pricing → “Ulanish”):**
1. Do‘kon va aloqa — tarif, nomi, turi, egasining ism-familiyasi, telefon.
2. Manzil va yetkazish — viloyat, tuman/shahar, mahalla (MFY), ko‘cha/uy va mo‘ljal; ish vaqti (ochiladi/yopiladi, har kuni bir xil) va
   **yetkazish narxi** (0 — bepul). Do‘kon o‘z tumani bo‘ylab yetkazadi. Eng kam buyurtma 0, tayyorlash ~25 daqiqa.
   Dam olish kunlari, tushlik, tungi smena, boshqa tumanlar va ularning narxi, “necha so‘mdan bepul”, eng kam buyurtma —
   keyin panelda **“Do‘kon sozlamalari”**da o‘zgartiriladi (platforma narx qo‘ymaydi, har do‘kon o‘zi belgilaydi).
3. Suratlar va yuborish — **do‘kon kirish surati** (majburiy: eshik va peshtaxta, nomi ko‘rinsin), muqova (majburiy), logo (ixtiyoriy) va rozilik.
   Guvohnoma talab qilinmaydi. Kirish surati do‘kon sahifasida **“Do‘kon kirishi”** kartasida hammaga ko‘rinadi (manzil, mo‘ljal,
   kattalashtirish, “Xaritada”) va kuryerning buyurtma kartasida chiqadi — do‘konni tez topadi.

Yuborilgach do‘kon egasiga **ariza raqami** (masalan `#A1B2C3`) va to‘lov kartasi chiqadi. “Chekni Telegramda yuborish” tugmasi
@ozodbekvaliyevv bilan chatni **tayyor xabar** bilan ochadi (ariza raqami, do‘kon, tarif, summa, telefon); xabar nusxalanadi ham —
eski Telegram ilovasida matn chiqmasa, joylashtirish kifoya.

Super Admin “Moderatsiya”da **Ko‘rish** tugmasi bilan arizani to‘liq tekshiradi (kirish surati va muqova, manzilni xaritada qidirish havolasi, jadval, yetkazish tumanlari va narxlari), so‘ng tasdiqlab, necha oy to‘langanini belgilaydi. Tarif muddati tugasa, do‘kon avtomatik yashiriladi.
Server (place_order) har buyurtmada jadval, shu do‘konning yetkazish narxi (mijoz tumani bo‘yicha, bepul chegarasi bilan) va eng kam summani **qayta tekshiradi** — brauzerda o‘zgartirib aldab bo‘lmaydi.

**Buyurtma holatlari (qat’iy ketma-ketlik, serverda tekshiriladi):**
`Yangi → Tasdiqlandi → Tayyorlanmoqda → Tayyor → Yo‘lda → Yetkazildi`
Do‘kon dastlabki 3 bosqichda rad eta oladi, mijoz “Yangi” va “Tasdiqlandi”da bekor qila oladi — zaxira avtomatik qaytadi.

**Xavfsizlik:** narx, chegirma, yetkazish haqi, masofa va zaxira faqat serverda (`place_order`) hisoblanadi — brauzerdan o‘zgartirib bo‘lmaydi. Tannarx mijozlarga ko‘rinmaydi.

---

## 5. Internetga chiqarish (serverga qo‘yish)

1. Loyihani GitHub’ga yuklang (`.env.local` yuklanmaydi — `.gitignore` da bor).
2. https://vercel.com → **Add New → Project** → reponi tanlang.
3. **Environment Variables** ga `.env.example` dagi qiymatlarni kiriting. Majburiy uchtasi:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (**faqat anon public**), `NEXT_PUBLIC_SITE_URL` (haqiqiy domen, `https://...`).
4. **Deploy**. Domen ulash: Vercel → Settings → Domains.
5. Supabase’da **Authentication → URL Configuration → Site URL** ni shu domenga almashtiring.

**Himoya:** `npm run build` avval `scripts/check-env.mjs` ni ishga tushiradi. Sozlama yetishmasa yoki
`service_role` kaliti adashib qo‘yilgan bo‘lsa, build to‘xtaydi — buzuq sayt serverga chiqmaydi.
Kesh va xavfsizlik sarlavhalari: `vercel.json` (Vercel) va `public/_headers` (Netlify / Cloudflare Pages).

Boshqa hosting: `npm run build` → hosil bo‘lgan `out/` papkani istalgan statik hostingga yuklang.

### QR kodlar
Har bir do‘konning o‘z QR kodi bor: **Super Admin → Moderatsiya** jadvalida har qatorda kichik QR turadi
(sotuvchi ham o‘z panelida “QR kod” tugmasini ko‘radi). QR do‘konning doimiy manziliga olib boradi:
`NEXT_PUBLIC_SITE_URL/store/?slug=<do‘kon>`. Shuning uchun **domen bir marta to‘g‘ri qo‘yilishi shart** —
keyin QR chop etilgach o‘zgarmaydi, do‘kon nomi o‘zgarsa ham ishlayveradi.
“Stol uchun chop etish kartasi” — 1200×1600 PNG (nom + QR + ko‘rsatma).

### Rasmlar (100 000+ rasmga tayyor)
- Rasm brauzerda kesiladi va siqiladi: mahsulot ≤ 800 px va **≤ 150 KB**, muqova ≤ 1400 px va **≤ 260 KB**, profil ≤ 40 KB.
  Telefondagi 5–10 MB surat ham shu chegaraga tushadi.
- Supabase omborida har fayl uchun **1 MB** chegara va faqat `webp / jpeg / png` (SQL’da o‘rnatilgan) — katta fayl umuman qabul qilinmaydi.
- Fayllar `<do‘kon>/<YYYY-MM>/<uuid>.webp` ko‘rinishida saqlanadi, 1 yil keshlanadi.
- Rasm almashtirilsa, mahsulot o‘chirilsa yoki oyna bekor qilinsa — eski fayl ombordan **o‘chiriladi** (keraksiz fayl yig‘ilmaydi).
- Menyuda 48 tadan ko‘rsatiladi (“Yana ko‘rsatish”), rasmlar ekranga yaqinlashganda yuklanadi.
- Hisob: 100 000 mahsulot rasmi × ≤150 KB ≈ **15 GB gacha**. Supabase bepul tarifida 1 GB fayl ombori bor —
  shuning uchun real ishga tushirishda **Pro** tarif kerak (100 GB ombor). Narxlarni supabase.com/pricing da tekshiring.

### Promokodlar
Promokodni **har bir do‘kon egasi o‘zi** yaratadi: Sotuvchi paneli → **Promokodlar** (kod, %, min. summa, necha marta, tugash sanasi).
Kod faqat o‘sha do‘kon buyurtmalariga amal qiladi, bitta do‘konda ko‘pi bilan 30 ta. Admin panelda promokod bo‘limi yo‘q.

---

## 6. Onlayn to‘lov (ixtiyoriy)

`.env` da Payme/Click ID bo‘sh bo‘lsa, savatda faqat **Naqd pul** chiqadi. Ulash uchun Payme/Click bilan merchant shartnoma kerak.

```bash
npm i -g supabase
supabase login
supabase link --project-ref <PROJECT_REF>

# Payme
supabase secrets set PAYME_KEY=<kassa_kaliti>
supabase functions deploy payme --no-verify-jwt
# Payme kabinetida endpoint: https://<PROJECT_REF>.supabase.co/functions/v1/payme
# Hisob maydoni nomi: order_id

# Click
supabase secrets set CLICK_SECRET_KEY=<secret> CLICK_SERVICE_ID=<service_id>
supabase functions deploy click --no-verify-jwt
# Click kabinetida Prepare va Complete URL: https://<PROJECT_REF>.supabase.co/functions/v1/click
```

Keyin Vercel’da `NEXT_PUBLIC_PAYME_MERCHANT_ID`, `NEXT_PUBLIC_CLICK_SERVICE_ID`, `NEXT_PUBLIC_CLICK_MERCHANT_ID` ni to‘ldirib qayta deploy qiling.

Onlayn to‘lovli buyurtma to‘lov tasdiqlangunicha do‘konga ko‘rinmaydi. To‘langan buyurtma bekor bo‘lsa, Super Admin “Buyurtmalar → Qaytarish kerak” bo‘limida ko‘radi va pul qaytarilgach belgilaydi.

> Payme/Click fiskal chek (OFD, MXIK kodlari) talab qilsa, buni ularning menejeri bilan aniqlang — bu kodga qo‘shimcha maydon sifatida qo‘shiladi.

---

## 7. Android va iOS ilova

Tayyor loyiha: `mobile/` papkasi (Capacitor 9: `android/`, `ios/`, belgi va ochilish rasmi ichida). Ilova ID: `uz.yetkaz.app` — do‘konga birinchi yuklagandan keyin o‘zgarmaydi.

**Avval:** Supabase ulangan, sayt domenida ishlab turgan bo‘lsin.

**Sinov APK (kompyutersiz):** GitHub → repo → Settings → Secrets and variables → Actions → **Variables** ga `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` ni qo‘shing. Keyin Actions → **Android ilova** → Run workflow. Tugagach `yetkaz-sinov-apk` faylini yuklab, Android telefonga o‘rnating.

**Play Market / App Store fayli (kompyuterda, Node.js 24+):**

```bash
npm ci && cd mobile && npm ci
npm run android   # Android Studio → Build → Generate Signed Bundle (.aab) → Play Console
npm run ios       # faqat Mac + Xcode → Archive → App Store Connect
```

**Do‘konlar so‘raydigan havolalar:** maxfiylik — `/maxfiylik/`, shartlar — `/shartlar/`, hisobni o‘chirish — `/hisobni-ochirish/`. Ilova ichida: Profil → “Hisobni o‘chirish”.

**Tekshiruvchiga** do‘kon egasi uchun sinov raqami va parolini bering, bitta faol sinov do‘koni tursin.

**Xavf:** Apple oddiy saytni o‘ragan ilovani (4.2-band) yoki ilova ichidagi tarifni o‘z to‘lov tizimisiz sotishni (3.1-band) rad etishi mumkin.

---

## 8. Muhim eslatmalar

- **Manzil aniqlash** (Nominatim) sekundiga 1 so‘rov bilan cheklangan — kod buni hisobga oladi.
- **Real vaqt:** buyurtma holati, yangi buyurtma signali va kuryer joylashuvi Supabase Realtime orqali; uzilsa panel har daqiqada o‘zi yangilanadi.
- **Ovozli signal** brauzer qoidasiga ko‘ra sahifada bir marta biror tugma bosilgandan keyin ishlaydi.

---

## 10. Telegram bot (034)
1. Telegram’da **@BotFather** → `/newbot` → bot nomi va username (oxiri `bot`).
2. Kalitni Supabase → Edge Functions → Secrets ga `TELEGRAM_BOT_TOKEN` nomi bilan qo‘ying. Boshqa joyga, chatga va kodga yozmang.
3. Tamom: 5 daqiqa ichida bot o‘zi ulanadi (`yetkaz-bot` jadvali → `admin-bot` `setup`), saytda “Telegramni ulash” tugmalari chiqadi. `/setdomain`, Vercel sozlamasi va `CRON_SECRET` kerak emas.

Ulash: panelda “Telegramni ulash” → Telegram → **Start**. Bitta Telegram bir nechta panelga, bitta panel 5 tagacha Telegramga ulanadi. Panel paroli almashsa, unga ulangan Telegramlar uziladi. Botda: `/holat`, `/stop`.

## 11. To‘lov usullari
- **Naqd pul** — kuryerga.
- **Do‘kon kartasiga o‘tkazma** — do‘kon egasi “Do‘kon sozlamalari → Kartaga o‘tkazma”da karta raqami va egasini kiritadi. Karta kiritilmagan do‘konda bu usul yopiq. Karta faqat o‘sha buyurtma egasiga, buyurtmadan keyin kuzatish sahifasida ko‘rsatiladi (umumiy ro‘yxatda ko‘rinmaydi).
- **Payme / Click** — merchant ID (`NEXT_PUBLIC_PAYME_MERCHANT_ID`, `NEXT_PUBLIC_CLICK_SERVICE_ID` + `NEXT_PUBLIC_CLICK_MERCHANT_ID`) to‘ldirilsa, savatda avtomatik chiqadi; bo‘sh bo‘lsa umuman ko‘rinmaydi. Mijoz to‘lagach buyurtma “To‘lov kutilmoqda”dan “Yangi”ga o‘tadi va do‘konga shundan keyingina ko‘rinadi.

## 12. Tariflar va obuna eslatmasi

**Tariflar** (`003_seed.sql`, narxni Super Admin → Sozlamalar → Tariflar’da o‘zgartirsa bo‘ladi):

| Tarif | Narx | Taom | Muddat |
|---|---|---|---|
| Bepul sinov — 7 kun | bepul | 100 ta | birinchi **5 ta** do‘konga, tasdiqlangandan 7 kun (048) |
| Sinov — 15 kun | 77 000 so‘m | 100 ta | bepul joylar tugagach ochiladi, tasdiqlangandan 15 kun (048) |
| Oylik | 199 000 so‘m / oy | 100 ta (narx oshmaydi) | har oy |
| Individual | kelishiladi | kelishiladi | Telegram: @ozodbekvaliyevv |

- Do‘kon egasi arizada sinov yoki “Oylik”ni tanlaydi. Sinov (bepuli ham, pullisi ham) bitta raqamga **1 marta**: 7 kun ishlatgan do‘kon 15 kunlikni ololmaydi. Individual — “Telegramda yozish” tugmasi orqali.
- Super Admin → Do‘konlar: **Tasdiqlash** (bepul sinov → +7 kun, 77 000 lik sinov → chekdan keyin +15 kun, oylik → +N oy). Sinovdan keyin “To‘lov qildi — uzaytirish” do‘konni o‘zi **Oylik**ka o‘tkazadi.
  Individual tanlansa, kelishilgan oylik narx va mahsulot limiti so‘raladi.
- Muddat tugasa do‘kon mijozlarga avtomatik ko‘rinmay qoladi.

**Eslatma — tarif tugashidan 1 kun oldin:**
- **Saytda:** do‘kon egasi va xodimlari paneli tepasida qizil yozuv: *“Obunani uzaytiring — tarif ertaga soat 20:21 da tugaydi. To‘lov: @ozodbekvaliyevv”* (3 kun qolganda sariq ogohlantirish).
- **Telegramda:** panelda yoki Profil sahifasida **“Telegramni ulash”**ni bosgan har bir xodimga bot xabar yuboradi. 
  Har bir muddat uchun bitta xabar; muddat uzaytirilsa, keyingi safar yana eslatadi.

Yoqish: 27-bo‘lim (hammasi birga, bir marta).

## 13. Buyurtma bildirishnomalari

To‘liq jadval va yoqish — 27-bo‘lim.

## 14. Do‘kon ochish: ariza → to‘lov → panel

**Admin panelga tez kirish:** saytning eng pastida “Hamkorlik uchun: **7** Telegram @ozodbekvaliyevv”. **7** ni bosing → parol → **Arizalar** ochiladi.
Parol — Super Admin hisobingizning o‘z paroli (Supabase tekshiradi, kodda saqlanmaydi). Vercel’da `NEXT_PUBLIC_ADMIN_EMAIL` ga admin emailingizni yozsangiz, faqat parol so‘raladi.
5 marta xato kiritilsa 1 daqiqa kutiladi. Parolni o‘zgartirish: Profil → “Yangi parol”.


1. Do‘kon egasi **Tariflar → Ulanish** (yoki “Sinovdan boshlash”) orqali 4 bosqichli arizani yuboradi.
2. Yuborilgandan keyin unga **ariza raqami** (`#A1B2C3`) va **to‘lov kartasi** ko‘rsatiladi. “Chekni Telegramda yuborish” —
   @ozodbekvaliyevv bilan chat tayyor xabar bilan ochiladi. Karta raqami `src/lib/format.ts` → `PLATFORM_CARD` da.
3. Tasdiqlashning ikki yo‘li (ikkalasi bir xil ishlaydi):
   - **Telegram’da bir bosish** — bot sizga *“🆕 Yangi do‘kon arizasi #A1B2C3”* xabarini **✅ Tasdiqlash / ❌ Rad etish** tugmalari bilan yuboradi.
     Chek kelgach ✅ ni bosing. Rad etish ikki bosqichli (tasodifan bosilmaydi). Sozlash — 15-bo‘lim.
   - **Admin panel → Arizalar** — ariza raqami, nom yoki telefon bo‘yicha qidiring → **“To‘lov qabul qilindi — tasdiqlash”**.
   Tasdiqlangan zahoti do‘kon **ishga tushadi**: bepul sinovda +7 kun, oylikda +1 oy (paneldan 2–12 oy ham tanlash mumkin),
   mijozlarga ko‘rinadi, egasining paneli ochiladi, egasiga Telegram’da *“🎉 Do‘kon ishga tushdi”* xabari ketadi (Telegram ulagan bo‘lsa).
4. Do‘kon egasi panelga kirganda **“Panelingiz ochildi”** kartasi: panelga kirish parolini o‘zi qo‘yadi (kamida 8 belgi, harf va raqam)
   Parol qo‘yilguncha panel ochilmaydi.

## 15. Arizani Telegram’dan tasdiqlash

Yoqish — 27-bo‘lim. Keyin Super Admin hisobingiz bilan kiring → Profil → **“Telegramni ulash”**.
Yangi ariza kelganda bot **✅ Tasdiqlash / ❌ Rad etish** tugmalari bilan yozadi. Tugmani faqat Telegram’i ulangan Super Admin bosa oladi. Bir ariza ikki marta tasdiqlanmaydi.

## 16. Do‘kon egasiga kunlik hisobot (Telegram)

Har kech **23:50** da (Toshkent) Telegramni ulagan do‘kon egasi va sotuvchilariga keladi (menejerlarga emas):
*“📊 Navbahor — 22-dekabr hisoboti: ✅ Yetkazildi 14 ta • 💰 Savdo 1 245 000 so‘m • 🧾 O‘rtacha chek • 📈 Kechagidan +12% • 🏆 Eng ko‘p sotilgan”*.
Savdo — yetkazilgan buyurtmalardagi taomlar (chegirmadan keyin), yetkazish puli qo‘shilmagan. Buyurtma bo‘lmagan kuni xabar kelmaydi.
Egasi o‘chirib qo‘yishi mumkin: Panel → Do‘kon sozlamalari → “Kunlik hisobot”.

Yoqish — 27-bo‘lim. Bir do‘konga kuniga faqat bitta xabar ketadi.

## 17. Yangi qulayliklar (009)

**Bazasi oldindan ishlab turgan bo‘lsa:** yangi kodni qo‘yishdan **oldin** SQL Editor’da `supabase/migrations/009_qulayliklar.sql` ni ishga tushiring (qayta ishga tushirish xavfsiz).

Mijozga:

- **Yana buyurtma** — “Buyurtmalar”da tugagan buyurtma savatga bugungi narx va zaxira bilan qaytadi; tugagan taomlar tashlab ketiladi.
- **Sevimli do‘konlar** — do‘kon yonidagi yurakcha. Mehmonniki telefonida, kirgan mijozniki hisobida turadi.
- **Saqlangan manzillar** — Uy, Ish yoki boshqa nom, ko‘pi bilan 5 ta.
- **Aksiyalar** — mahsulotga “eski narx” yozilsa, bosh sahifadagi “Aksiyalar” qatorida o‘zi chiqadi (do‘kon ochiq va mijozga yetkazsa).

Do‘kon egasiga:

- **Bugungi hisob** — faqat “Yetkazildi” buyurtmalar, yetkazish pulisiz. Menejerga ko‘rinmaydi.
- **Tugadi** — bir bosishda taom sotuvdan olinadi, zaxira soni o‘zgarmaydi. Server ham tugagan taomga buyurtma qabul qilmaydi.
- **Chek** — buyurtmadagi “Chek” tugmasi; 58 yoki 80 mm qog‘oz. Printer telefon yoki kompyuterga oldindan ulangan bo‘lishi kerak.
- **Mijozlar** — kim necha marta olgani va jami summasi. Faqat egasiga ko‘rinadi.

## 18. Aksiya banneri (do‘kon e’loni)

Do‘kon egasi: Panel → Do‘kon sozlamalari → **Aksiya banneri** — qisqa e’lon (3–80 belgi, masalan *“Bugun osh -20%”*) va muddat
(bugun oxirigacha / 3 kun / 7 kun / muddatsiz). Do‘kon sahifasida to‘q sariq banner, bosh sahifadagi do‘kon kartasida “🔥” belgisi chiqadi;
muddat tugasa o‘zi yo‘qoladi. O‘rnatish: SQL Editor’da `supabase/migrations/010_aksiya_banner.sql` ni bir marta ishga tushiring
(ishlamaguncha bu bo‘lim panelda ko‘rinmaydi va boshqa sozlamalarni saqlashga xalaqit bermaydi).

## 18. Bo‘lib yuklash va kuryerlikka ariza (011)

**Muhim:** yangi kodni qo‘yishdan **oldin** SQL Editor’da `supabase/migrations/011_kuryer_ariza_va_sahifalash.sql` ni ishga tushiring — bosh sahifa do‘konlarni shu fayldagi `home_stores` orqali oladi.

- **Bosh sahifa:** do‘konlar 10 tadan, saralash serverda (ochiq va mijozga yetkazadiganlar birinchi). Pastga tushganda keyingi 10 tasi keladi.
- **Do‘kon menyusi:** taomlar 20 tadan.
- **Ekran:** tepada uzoqda qolgan kartalar sahifadan olib tashlanadi, qaytilsa qayta chiqadi (`src/components/WindowList.tsx`). Do‘kondan ortga qaytilganda ro‘yxat o‘z joyidan davom etadi.
- **Kuryer bo‘lib ishlash:** sahifa pastidagi kichik tugma → so‘rovnoma (18+). Do‘kon tanlanadi, qarorni o‘sha do‘kon egasi qiladi (31-bo‘lim). Hisobiga kirib yuborgan odam darhol kuryer bo‘ladi; mehmon esa shu telefonida “Kuryer bo‘lib ishlash”ni ochib, hisobiga kiradi va panelini ochadi.
- **Kuryer kerak:** do‘kon ochishda yoki “Do‘kon sozlamalari”da belgilanadi; admin kuryerlar bo‘limida ko‘radi.

## 9. Ko‘rinish rejimi (Supabase’siz sinash)

`preview/` papkasida xuddi shu sahifalar brauzer ichidagi PostgreSQL (PGlite) bilan ishlaydi — xuddi shu SQL fayllar, RLS va funksiyalar.
Baza bo‘sh ochiladi: namuna do‘kon, taom va hisob yo‘q. Ma’lumot har kimning o‘z brauzerida turadi — boshqa telefonga o‘tmaydi, shuning uchun u haqiqiy savdo uchun emas.

```bash
node preview/build.mjs          # natija: preview/dist/
npx serve preview/dist          # brauzerda ochib ko‘ring
```

---

## Ko‘rinish (demo) va haqiqiy sayt farqi
- Ko‘rinish ham, haqiqiy sayt ham bo‘sh ochiladi. Avtomatik sinov ma’lumotlari (`preview/*.sql`, `preview/img/`) saytga kirmaydi: `npm run build` faqat `src/` va `public/` ni yig‘adi.
- Haqiqiy sayt **bo‘sh ishga tushadi**: bosh sahifada “Bu hududda do‘konlar endi ulanmoqda” va “Do‘konimni qo‘shish” tugmasi chiqadi. Birinchi do‘konlar ariza orqali qo‘shiladi.
- Birinchi Super Admin qanday tayinlanishi yuqorida (2-bo‘lim) yozilgan.

---

## Saytga chiqarishdan oldin (tekshiruv ro‘yxati)
1. Supabase: `supabase/ORNATISH/1_asosiy.sql`, keyin `2_mahallalar.sql` (2-bo‘lim).
2. Supabase → Authentication → URL Configuration: **Site URL** = `https://yetkaz.uz` (o‘z domeningiz), Redirect URLs’ga `https://yetkaz.uz/**` qo‘shing.
3. Hosting (Vercel) → Environment Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL=https://yetkaz.uz`. **`service_role` kalitini hech qachon qo‘ymang.**
4. Deploy’dan so‘ng Super Admin yarating (2-bo‘lim, C).
5. Telefonda tekshiring: bosh sahifa → do‘kon ulash arizasi → admin tasdiqlaydi → QR kodni telefon kamerasi bilan skanerlang → do‘kon ochilishi kerak → sinov buyurtmasi.
6. Telegram’da `https://yetkaz.uz` havolasini yuboring — yashil YETKAZ rasmi (`og.png`) chiqishi kerak.

Tayyor fayllar: `robots.txt` (panellar qidiruvdan yopiq), `sitemap.xml`, `404` sahifa, telefon ekraniga qo‘shish ikonkalari (`icon-192/512.png`, `apple-touch-icon.png`).


---

## Hududlar ma’lumoti (viloyat → tuman/shahar → MFY)

- **Mahallalar ro‘yxati:** 208 tuman/shahar, 9 571 mahalla. Ikki ochiq ro‘yxat (AkhmedovBotir — lotin, fabioakitaa — kirill) solishtirilib, harflar kirillcha asl yozuvdan tiklangan. Farg‘ona viloyatining 9 ta tuman/shahri fargona.saylov.uz hujjati bilan ham solishtirilgan. Rasmiy son (2026-yil 15-yanvar) 8 992 ta: ro‘yxatda yaqinda birlashtirilgan mahallalar ham qoldirilgan.
  Tozalangan: o‘/g‘ tutuq belgilari, buzilgan harflar, takrorlar; tuman nomlari rasmiy yozuvga keltirilgan
  (masalan Bo‘z → **Bo‘ston tumani**, M.Ulug‘bek → **Mirzo Ulug‘bek tumani**).
- Manbada bo‘lmagan, lekin rasman mavjud tuman/shaharlar qo‘shilgan: Yangihayot tumani, Davlatobod tumani, Yangi Namangan tumani,
  G‘ozg‘on shahri, Nurafshon shahri, Shahrisabz shahri, Xiva shahri. Ulardan ba’zilarida MFY ro‘yxati hali yo‘q — mijoz/sotuvchi nomini o‘zi yozadi.
- **Tuman markazlari (ichki hisob uchun):** [geoBoundaries](https://www.geoboundaries.org) (CC BY 4.0) va
  [akbartus/Uzbekistan-GeoJSON](https://github.com/akbartus) chegaralaridan hisoblangan. 8 ta tumanda viloyat/qo‘shni markazi olingan —
  bu faqat ichki koordinata; yetkazish narxi tumanga qarab hisoblanadi.
- Yangi mahalla qo‘shish: **Super Admin → MFY bo‘limi** (har bir nomni yangi qatordan yozing).


## Rasm mualliflari (namuna ma’lumotlar)

To‘liq namuna rejimidagi (`PREVIEW_SEED=full`) taom suratlari Wikimedia Commons’dan, erkin litsenziyalar (CC BY / CC BY-SA) asosida.
Mualliflar va litsenziyalar ro‘yxati: `src/lib/photo-credits.ts`. Haqiqiy saytda bu suratlar ishlatilmaydi.

## 19. Ro‘yxatdan o‘tish va jamoa (012)

- **Avval** `012_jamoa_va_taklif.sql` ni ishga tushiring, keyin yangi kodni joylang.
- **Kirish:** hamma bitta joydan kiradi, o‘z paneli o‘zi ochiladi. Parol: kamida 8 belgi, harf va raqam.
- **Mijoz ro‘yxatdan o‘tmaydi va email yozmaydi** — ism, telefon, manzil bilan buyurtma beradi. **Do‘kon ochish:** faqat do‘kon egasi (ism, telefon; parol tarif tasdiqlangach). Menejer va kuryerni do‘kon egasi “Jamoa”da kod bilan qo‘shadi. Admin qabul qilgan kuryer hisobini arizani yuborgan telefonida ochadi.
- **Jamoa:** do‘kon egasi menejer yoki kuryer uchun kod yaratadi. Kod 7 kun, bir marta ishlaydi. Xodim soniga cheklov yo‘q.
- **Kim qaysi buyurtmani ko‘radi:** do‘konning o‘z kuryeri — faqat shu do‘kon. Platforma kuryeri — hududidagi o‘z kuryeri yo‘q yoki “Kuryer kerak” belgilagan do‘konlar.
- Ichki testlar uchun ko‘rinish: `PREVIEW_TILES=1 node preview/build.mjs` (namuna hisoblar bilan). Bu nusxa tarqatilmaydi.

## 20. Do‘kon egasi paroli va buyurtma oralig‘i (013)

- `013_buyurtma_oraligi.sql` ni `012` dan keyin ishga tushiring.
- **Do‘kon egasi:** raqam va parol qo‘yadi → ariza → to‘lov cheki → Super Admin tasdiqlaydi → panel ochiladi. Parolsiz ariza yuborilmaydi (026, server ham tekshiradi).
- Ungacha hisob arizani yuborgan telefonga bog‘langan (Kirish → “Arizamni ochish”). Telefonni almashtirgan bo‘lsa: admin “Parolni tiklash” orqali vaqtinchalik parol beradi.
- **2 daqiqa qoidasi:** bitta telefon raqami yoki bitta hisob 2 daqiqada 1 ta buyurtma beradi, bekor qilingani ham hisoblanadi. Bazada tekshiriladi. O‘zgartirish: `update settings set order_gap_seconds = 120;`

## 21. Telefon raqami bilan kirish (014)

- `014_telefon_bilan_kirish.sql` ni `013` dan keyin ishga tushiring.
- Do‘kon egasi, menejer va kuryer **telefon raqami + parol** bilan kiradi. Email hech qayerda so‘ralmaydi.
- Raqam katagi: `+998` doim turadi, joylar o‘zi qo‘yiladi (`+998 70 888 88 88`), 9 ta raqam to‘lgach keyingi katakka o‘tadi.
- Supabase’da hisob `998708888888@tel.yetkaz.invalid` ko‘rinishida saqlanadi. `.invalid` — hech kim ololmaydigan domen, shu sabab parolni pochta orqali birov tiklay olmaydi.
- **Parolni unutsa:** menejer va kuryerga — do‘kon egasi (Jamoa → “Parolni tiklash”), do‘kon egasiga — admin (Foydalanuvchilar → “Parolni tiklash”). Vaqtinchalik parol bilan kirgach, o‘ziga yangi parol qo‘yadi. Eski parol va ochiq kirishlar bekor bo‘ladi.
- **Raqam SMS bilan tekshirilmaydi.** Admin arizani tasdiqlashdan va parol berishdan oldin shu raqamga qo‘ng‘iroq qiladi. SMS kod kerak bo‘lsa, SMS xizmati bilan shartnoma va alohida ish kerak.

## 22. Ariza raqami (015)

- `015_ariza_raqami.sql` ni `014` dan keyin ishga tushiring. Har ariza chiroyli 4 xonali raqam oladi: 7676, 8888, 9898, 8889.
- Raqamni baza beradi, takrorlanmaydi. Chiroyli sonlar 576 ta; tugasa, qolgan 4 xonali sonlar beriladi.
- Buyurtma raqami bo‘lib yoziladi: `#100 023`. Qidiruvda bo‘sh joy bilan ham, bo‘sh joysiz ham topiladi.

## 23. Yetkazish hududi va narxlari

- Do‘kon ulash arizasining oxirgi bosqichi: viloyat → tumanlar → narx **hammasiga bir xil** yoki **har tumanga alohida**. Bir nechta viloyat tanlasa bo‘ladi. Pastda mijoz ko‘radigan ro‘yxat chiqadi. Bepul bo‘lsa — 0.
- Keyin “Do‘kon sozlamalari → Yetkazish”da o‘zgartiriladi (u yerda mahalla bo‘yicha ham bor). Mijoz ro‘yxatni savatda ko‘radi.

## 24. Chiqib ketgan joyidan davom etish

- Sayt yoki ilova qayta ochilsa, oxirgi sahifa va joyi ochiladi (24 soat ichida). Aniq havola (QR, Telegram) bilan kelsa — o‘sha havola ochiladi.
- Yarim yozilgan ma’lumotlar saqlanadi: do‘kon va kuryer arizasi (7 kun), kirish oynasi, savat bosqichi, yangi taom, do‘kon sozlamalari (24 soat). Hammasi faqat shu telefonda. Parol saqlanmaydi; hisobdan chiqilsa tozalanadi.

## 25. Hisobni o‘chirish (016)

- `016_hisobni_ochirish.sql` ni `015` dan keyin ishga tushiring. Yakunlanmagan buyurtma bo‘lsa, hisob o‘chmaydi. Yakunlangan buyurtmalar hisobot uchun qoladi.

## 26. Tezlik (017)

- `017_tezlik.sql` ni `016` dan keyin ishga tushiring — usiz yangi sayt ochilmaydi (bosh ma’lumot va do‘kon menyusi shu funksiyalardan keladi).
- Do‘kon, bo‘limlar va 120 tagacha taom bitta so‘rovda keladi; bo‘lim almashtirish va menyudan qidirish internetsiz ishlaydi. Ekranda turgan do‘konlar menyusi oldindan olinadi.
- Rasm yuklanganda kichik nusxasi ham saqlanadi (`...-t-s.webp`), kartalarda o‘sha ko‘rinadi.
- Savatda “Qayerga yetkazamiz?”: do‘kon egasi kiritgan joylar narxi bilan chiqadi, bosilsa summaga o‘zi qo‘shiladi.

## 27. Bildirishnomalar: har bosqichda kerakli odamga (018)

| Nima bo‘ldi | Kimga boradi |
|---|---|
| Yangi buyurtma | Do‘kon egasi va menejer |
| 3 daqiqada qabul qilinmadi | Do‘kon — yana bir marta |
| 10 daqiqada qabul qilinmadi | Super Admin |
| Buyurtma tayyor | Shu buyurtmani ola oladigan kuryerlar |
| 5 daqiqada kuryer olmadi | Kuryerlar yana, do‘kon ham |
| Qabul qilindi / kuryer yo‘lda / yetkazildi / rad etildi | Mijoz (hisobsiz) |
| Mijoz yoki admin bekor qildi | Do‘kon va buyurtmani olgan kuryer |
| Yangi do‘kon arizasi | Super Admin |
| Kuryer bo‘lmoqchi | Tanlangan do‘kon egasi |
| Ariza tasdiqlandi / rad etildi | Do‘kon egasi |

**Ikki yo‘l bilan, sayt yopiq bo‘lsa ham:**
- **Telefon ekraniga** — xodim panelda “Bildirishnomani yoqish”, mijoz buyurtma sahifasida “Telefonimga”ni bir marta bosadi.
  iPhone’da avval Safari → “Ulashish” → “Bosh ekranga qo‘shish” kerak (iOS 16.4+).
- **Telegram** — xodim “Telegramni ulash”, mijoz buyurtma sahifasida “Telegramda”.

Play Market / App Store ilovasi ichida telefon ekraniga xabar **hozircha ishlamaydi** (Firebase ulash kerak), Telegram ishlaydi.

**Yoqish (bir marta):**
1. SQL Editor’da `supabase/ORNATISH/1_asosiy.sql` ni ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi).
2. O‘zingiz 30+ belgili maxfiy so‘z o‘ylab toping, hech kimga bermang. Kompyuterda loyiha papkasida:
   ```bash
   supabase login
   supabase link --project-ref <LOYIHA-ID>
   supabase secrets set TELEGRAM_BOT_TOKEN=<BotFather bergan token>
   supabase functions deploy
   ```
3. SQL Editor’da:
   ```sql
   insert into notify_config (id, url, secret)
   values (1, 'https://<LOYIHA-ID>.supabase.co/functions/v1/notify', '<maxfiy-so‘z>')
   on conflict (id) do update set url = excluded.url, secret = excluded.secret;
   ```
   Shu zahoti push kaliti yaratiladi, bot ulanadi. Jadval (cron) 1-qadamda o‘zi qo‘yilgan.
4. Tekshirish (1 daqiqadan keyin): `select bot, vapid_public is not null as push from notify_config;` → bot nomi va `true`.
   `select jobname from cron.job;` → `yetkaz-navbat`, `yetkaz-obuna-eslatma`, `yetkaz-kunlik-hisobot`.

Xabar xizmati ishlamay qolsa ham buyurtmalar qabul qilinaveradi.

## 28. Tez menyu

- Panel → Mahsulotlar → **“Tez menyu”**: tayyor taomlar ro‘yxatidan faqat narxini yozib, birdan qo‘shiladi. Rasmni keyin har taomga alohida qo‘yadi.
- Sinov sahifasida tayyor do‘kon yo‘q — hammasi bo‘sh. `preview/namuna.sql` faqat avtomatik sinovlar uchun (`PREVIEW_NAMUNA=1`), haqiqiy bazaga yuklanmaydi.

## 29. Soxta buyurtmadan himoya (019)

Yoqish: SQL Editor’da `supabase/ORNATISH/1_asosiy.sql` ni qayta ishga tushiring, keyin `supabase functions deploy notify` (kuryerga “bekor bo‘ldi” xabari uchun). Avval SQL, keyin yangi sayt.

- **Yangi raqam** — shu do‘kondan hali yetkazilgan buyurtmasi yo‘q yoki biror do‘kon soxta deb belgilagan raqam. “Gaplashdim, tasdiqlash” bosilmaguncha baza tasdiqlashga qo‘ymaydi. Kim va qachon — `orders.call_checked_name`, `call_checked_at`.
- Doimiy mijoz va Click/Payme orqali to‘langan buyurtma qo‘ng‘iroqsiz o‘tadi.
- **Mijoz** kuzatish sahifasida do‘konga qo‘ng‘iroq qiladi. Raqam: Do‘kon sozlamalari → Telefon.
- **Soxta buyurtma** tugmasi (egasi, menejer): buyurtma yopiladi, raqamga 1 belgi. Tayyor bo‘lmagan taom zaxirasi qaytadi, tayyori qaytmaydi. To‘langan yoki yopilgan buyurtma belgilanmaydi.
- **Blok:** bitta do‘kon 2 belgi → shu do‘konda; 2 xil do‘kon → hamma do‘konda.
- **Chiqarish:** do‘kon egasi — Mijozlar → Qora ro‘yxat (faqat o‘z belgisi); Super Admin — Qora ro‘yxat (hammasi).

## 30. Ishonchlilik (020)

- `1_asosiy.sql` ni qayta ishga tushiring — usiz yangi savat buyurtma yubora olmaydi (`place_order_once`). Avval SQL, keyin yangi sayt.
- Bir vaqtda ko‘p buyurtma bir xil taomlarni olsa ham bir-birini to‘smaydi: taomlar doim bir xil tartibda qulflanadi.
- Javob yo‘qolsa sayt o‘sha kalit bilan qayta so‘raydi (`src/lib/place.ts`): buyurtma ikki marta ochilmaydi, savatga qaytilganda ketgan buyurtma o‘zi topiladi.
- Sayt yangilangan yoki fayl kelmay qolgan bo‘lsa sahifa bir marta o‘zi qayta ochiladi, bo‘lmasa “Qayta ochish” chiqadi (`Crash.tsx`, `rescue-script.ts`).
- Yangi raqam bo‘lsa, do‘konga ketadigan xabarda “avval qo‘ng‘iroq qiling” yoziladi (`supabase functions deploy notify`).

## 31. Kuryerni har bir do‘kon o‘zi tanlaydi (021)

- “Kuryer bo‘lib ishlash” → odam **do‘konni tanlaydi**. “Kuryer kerak” belgilagan do‘konlar tepada turadi.
- Ariza faqat o‘sha do‘kon egasiga boradi: Panel → **Jamoa → Kuryer bo‘lmoqchi bo‘lganlar** (xabar ham keladi). Qabul qilsa, u faqat shu do‘kon kuryeri bo‘ladi.
- Do‘kon javob bermasa, odam arizani qaytarib olib, boshqasiga yuboradi. Bitta raqamda bir vaqtda 1 ta ariza.
- Super Admin arizalarni ko‘radi, qaror qilmaydi.
- `supabase functions deploy notify` ni qayta bajaring.

## 32. Yakuniy himoya (022)

- Telefon + buyurtma raqamini terib birovning manzilini topib bo‘lmaydi: bitta telefonga soatiga 10 ta xato urinish.
- Kirmagan odam jadvallarga umuman yoza olmaydi.

**Serverga chiqishdan oldin bilish kerak:** Vercel’ning tekin (Hobby) tarifi tijorat uchun emas. Supabase’ning tekin tarifida zaxira nusxa yo‘q va loyiha 1 hafta ishlatilmasa to‘xtab qoladi.

## 33. O‘rnatish to‘g‘ri bo‘ldimi? (023)

SQL Editor’da `supabase/ORNATISH/3_tekshiruv.sql` ni ishga tushiring. U hech narsani o‘zgartirmaydi: har qatorda ✅, ⚠️ (hali yoqilmagan qo‘shimcha) yoki ❌ (tuzatish kerak) va nima qilish yoziladi. `1_asosiy.sql`, `2_mahallalar.sql` va admin hisobidan keyin ❌ qolmasligi kerak.

023 da: matn va narx chegaralari; 1000 dan ko‘p taom va buyurtmali CSV to‘liq olinadi; bazaning texnik xatosi o‘zbekcha chiqadi.


## 34. Katta hajm (024)

Huquq tekshiruvi har qator uchun emas, so‘rov boshida bir marta bajariladi — kim nimani ko‘rishi o‘zgarmagan. O‘z serverimizda 200 do‘kon, 20 000 taom va 60 000 buyurtmada sinalgan. Yangi `1_asosiy.sql` ni ishga tushirsangiz kifoya.

## 35. Do'kon ko'rinishi, 1–3 rasm va tayyor bo'lish vaqti (025)

**O'rnatish:** yangi `supabase/ORNATISH/1_asosiy.sql` ni SQL Editor'da qayta ishga tushiring (eski ma'lumot o'chmaydi), keyin `3_tekshiruv.sql`.

**Do'kon ko'rinishi (058 dan do'kon egasi tanlaydi).** PRO panelida va Admin → Do'kon sozlamalarida:
- A: katta rasm, qatorda 1 ta, bo'limlar chiqmaydi. Do‘kon va oshxonaga tavsiya.
- B: qatorda 2 ta, bo'limlar hammasi ko'rinadi. "Do'kon" turiga tavsiya.
- `stores.layout` bo'sh bo'lsa, do'kon eski ko'rinishida qoladi. Almashtirilsa mahsulot, rasm va bo'limlar o'zgarmaydi.
- Ustunni to'g'ridan-to'g'ri yozib bo'lmaydi: egasi va Admin paneli `store_set_layout` orqali o'zgartiradi. Yangi do'kon tasdiqlanganda turiga mosi o'zi qo'yiladi (`stores_first_layout_trg`).

**Rasmlar.** Birinchi rasm avvalgidek `products.image_url`, 2- va 3-rasm `products.extra_images` (baza 4-rasmni qabul qilmaydi). 2- va 3-rasm mijoz surgandagina yuklanadi. Almashtirilgan, o'chirilgan yoki saqlanmagan rasm ombordan o'chadi (`PhotoSlots.tsx`, `ProductsAdmin`).

**Vaqt.** `products.prep_minutes`: bo'sh = do‘konning umumiy vaqti, 0 = "Tayyor turadi", 1–180 = daqiqa. Savatda eng uzoq taom vaqti olinadi, `orders.prep_minutes` ga buyurtma paytida yoziladi va keyin o'zgarmaydi. Kuzatish sahifasida vaqt do‘kon tasdiqlagan paytdan hisoblanadi, yetkazish bunga kirmaydi.

## 36. Qolgan joyidan davom etish va 7-panelda buyurtmachilar

- Odam saytdan chiqib, 30 kun ichida qayta kirsa, oxirgi sahifasi ochiladi: do'kon (bo'limi, qidiruvi va surilgan joyi), savat bosqichi, ariza, panel bo'limi. O'sha oynada boshqa saytga o'tib qaytganda ham shunday. Aniq havola (QR, kuzatish) bilan kirsa, havola ochiladi. Hammasi faqat shu telefonda saqlanadi, parol saqlanmaydi, hisobdan chiqilsa tozalanadi.
- 7 → Arizalar: egasining raqami katta (bosilsa qo'ng'iroq), qancha to'lashi va "To'lov qildi — do'konni ochish" tugmasi. Yangi ariza 20 soniya ichida o'zi chiqadi. 7 → Buyurtmalarda mijoz raqami ham bosiladi.

## 37. Parol arizadan oldin; admin o'z do'konini boshqaradi (026)

- Do'kon egasi parolni ro'yxatdan o'tishda, ariza yuborishdan oldin qo'yadi. Tasdiqlangach panel o'zi ochiladi.
- Super Admin o'zi do'kon ochsa, panel tepasida "Admin panel / Do'konim" tugmalari chiqadi. O'z do'koni sahifasida "Do'kon paneli" tugmasi ham bor, uni faqat egasi ko'radi.
- Menyu bo'sh turgan do'kon panelida "Mahsulot qo'shish" kartasi chiqadi.

## 38. Oddiy admin panel va tarif eslatmasi (027)

- Super Admin panelida 3 bo'lim: **Arizalar** (tasdiqlash), **Do'konlar** (tarif qachon tugaydi, eslatma, uzaytirish, yopish), **Yana** (moliya, buyurtmalar, sozlamalar va boshqalar).
- "Eslatma yuborish" bosilsa, xabar egasining paneli tepasida chiqadi va telefonida bildirishnoma yoqilgan bo'lsa, unga ham boradi. Tarif tugashiga 1 kun qolganda va tugaganda o'zi ham yuboradi (`remind_plans`, har 10 daqiqada).
- `notify` funksiyasi maxfiy so'zni `notify_config.secret` dan o'qiydi: `CRON_SECRET` qo'yish shart emas. `plan-reminders` funksiyasi endi kerak emas.
- "7" oynasi panel ochilguncha yopilmaydi; internet uzilsa "parol noto'g'ri" demaydi.

## 39. Do'kon sahifasi va panel eshigi

- Do'kon sahifasi: surat, logo o'rtada, holati, 3 ta asosiy ma'lumot, Qo'ng'iroq / Manzil / QR, keyin menyu. Kirish surati va xarita "Manzil" oynasida.
- Har do'kon sahifasida "Do'kon paneli" (`src/components/StoreDoor.tsx`): egasi yoki xodimi raqam va paroli bilan kiradi, kirgan bo'lsa panel darhol ochiladi. Begona raqam bilan bu do'konning paneli ochilmaydi, o'ziniki ochiladi.

## 40. Har do'konda 4 ta panel (028)

- **Sotuvchi** (buyurtma, mahsulot), **Kuryer** (yetkazish), **Admin** (ish vaqti, jamoa, sotuvchi va kuryer paroli, bugungi hisob), **PRO** (egasi: hammasi, 7 kunlik tushum, ko'p sotilganlar, izohlar).
- Parollarni do'kon ochayotgan odam arizaning 5-bosqichida qo'yadi. Keyin PRO → "Parollar"da almashtiradi; Admin faqat sotuvchi va kuryernikini.
- Kirish: do'kon sahifasi → "Do'kon paneli" → panel → parol. PRO da raqam ham so'raladi. Tarifi tugagan do'konda ham ishlaydi.
- Panel hisoblari `auth.users` da `<panel>.<do'kon id>@panel.yetkaz.invalid`; chegaralarni server tekshiradi (`my_boss_store`, `store_pro`).

## 41. Rasmni joylash, burchakdagi panel tugmasi, do'konni o'chirish (029)

- Har rasm yuklashdan oldin joylash oynasi (`PhotoEditor.tsx`): surish, kattalashtirish, burish. Ramkada ko'ringani aynan saqlanadi. Muqova hamma joyda 16:7.
- Do'kon sahifasida panel eshigi — logo yonidagi kichik "Panel" tugmasi.
- 7 → Do'konlar → Yopilgan → "Butunlay o'chirish": buyurtmasi yo'q do'kon, panellari, rasmlari va egasining hisobi o'chadi, raqami bo'shaydi. Buyurtmasi bor do'kon o'chmaydi.

## 42. Buyurtma rasmi va ovozi (030)
- `order_items.image_url` — mahsulot rasmi buyurtma bilan saqlanadi; mahsulot rasmi almashsa, buyurtmada ham yangilanadi.
- `src/lib/sound.ts` — bitta audio, birinchi tegishda ochiladi (iPhone qoidasi); ungacha kelgan signal navbatda turadi.
- `src/components/OrderBell.tsx` — xodim saytning qaysi sahifasida bo'lmasin: ovoz + tepada karta, ochilmaguncha 15 soniyada takror (5 daqiqagacha).

## 43. Ommaga tayyorlik
- Admin kirishi mijozga ko'rinmaydi: logoni 3 soniya ichida 5 marta bosing (`Chrome.tsx`, `logoTap`).
- `/yordam/` — savol-javob va aloqa; xizmat haqi matni (`FeeNote`) admin sozlamasidan olinadi.
- Domen olinganda: Vercel → Settings → Domains, keyin `NEXT_PUBLIC_SITE_URL` ni yangi manzilga o'zgartiring. yetkaz.uz boshqa odamniki.

## 44. Mahalla tanlash (004 yangilandi)

Arizada va Do‘kon sozlamalarida har tuman qatorida “Mahallani tanlash” bor: butun tuman, faqat belgilangan mahallalar, xohlasa har biriga alohida narx. Qidiruv q/k, h/x, o‘/u farqiga qaramaydi va kirillchani ham tushunadi. Eski (buzuq harfli) nomlar do‘kon, profil, manzil va yetkazish hududlarida avtomatik to‘g‘rilanadi. Asaka va Qorasuv shaharlari alohida tuman emas — Asaka va Qo‘rg‘ontepa tumanlari ichida.

## 45. Porsiya, olib ketish, bonus (032)

- **Porsiya va qo‘shimchalar:** Mahsulotlar → taom oynasi. 2–6 porsiya, 15 tagacha qo‘shimcha. `products.price` — eng arzon porsiya (baza o‘zi qo‘yadi). `order_items.name` — to‘liq nom (“Lavash (Katta) + Pishloq”), `base_name`/`variant`/`extras` — bo‘laklari. Narx faqat `place_order` ichida hisoblanadi.
- **Olib ketish:** Do‘kon sozlamalari → Olib ketish. Buyurtmada `pickup = true`. Bazadagi holat o‘sha-o‘sha: `YETKAZILDI` panelda va mijozda “Olib ketildi” deb ko‘rinadi. Kuryerga na buyurtma, na xabar boradi.
- **Bonus:** Do‘kon sozlamalari → Doimiy mijozga bonus. Sanoq `loyalty_count` (tashqariga yopiq). Mijoz ekrani `loyalty_status` dan oladi: raqam bo‘yicha javob bermaydi, faqat shu telefondagi tugagan buyurtmalar kaliti bo‘yicha sanaydi.
- Tartib: avval baza (032), keyin `notify` funksiyasi, keyin sayt.

## 46. Panellar ajratildi, QR vizitka, do‘kon raqami (033)

| Ish | PRO (egasi) | Admin | Sotuvchi | Kuryer |
|---|---|---|---|---|
| Oxirgi 7 kun tushumi, karta raqami | ✅ | | | |
| Sozlamalar, jamoa, promokod, mijozlar, izohlar, qora ro‘yxat | | ✅ | | |
| Admin, Sotuvchi, Kuryer paroli | faqat Admin parolini tiklaydi (Profil) | ✅ | | |
| Buyurtmani qabul qilish, holat, “Kelmadi”, “Rad etish”, soxta deb belgilash | | faqat ko‘radi | ✅ | |
| Taom, narx, rasm, “Tugadi”, ombor jurnali | | | ✅ | |
| Yetkazish | | | | ✅ |

- **Bazada:** `is_store_seller` (sotuvchi va kod bilan qo‘shilgan menejer), `my_boss_store` (faqat Admin paneli), `store_pro` (faqat egasi, faqat 7 kun). Eski buyurtmalar o‘chirilmaydi, faqat PRO’da ko‘rinmaydi. `store_stats` va `store_today` olib tashlandi.
- **Xabarlar:** yangi buyurtma — faqat sotuvchilarga; kuryer arizasi — Admin paneliga; tarif va ariza javobi — egasiga.
- **Vizitka:** `qrCard` (Catalog.tsx): 96×56 mm (90×50 + 3 mm zaxira), 300 dpi PNG. Bepul sinov arizasida rozilik majburiy, vaqti `stores.card_agreed_at` da.
- **Telegram @ozodbekvaliyevv** faqat: Tariflar, ariza holati, panel tarif eslatmasi, Yordamdagi “Do‘kon egasiga”, Shartlar, Maxfiylik, Hisobni o‘chirish.
- **Do‘kon telefoni** (`stores.phone`): do‘kon sahifasi, savat, kuzatish, vizitka. Bo‘sh yoki chala qoldirib bo‘lmaydi.
- Tartib: avval baza (033), keyin `notify`, keyin sayt.

## 47. Telegramni bitta tugma bilan ulash (034)

10-bo‘limga qarang. `tg_links` — kim qaysi Telegramga ulangan, `tg_codes` — bir martalik havolalar, `yetkaz-bot` (cron) — bot kaliti qo‘yilgach uni o‘zi ishga tushiradi.

## 48. Uzluksiz qo‘ng‘iroq, zaxira, o‘rnatish (035)

- **Qo‘ng‘iroq:** yangi zakaz qabul qilinmaguncha sotuvchiga, tayyor taom olinmaguncha kuryerga har 15 soniyada xabar ketadi (sotuvchi: 10 daqiqadan, kuryer: 5 daqiqadan keyin daqiqada bir). Telegramda eskisi o‘chib, bittasi turadi. Baland ohang: botga `/ovoz`.
- **Javobsiz zakaz:** 10 daqiqada sayt adminiga xabar, 30 daqiqada o‘zi yopiladi, taom zaxiraga qaytadi, mijozga xabar boradi.
- **Soxta zakaz to‘foni:** bitta internet manzilidan bir soatda ko‘pi bilan 8 ta qabul qilinmagan va jami 40 ta zakaz. Manzilning o‘zi emas, izi saqlanadi, 2 kunda o‘chadi.
- **Zaxira:** `zaxira` funksiyasi har kecha 02:30 da (Toshkent) yopiq `zaxira` papkasiga yozadi, 14 kun turadi. Sayt admini → Jurnal → Zaxira nusxa. Nusxa shu Supabase loyihasida turadi: vaqti-vaqti bilan yuklab oling.
- **O‘rnatish:** `Install.tsx`. Android: telefonning o‘z oynasi. iPhone: Safari qadamlari (Apple boshqacha ruxsat bermaydi).
- **Deploy tartibi:** baza (035) → `notify`, `admin-bot`, `zaxira` (`--no-verify-jwt`) → sayt.

## 49. Aniq manzil va himoya (036)

- **Manzil** (`HouseFields.tsx`, `lib/address.ts`): ko‘cha, uy raqami, xonadon alohida katakda. Raqami yo‘q uyda mo‘ljal shart. Mijoz ham, do‘kon ochayotgan odam ham shunday yozadi; baza ham tekshiradi. Bazada bitta matn: `Navoiy ko‘chasi, 12-uy, 5-xonadon`.
- **Narx o‘zgarsa:** buyurtma ketishidan oldin narx qayta olinadi; o‘zgargan bo‘lsa mijoz yangi summani ko‘rib, yana bosadi.
- **Profil:** boshqa odamga buyurtma berish hisobning ismi va raqamini almashtirmaydi.
- **To‘lanmagan onlayn buyurtma** 1 soatda yopiladi, taom zaxiraga qaytadi.
- **3 ta faol buyurtma cheklovi** faqat oxirgi 12 soatni sanaydi.
- **Rasm:** bitta hisob ariza va avatar papkasiga ko‘pi bilan 40 tadan fayl yuklaydi.

## 50. Uch til: o‘zbekcha, ўзбекча (kirill), ruscha

- Birinchi kirishda sayt o‘zbekcha. Til bosh sahifa tepasidagi **yashil karta**dan (UZ / ЎЗ / RU) almashadi (§56) va shu telefonda eslab qolinadi.
- Kod o‘zbekcha yoziladi. Oddiy matn o‘zi tarjima bo‘ladi (`lib/jx`), ichida o‘zgaruvchi bo‘lsa `tf('… {0} …', x)`, teg bo‘lsa `tj(...)`.
- Lug‘at: `src/lib/lang/ru.ts`. Yangi matn qo‘shgach ruschasini shu yerga yozing, keyin **`npm run til:yig`** (kirillcha `kir.ts` o‘zi yig‘iladi, qoida: `kirill.ts`) va **`npm run til`** (tarjimasi yo‘q matnni ko‘rsatadi).
- Kirillda tuman va mahalla nomi ham kirillcha ko‘rinadi, bazaga lotincha yoziladi. Qidiruv kirillcha so‘zni ham topadi (`lib/search.ts`).
- Tarjima qilinmaydi: tuman va mahalla nomlari, do‘kon va taom nomi, tavsif, Telegram va telefon xabarlari, QR vizitka, audit jurnali.

## 51. Ommaga chiqish oldidan 10 ta tuzatish (037)
- Kuryer bo‘lmasa sotuvchi **“O‘zimiz yetkazamiz”** bosadi; kuryer javob bermasa **“Kuryerni almashtirish”**; kuryerda **“Voz kechish”** va **“Mijoz olmadi”** bor.
- Panel paroli almashsa eski telefon darhol yopiladi, Telegram va telefon xabari uziladi: yangi parol bilan kirib qayta ulanadi.
- **Saytdagi xatolar**: Super Admin → Yana → Audit jurnal. Ism, raqam, manzil yozilmaydi, 30 kunda o‘chadi (`lib/report.ts`, `client_errors`).
- Eski telefonlar: `package.json` dagi `browserslist` (Chrome 87+, iOS 14+). Olib tashlansa eski telefonlarda sayt ochilmaydi.
- Vaqt serverdan olinadi (`lib/clock.ts`): telefon soati noto‘g‘ri bo‘lsa ham do‘kon holati to‘g‘ri chiqadi.

## 52. Taom soni, kartaga o‘tkazma, unutilgan zakaz (038)
- **Taom soni** (`products.stock_mode`, `StockPick.tsx`): `KUNLIK` — har kuni 05:00 da (Toshkent) `daily_stock` ga qaytadi, “Tugadi” ham ochiladi; `CHEKSIZ` — sanalmaydi (bazada doim 9999 turadi, saytda ko‘rinmaydi); `QOLDIQ` — do‘kon mahsuloti, o‘zi to‘lmaydi.
- **Kartaga o‘tkazma**: karta raqami faqat do‘kon qabul qilgach chiqadi. Mijoz “Pulni o‘tkazdim”, sotuvchi “Pul tushdi” yoki “Tushmagan”ni bosadi. Buyurtma yopilsa, “Pulni qaytarish kerak” ro‘yxatida turadi, qaytargach “Pulni qaytardim” bosiladi. Pulni sayt o‘tkazmaydi.
- **Unutilgan zakaz** (`nag_stuck`, har daqiqada; muddatlar `stuck_minutes` va `lib/stuck.ts` da bir xil bo‘lsin): sotuvchiga 15 daqiqa oralab ko‘pi bilan 3 ta eslatma, 12 soat natijasiz tursa yopiladi. Sotuvchi 7 kun ichida “Aslida yetkazilgan edi” deb tuzata oladi.
- Tartib: baza (038) → `notify` → sayt.

## 53. Birma-bir tekshiruvda topilgan xatolar (039)
- **Chiqish faqat shu telefonda** (`signOut({ scope: 'local' })`): oldin bitta telefon chiqsa, o‘sha panel ochiq hamma telefon yopilardi. Hammasini yopish kerak bo‘lsa — Parollar bo‘limida parolni almashtiring.
- **O‘tkazma**: “Yetkazildi” pul tushdi degani emas. Sotuvchi “Pul tushdi”ni bosmaguncha to‘lanmagan turadi va panelda eslatiladi (7 kun).
- **Kuryer** tugmani ikki marta bossa xato chiqmaydi; kuryer almashsa “unutilgan” muddati qaytadan sanaladi.
- **Sozlamalarni saqlash** tepada yopilgan do‘konni qayta ochib yubormaydi.
- “Buyurtmalarim”, bosh sahifa va menyu ochiq turib qaytilganda o‘zi yangilanadi; savat ikki oynada bir xil; tarif muddati telefon soatiga emas, server vaqtiga qarab ko‘rsatiladi; promokod o‘chirishdan oldin so‘raladi.

## 54. Sotuvchi qabulni to‘xtatadi, tugma rangi (040)
- Sotuvchi paneli → **“Vaqtincha yopish”**. Ertalab 05:00 da (Toshkent) o‘zi ochiladi (`stores.paused_at`, `reopen_paused`). Admin paneli yopgan do‘konni sotuvchi ocholmaydi va u o‘zi ochilmaydi.
- Asosiy yashil tugma `--green-hover` rangida: oq yozuv o‘qilishi me’yorda (4,5 dan yuqori). Logo va boshqa yashillar o‘zgarmagan.

## 55. Bepul sinov joylari, QR shartlari (041, soni 048 dan 5 ta)
- Bepul sinov faqat **5 ta do‘konga** (`settings.trial_slots`, Super Admin → Sozlamalar). Joy faqat admin **tasdiqlaganda** band bo‘ladi (`trial_left()`, `free_trials_slot_trg`), hisob 041 o‘rnatilgan kundan boshlanadi. Joy tugasa sinov arizasi qabul qilinmaydi, oylik tarif ishlayveradi.
- Sinov arizasidan keyin egasi Telegramga yozadi: do‘kon qayerda, nima sotadi, yetkazish qanday, rasm va video. Admin “ko‘rdim” belgisini qo‘ymaguncha do‘kon ochilmaydi.
- Bepul va oylik do‘konga **bir xil shart** (`lib/rules.ts`): kamida 2 ta QR (eshik, kassa), har stolga QR, kamida 500 ta vizitka. Rozilik vaqti `stores.card_agreed_at`, bajarilgani `stores.qr_done`.
- QR fayllar (`QrKit`, Admin paneli): eshik/kassa plakati, 4 tadan stol kartasi (A4), vizitka.

## 56. Til kartasi va pastki qism
- Til tanlash **faqat bosh sahifada** katta kartada (`LangHero`). Do‘kon, savat, buyurtmalar va kuzatishda yo‘q.
- Bosh sahifani hali ko‘rmagan, QR bilan to‘g‘ri do‘konga kirgan mijozga tepada kichik tugma chiqadi (`LangSpot`). Tarif, kirish, yordam va panelda ham kichik tugma bor.
- Pastki logoga 5 marta bosish — admin kirishi, o‘zgarmagan.

## 57. Har do‘konga yagona va abadiy QR (042)
- Do‘kon ochilganda manzil avtomatik tanlanadi (`store_slug_guard`): bir xil nom bo‘lsa `lola`, `lola-2`, `lola-3`. 40 belgidan oshmaydi, shunda QR katakchalari yirik chiqadi.
- Manzil **hech qachon o‘zgarmaydi**. Do‘kon o‘chirilsa ham `store_slugs` da band turadi: eski chop etilgan QR begona do‘konga olib bormaydi.
- QR darajasi **Q**: choragi shikastlansa ham o‘qiladi. Uzun nom plakat va vizitkada kesilmaydi, kichrayib 2–3 qatorga bo‘linadi.
- Sinov: `sb/qrkop.py` — 11 xil nomli do‘kon, har birining 3 fayli skanerda o‘qiladi.

## 58. Ovozlar va o‘rnatish (043)
- **Zakaz ovozi:** ikki ohangli signal, 10 soniya (`lib/sound.ts` → `order`). Sotuvchida qabul qilinmaguncha tinimsiz, do‘konning **Admin** panelida zakaz tushganda va qabul qilinmasa daqiqada bir.
- Panel yopiq bo‘lsa yangi zakaz Adminga ham Telegram va telefon xabari bo‘lib boradi, bir marta (`order_just_new`). Har 15 soniyalik takror faqat Sotuvchida.
- **Kirish ohangi:** har kirganda, ekranga birinchi tegishda (brauzer qoidasi). Boshqa ilovadan 5 daqiqadan keyin qaytsa ham chalinadi. Mijoz telefoni ovozsiz rejimda bo‘lsa jim.
- **O‘rnatish oynasi:** Android | iPhone yo‘riqnomasi birga, o‘z telefoni birinchi ochiladi. Android Chrome’da telefonning o‘z “O‘rnatish” oynasi chiqadi.
- Telegram ohangi (`/ovoz`) ham shu signalga almashdi: avval saqlaganlar botga `/ovoz` yozib qaytadan saqlaydi.

## 59. Umumiy tekshiruv (044)
- Do‘kon sahifasi sarlavhasida doim do‘kon nomi turadi. Topilmagan do‘kon matni to‘g‘rilandi: QR eskirmaydi, do‘kon vaqtincha yopiq bo‘lishi mumkin.
- Kirillcha nomdan havola to‘g‘ri yasaladi (ш=sh, ч=ch, я=ya, ю=yu, ё=yo, ц=ts) va so‘z o‘rtasidan kesilmaydi. Mavjud havolalar o‘zgarmaydi.
- Telegram botda bepul sinovni tasdiqlash ikki bosqichli: “rasm va videoni ko‘rdim”.
- 374 px dan tor ekranda panel menyusi 3 ustun, eng kichik yozuv 11 px; telefonda tugmalar kamida 40 px.

## 60. Video qo‘llanma
- “Do‘kon ochish” (Tariflar) va “Do‘kon ochish” sahifalarida karta turadi (`components/GuideVideo.tsx`). Ixtiyoriy: bosilmaguncha video yuklanmaydi. Ichida 12 ta bo‘limga o‘tish tugmasi bor.
- Fayl: `public/qollanma/dokon-ochish-9.mp4`. Almashtirilsa raqami oshiriladi (`-4`), `GuideVideo.tsx` da nom, uzunlik va bo‘lim soniyalari yangilanadi. Tarif narxi, sinov kuni yoki joylar soni o‘zgarsa, video ham eskiradi.
- Ariza oynasida har bosqich endi tepasidan ochiladi.

## 61. Jonli sayt tekshiruvi (045)
- **Internet uzilsa** hech bir sahifa “bo‘sh”, “faol emas” yoki “do‘koningiz yo‘q” demaydi: `ErrorBox` chiqadi va internet qaytsa o‘zi yuklaydi. Yangi ro‘yxat qo‘shilsa, xatoda `[]` qo‘yilmasin, `bad` holati qo‘yilsin.
- **Ikki marta yozilmaydi:** zakaz (`place_order_once`), taom va Tez menyu (raqami telefonda beriladi, `lib/sure.ts`), do‘kon arizasi. Oldingi zakaz taqdiri noma’lum bo‘lsa, yangisi yuborilmaydi.
- **Zaxira** `stock_add()` bilan qo‘shiladi yoki ayiriladi: tayyor son yozilmaydi.
- **Qidiruv** `search_key()` bilan: `lag‘mon`, `lag'mon`, `lagmon` bir xil. Katta menyuda `name_key` ustuni.
- **Promokod** limiti zakaz bekor yoki rad bo‘lsa qaytadi (`orders_promo_back`).
- **Oynalar** (`Modal`): fon faqat oxirgi oyna yopilganda bo‘shaydi, Escape faqat eng ustidagisini yopadi.
- **Tozalash** (`clean_old_logs`, har kecha): ombor jurnali 60 kun, audit 1 yil, eski ulanishlar. Zakazlarga tegilmaydi.
- Nusxalash hamma joyda `lib/copy.ts` orqali: eski va ilova ichidagi brauzerlarda ham ishlaydi.
- Sinov: `sb/yigirma.py` (e2e dan keyin).

## 62. Mijozdan xizmat haqi olinmaydi (046)
- Mijoz faqat taom va yetkazish narxini to‘laydi. Platforma daromadi — do‘kon tarifi.
- Yangi o‘rnatishda ham o‘chiq turadi. Kerak bo‘lsa: Super Admin → Sozlamalar → “Xizmat haqi faol” va summa; yoqilsa video qo‘llanmadagi jami summa eskiradi.

## 63. Ovoz va tiniq rasm
- **iPhone ovozsiz rejimi:** ovoz `playback` turida chalinadi (`lib/sound.ts`), yon tugma ovozsizda bo‘lsa ham eshitiladi. Mijozda ohang tugagach telefon musiqasiga joy beriladi, xodim panelida doim turadi. iOS 16.3 va eskisida jim fayl yordam beradi.
- **Qotgan audio:** telefon qulfdan ochilgach audio vaqti yurmasa, keyingi tegishda yangisi ochiladi (`alive`).
- **Eshitish:** panel → “Sayt ochiq turganda” qatorida 2 soniyalik namuna.
- **Rasm:** mahsulot 1080 px (170 KB gacha), kartadagi nusxa 720 px (70 KB gacha; ikkala ko‘rinishda ham shu, kattasi faqat taom oynasida), bosqichma-bosqich kichraytirish va yengil o‘tkirlash (`lib/image.ts`). Avval yuklangan rasm o‘zgarmaydi: qayta yuklansa tiniqlashadi.
- **Rasm oynasi:** 700 pikseldan kam joy tanlansa “xira chiqadi” deydi. Katta kartali do‘konda menyuda ko‘rinadigan joy ikki chiziq bilan belgilangan.
- Sinov: `sb/ovoz.py` (e2e + dokonim dan keyin, `PE=0`), `sb/tiniq.py`.
- **404 dan chiqish:** noto‘g‘ri havola, topilmagan do‘kon yoki zakaz “oxirgi sahifa” sifatida eslab qolinmaydi: keyingi safar sayt bosh sahifadan ochiladi. Yangi sahifa qo‘shilsa, `resume-script.ts` dagi `PAGES` ga yozing.

## 64. Joy ogohlantirishi, baho, boshlash varag‘i (047)
- **Joy:** har kuni 10:00 da (`yetkaz-joy`) rasm ombori va baza hajmi tekshiriladi; 80, 90, 95 foizda Super Admin Telegramiga xabar. Super Admin → Yana → Sozlamalar → “Joy”. Pullik tarifga o‘tilsa chegarani shu yerda oshiring. Trafikni baza ko‘rmaydi: Supabase → Usage.
- **Baho:** yetkazilgach kuzatish sahifasi tepasida 5 yulduz (`RateCard`), past bahoda sababi so‘raladi. Do‘konda: Admin → Mijozlar.
- **Boshlash varag‘i:** Admin → QR kodlar → “Boshlash varag‘i”, A4 300 dpi, uch tilda (`lib/start-sheet.ts`). Tugma nomlari o‘zgarsa varaq matnini ham yangilang.

## 65. Cloudflare
- Asosiy manzil: https://yetkazgo.com (Namecheap, 2027-12-28 gacha; nameserver Cloudflare’da; `www` → asosiy domenga). Eski https://app.yetkaz.workers.dev ham ishlaydi va o‘zi yangi domenga o‘tkazadi (`lib/domain-script.ts`). Worker `app`, `wrangler.jsonc`. Kod (`worker/index.js`) faqat video uchun: iPhone videoni bo‘laklab so‘raydi, Cloudflare statik fayli esa bunga javob bermaydi. Sarlavhalar `public/_headers` da.
- Domen almashsa: Cloudflare → Workers → app → Domains, `.env.production` dagi `NEXT_PUBLIC_SITE_URL`, `vercel.json` va Supabase secret `SITE_URL`. Bot funksiyalari ham yetkazgo.com ga havola beradi (qayta joylash: aniq commit’dan import, `verify_jwt` o‘chiq).
- Eski `yetkaz-delta.vercel.app` faqat yangi manzilga yo‘naltiradi (`vercel.json`).

## 66. Sinov: 5 ta bepul, keyin 77 000 (048)
- Birinchi 5 do‘kon: 7 kun bepul. Joy tugagach yangi do‘konlarga “Sinov — 15 kun”, 77 000 so‘m ochiladi (bepul joy bor payt yopiq turadi). Ikkalasidan keyin ham oylik 199 000 so‘m.
- Faqat bepul sinov joyni band qiladi (`free_trials.paid`). Qoida serverda: `store_trial_guard`, `trial_slot_guard`.
- Oxirgi bepul joy band bo‘lganda kutib turgan bepul arizalar 15 kunlikka o‘tadi (`stores.trial_moved`, `trial_move_pending`), egasi panelida sababi yoziladi. Admin joyni ko‘paytirsa, bepulga qaytadi. Botdagi eski “bepul” xabar bosilsa, avval chek so‘raladi.
- Joylar soni va narxlar: Super Admin → Sozlamalar. O‘zgarsa, video ham qayta yig‘iladi.

- **Kesh:** `_headers` dagi vaqt Cloudflare’da 404 javobiga ham qo‘yiladi, shuning uchun `/_next/static/*` 1 kun (immutable emas). Yangilanish paytida fayl topilmay qolsa, `rescue-script.ts` uni keshni chetlab qayta oladi va sahifani o‘zi ochadi (`sb/qotish.py`).

## 67. 28-dekabr: 10 ta xato tuzatildi (049)

1. Sayt fayli kelmay qolsa sahifa bo‘sh turib qolardi: endi 9 soniyada o‘zi qayta ochiladi yoki “Qayta ochish” chiqadi (`rescue-script.ts`).
2. Telegram va push xabarlari eski manzilga olib borardi: `notify`, `admin-bot`, `daily-report` yetkazgo.com bilan qayta joylandi.
3. Sahifalarda asosiy manzil (canonical) yo‘q edi. `/store/` da ataylab yo‘q: hamma do‘kon bitta sahifada.
4. Buyurtmalarim: uzilishda zakaz ro‘yxatdan yo‘qolardi, tugaganlari har 20 soniyada qayta so‘ralardi.
5. Kuryer paneli: uzilishda do‘kon manzili va tarix o‘chib ketardi. Admin va do‘kon panelidagi sonlar ham nolga tushmaydi.
6. Sotuvchi qidiruvi faqat ochiq bo‘limdan izlardi: endi hamma bo‘limdan.
7. Savatda taom kamaysa ham promokod chegirmasi ko‘rinib turardi.
8. Saqlash ketayotganda oyna yopilsa yangi rasm ombordan o‘chib ketardi.
9. Aksiya muddati har saqlashda uzayib ketardi; rad etish ikki marta yuborilishi mumkin edi.
10. Bepul joy tugab arizasi 15 kunlikka o‘tgan (yoki bepulga qaytgan) egasiga xabar bormasdi (049).

## 68. 29-dekabr: 20 ta xato tuzatildi (050)

1. Telefonning “Orqaga”si ochiq oynani yopadi (oldin sahifadan chiqarib yuborardi): `src/lib/back.ts`.
2. Savatda “Orqaga” oldingi bosqichga qaytaradi.
3. Sotuvchi panelida do‘kon ochiq/yopiqligi 60 soniyada va ekranga qaytganda yangilanadi.
4. Mahalla nomi to‘liq yozilib, ro‘yxatdan bosilmasa ham saqlanadi.
5. Mahalla ro‘yxati uzilishdan keyin o‘zi qayta yuklanadi.
6. O‘tmagan parol 15 soniyadan keyin serverdan qayta tekshiriladi.
7. Kuryer arizasida uzilish “do‘kon yo‘q” deb ko‘rinmaydi.
8. Kuryer arizasi holati kelmasa bo‘sh forma chiqmaydi.
9. Taklif kodi uzilishdan keyin o‘zi tekshiriladi.
10. Taom narxi “25.000” deb yozilsa 25 000 bo‘ladi (oldin 25 so‘m saqlanardi). Promokod va tannarx ham.
11. Tarif narxi va xizmat haqi ham shunday.
12. Zakaz telefon bo‘yicha +998 siz, chiziqchali va oxirgi raqamlari bilan topiladi.
13. Ism tutuq belgisi har xil yozilsa ham topiladi.
14. Kuryer almashtirilsa eski kuryerga “sizdan olindi” xabari boradi (`released`).
15. Do‘kon “Mijoz olmadi” desa kuryerga xabar boradi.
16. Xodim paroli tiklansa eski telefoniga zakaz bormaydi.
17. Sozlamada faqat o‘zgargan katak yuboriladi: ikki telefon bir-birinikini o‘chirmaydi.
18. Kunlik hisobot Telegram band bo‘lsa 3 marta uriniladi, bormagani “yuborildi” deb belgilanmaydi.
19. Do‘kon kartasi raqami xato bo‘lsa ogohlantiradi (`cardOk`).
20. Platforma kartasi raqami to‘g‘rilandi (`PLATFORM_CARD`).

Egasi tanlagan 2 o‘zgarish: rad sababi mijoz xabarida; bitta Wi-Fi’dan bitta do‘konga chegara 8 → 20.

## 69. 29-dekabr: bosh sahifa va do‘kon havolasi

- `yetkazgo.com` yozilsa mijozga doim bosh sahifa ochiladi. Oxirgi ish panelini ochgan xodimga o‘sha panel chiqadi (`src/lib/resume-script.ts`, `PANELS`).
- Do‘kon havolasi Telegram kabi joyga tashlansa do‘kon nomi, turi va rasmi chiqadi (`worker/index.js`, `shop`).
- `/sitemap.xml` ga ochiq do‘konlar o‘zi qo‘shiladi (`siteMap`).
- Worker’ga ikkita ochiq qiymat kerak: `SB_URL`, `SB_KEY` (anon). `run_worker_first`: `/qollanma/*.mp4`, `/store/`, `/sitemap.xml`.

## 70. 29-dekabr: ariza kutayotgan egaga ilova eslatmasi

Ariza yuborilgach (`/pricing/` va `/panel/`) “Ilovani o‘rnating: yopiq bo‘lsa ham ovoz keladi” kartasi chiqadi (`WaitInstall`). Tasdiqlangach yo‘qoladi, o‘rniga PRO paneldagi `OwnerAlerts` turadi. Do‘kon ilovalari (App Store, Play Market) hozircha qilinmaydi: egasi bepul yo‘lni tanlagan.

## 71. 29-dekabr: 4 ta tuzatish (051, 052)

- Do‘kon tarifi zakaz yo‘lda turganda tugasa ham kuryer do‘kon manzili va telefonini ko‘radi (`my_courier_work_stores`).
- 10 daqiqa javobsiz zakaz xabarida do‘kon telefoni yoziladi.
- Bitta Wi-Fi’dan hamma do‘konga jami chegara 25 → 60 (bitta do‘konga 20).
- Tashrif statistikasi: Cloudflare → Analytics → Web analytics (`src/lib/stats-script.ts`). Faqat bosh, do‘kon, tariflar va yordam sahifalari.
- 051: PRO panel ulangan sotuvchi va kuryer telefonini to‘g‘ri ko‘rsatadi.

## 72. 29-dekabr: parollar, 3 qadam, xato xabari (053)

- **Parol so‘ralmaydi.** Do‘kon egasi faqat ism va telefon yozadi. Ariza yuborilgach sayt 4 ta parol yaratib, bitta oynada ko‘rsatadi (`NewPasswords.tsx`, `lib/pass-pack.ts`). Bazada shifrlangan. Ochiq matni “Saqlab oldim” deguncha faqat o‘sha telefonda turadi, keyin o‘chadi.
- **Birinchi 3 qadam** (`FirstSteps.tsx`): PRO va Admin panelida taom, yetkazish narxi, QR. Uchalasi tugasa qayta chiqmaydi.
- **Ishchiga yuborish:** Admin → Parollar. Telegram orqali faqat havola ketadi.
- **Xato Telegramga:** `log_client_error` yangi xatoda `admin-bot`ga `site_error` yuboradi. Bir xil xato kuniga 1 marta, jami ko‘pi bilan 5 ta.

## 73. 29-dekabr: o‘rnatish, pastki menyu, aksiya

- **O‘rnatish** (`Install.tsx`): har kimga faqat o‘z telefonining yo‘li. Android Chrome’da 1 bosish. Telegram, Instagram va Google ilovasi ichida bitta tugma sahifani Safari yoki Chrome’da ochadi (`/?ornat=1`, oyna o‘zi chiqadi). iPhone’da Apple avtomatik o‘rnatishga ruxsat bermaydi: 3 ta bosish rasmi bilan.
- **Do‘kon ochish** havolasi do‘kon sahifasi, sotuvchi va kuryer panellarida chiqmaydi.
- **Aksiyalar** bosh sahifada chiqmaydi, faqat do‘konning o‘z sahifasida.

## 74. 29-dekabr: muzlatish (054)

- **Muzlagan do‘kon** = admin “Muzlatish” bosgan yoki tarifi tugagan. Mijozga ko‘rinmaydi, 4 ta paneli ham ochilmaydi (bazada `store_frozen()`, ekranda `Frozen.tsx`). Mahsulot, zakaz va mijozlar o‘chmaydi. Egasining panelida to‘lov kartasi chiqadi.
- Oxirgi 24 soatdagi tugallanmagan zakaz bo‘lsa, panel o‘sha tugaguncha ishlaydi, yangi zakaz tushmaydi.
- **7 → Do‘konlar:** bitta ro‘yxat, ishlayotganlar tepada, muzlaganlar pastda. “To‘lov qildi — ochish” bosilsa do‘kon va panellari ochiladi. Moderatsiya bo‘limi olib tashlandi: tarif, individual narx va ko‘rinish “Tarif va ko‘rinish” tugmasida.

## 75. 29-dekabr: egasi uchun qulaylik (055)

- **Do‘kon tayyorligi** (`FirstSteps.tsx`): 5 ta taom, yetkazish narxi, QR, muqova, logo, zakaz ovozi. Foizda ko‘rinadi, 100% bo‘lsa yo‘qoladi. Asosiy 3 tasi bajarilgach yashirsa ham bo‘ladi.
- **YETKAZ shu oy sizga nima berdi** (`ProMonth`, `store_month()`): shu oyda tugagan zakaz, tushum va yangi mijoz. Faqat haqiqiy raqam.
- **Rasm cheti:** tik rasm qo‘yilsa bo‘sh joy o‘sha rasmning xira nusxasi bilan to‘ladi (`PhotoEditor.tsx`). Logo va profil rasmida oq qoladi.
- Takroriy QR tugmalari va har bo‘limdagi yo‘riqnoma ro‘yxati olib tashlandi. Hamma hududda yetkazish narxi bir xil bo‘lsa, do‘kon sahifasida darrov narx ko‘rinadi.

## 76. Aniq joy, 5 daqiqa va bekor qilish (056)

- **“Turgan joyimni aniqlash”**: savatda, manzil oynasida, do‘kon arizasida va sozlamasida. Joylashuv faqat tugma bosilganda bir marta so‘raladi. Nuqta `orders.cust_lat/cust_lng` va `stores.lat/lng` ga yoziladi; tuman markazidan farq qilsa “belgilangan” hisoblanadi (`isPinned`, `src/lib/joy.ts`).
- Tuman: `public/tumanlar.json`. Toshkent shahri va viloyati, Sirdaryo, Jizzax, Surxondaryo — OpenStreetMap (ODbL, github.com/akbartus/geojson-uzbekistan), aniq. Qolgan viloyatlar — geoBoundaries (CC BY 3.0 IGO), chegarasi bir necha km gacha xato bo‘lishi mumkin: u yerda OpenStreetMap Nominatim javobi ustun, odam ham qo‘lda to‘g‘rilaydi.
- Ko‘cha nomi — Nominatim (qoidasi: https://operations.osmfoundation.org/policies/nominatim/), xarita rasmi — tile.openstreetmap.org (https://operations.osmfoundation.org/policies/tiles/). Ikkalasi bepul, kafolatsiz; buyurtma juda ko‘paysa pullik xizmatga o‘tiladi. Javob bermasa ham nuqta va buyurtma ishlayveradi.
- Kuryerda nuqta belgilangan bo‘lsa “Aniq nuqtaga yo‘l” chiqadi, bo‘lmasa manzil matni bilan qidiriladi.
- Buyurtma 5 daqiqa qabul qilinmasa mijozga “Do‘konga qo‘ng‘iroq qiling” chiqadi.
- Mijoz faqat do‘kon qabul qilguncha bekor qiladi (`cancel_order_core`). Do‘kon o‘zi rad eta oladi.

## 77. Zakaz xabari aniq yetadi, qisqa havola (057)

- **Kimga:** yangi zakaz Sotuvchi va do‘kon egasiga (Telegram + telefon xabari), do‘konning o‘z kuryeriga “zakaz tushdi” deb bir marta; taom tayyor bo‘lganda kuryerga “Olib keting”.
- **Takror:** qabul qilinmasa har 3 daqiqada, 31 daqiqagacha. Hech kimga yetmagan bo‘lsa 15 soniyada qayta uriniladi (4 marta). Hisobi `order_rings` jadvalida (`ring_mark`, `ring_list`).
- Mijoz xaritada nuqta belgilagan bo‘lsa Telegram xabarida “📍 Mijoz joyi: aniq nuqta” tugmasi bor (`order_pin`).
- **iPhone ovozi:** `src/lib/sound.ts` ohangni `<audio>` orqali chaladi. Brauzer qoidasi: birinchi tegishgacha ovoz chiqmaydi.
- **Qisqa havola:** `yetkazgo.com/<nomi>` → `worker/index.js` do‘konga olib boradi; eski `/store/?slug=` va QR kodlar ham ishlaydi. Cloudflare’da `not_found_handling: none` bo‘lishi shart.
- **Yetkazish:** Sotuvchi panelida `DeliveryBoard.tsx`: kuryer bo‘lmasa sotuvchi o‘zi yetkazadi.
- **Trafik:** jonli aloqa ishlasa zaxira so‘rovlar daqiqada 1–2 marta, fon oynada to‘xtaydi.

## 78. Ko‘rinishni egasi tanlaydi, sotuvchi boshidan oxirigacha yetkazadi (058)

- Qatorda 1 ta yoki 2 ta: PRO panelida va Admin → Do‘kon sozlamalarida (`LayoutCard`, `store_set_layout`). 7-panelda bu tanlov yo‘q.
- Sotuvchi → Yetkazish: qabul qilish, tayyorlash, yo‘lga chiqish va topshirish bitta joyda (`DeliveryBoard.tsx`).

## 79. Chiroyli zakaz raqami, manzil xotirasi, mas’ul raqam (059)

- **Zakaz raqami:** `yetkaz2023`. Bazada saqlanmaydi: tartib raqamidan hisoblanadi (`orderCode`, `src/lib/format.ts` va `supabase/functions/_shared/raqam.ts` — ikkalasi bir xil bo‘lishi shart), hech qachon takrorlanmaydi. Panelda `yetkaz2023` yoki `2023` deb qidiriladi.
- **Manzil xotirasi:** oxirgi 6 ta manzil faqat mijoz telefonida (`src/lib/old-places.ts`). Tuman yoki mahalla almashsa shu joydagi eski manzil tiklanadi; do‘kon hozirgi manzilga yetkazmasa “Oldingi manzilingiz” chiqadi.
- Mahalla tanlanmaguncha yetkazish narxi summaga qo‘shilmaydi (“Yetkazishsiz”).
- **Mas’ul raqam:** `stores.delivery_phone` (Admin → Do‘kon sozlamalari). 5 daqiqada qabul qilinmasa kuzatish sahifasida chiqadi va ulangan mijozga xabar boradi (`slow`, `order_rings.slow_at`). Bo‘sh bo‘lsa do‘kon telefoni.
- “Savatga o‘tish” paneli faqat do‘kon sahifasida. Xodim xabarlarida buyurtma berilgan aniq vaqt bor.

## 80. Bot: avval kanalga obuna, iPhone ovozi (060)

- Bot `@yetkazgoo` kanaliga obuna bo‘lmagan odamdan avval obuna so‘raydi. Obuna bo‘lishi bilan (yoki “Obuna bo‘ldim” bosilganda) nima uchun kelgan bo‘lsa, o‘sha ish o‘zi davom etadi (`tg_gate`).
- **Shart:** bot kanalda administrator bo‘lishi kerak. Bo‘lmasa tekshiruv o‘chiq turadi va hech kim to‘silmaydi. Holati: Super Admin botga `/holat` yozadi.
- Ulangan sotuvchi, egasi va kuryerga zakaz xabari obunaga bog‘liq emas. `/stop` ham doim ishlaydi.
- **iPhone ovozi:** sahifani surish ovoz ochish urinishi hisoblanmaydi (oldin 8 marta surilsa ovoz o‘chib qolardi); osilib qolgan urinish qaytadan ochiladi; `blob:` ochilmasa `data:` beriladi; umuman ochilmasa sababi xatolar jurnaliga yoziladi (`src/lib/sound.ts`).

## 81. Yoniga taklif va ovoz tugmasi (061)

- Savat → **“Yoniga nima olasiz?”** → Manzil (`src/components/AddOns.tsx`). Savatdagi taom bo‘limiga qarab suv, non, salat chiqadi; “Kerak emas” bosilsa manzilga o‘tadi. Savatda allaqachon bor bo‘lim so‘ralmaydi, taklif bo‘lmasa qadamning o‘zi chiqmaydi.
- Sotuvchi → Mahsulotlar → **Yoniga taklif** (`PairsEditor.tsx`, `store_set_pairs`, `stores.pairs`). Belgilanmaguncha tayyor moslik ishlaydi (`src/lib/pairs.ts`).
- Suv va non — oddiy mahsulot, 100 talik limit ichida. Yangi mahsulot bo‘limi nomidan o‘zi topiladi.
- Paneldagi ovoz tugmasi endi ovozni o‘chirmaydi: namunasini chaladi va chiqqan-chiqmaganini aytadi (`yetkaz_sound_v2`).

## 82. 3 ta panel va 4 ta tugma (062)
- Har do‘konda 3 ta panel: **Egasi** (raqam va parol bilan; buyurtma, menyu, pul, sozlama — hammasi), **Sotuvchi**, **Kuryer** (faqat parol bilan). PRO va Admin birlashdi. Eski Admin paroli bor do‘konda ishlayveradi: egasidan farqi — tushum va kartani ko‘rmaydi.
- Telefonda pastda ko‘pi bilan 4 ta tugma: Buyurtma, Menyu, Pul, Do‘kon. Panelda mijoz menyusi va sayt osti ko‘rinmaydi. Kam kerak bo‘limlar “Do‘kon” (sotuvchida “Yana”) ichida.
- Sozlamalar 7 bo‘lak (`StoreSettings part=`): bittasi ochiladi, faqat o‘sha tekshiriladi va saqlanadi.
- Baza: `my_own_store()`; `my_boss_store`, `my_store_ids`, `is_store_seller` egasini ham taniydi. Sotuvchining telefoni ulanmagan bo‘lsa, kutayotgan zakaz xabarlari egasiga boradi (`store_seller_reached`).
- **“7” paneli aralashmaydi:** faqat Arizalar va Do‘konlar. Kuryer arizalari, savdo, foydalanuvchilar, tarif narxlari — Profil → “Sayt sozlamalari” (`/admin/?b=more`). Super Admin o‘z do‘koniga Profil → “O‘z do‘konim paneli”dan kiradi. “7”da do‘kon zakazi, do‘kon panelida ariza jiringlamaydi (`OrderBell.tsx`).

## 83. YETKAZ’ga yozish, butunlay o‘chirish, ovoz tekshiruvi (063)
- **Suhbat:** Yordam sahifasi tepasida hamma muammosini yozadi (hisobsiz ham). `help_threads`, `help_msgs`; faqat `help_*` funksiyalari orqali. Hisobsiz odamning kaliti telefonida (`yetkaz_yordam`): suhbatni faqat o‘zi ko‘radi, keyin kirsa hisobiga o‘tadi.
- **Javob:** “7” → **Murojaatlar** yoki Telegram: `admin-bot` xabariga reply yoki “Javob yozish”. Faqat ulangan Super Admin. Javob saytda chiqadi; hisobi borga telefon xabari va Telegram ham boradi (`notify`, `help_reply`).
- Cheklov: 10 daqiqada 10 ta xabar, bitta internetdan kuniga 5 ta yangi suhbat.
- **Butunlay o‘chirish** muzlatilgan do‘konni zakazlari tarixi bilan o‘chiradi. Super Adminning o‘z hisobi qoladi.
- **Ovoz tekshiruvi** (`SoundTest.tsx`): qo‘ng‘iroq chalinadi, odam eshitgan-eshitmaganini aytadi, jim bo‘lsa 3 xil usul sinaladi va eshitilgani shu telefonda eslab qolinadi (`yetkaz_ovoz_yoli`). Natija: `sound_checks`.

## 84. Kuryer naqdi, mijozni qaytarish, do‘kon bonusi (064)
- **Kuryerdagi naqd pul** (`CashBoard.tsx`, `cash_taken`, `courier_cash`, `courier_cash_take`): kuryer yetkazgan naqd zakazlar summasi egasining “Pul”ida, sotuvchining “Yetkazish”ida turadi. “Oldim” faqat ekranda ko‘ringan zakazlarni yopadi. Kuryer o‘z summasini “Menda” va “Tarix”da ko‘radi (`my_cash`).
- **Kelmay qolgan** (`WinBack.tsx`, `store_lapsed`, `winbacks`): 14, 30, 60 kundan beri olmaganlar. SMS egasining telefonidan ketadi; yozilgani 30 kun belgilanib turadi. Faqat egasi.
- **Do‘kon olib kelsa** (`InviteShop.tsx`, `store_referrals`): `/pricing/?dost=<slug>`. Yangisi oylik (sinov emas) tarifni to‘lab tasdiqlangach ikkalasiga 7 kun, bitta yangi do‘kon uchun bir marta.
- Yopilgan yoki o‘chirilgan do‘kon sahifasida eski savat osilib qolmaydi. Kuryerda zakaz bo‘lsa, ulash oynasi pastda turadi.

## 85. Ochilish narxi va 1 oy bonus (065)
- Birinchi `settings.launch_slots` (50) ta tasdiqlangan do‘konga oylik 199 000 (`stores.launch_price`), keyin `plans.START.price` o‘zi `settings.full_price` (299 000) bo‘ladi. Joylar tugaguncha ariza yuborganlarga ham 199 000 qoladi. Tarif kartasidagi chizilgan narx faqat chegirma haqiqatan ishlab turganda ko‘rinadi (`launch_left()`).
- **1 oy bepul olish** (Do‘kon → Bonus): olib kelingan 2 ta do‘kon oylikni to‘lasa, olib kelganga 1 oy (`pay_referral`, `store_referrals.rewarded_at`). 064 dagi 7 kunlik bonus o‘rniga. Tasdiqlangan do‘konga bot ham aytadi.

## 86. Chalkash joylar soddalashtirildi
- Savatda “Davom etish”; “Buyurtma berish” faqat oxirgi bosqichda. Do‘kon yoqmagan to‘lov usuli ko‘rinmaydi.
- Tariflar sahifasi va arizada faqat hozir ochiq tariflar turadi. Telefonda ariza oynasining asosiy tugmasi birinchi.
- Kirish sahifasidan yo‘q bo‘lgan Admin paneli matni olindi. “7”da tasdiqlangach belgi darrov yangilanadi.

## 87. Soddaroq panel va do‘kon sahifasi (066, 30-dekabr)
- Buyurtma bo‘limida **bitta katta zakaz va bitta katta tugma**. Qabul qilingach shu zakazning keyingi tugmasi o‘sha joyda chiqadi (`OrdersBoard`: `one`, `queue`, `follow`). Qolganlari pastda navbatda, mijoz va chek “Batafsil” ichida. Yangi zakaz qolmasa “Jarayonda” o‘zi ochiladi.
- `PanelTour.tsx`: birinchi kirganda 3 qadam, shu telefonda bir marta (`yetkaz_yol_<kim>`).
- Taom qo‘shish: rasm, nom, narx. Qolgani “Yana” ichida, yangi taom soni cheksiz.
- Do‘kon sahifasi: ma’lumot ixcham, muqova faqat bosh sahifada, taomlar birinchi ekranda qatorda 2 tadan, bo‘limlar bitta qatorda suriladi. 066: yangi do‘kon `layout = 'B'` bilan ochiladi.

## 88. Uch panel, chegirma, oq fon, kataklar (067, 30-dekabr)
- **Egasi**: Do‘kon, Tushum, Zakazlar (kuzatuv; kuryer bo‘lmasa “o‘zim bajaraman”). **Sotuvchi**: Mahsulot, Zakazlar (`KitchenBoard`, faqat ko‘radi; olib ketish zakazida tugma bor), Yana. **Kuryer**: yangi zakazni `courier_accept` bilan qabul qiladi (yangi raqam bo‘lsa avval qo‘ng‘iroq), “Oldim — yo‘ldaman”, “Yetkazildi”, rad etish va soxta belgisi.
- **Mahsulot joylash** (`AddProduct.tsx`): rasm, nom, joy, narx, son; har safar bitta savol. Tahrirda hamma maydon.
- **Oq fon** (`lib/white.ts`, `public/oqfon`): U²-Net kichik modeli (Apache-2.0) va onnxruntime-web 1.18 (MIT). Telefonning o‘zida ishlaydi, faqat tugma bosilganda ~15 MB yuklanadi.
- **Chegirma** (`SaleCard`, `set_sale`, `product_sale` triggeri): yoqsa hamma narx tushadi, `full_price/full_old/full_variants` asl narxni saqlaydi, o‘chirsa qaytadi. Savat va server narxni shu jadvaldan oladi.
- **Vaqt**: `stores.real_minutes` — oxirgi 20 ta yetkazilgan zakaz o‘rtasi, 3 tadan keyin chiqadi. Taxminiy 25 daqiqa olib tashlandi.
- **Hudud**: faqat do‘konning o‘z viloyati, yaqinidan uzog‘iga (`stores_own_region_trg`).
- **Do‘kon sahifasi**: `lib/groups.ts` kataklari (bo‘limlar soniga moslashadi), “+ Savatga” va − 1 +, bo‘lim oxirida keyingi joy, savat butunlay bosiladi.

## 89. YETKAZGO nomi va yangi logotip (30-dekabr)
- Logotip vektorda: `src/lib/brand.ts` (yo‘llar, `drawMark`, `drawWord` — QR, vizitka va varaq shundan chiziladi), `src/components/Brand.tsx` (`BrandMark`, `BrandWord`). Rasmlari `public/belgi*.png|svg`, ulashish rasmi `public/ulashish.png`. Rasm almashsa fayl nomini ham almashtiring, telefonlar eskisini saqlab qoladi.
- Hamma ko‘rinadigan joyda nom YETKAZGO; zakaz raqami `yetkaz1234`, xotira kalitlari `yetkaz_…` va GitHub nomi eskicha.
- Video qo‘llanma yangi 3 panel bilan qayta olindi (`dokon-ochish-7.mp4`, 3:55).
- Sayt doim oq: `color-scheme: only light` (`globals.css`, `layout.tsx`, `sw.js`). iOS va Android brauzerlari qora rejimda saytni o‘zicha qoraytirmaydi. Olib tashlanmasin.

## 90. Oylik narx doim 199 000 (068, 31-dekabr)
- 299 000, chizilgan narx va “birinchi 50 ta do‘kon” qoidasi olib tashlandi (`settings.launch_closed_at` to‘ldirildi, §85 dagi narx almashishi ishlamaydi). Narx faqat “7” → tarif narxlaridan o‘zgaradi. 2 ta do‘kon olib kelsa 1 oy bepul — qoldi.

## 91. “+” animatsiyasi, sotuvchi ma’lumoti, 3 parol nusxasi (31-dekabr)
- `src/lib/fly.ts`: savatga qo‘shilganda rasm savatga uchadi (harakat kamaytirilgan telefonda uchmaydi). Xabar faqat birinchi qo‘shishda chiqadi.
- Sotuvchi “Ma’lumot”i (`products.description`) mahsulot joylashda ham, Tahrirda ham yoziladi, kartada va mahsulot oynasida ko‘rinadi. Tahrirda hamma katak ochiq, “Saqlash” pastda qotgan.
- Porsiya yoki qo‘shimcha nomiga narx yozilsa saqlanmaydi (`readRows`), 5 mln dan katta narxda bir marta so‘raladi (`BIG_PRICE`).
- `NewPasswords`: oldin ochilgan akkauntda “Yangi parol yaratish” bor, shunda nusxaga 3 ta panel ham paroli bilan tushadi.
- Egasi panelida “Bugungi savdo” (`TodayBox`), kuryerda bugun yetkazgani va yetkazish puli.

## 92. “Eng ko‘p olinadi”, “Rahmat!” va 100 do‘konlik yuk (069, 31-dekabr)
- `stores.top_product`: oxirgi 30 kunda kamida 3 ta yetkazilgan zakazga tushgan mahsulot (`store_real_time` triggeri). Do‘kon sahifasi tepasida chiqadi; hali yo‘q bo‘lsa “Ommabop” belgilangani “Do‘kon tavsiyasi” bo‘ladi. Menyuda 4 tadan kam bo‘lsa chiqmaydi.
- `Thanks.tsx`: zakaz berilgach `&yangi=1` bilan ochiladi, 4 soniyada yopiladi, qayta chiqmaydi.
- Kuryer jonli aloqasi faqat o‘z do‘koni zakazlarini oladi. `courier_need_calls` 128 ms dan 2 ms ga tushdi.
- Yuk sinovi (2 yadroli sinov serveri): 200 do‘kon, 20 000 taom — 18/18; 300 000 zakazli bazada 100 do‘kon paneli + 300 mijoz: 25 820 so‘rov, xato 0, zakaz berish o‘rtacha 42 ms.

## 93. Bot: rahmat, bo‘limlar va yo‘qolmaydigan xabar (070, 31-dekabr)
- Ulanganda bot ism, panel va do‘kon nomi bilan rahmat aytadi. Xodim ulansa yoki uzilsa (/stop, blok), do‘kon egasiga xabar boradi.
- Pastdagi doimiy bo‘limlar rolga qarab chiqadi: Zakazlar, Bugun, Jamoa (faqat egasi), Arizalar (faqat boshqaruv), Panel, Ovoz, Qayerga ulangan, Yordam. Ma’lumot faqat o‘sha Telegram ulangan paneldan olinadi (`bot_open_orders`, `bot_today`, `bot_team`).
- Yuborishning yagona yo‘li `supabase/functions/_shared/tg.ts`: butun bot sekundiga 25 ta (`tg_turn`), 429/5xx/uzilishda navbat (`tg_outbox`), zakaz holati o‘zgarsa eskirgan xabar ketmaydi.
- Baza chaqirig‘i 5xx bo‘lsa yoki ulanmasa qayta boradi (`notify_calls`, `notify_retry`). Jiringlash bir vaqtda bitta joyda ishlaydi (`tg_lease`, `ring_claim`).
- Sinov: 100 do‘kon, 275 telefon, soxta Telegram (429, 500, uzilish, blok) — 49/49. Baza savollari 10 000 do‘konda ham 50 ms dan tez.

## 94. Telegram ichidagi ilova, botda qabul qilish, katta kartalar va tez javob (071, 31-dekabr)
- **Botdan ariza:** “🏪 Do‘kon ochish” (yoki havola `t.me/yetkazgo_uz_bot?start=dokon`) Telegram ichida `/tg/?q=ariza`ni ochadi. Raqam “Raqamimni yuborish” bilan bir bosishda keladi (`tg_phones`, 1 kundan keyin o‘chadi), parolni sayt yaratadi, Telegram o‘zi ulanadi.
- **Parolsiz panel:** ulangan odam bot tugmasidan `/tg/?q=panel`ga kiradi. Kimligini Telegram imzosi bildiradi (`_shared/initdata.ts`, 1 soat amal qiladi), kirish kaliti bir martalik. Admin panel va do‘koni bor yangi Telegram uchun baribir parol so‘raladi.
- **Botda qabul qilish:** kuryer xabaridagi “✅ Qabul qilaman” → `bot_accept` → paneldagi `courier_accept`ning o‘zi. Yangi raqamda avval qo‘ng‘iroq so‘raladi.
- **Bosh sahifa:** katta rasmli kartalar va shu do‘konning 4 ta mahsuloti (`home_stores` → `tops`). Til kartasi birinchi kirishda tepada, keyin pastda.
- **Tezlik:** `/tez/app_boot`, `/tez/home_stores`, `/tez/store_page` Cloudflare xotirasidan beriladi (`worker/index.js`), yangisi orqada olinadi. `yetkazgo.com/<nom>` o‘tkazishsiz ochiladi.
- Sinovlar: `ilova71.py` 47/47, Cloudflare kodi 16/16, `bot100.py` 49/49.

## 95. Bekor qilish yo‘q, ixcham til qatori, rasmli do‘kon kartasi (072, 31-dekabr)
- Mijoz do‘konga tushgan zakazni bekor qila olmaydi: tugma ham, serverdagi ruxsat ham olindi (`cancel_order_core`). O‘rnida “Do‘konga qo‘ng‘iroq”. Rad etish sotuvchi, kuryer va adminda qoldi.
- Til bosh sahifa tepasida bitta ixcham qator (`LangBar`).
- Do‘kon kartasi (`StoreCard`): muqova va kirish surati yonma-yon, logotip nom yonida; mahsulot yo‘q. Do‘kon sahifasi tepasida ham shu rasmlar, bossa uchalasi katta ochiladi (`StorePhotos`).
- Kuryeri botga ulanmagan do‘konda yangi zakaz xabarida ogohlantirish chiqadi (`order_courier_reached`).
- Tuzatildi: do‘kondan ortga qaytganda ro‘yxat boshiga tushib qolardi; til almashganda sahifa eski joyga sakrardi.

## 96. Do‘kon rasmi: bitta katta rasm va logo (073, 31-dekabr)
- Do‘kon ochishda va Sozlamalarda 2 ta joy: “Do‘kon rasmi” (2:1, majburiy) va “Logo” (1:1, ixtiyoriy). Kirish surati so‘ralmaydi (`register_store`).
- Logo bo‘lmasa sayt do‘kon nomining bosh harflaridan rangli belgi yasaydi (`StoreLogo`).
- Yonma-yon ikkala joy tagida “Mijozga shunday ko‘rinadi”: bosh sahifadagi kartaning o‘zi (`StoreLook`).
- Muharrir (`PhotoEditor`): surat ramkani to‘liq to‘ldiradi; logotip kabi bir xil fonli rasm kesilmaydi, foni davom ettiriladi. Xira chet yo‘q. Avval yuklangan rasmda xira chet rasmning o‘zida qolgan: qayta yuklansa yo‘qoladi.
- Video qo‘llanma qayta olindi (`dokon-ochish-8.mp4`, 3:57).
- Sinovlar: `rasm73.py` 23/23, `e2e.py` 49/49, `hack.py` 169/169.

## 97. 34 ta muammo tuzatildi (074, 31-dekabr)
- **Kuryer ulanmagan do‘kon** yetkazishga zakaz olmaydi: `stores.courier_ready` (trigger + daqiqada `refresh_couriers`), tekshiruv `store_courier_ok`. Ulangan — kuryer botga bog‘langan yoki bildirishnomasi yoqilgan. Egasi panelida `NoCourier` kartasi.
- **Bekor qilish**: do‘kon 10 daqiqa javob bermasa mijozda “Bekor qilish” chiqadi. 30 daqiqadan beri olinmagan zakaz va 12 soatda o‘zi yopilgani haqida mijozga xabar (`wait`, `closed`).
- **Hudud**: yangi mijozdan so‘raladi (`AreaAsk`), do‘konga kirganda o‘zgarmaydi, ro‘yxatda faqat o‘z viloyati.
- **Yopilish**: qolgan vaqt tayyorlashga yetmasa zakaz o‘tmaydi (`store_minutes_left`, vaqti yozilmagan bo‘lsa kamida 10 daqiqa).
- **Topshirish kodi**: 4 raqam mijozda (`order_codes`, `track_order.code`), kuryer `courier_deliver` bilan topshiradi. Kodsiz topshirilgani do‘konda ko‘rinadi (`orders.no_code`).
- **Bonus** faqat shu telefon yoki hisobdan berilgan zakazlar bo‘yicha (`place_order_proof`). **Soxta zakaz**: avval qo‘ng‘iroq natijasi (`close_fake_order`), raqam egasi aybdor bo‘lmasa belgilanmaydi.
- **Do‘kon tarifi** begonaga ko‘rinmaydi: ustun ruxsatlari + `stores_full()`. `stores` dan `*` so‘ralmaydi: `lib/store-cols.ts`. Yangi ustun qo‘shilsa, `grant select (ustun) on stores to anon, authenticated` ham kerak.
- **Qidiruv**: aynan topilmasa o‘xshashi (`search_near`, pg_trgm; do‘kon ichida `near()`).
- **Zaxira**: har kecha baza va rasmlar Cloudflare KV (`ZAXIRA`) ga ham ko‘chadi (`/zaxira/`, chipta `backup_tickets`), natijasi `backup_log`. 7 kundan beri ishlatilmayotgan rasm, nusxasi bo‘lsa, o‘chiriladi.
- **Shaxsiy ma’lumot**: zakazdagi ism, telefon va manzil 1 yildan keyin o‘chadi. YaTT/MChJ nomi va STIR: “7” → Sozlamalar.
- “Taom” va “menyu” o‘rniga “mahsulot”. Vizitka faqat oylik tarifda. Kuryer “Do‘kon uchun” → “Men kuryerman” orqali kiradi.
- Sinovlar: `yangi74.py` 46/46, `e2e.py` 51/51, `hack.py` 169/169, `bot100.py` 54/54, Cloudflare zaxira 12/12, WebKit panellar xatosiz.

## 98. Kuryer ishda/dam va 9 ta yangi muammo (075, 31-dekabr)
- Kuryer: "Ishdaman / Dam olaman" (panel va botda, `courier_duty`, `bot_duty`). Hamma kuryer dam olsa, do'kon yetkazishga zakaz olmaydi, egasiga 8 soatda bir marta aytiladi.
- "Men ololmayman" (`courier_decline`, `bot_decline`): zakaz boshqa kuryerlarda qoladi. "Zakazni bekor qilish" alohida tugma.
- Kodsiz har topshirish egasiga xabar bo'lib boradi (`nocode`). Kuryerdagi zakazni do'kon yopa olmaydi.
- Qo'ng'iroq faqat raqam shu telefonda isbotlangan bo'lsa shart emas (`orders.phone_ok`).
- Telefonini almashtirgan doimiy mijoz: "Bonusni tiklash" (`restore_bonus`).
- Savatning har bosqichida do'kon yopilgani aytiladi; "Xabar olish" tugmasi katta va tepada; eski qidiruv saqlanmaydi.
- Sinov: sb/yangi75.py (80), wk75.py (Safari dvigateli).

## 99. Oynalar va bo'sh joylar (31-dekabr)
- Telefonda hamma oyna pastdan chiqadi, sarlavha va "Yopish" qotib turadi. `Keyboard.tsx`: klaviatura ochilsa oyna qolgan joyga sig'adi, yopilsa iPhone'da surilib qolmaydi.
- `body.has-foot`: sahifa oxiridagi bo'sh joy endi `:has` ga bog'liq emas.
- Ariza: sinovdan foydalangan hisobga boshidan oylik tanlanadi; raqam ishlatilgan bo'lsa xato yonida "Oylik tarif bilan davom etish".
- Yuqori qator oq (theme-color). Sinov: sb/yangi76.py (20).

## 100. Hamma qurilmaga moslash (31-dekabr)
- Yordamdan telefon raqami olindi. Muammo: Yordamdagi chat. @ozodbekvaliyevv faqat do'kon egalariga (hamkorlik).
- Fon: `body` oq (iPhone soat qatori uchun), kulrang faqat `.main` da. Yuqori va pastki qatorlar shaffof emas.
- `.slim` keng ekranda 760 px; tariflar ustunlari teng; yotiq iPhone'da `safe-area-inset-left/right`.
- Sinov: sb/qurilma.py (12 qurilma, 300 ekran), uzil.py, maymun.py.

## 101. Kodsiz topshirish, yumshoq kuy, tayyor bo'lish vaqti, tezlik (076, 31-dekabr)

- **Kod yo'q** (egasi tanladi): kuryer "Yetkazildi" → "Ha, topshirdim". `076_kodsiz.sql`: `place_order` kod yaratmaydi, `courier_deliver` kodni tekshirmaydi (ochiq qolgan eski oyna uchun turibdi). `order_codes` jadvali va `no_code` ustuni eski yozuvlar uchun.
- **Ovoz** (egasi tanladi, "A"): `src/lib/sound.ts` → `SCORE.order`, `BELL`. Bot ovozi `public/ovoz/yetkaz-kuy.mp3` (Telegram chegarasi: 5 soniya).
- **Mahsulot**: joylashning 5-qadamida "Qanchada tayyor bo'ladi?" (suv, oziq-ovqat va boshqa buyumda "Tayyor turadi" oldindan). Mijoz oynasida "Tayyor bo'lishi" va "Ma'lumot" alohida katakda.
- **Tezlik**: `public/sw.js` kod fayllarini telefonda saqlaydi; tarmoq 1,5 soniyada javob bermasa sahifaning oxirgi nusxasi chiqadi. Narx va zakaz saqlanmaydi. Kuryer va zakazlar panelida natija darrov ko'rinadi (`recall.ts`, qayta o'qish orqada).

## 102. Qayta tekshiruv (077, 1-yanvar)
- `stores_full()` kuryerga o'z do'konini ham beradi (074 dan beri bo'sh edi): panel tepasida do'kon nomi, muzlagan do'kon ekrani ishlaydi.
- Kuryer qo'lida zakaz bilan dam olmoqchi bo'lsa, sayt va bot aytadi (`chat_open_orders`).
- So'zlar: "Yetkaza olmayman" / "Zakazni bekor qilish", "Siz ishdasiz", "Tugadimi? Bosing", jurnalda "Zakaz / Kirim / Qaytdi". Yetkazmayotgan do'konda savatda bitta sabab.
- Savatdagi − / + 36 px; rasmsiz buyumga quti belgisi (qoshiq-vilka emas).
- Sinov: sb/kor79.py, kor79b.py, kor79c.py (hamma ekran surati), yangi75, yangi78, bot100.

## 103. Tariflar: 122 000 va 3 oylik (078, 1-yanvar 2027)
- Birinchi 5 ta do'kon 7 kun bepul; keyingilari 15 kun 77 000; sinovdan keyingi birinchi oy 122 000 (`stores.first_used`, 1 marta); keyin oyiga 199 000; 3 oylik 499 000 (`plans.UCHOY`, birinchi oydan keyin, egasi `choose_plan()` bilan tanlaydi).
- Summa ikki joyda bir xil hisoblanadi: `store_due()` (eslatma) va `planDue()` / `payTotal()` (sayt, admin). Narxlar "7" → Sozlamalar → Tariflar da o'zgaradi, Tariflar/Yordam/Shartlar o'zi yangilanadi (`PlanRules.tsx`).
- Sinov `trial_start()` bilan boshlanadi: mahsulot bor va `courier_ready`. Ko'pi bilan 7 kun (`trial_wait_until`), keyin `remind_plans()` o'zi boshlaydi.
- Bir oy 30 kundan kam bo'lmaydi. Oldin to'langan muddatlarga tegilmagan.
- Sinov: sqltest "078", sb/tarif80.py (47).

## 104. 122 000 olti oy, 3 oylik 399 000 (079, 1-yanvar 2027)
- Oylik: birinchi 6 oy 122 000 dan (`plans.first_months`), 7-oydan 199 000. Nechta oy to'langani: `stores.paid_months`. 3 oylik: har doim 399 000, arizada ham, keyin ham, muzlagan ekranda ham tanlanadi (`NextPlan.tsx`).
- Summa: `store_due()` va `planDue()` / `payTotal()`. Admin: `admin_pay(do'kon, tarif, oy)`; "7" → Sozlamalarda "Birinchi oylar narxi" va "Bu narx necha oy" o'zgaradi. 103-banddagi 499 000 va "1 marta" qoidasi bekor.
- 7-oy narxi to'lovdan oldin ko'rinadigan joylar: Oylik kartasi, ariza, Yordam, Shartlar, egasining Tarif sahifasi. Olib tashlanmasin.
- Video: `dokon-ochish-10.mp4` (4:10): yangi narxlar, kodsiz topshirish, yangi 13-qadam "Kuryerni ulang".
- Sinov: sqltest "079", sb/tarif80.py (53).

## 105. Yangi tariflar: 10 / 15 / 30 / 90 kun (080, 1-yanvar 2027)
- Birinchi 5 ta do'konga 10 kun bepul (`TRIAL`). Joy to'lgach o'rniga 15 kunlik 89 000 (`SINOV15`, har do'kon va raqamga 1 marta, belgi: `stores.used15`). Keyin faqat 30 kunlik 149 000 (`START`) yoki 90 kunlik 399 000 (`UCHOY`): aniq 30 va 90 kun. 103–104-banddagi narxlar bekor.
- Muddat birinchi mahsulotdan boshlanadi (`trial_start`), kuryer kutilmaydi, ko'pi bilan 7 kun.
- Egasi tanlagani `stores.next_plan` da turadi, tarif va muddat faqat admin tasdiqlagach almashadi (`admin_pay`).
- Eslatma 3 kun oldin (`remind_plans`). Admin → Arizalar: "Bepul: 3/5 band". Do'konlar: "15 kunlik ishlatilgan: ha/yo'q".
- Video: `dokon-ochish-11.mp4`. Sinov: sqltest "080", sb/tarif80.py (54).

## 106. Bitta qoida: hisob, holat, kod, to'lov (081, 1-yanvar 2027)
- Umumiy sotuvchi/kuryer parollari yo'q. Egasi "Jamoa"da ism, telefon, rol bilan hisob ochadi (`staff_add`), vaqtinchalik parol chiqadi. O'chirilsa (`remove_staff`) darhol kira olmaydi.
- Holatlar: YANGI, TASDIQLANDI, TAYYORLANMOQDA, KURYERDA, YETKAZILDI, yonida BEKOR, RAD_ETILDI. Orqaga yo'l yo'q (`orders_state`). "Tayyor" holat emas, belgi: `orders.ready_at`. Kuryer almashtirish: `seek_at`.
- To'lov alohida: TOLANMADI, NAQD_OLINDI, KARTA_KELDI. Naqdni kuryer, kartani egasi belgilaydi (`courier_paid`, `store_transfer`). Pul qaytarish belgilari (REFUND_*) faqat bekor qilingan, puli tushgan zakazda.
- 4 xonali kod yana bor: faqat mijozda. Kuryer `courier_deliver` ga kodni yozadi, 5 xatodan keyin 30 daqiqa kutadi.
- Mahsulot soni zakaz tasdiqlanganda kamayadi (`orders_hold`, `orders.held`).
- Soxta: faqat KURYERDA dan keyin, sababi bilan (`fake_order`).
- Bepul tarif: manzil, joylashuv, karta 1 marta (`trial_places`, `trial_place_ok`). Muddat birinchi mahsulotdan yoki 3 kundan keyin o'zi boshlanadi.
- Tarif to'lovi: saytda chek + summa, vaqt, karta (`plan_pay_send`), admin solishtirib tasdiqlaydi (`admin_confirm_pay`). To'lov yozuvisiz `admin_pay` ishlamaydi.
- Referal: 2 do'kon kamida 2 oydan to'lasa 1 oy bepul; manzil, karta, telefon bir xil bo'lsa hisoblanmaydi (`same_shop`).
- Jonli bazaga: avval alohida `alter type payment_status add value if not exists 'NAQD_OLINDI'`, keyin 081. `000_qayta.sql` faqat yig'ma o'rnatish fayli uchun.
- Video: `dokon-ochish-12.mp4`. Sinov: sb/t81.py (196), e2e.py (65), tarif80, yangi75, hack, bot100.

## 107. Mustaqil audit: 25 sinov (082, 1-yanvar 2027)
- `plan_must()`: tarif uchun kerakli summa, saytdagi `payTotal()` bilan bir xil. `admin_confirm_pay` chekdagi summa kam bo'lsa ochmaydi; arzonroq berish kerak bo'lsa Individual tarif.
- Bitta chek (karta + summa + daqiqa yoki o'sha rasm) ikkinchi marta o'tmaydi (`plan_pay_row`).
- Kirish tarifi (bepul, 15 kunlik) faqat arizada tasdiqlanadi.
- 2 daqiqa: o'sha internetdan 2 tagacha raqami farqli telefon yoki o'sha manzil ham kutadi (`orders_gap`, `phone_near`).
- Ikki bepul do'kon bir vaqtda tasdiqlansa navbat bilan o'tadi.
- Sinov: sb/audit.py (reset1.sh dan keyin), ekran: sb/audit_ui.py.

## 108. Audit, 2-bosqich (083, 1-yanvar 2027)
- Tasdiqlangan yoki kutilayotgan chek rasmini egasi o'chira olmaydi (`doc_in_use`). Bir hisobdan 60 ta hujjat, bir do'kondan 4000 ta rasm (`docs_room`, `store_image_room`).
- Bitta internetdan bitta do'konga ko'pi bilan 8 ta tasdiqlanmagan yangi raqam zakazi (`order_flood_guard`); zakazi yetkazilgan tanish telefonga bu chek yo'q.
- Bepul tarifda o'xshash manzil ham bitta joy (`near_place`): "Navoiy 1", "Navoi 1", "1A", "Alisher Navoiy 1". Boshqa uy raqami o'tadi.
- Referal: ikki egasi bitta Telegramga ulangan bo'lsa hisoblanmaydi (`same_shop`).
- Sinov: sb/audit.py (25 sinov + qo'shimcha hujumlar).

## 109. Zakaz qoidalari va ish tartibi (084–085, 1-yanvar 2027)
- Takroriy zakaz: ism, telefon, manzil telefonda turadi (`yetkaz_guest_v1`, `yetkaz_location_v1`). To'liq bo'lsa savat to'g'ri "Tasdiqlash"ga o'tadi.
- Kuryer: birinchi bosgani oladi, qo'lida ko'pi bilan 3 ta faol zakaz (`courier_load` triggeri: panel, bot va almashtirish uchun bitta joy).
- Tayyor vaqti = `accepted_at + prep_minutes` (`order_due`, saytda `dueAt`). 5 daqiqa qolganda kuryerga `go` xabari ketadi, "Yo'lga chiqdim" (`courier_go`, `orders.go_at`) ochiladi, do'kon panelida ko'rinadi.
- Tayyor mahsulotni olmagan mijoz raqami o'zi belgilanadi (`flag_noshow`): KURYERDA yoki `ready_at` bor zakazda. Pul o'tkazgan mijoz belgilanmaydi. Qoida savatning oxirgi bosqichida, tugmadan oldin yozilgan.
- O'tkazma cheki: `order_check_new` (tasodifiy joy, 15 daqiqa) → ombor `docs/zakaz/…` → `order_check_done`. Rasmni faqat do'kon egasi va admin ochadi, 60 kunda o'chadi. Zakaz to'lovni kutmaydi; 10 daqiqada tasdiqlanmasa egasiga eslatma.
- Mijoz raqami: `orders.customer_phone` ni hech kim to'g'ridan o'qimaydi (085). `order_phones()` beradi: faol zakazda ishlayotganlarga, tugagach faqat egasi va adminga. Qidiruv: `order_find_phone()`. Yangi joyda `lib/order-phones.ts` ishlatiladi.
- Zaxira sinovi: har oyning 2-kuni 03:00 da `zaxira` funksiyasi `{event:'check'}` bilan eng oxirgi nusxani `zaxira_sinov` sxemasiga tiklaydi, sonini, bog'lanishlarini va hisoblarni solishtiradi, natijani `backup_tests` ga yozadi, sxemani o'chiradi. Sana: Admin → "Zaxira nusxa". Xato bo'lsa adminga Telegram xabari.
- Telegram to'xtasa: egasi, sotuvchi, kuryer `/login/` da telefon + parol bilan kiradi; xabarlar telefon bildirishnomasi bilan keladi.
- ISH TARTIBI (egasi belgiladi): ariza va chek "Ish vaqtida 1 soat ichida tasdiqlanadi". 20 do'konga yetganda: yordamchi admin olinadi va Click/Payme ulanadi. "Tez orada" deb yozilmaydi.
- Do'kon sharti: QR, vizitka va do'kon havolasi Instagram hamda Telegram kanalida (`qr_done` ichida `havola`).
- Jonli bazaga tartib: 084 → sayt → 085 (eski ochiq oynalar buzilmasin).
- Sinov: sb/t84.py, sb/ui84.py.

## 110. Kirgan odamga o'rgatish (086, 1-yanvar 2027)
- `WhoAre` (bosh sahifa): kimligini tanlaydi. Birinchi kirganda tepada, keyin pastda. `/qanday/?kim=mijoz|dokon|kuryer`: rasmli qadamlar.
- Rasmlar `public/qanday/<uz|kir|ru>/`: ekran o'zgarsa `sb/sur.py` qayta oladi (reset1.sh dan keyin).
- `Yol` (layout): birinchi zakazgacha har sahifada navbatdagi qadam va bosiladigan tugma ajratiladi. Holati `yetkaz_yol3_mijoz` (on/off). Yopsa yoki zakaz bersa qaytmaydi; xodimga chiqmaydi.
- To'liq kezish sinovi: sb/kezchi.py (5 rol, 3 til, 4 o'lcham, WCAG).

## 111. O'z xaritamiz (087–088, 2-yanvar 2027)
- Leaflet + OpenStreetMap, kalit kerak emas. Yandex butunlay olib tashlangan (kod, havola, `settings.yandex_key`).
- Do'konma-do'kon: `stores.geo_enabled` (standart o'chirilgan). Faqat super admin yoqadi: Admin → Do'konlar → "Lokatsiya" (`admin_set_geo`).
- `PinMap` (xaritaning o'zi) → `MapScreen`: `MapPick` (belgi o'rtada, joylashuv so'raladi, ruxsat bo'lmasa qo'lda) va `MapView` / `MapButton` (ko'rish). Mijoz savatda, do'kon arizada va sozlamada, kuryer panelda shuni ishlatadi.
- Lokatsiya yoqilgan do'konda mijoz tuman va mahallani tanlaydi, ko'cha yozmaydi: `orders.address` ga xaritadagi manzil nomi yoki "Xaritada belgilangan" tushadi. "Do'kon qo'ng'iroq qilsin" → `no_address`, kuryer yoki sotuvchi manzilni `order_address_add` bilan yozadi; gaplashmasdan qabul qilib bo'lmaydi.
- Zakaz `place_order_map(p_point, …)` orqali boradi (ichida o'sha `place_order_proof`). Saqlanadi: `point_lat, point_lng, point_name, landmark, point_src` (gps — ruxsat bilan, qol — qo'lda, oldin — avvalgi tasdiqlangan joy).
- Kuryer: "Xaritada ochish", "Yo'l ko'rsat" (Google Maps), "Aniq joy shu yerda" (`courier_point_ok`, faqat yo'ldagi o'z zakazida). Natija `customer_points` ga raqam + mahalla bo'yicha yoziladi, 1 yilda o'chadi.
- Maxfiylik: tasdiqlangan joy mijozga faqat o'z telefonida chiqadi (`my_sure_points`, zakaz kaliti bilan); birovning raqamini yozgan odam uyini ko'ra olmaydi. `order_map()` nuqtani faol zakazda ishlayotganlarga beradi, yetkazilgach faqat admin.
- Manzil nomi OpenStreetMap Nominatim'dan, sekundiga 1 tagacha; javob bermasa ham zakaz ketadi. Xarita serveri bepul va kafolatsiz: mijoz ko'paysa pullik yoki o'z serveriga o'tiladi (`PinMap` dagi bitta manzil).
- Sinov: sb/t88.py (reset1.sh dan keyin).
- 10 do'kon sinovi: sb/t10.py (reset1.sh dan keyin): ariza, chek, admin, jamoa, mahsulot, xarita, zakaz, kod, to'lov; keyin bir vaqtda 100 zakaz va oxirgi 1 dona mahsulot.

## 112. Botda ketma-ket zakazlar bitta xabarda (089, 2-yanvar 2027)
- Telegram bitta chatga sekundiga 1 tadan ko'p xabarni to'xtatadi. Birinchi zakaz darrov boradi, 1,2 soniya ichida tushganlari `tg_outbox` da (`body.join`) yig'ilib, 8 tagacha bitta xabarda ketadi: `tg_chat_ok`, `outbox_take`, `_shared/tg.ts` → `bundle`. Kuryerda har zakazning o'z "Qabul" va "Ololmayman" tugmasi; bosilganda faqat o'sha zakaz yozuvi o'zgaradi (`admin-bot` → `many`).
- `notify_once`: bazadagi qayta chaqiruv bitta zakaz uchun ikkinchi xabar yubormaydi.
- Yangi buyurtma xabarida mo'ljal ham bor.
- Sinov: sb/yuk1000.py (100 do'kon × 100 mahsulot, bir lahzada 1000 zakaz, GPS, bot, ovoz, yetkazish).

## 113. “O‘zim yetkazaman” holati darrov (090, 2-yanvar 2027)

- Egasi o‘zi yetkazsa va telefonini uzsa (paneldan chiqsa) yoki qayta ulasa, do‘kon holati shu zahoti yangilanadi. Oldin keyingi daqiqagacha “ochiq” ko‘rinib, zakaz “kuryer yo‘q” deb rad etilardi.
- Ish vaqti 00:00–23:59 bo‘lsa, yarim tunda bir daqiqa “yopiq” bo‘lib qolmaydi (`store_open_at`, `storeOpenNow`).
- Sinov: sb/t90.py.
