export type Role = 'customer' | 'seller' | 'manager' | 'courier' | 'pro_admin' | 'super_admin';
export type StoreStatus = 'PENDING' | 'APPROVED' | 'BLOCKED';
export type OrderStatus =
  | 'YANGI' | 'TASDIQLANDI' | 'TAYYORLANMOQDA'
  | 'KURYERDA' | 'YETKAZILDI' | 'BEKOR' | 'RAD_ETILDI';
export type PaymentMethod = 'CASH' | 'TRANSFER' | 'CLICK' | 'PAYME';
export type PaymentStatus = 'TOLANMADI' | 'NAQD_OLINDI' | 'KARTA_KELDI' | 'REFUND_NEEDED' | 'REFUNDED';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string;
  phone: string;
  role: Role;
  store_id: string | null;
  /** 081: hisobni do'kon egasi ochgan */
  made_by?: string | null;
  /** eski umumiy panel hisobi (081 da yopilgan) */
  panel?: 'admin' | 'sotuvchi' | 'kuryer' | null;
  region_id: string | null;
  home_region: string | null;
  home_district: string | null;
  home_mfy: string | null;
  avatar_url: string | null;
  telegram_id?: number | null;
  password_set_at?: string | null;
  created_at: string;
}

export interface Mahalla { id: number; district_id: number; name: string }

export interface Region { id: string; name: string; sort: number }
export interface District { id: number; region_id: string; name: string; lat: number; lng: number }

export interface Plan {
  id: string; name: string; price: number; max_products: number; max_staff: number; description: string; sort: number;
  /** kunlarda (bepul sinov — 7); null — kalendar oy */
  period_days: number | null;
  /** 078: nechta oyga (3 oylik — 3); boshlang'ich narx (birinchi oylar) */
  months?: number;
  first_price?: number | null;
  /** 079: first_price necha oy amal qiladi (6) */
  first_months?: number;
  is_trial: boolean;
  /** Individual: narx va limit do‘kon bilan kelishiladi */
  is_custom: boolean;
}

export interface Settings {
  /** 074: YaTT/MChJ nomi va STIR */
  legal_name?: string | null;
  legal_stir?: string | null;
  id: number;
  service_fee_enabled: boolean;
  service_fee_amount: number;
  order_gap_seconds?: number;
  /** 041: bepul sinov joylari soni; trial_left — hozir qolgani (app_boot beradi) */
  trial_slots?: number;
  trial_left?: number;
}

/** Bir kunlik ish vaqti. off = dam olish kuni; break_* — tushlik tanaffusi (ixtiyoriy) */
export interface DaySchedule { open: string; close: string; off: boolean; break_from?: string | null; break_to?: string | null }
/** Do‘kon yetkazadigan tuman: fee null — do‘konning asosiy narxi olinadi */
/** Yetkazish mahallasi: fee bo'sh — tuman narxi olinadi */
export interface DeliveryMfy { name: string; fee: number | null }
/** Yetkazish tumani: fee bo'sh — asosiy narx; mfys bo'sh yoki yo'q — butun tuman */
export interface DeliveryArea { district_id: number; fee: number | null; mfys?: DeliveryMfy[] | null }

/** Do'kon sahifasida mahsulotlar: A — katta rasm, qatorda 1 ta; B — qatorda 2 ta (025; 058 dan do'kon egasi tanlaydi) */
export type StoreLayout = 'A' | 'B';

export interface Store {
  /** 087: mijozga xarita chiqadi (admin yoqadi) */
  geo_enabled?: boolean;
  id: string;
  /** 015: ariza raqami, chiroyli 4 xonali son */
  app_no?: number | null;
  owner_id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  region_id: string;
  district: string;
  /** Do‘kon joylashgan mahalla (MFY) */
  mfy?: string;
  address: string;
  landmark: string;
  phone: string;
  /** 059: yetkazishga mas'ul raqam; bo'sh — do'kon telefoni */
  delivery_phone?: string | null;
  /** 061: bo'lim → yoniga taklif qilinadigan bo'limlar; null — sayt o'zi tanlaydi (lib/pairs.ts) */
  pairs?: Record<string, string[]> | null;
  lat: number;
  lng: number;
  schedule: DaySchedule[];
  /** Asosiy yetkazish narxi; null — do‘kon yetkazishni yoqmagan */
  delivery_fee: number | null;
  /** Shu summadan (taomlar) yetkazish bepul; null — bepul emas */
  free_from: number | null;
  delivery_areas: DeliveryArea[];
  min_order: number;
  logo_url: string | null;
  storefront_url: string | null;
  /** 008: har kech Telegramga kunlik hisobot (migratsiya ishlamagan bo'lsa undefined) */
  daily_report?: boolean;
  /** 032: mijoz o'zi olib ketishi mumkin; har nechanchi buyurtmaga necha foiz bonus */
  pickup_enabled?: boolean;
  loyalty_every?: number | null;
  loyalty_pct?: number | null;
  /** 011: do‘kon kuryer qidiryapti */
  needs_courier?: boolean;
  /** 074: kuryeriga xabar boradi. Bormasa do'kon yetkazishga zakaz olmaydi */
  courier_ready?: boolean;
  /** 081: egasi o'zi yetkazadi */
  owner_rides?: boolean;
  /** 075: kuryer ulangan, lekin hammasi dam olyapti (faqat stores_full) */
  courier_rest?: boolean;
  /** 041: "chiqardim" deb belgilangan QR shartlari: joy, stol, vizitka */
  qr_done?: string[];
  /** Do'kon shartlariga (QR) rozilik vaqti (033, 041) */
  card_agreed_at?: string | null;
  /** 009: aksiya banneri (migratsiya ishlamagan bo'lsa undefined) */
  promo_text?: string | null;
  promo_until?: string | null;
  /** 040: sotuvchi vaqtincha yopgan payt; ertalab o'zi ochiladi */
  paused_at?: string | null;
  is_open: boolean;
  prep_minutes: number | null;
  /** Bo'sh — eski ko'rinish */
  layout?: StoreLayout | null;
  /** 048: bepul joy yetmay, 15 kunlik to'lovli sinovga o'tgan ariza */
  trial_moved?: boolean;
  status: StoreStatus;
  plan_id: string;
  plan_paid_until: string | null;
  trial_used?: boolean;
  /** 078: birinchi oylik to'lov bo'lgan; sinov do'kon tayyor bo'lishini kutyapti (ko'pi bilan shu paytgacha) */
  first_used?: boolean;
  /** 079: jami to'langan oylar: birinchi 6 oyi chegirmali */
  paid_months?: number;
  trial_wait_until?: string | null;
  /** 080: egasi tanlagan keyingi tarif (admin tasdiqlagach amalda); 15 kunlik ishlatilgan */
  next_plan?: string | null;
  used15?: boolean;
  approved_at?: string | null;
  custom_price?: number | null;
  launch_price?: number | null;
  /** 067: hamma mahsulotga chegirma, % (yo'q — null) */
  sale_pct?: number | null;
  /** 067: buyurtmadan eshikkacha haqiqiy o'rtacha vaqt; 3 ta yetkazilgandan keyin chiqadi */
  real_minutes?: number | null;
  /** 069: oxirgi 30 kunda eng ko'p zakazga tushgan mahsulot */
  top_product?: string | null;
  custom_max_products?: number | null;
  custom_max_staff?: number | null;
  banner_url: string | null;
  rating_sum: number;
  rating_count: number;
  created_at: string;
}

/** Porsiya yoki qo'shimcha (032) */
export interface Option { name: string; price: number }

/** 038: KUNLIK — har kuni daily_stock ga qaytadi; CHEKSIZ — sanalmaydi; QOLDIQ — ombordagi son */
export type StockMode = 'KUNLIK' | 'CHEKSIZ' | 'QOLDIQ';

export interface Product {
  id: string;
  store_id: string;
  category: string;
  name: string;
  unit: string;
  description: string;
  price: number;
  old_price: number | null;
  /** 067: chegirma yoniq paytdagi asl narxlar */
  full_price?: number | null;
  full_old?: number | null;
  full_variants?: Option[] | null;
  stock: number;
  popular: boolean;
  is_active: boolean;
  stock_mode?: StockMode;
  daily_stock?: number | null;
  /** Do‘kon bir bosishda "Tugadi" qilgan — zaxira soniga qaramay sotilmaydi */
  sold_out?: boolean;
  image_url: string | null;
  /** 2- va 3-rasm (birinchisi — image_url) */
  extra_images?: string[] | null;
  /** Tayyor bo'lish vaqti: bo'sh — do‘konning umumiy vaqti, 0 — tayyor turadi */
  prep_minutes?: number | null;
  /** 032: 2–6 ta porsiya (bo'lsa price — eng arzoni) va 15 tagacha qo'shimcha */
  variants?: Option[] | null;
  extras?: Option[] | null;
  created_at: string;
}

export interface OrderItem { id: number; order_id: number; product_id: string | null; name: string; price: number; qty: number; image_url?: string | null; /** 032: name — to'liq, base_name — taomning o'zi */ base_name?: string | null; variant?: string | null; extras?: Option[] | null }
export interface OrderEvent { id: number; order_id: number; status: OrderStatus; note: string | null; created_at: string }

export interface Order {
  /** Faqat kuzatish sahifasida (track_order): do‘kon kartasiga o'tkazma tanlangan bo'lsa */
  payout?: { card_number: string; card_holder: string } | null;
  /** Faqat kuzatish sahifasida: do‘konning hozirgi raqami (Do‘kon sozlamalari → Telefon) */
  store_phone?: string | null;
  /** Do‘kon yangi raqam bilan gaplashgan bo'lsa: kim va qachon (019) */
  call_checked_at?: string | null;
  call_checked_name?: string | null;
  /** 038: hozirgi holat qachon boshlangan; mijoz "o'tkazdim" dedi; do‘kon "tushdi" / "tushmagan" dedi; 12 soatda o'zi yopilgan */
  status_at?: string | null;
  transfer_at?: string | null;
  transfer_ok_at?: string | null;
  transfer_no_at?: string | null;
  /** 081: olib ketish tayyor; kuryer kutilyapti; son band qilingan; kim qabul qildi, kim yetkazdi, pulni kim belgiladi */
  ready_at?: string | null;
  seek_at?: string | null;
  held?: boolean;
  accepted_at?: string | null;
  accepted_name?: string | null;
  delivered_at?: string | null;
  delivered_name?: string | null;
  paid_at?: string | null;
  paid_name?: string | null;
  /** faqat mijozga (track_order): topshirish kodi; view — telefon va raqam bilan topilgan; need_call — yangi raqam, tasdiq kutilmoqda */
  code?: string | null;
  view?: boolean;
  need_call?: boolean;
  auto_closed?: boolean;
  id: number;
  tracking_token: string;
  customer_id?: string | null;
  store_id: string;
  courier_id?: string | null;
  status: OrderStatus;
  store_name: string;
  store_lat: number;
  store_lng: number;
  customer_name: string;
  /** 084: bazadan alohida keladi (lib/order-phones.ts). Zakaz tugagach sotuvchi va kuryerda null */
  customer_phone: string | null;
  /** 084: kuryer do'konga yo'lga chiqdi; mijoz yuborgan chek rasmi */
  go_at?: string | null;
  /** 088: mijoz manzilni aytmagan, do'kon yoki kuryer qo'ng'iroq qiladi */
  no_address?: boolean;
  /** 087: mijoz nuqtasi: order_map() yoki track_order() dan, faqat zakaz faol paytda */
  point?: Pin | null;
  check_path?: string | null;
  courier_name: string | null;
  courier_phone: string | null;
  region_id: string | null;
  district: string;
  mfy: string;
  address: string;
  landmark: string;
  comment: string;
  cust_lat: number;
  cust_lng: number;
  distance_km: number;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  service_fee: number;
  total: number;
  promo_code: string | null;
  /** 032: mijoz o'zi olib ketadi; bonus foizi (qo'llangan bo'lsa) */
  pickup?: boolean;
  bonus_pct?: number | null;
  /** Buyurtma paytidagi tayyor bo'lish vaqti (eng uzoq taom) */
  prep_minutes?: number | null;
  payment_method: PaymentMethod;
  /** 075: holat xabari telefon yoki Telegramga boradi */
  told?: boolean;
  payment_status: PaymentStatus;
  reject_reason: string | null;
  rating: number | null;
  rating_comment: string | null;
  created_at: string;
  updated_at: string;
  order_items?: OrderItem[];
  order_events?: OrderEvent[];
}

export interface CartItem {
  product_id: string;
  store_id: string;
  name: string;
  price: number;
  image_url: string | null;
  qty: number;
  stock: number;
  category?: string;
  prep_minutes?: number | null;
  /** 032: tanlov (eski savatda yo'q). name — to'liq nomi, base — taomning o'zi, note — tanlov matni */
  variant?: string | null;
  extras?: string[];
  base?: string;
  note?: string;
}

export interface UserLocation {
  regionId: string;
  city: string;
  mfy?: string;
  lat: number;
  lng: number;
  address: string;
  landmark: string;
  accuracy: number | null;
  /** 087: mijoz xaritada o'zi qo'ygan nuqta (faqat lokatsiya yoqilgan do'konga yuboriladi) */
  pin?: Pin | null;
}
/** name — xaritadagi manzil nomi; src — gps: ruxsat bilan topildi, qol: qo'lda, oldin: kuryer tasdiqlagan avvalgi joy; ok — kuryer tasdiqlagan (088) */
export interface Pin { lat: number; lng: number; name?: string | null; src?: 'gps' | 'qol' | 'kuryer' | 'oldin' | null; ok?: boolean }

/** Kuryerlikka ariza (faqat super admin ko'radi) */
export interface CourierApplication {
  id: number; store_id?: string | null; user_id: string | null; full_name: string; phone: string; age: number; region_id: string; district: string;
  transport: string; hours: string; comment: string; status: 'NEW' | 'APPROVED' | 'REJECTED'; claimed_at: string | null; created_at: string;
}

/** Mijozning saqlangan manzili (Uy, Ish...) */
export interface SavedAddress { label: string; region_id: string; district: string; mfy: string; address: string; landmark: string; lat?: number | null; lng?: number | null }

export interface SavedOrder { id: number; token: string; at: string }
export interface GuestInfo { name: string; phone: string }
