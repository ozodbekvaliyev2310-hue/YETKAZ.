'use client';

import { WaitInstall } from '@/components/panel/AlertSetup';
import { StoreRules, TrialMoved, TrialSend } from '@/components/StoreRules';
import { GuideVideo } from '@/components/GuideVideo';
import { nowMs } from '@/lib/clock';
import { tf, tj, tr } from '@/lib/i18n';
import { addressProblem } from '@/lib/address';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { STORE_TYPES, defaultSchedule, fmt, normalizePhone, scheduleError, svgFallback, cleanDelivery, deliveryProblem, districtIdOf, planDue, planPrice, freeTrial, entryUsed, longPlan, monthlyPlan, openTrial, promoLeft, trialWaits, paidTrial, planShut, dateLabel, SUPPORT_TG, SUPPORT_TG_URL } from '@/lib/format';
import { TIcon } from '@/components/Icons';
import { OwnerSteps, ownerKey } from '@/components/OwnerFlow';
import { PlatformPay } from '@/components/PlatformPay';
import { removeImages, uploadToImages } from '@/lib/upload';
import { wipeStore } from '@/lib/wipe';
import { isLost } from '@/lib/sure';
import { clearDraft, readDraft, writeDraft } from '@/lib/resume';
import type { Store } from '@/lib/types';
import { ErrorBox, Loader, Modal, ModalHead } from '@/components/ui';
import { PhoneInput } from '@/components/PhoneInput';
import { ImagePicker } from '@/components/ImagePicker';
import { StoreLook } from '@/components/Catalog';
import { makePassword, passPack } from '@/lib/pass-pack';
import { needsPassword } from '@/components/panel/OwnerPassword';
import { DeliveryEditor, LocationPicker, type DeliveryValue, type LocValue } from '@/components/StoreForm';

function PricingInner() {
  const { plans, settings, session, profile, ready, ask, toast } = useApp();
  const seats = settings.trial_left; // qolgan bepul joylar; undefined — hali noma'lum
  const router = useRouter();
  const [myStore, setMyStore] = useState<Store | null | undefined>(undefined);
  const [wizPlan, setWizPlan] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const uidNow = session?.user.id;

  useEffect(() => {
    if (!ready) return;
    if (!uidNow) { setMyStore(null); setBad(false); return; }
    let on = true; let t: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      clearTimeout(t);
      const { data, error } = await supabase.rpc('stores_full').select('*').eq('owner_id', uidNow).maybeSingle();
      if (!on) return;
      if (error) { setBad(true); t = setTimeout(ask, 5000); return; } // internet uzildi: “do‘koningiz yo‘q” deb o'ylamaydi, o'zi qayta so'raydi
      setBad(false); setMyStore((data as Store) || null);
    };
    ask(); window.addEventListener('yetkaz:online', ask);
    return () => { on = false; clearTimeout(t); window.removeEventListener('yetkaz:online', ask); };
  }, [ready, uidNow]);
  const wait = !!session && myStore === undefined; // do'koni bor-yo'qligi hali noma'lum
  // 080: kirish tarifini (bepul yoki 15 kunlik) olgan do'konga u umuman ko'rsatilmaydi; do'koni o'chgan bo'lsa raqami bo'yicha
  const [spent, setSpent] = useState(false);
  useEffect(() => {
    if (!uidNow || !profile?.phone) return;
    let on = true;
    supabase.rpc('trial_available', { p_phone: profile.phone }).then(({ data, error }) => { if (on && !error) setSpent(data === false); });
    return () => { on = false; };
  }, [uidNow, profile?.phone]);
  const entryOff = (!!session && spent) || entryUsed(myStore);
  const running = !!myStore && (myStore.status === 'PENDING' || (!!myStore.plan_paid_until && new Date(myStore.plan_paid_until).getTime() > nowMs()));

  // Panel yoki xodim hisobidan do'kon ochilmaydi (server ham to'xtatadi)
  const worker = profile?.role === 'manager' || profile?.role === 'courier';
  // /pricing/?ulanish=TRIAL — ariza oynasi darhol ochiladi (tarif tanlangan holda)
  const params = useSearchParams();
  const wanted = params.get('ulanish'), dost = params.get('dost');
  const [by, setBy] = useState(''); // taklif qilgan do'kon nomi
  useEffect(() => {
    if (dost && /^[a-z0-9-]{2,80}$/.test(dost)) writeDraft(DOST, dost);
    const slug = readDraft<string>(DOST, 720);
    if (slug) supabase.rpc('referrer_name', { p_slug: slug }).then(({ data }) => setBy((data as string | null) || ''));
  }, [dost]);
  useEffect(() => {
    if (!wanted || !ready || !session || !profile || myStore !== null || !plans.length || worker) return;
    let p = plans.find((x) => x.id === wanted && !x.is_custom);
    if (!p || planShut(p, seats, plans)) p = openTrial(seats, plans); // bepul joy tugagan bo'lsa — to'lovli sinov
    if (p) setWizPlan(p.id);
  }, [wanted, ready, session, profile, myStore, plans, worker, seats]);

  // Yarim qolgan ariza: oyna ochiq turganda chiqib ketilgan bo'lsa — o'sha bosqichda o'zi ochiladi
  const uid = profile?.id;
  const [draft, setDraft] = useState<WizDraft | null>(null);
  useEffect(() => {
    if (!uid || myStore !== null || wizPlan || !plans.length) return;
    const d = readDraft<WizDraft>(draftKey(uid));
    if (d && !plans.some((p) => p.id === d.f.plan && !p.is_custom)) return;
    setDraft(d);
    if (d?.open) setWizPlan(d.f.plan);
  }, [uid, myStore, wizPlan, plans]);

  const start = (planId: string) => {
    if (!session) { router.push('/login/?next=' + encodeURIComponent('/pricing/?ulanish=' + planId)); return; }
    if (worker) { toast('Siz do‘kon xodimi hisobidasiz. Do‘kon ochish uchun Profildan chiqib, o‘z raqamingiz bilan kiring', 'error'); return; }
    setWizPlan(planId);
  };

  // Sayt admini o'zining yopilgan do'konini shu yerda o'chirib, darhol yangisini ochadi
  const [wiping, setWiping] = useState(false);
  const canRedo = myStore?.status === 'BLOCKED' && profile?.role === 'super_admin';
  // Buyurtma tarixi bor do'kon o'chirilmaydi (hisob-kitob saqlanadi) — uni qayta ochish taklif qilinadi
  const [hasOrders, setHasOrders] = useState<boolean | null>(null);
  const redoId = canRedo ? myStore?.id : undefined;
  useEffect(() => {
    if (!redoId) return;
    supabase.from('orders').select('id').eq('store_id', redoId).limit(1).then(({ data, error }) => setHasOrders(!error && !!data?.length));
  }, [redoId]);
  const reopen = async () => {
    if (!myStore || wiping) return;
    if (!(await ask(tf('{0} qayta ochilsinmi? Mahsulot va buyurtmalari joyida.', myStore.name), 'Qayta ochish'))) return;
    setWiping(true);
    const { error } = await supabase.rpc('admin_set_store_status', { p_store: myStore.id, p_status: 'APPROVED', p_months: 0 });
    setWiping(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast(tf('{0} ochildi', myStore.name)); setMyStore({ ...myStore, status: 'APPROVED' }); window.scrollTo({ top: 0 });
  };
  const restart = async (planId: string) => {
    if (!myStore || wiping) return;
    if (!(await ask(tf('Yopilgan «{0}» butunlay o‘chiriladi va yangi do‘kon arizasi ochiladi. O‘chgan do‘konni qaytarib bo‘lmaydi.', myStore.name), 'O‘chirib, yangisini ochish'))) return;
    setWiping(true);
    const error = await wipeStore(myStore);
    setWiping(false);
    if (error) { toast(errText(error), 'error'); return; }
    if (profile) clearDraft(draftKey(profile.id));
    setMyStore(null); setWizPlan(planId);
  };

  return (
    <div className="col g-6">
      <div style={{ textAlign: 'center', maxWidth: 580, margin: '0 auto' }} className="col g-2">
        <span className="badge badge-green" style={{ width: 'fit-content', margin: '0 auto' }}>Biznes hamkorlik</span>
        {by && <p className="notice green">{tj('{0} sizni YETKAZGO’ga taklif qildi.', <strong>{by}</strong>)}</p>}
        <h1 style={{ fontSize: 30, fontWeight: 800 }}>Do‘kon va oshxonalar uchun tariflar</h1>
        <p style={{ fontSize: 14.5, color: 'var(--muted)' }}>Mahsulotlar, buyurtmalar, kuryer va hisobot — bitta panelda. Ariza yuborasiz, parollarni sayt yaratib beradi, tasdiqlangach panel ochiladi.</p>
        <p style={{ fontSize: 14, color: 'var(--muted)' }}>{tj('Savolingiz bormi? Telegramda yozing: {0}', <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>)}</p>
      </div>

      <GuideVideo />

      {wait && bad && <div className="notice red" role="alert">Internet uzildi. Do‘koningiz ma’lumoti o‘zi qayta so‘ralmoqda...</div>}
      {myStore?.status === 'PENDING' && (
        <div className="card col g-3" style={{ padding: 18 }}>
          <strong style={{ fontSize: 17 }}>{tj('{0} — ariza ko‘rib chiqilmoqda', myStore.name)}</strong>
          {myStore.trial_moved && myStore.plan_id === paidTrial(plans)?.id && <TrialMoved plan={paidTrial(plans)} />}
          <OwnerSteps store={myStore} free={planDue(myStore, plans).amount === 0} />
          <Link href="/panel/" className="btn btn-soft">Ariza holati</Link>
        </div>
      )}
      {myStore?.status === 'PENDING' && planDue(myStore, plans).amount === 0 && <TrialSend store={myStore} />}
      {myStore?.status === 'PENDING' && <WaitInstall />}
      {myStore === null && draft && !wizPlan && uid && (
        <div className="card wz-draft">
          <div><strong>{tj('{0} — tugallanmagan', draft.f.name.trim() || 'Do‘kon arizasi')}</strong><span>{tj('{0}-bosqichda to‘xtagansiz. Yozganlaringiz saqlangan.', draft.step)}</span></div>
          <button type="button" className="btn btn-primary" onClick={() => setWizPlan(draft.f.plan)}>Davom etish</button>
          <button type="button" className="btn btn-outline" onClick={() => { removeImages(draft.uploads); clearDraft(draftKey(uid)); setDraft(null); }}>O‘chirish</button>
        </div>
      )}
      {myStore && myStore.status !== 'PENDING' && (
        <div className={'notice ' + (myStore.status === 'APPROVED' ? 'green' : myStore.status === 'BLOCKED' ? 'red' : '')}>{tj('Do‘koningiz: {0} — {1}{2}', <strong>{myStore.name}</strong>, myStore.status === 'APPROVED' && (myStore.plan_paid_until && new Date(myStore.plan_paid_until).getTime() > nowMs()
            ? trialWaits(myStore) ? <>{tj('ochildi. Muddat birinchi mahsulotni joylagach boshlanadi. {0}', <Link href="/seller/" style={{ textDecoration: 'underline' }}>Panelga o‘tish</Link>)}</> : <>{tj('faol, tarif {0} gacha to‘langan. {1}', dateLabel(myStore.plan_paid_until), <Link href="/seller/" style={{ textDecoration: 'underline' }}>Panelga o‘tish</Link>)}</>
            : <>{tj('tasdiqlangan, lekin tarif to‘lanmagan — do‘kon mijozlarga ko‘rinmaydi. To‘lov: {0}', <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>)}</>), myStore.status === 'BLOCKED' && (canRedo ? (hasOrders ? 'yopilgan. Unda buyurtmalar tarixi bor, shuning uchun o‘chirilmaydi — qayta ochishingiz mumkin. Alohida yangi do‘kon kerak bo‘lsa, boshqa raqam bilan oching.' : 'yopilgan. Pastdan tarif tanlasangiz, u o‘chiriladi va yangisi ochiladi.') : <>{tj('yopilgan. Ochish uchun adminga yozing: {0}', <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>)}</>))}</div>
      )}
      {myStore && (myStore.status === 'PENDING' || (myStore.status === 'APPROVED' && !(myStore.plan_paid_until && new Date(myStore.plan_paid_until).getTime() > nowMs()))) && (() => {
        const due = planDue(myStore, plans);
        return due.amount === 0 ? null : <PlatformPay amount={due.amount} was={due.was} planName={due.name} storeName={myStore.name} app={myStore} phone={myStore.phone} renew={myStore.status === 'APPROVED'} />;
      })()}

      {(() => {
        const free = freeTrial(plans), paid = paidTrial(plans), monthly = monthlyPlan(plans), long = longPlan(plans);
        if (!monthly) return null;
        const entry = entryOff ? undefined : free && seats !== 0 ? free : paid; // joy to'lgach bepul yozuv o'rniga 15 kunlik chiqadi
        return (
          <div className="plan-flow">
            {entry && <><span className="plan-ways">
              {entry.price ? <><b>{tf('{0} kunlik — {1}', entry.period_days, fmt(entry.price))}</b><span>{tf('{0} kunlik tarif faqat birinchi marta ulanadigan do‘konlar uchun', entry.period_days)}</span></>
                : <b>{tf('Birinchi {0} ta do‘konga {1} kun BEPUL', settings.trial_slots ?? 5, entry.period_days)}</b>}
            </span><TIcon name="arrow-right" size={16} /></>}
            <span>{tj('{0} yoki {1}', <b style={{ whiteSpace: 'nowrap' }}>{tf('{0} kunlik — {1}', monthly.period_days ?? 30, fmt(monthly.price))}</b>, long ? <b style={{ whiteSpace: 'nowrap' }}>{tf('{0} kunlik — {1}', long.period_days ?? 90, fmt(long.price))}</b> : '')}</span>
            {!settings.service_fee_enabled && <span>Komissiya 0%. Mijozdan xizmat haqi olinmaydi.</span>}
          </div>
        );
      })()}

      <div className="plan-grid">
        {plans.length === 0 && (ready
          ? <ErrorBox text="Tariflar yuklanmadi. Internetni tekshirib, qayta urinib ko‘ring." onRetry={() => window.location.reload()} />
          : <Loader kind="cards" />)}
        {plans.filter((pl) => (myStore?.plan_id === pl.id && (!pl.is_trial || running)) || (!planShut(pl, seats, plans) && !(pl.is_trial && entryOff))).map((pl) => {
          const long = (pl.months ?? 1) > 1, first = !pl.is_trial && !long && !pl.is_custom && promoLeft(pl, myStore) ? pl.first_price : null; // 6 oyi o'tgan do'konga boshlang'ich narx ko'rsatilmaydi
          const featured = !pl.is_trial && !pl.is_custom && !long;
          const pr = planPrice(pl);
          const shut = planShut(pl, seats, plans); const gratis = pl.is_trial && !pl.price;
          return (
            <div key={pl.id} className={'card col g-4 plan-card' + (featured ? ' featured' : '')}>
              <div className="between">
                <strong style={{ fontSize: 19 }}>{pl.name}</strong>
                {gratis && <span className={'badge ' + (shut ? 'badge-red' : 'badge-green')}>{shut ? 'Joy tugadi' : seats !== undefined ? tf('{0} ta joy qoldi', seats) : 'Boshlash uchun'}</span>}
                {pl.is_trial && !gratis && <span className="badge badge-green">1 marta</span>}
                {featured && <span className="badge badge-solid">Asosiy tarif</span>}
              </div>
              <div className="tabular plan-price">{first != null ? <><s className="was">{pr.amount}</s>{fmt(first)}<small> {pr.per}</small></> : <>{pr.amount}{pr.per && <small> {pr.per}</small>}</>}</div>
              <p style={{ fontSize: 13, color: 'var(--muted)' }}>{gratis && settings.trial_slots ? tf('Birinchi {0} ta do‘konga. {1} kun to‘liq ishlaysiz, to‘lovsiz.', settings.trial_slots, pl.period_days) : first != null ? tf('Birinchi {0} oy shu narxda, {1}-oydan — {2}.', pl.first_months, (pl.first_months ?? 0) + 1, fmt(pl.price)) : pl.description}</p>
              <div className="plan-feats col g-2">
                {pl.is_custom ? (
                  <>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Mahsulotlar soni — kelishuv bo‘yicha</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Filiallar va maxsus shartlar</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>{tj('Telegramda yozing: {0}', SUPPORT_TG)}</span></div>
                  </>
                ) : (
                  <>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>{tj('{0} tagacha mahsulot', <strong>{pl.max_products}</strong>)}</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>3 ta panel: egasi, sotuvchi, kuryer</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>QR kod, promokod, o‘z yetkazish narxi</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Tugashidan 3 kun oldin eslatma</span></div>
                  </>
                )}
              </div>
              {pl.is_custom ? (
                <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="btn btn-telegram" style={{ marginTop: 'auto' }}>{tj('{0}Telegramda yozish', <TIcon name="brand-telegram" size={18} />)}</a>
              ) : canRedo ? (
                <button type="button" className={'btn ' + (featured ? 'btn-primary' : 'btn-outline')} style={{ marginTop: 'auto' }} disabled={wiping || hasOrders === null} onClick={() => (hasOrders ? reopen() : restart(pl.id))}>
                  {hasOrders ? (wiping ? 'Ochilmoqda...' : 'Do‘konni qayta ochish') : wiping ? 'O‘chirilmoqda...' : 'Yangi do‘kon ochish'}
                </button>
              ) : myStore && myStore.status !== 'BLOCKED' && myStore.plan_id === pl.id ? (
                <div className="plan-mine"><TIcon name={myStore.status === 'APPROVED' ? 'circle-check' : 'clock'} size={17} sw={2.2} />{myStore.status === 'APPROVED' ? 'Hozirgi tarifingiz' : 'Shu tarif tanlangan — ko‘rib chiqilmoqda'}</div>
              ) : myStore?.status === 'APPROVED' && !pl.is_trial && !trialWaits(myStore) && myStore.custom_price == null ? (
                <Link href="/seller/?b=tarif" className="btn btn-outline" style={{ marginTop: 'auto' }}>Panelda tanlash</Link>
              ) : myStore ? (
                <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="btn btn-outline" style={{ marginTop: 'auto' }}>
                  <TIcon name="brand-telegram" size={18} />{myStore.status === 'BLOCKED' ? 'Adminga yozish' : 'Shu tarifga o‘tish'}
                </a>
              ) : (
                <button type="button" className={'btn ' + (featured ? 'btn-primary' : 'btn-outline')} style={{ marginTop: 'auto' }}
                  disabled={wait || shut} onClick={() => start(pl.id)}>
                  {wait ? 'Tekshirilmoqda...' : shut ? (gratis ? 'Bepul joylar tugadi' : 'Bepul joylar tugagach ochiladi') : gratis ? 'Bepul boshlash' : 'Ulanish'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <section className="card col g-3 rules-card">
        <div><h2>Do‘kon ochish shartlari</h2><p>Hamma tarifda bir xil. Tayyor QR fayllarni panelingizdan bepul yuklab olasiz, chop etish do‘kon hisobidan.</p></div>
        <StoreRules />
        <p className="hint">{tj('Bepul tarifda yana: ariza yuborgach {0} ga joylashuv, mahsulotlar, yetkazish, rasm va videoni yuborasiz. Shundan keyin do‘kon ochiladi.', <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>)}</p>
        <p className="hint">Bepul va 15 kunlik muddat birinchi mahsulotni joylagan paytingizdan boshlanadi. Ko‘pi bilan 7 kun kutamiz, keyin o‘zi boshlanadi.</p>
      </section>

      {wizPlan && profile && (
        <Wizard initialPlan={wizPlan} onClose={() => setWizPlan(null)} onDone={(s) => { if (!s) { window.location.assign('/panel/'); return; } setMyStore(s); setWizPlan(null); setDraft(null); window.scrollTo({ top: 0 }); }} />
      )}
    </div>
  );
}

const STEPS = ['Do‘kon va aloqa', 'Manzil va ish vaqti', 'Suratlar', 'Yetkazish hududi va narxlar', 'Do‘kon shartlari'];
interface WizForm {
  plan: string; name: string; category: string; owner: string; phone: string; loc: LocValue; open: string; close: string;
  dl: DeliveryValue; home: number | null; needCourier: boolean; logo: string | null; banner: string | null; storefront: string | null;
}
interface WizDraft { f: WizForm; step: number; open: boolean; uploads: string[] }
const draftKey = (uid: string) => 'ariza_' + uid;

function Wizard({ initialPlan, onClose, onDone }: { initialPlan: string; onClose: () => void; onDone: (s: Store | null) => void }) {
  const { plans, settings, districts, profile, location, toast, refreshProfile } = useApp();
  const [seats, setSeats] = useState(settings.trial_left);
  useEffect(() => { setSeats(settings.trial_left); }, [settings.trial_left]);
  const uid = profile?.id || 'anon';
  const [saved] = useState(() => readDraft<WizDraft>(draftKey(uid)));
  const [step, setStep] = useState(saved ? Math.min(STEPS.length, Math.max(1, saved.step)) : 1);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [card, setCard] = useState(false); // do'kon shartlari (QR): hamma tarifda, server ham tekshiradi
  // Paroli yo'q hisob (eski ariza): unga ham parolni sayt yaratadi
  const [askPass] = useState(() => !!profile && needsPassword(profile));
  const passed = useRef(false);
  const [keep] = useState(() => { const k = ownerKey.get(); return k && profile && k.phone === profile.phone ? k.key : ''; });
  const uploads = useRef<string[]>(saved?.uploads || []);
  const [f, setF] = useState<WizForm>(saved ? { ...saved.f, plan: initialPlan } : {
    plan: initialPlan, name: '', category: STORE_TYPES[0],
    owner: profile?.full_name || '', phone: '+998 ', // do'kon raqami: mijozlar ko'radi. Egasining kirish raqami bilan to'ldirilmaydi
    loc: { regionId: location.regionId, district: location.city, mfy: '', address: '', landmark: '', lat: location.lat, lng: location.lng, accuracy: null }, // do'kon joyi — alohida: mijoz sifatida belgilagan nuqta bu yerga o'tmaydi
    open: '09:00', close: '22:00', dl: { fee: null, freeFrom: null, areas: [], mode: 'same' }, home: null, needCourier: false,
    logo: null, banner: null, storefront: null,
  });
  const set = (patch: Partial<typeof f>) => { setErr(''); setFix(false); setF((x) => ({ ...x, ...patch })); };
  // 076: hisob sinovdan oldin foydalangan bo'lsa, buni forma to'ldirilgandan keyin emas, boshidayoq aytamiz
  const [used, setUsed] = useState(false);
  const [fix, setFix] = useState(false); // xato yonida "Oylik bilan davom etish" tugmasi
  const month = monthlyPlan(plans);
  useEffect(() => {
    let on = true;
    supabase.rpc('trial_available', { p_phone: profile?.phone || '' }).then(({ data, error }) => { if (on && !error && data === false) setUsed(true); });
    return () => { on = false; };
  }, [profile?.phone]);
  useEffect(() => { if (used && month) setF((x) => (plans.find((p) => p.id === x.plan)?.is_trial ? { ...x, plan: month.id } : x)); }, [used, month, plans]);
  const done = useRef(false);
  // Yangi bosqich doim tepasidan ochiladi: oyna oldingi bosqichning pastida qolib, birinchi maydonlar ko'rinmay qolardi
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { const m = top.current?.closest('.modal'); m?.scrollTo({ top: 0 }); m?.parentElement?.scrollTo({ top: 0 }); }, [step]);
  // Har o'zgarish shu telefonda saqlanadi — sahifa yopilsa ham yozilganlar yo'qolmaydi
  useEffect(() => { if (!done.current) writeDraft(draftKey(uid), { f, step, open: true, uploads: uploads.current }); }, [f, step, uid]);
  const appFolder = 'applications/' + uid;
  const [loading, setLoading] = useState(0); // rasm hali yuklanayotganda davom etilsa, rasm qolib ketardi
  const track = async (p: Promise<string>) => { setLoading((n) => n + 1); try { const u = await p; uploads.current.push(u); return u; } finally { setLoading((n) => n - 1); } };
  const schedule = defaultSchedule(f.open, f.close);
  const home = districts.find((d) => d.region_id === f.loc.regionId && d.name === f.loc.district);
  const homeDistrict = districtIdOf(districts, f.loc.regionId, f.loc.district);

  const free = (() => { const p = plans.find((x) => x.id === f.plan); return !!p?.is_trial && !p.price; })();
  const validate = (): string => {
    if (step === 1) {
      if (f.name.trim().length < 2) return 'Do‘kon nomini kiriting';
      if (f.owner.trim().length < 3) return 'Ism va familiyangizni kiriting';
      if (!normalizePhone(f.phone)) return 'Do‘kon telefonini to‘liq yozing: +998 70 888 88 88';
    }
    if (step === 2) {
      if (homeDistrict === null) return 'Tuman yoki shaharni tanlang';
      if (f.loc.mfy.trim().length < 2) return 'Mahallani (MFY) ro‘yxatdan tanlang';
      const ap = addressProblem(f.loc.address, f.loc.landmark); if (ap) return ap;
      const se = scheduleError(schedule); if (se) return se;
    }
    if (step === 3) {
      if (!f.banner) return 'Do‘kon rasmini yuklang: bosh sahifada shu chiqadi';
    }
    if (step === 4) { const de = deliveryProblem(f.dl, districts, true); if (de) return de; }
    if (step === 5) {
      if (!card) return 'Do‘kon shartlariga rozilikni belgilang';
      if (!agree) return 'Ma’lumotlar to‘g‘riligini tasdiqlang';
    }
    return '';
  };

  const next = async () => {
    const e = validate(); setErr(e); if (e) return;
    // Bepul sinov bitta raqamga 1 marta: 5 bosqichni to'ldirib bo'lgach emas, shu yerning o'zida aytamiz (server baribir tekshiradi)
    const pl = plans.find((p) => p.id === f.plan);
    if (step === 1 && pl?.is_trial) {
      setBusy(true);
      const [{ data, error }, n] = await Promise.all([supabase.rpc('trial_available', { p_phone: normalizePhone(f.phone) || f.phone }), supabase.rpc('trial_left', {})]);
      setBusy(false);
      const now = n.error ? seats : Number(n.data); // sahifa ochiq turganda joy tugagan bo'lishi mumkin
      setSeats(now);
      if (!error && data === false) { setErr('Bu do‘kon raqami bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarif bilan ochishingiz mumkin.'); setFix(!!month); return; }
      if (planShut(pl, now, plans)) { setErr(pl.price ? 'Hozir bepul joy bor: yuqoridan bepul tarifni tanlang' : 'Bepul joylar tugadi. Yuqoridan 15, 30 yoki 90 kunlik tarifni tanlang'); return; }
    }
    // Do‘kon o'z tumaniga yetkazadi deb belgilab qo'yamiz; boshqasini egasi o'zi tanlaydi
    if (step === 2 && f.home !== homeDistrict && homeDistrict !== null && f.dl.areas.every((a) => a.district_id === f.home)) set({ home: homeDistrict, dl: { ...f.dl, areas: [{ district_id: homeDistrict, fee: null }] } });
    setStep((s) => Math.min(STEPS.length, s + 1));
  };
  const prev = () => { setErr(''); setStep((s) => Math.max(1, s - 1)); };
  const cancel = () => { writeDraft(draftKey(uid), { f, step, open: false, uploads: uploads.current }); done.current = true; onClose(); if (f.name.trim()) toast('Yozganlaringiz saqlandi — keyin davom etasiz', 'info'); };

  const submit = async () => {
    const e = validate(); if (e) { setErr(e); return; }
    if (homeDistrict === null) return;
    const dl = cleanDelivery(f.dl);
    setBusy(true); setErr('');
    if (askPass && !passed.current) {
      const fresh = makePassword();
      if (profile) ownerKey.set({ phone: profile.phone || '', key: fresh }); // javob uzilsa ham yo'qolmasin
      const { error: e1 } = await supabase.auth.updateUser({ password: fresh });
      const e2 = e1 || (await supabase.rpc('mark_password_set')).error;
      if (e2) { setBusy(false); setErr(errText(e2)); return; }
      passed.current = true;
    }
    // Parollar oldin shu telefonga yoziladi, keyin bazaga: aloqa uzilsa ham egasi ularni ko'radi (NewPasswords)
    const mine = ownerKey.get(), phone = profile?.phone || '';
    const had = passPack.get(uid); // oldingi urinishdan qolgan: bazaga tushgan bo'lishi mumkin, shuning uchun o'shalar qoladi
    const pw: { admin?: string; sotuvchi: string; kuryer: string } = had ? { ...(had.admin ? { admin: had.admin } : {}), sotuvchi: had.sotuvchi, kuryer: had.kuryer } : { sotuvchi: makePassword(), kuryer: makePassword() };
    const pack = { uid, name: f.name.trim(), phone, pro: mine && mine.phone === phone ? mine.key : null, ...pw };
    const pws = { p_admin: pw.admin || null, p_sotuvchi: pw.sotuvchi, p_kuryer: pw.kuryer };
    const { error: ec } = await supabase.rpc('check_panel_passwords', pws);
    if (ec) { setBusy(false); setErr(errText(ec)); return; }
    if (profile && f.owner.trim() !== profile.full_name) {
      await supabase.from('profiles').update({ full_name: f.owner.trim() }).eq('id', profile.id);
      refreshProfile();
    }
    passPack.set({ ...pack, ready: false });
    // Ish vaqti, eng kam buyurtma va tayyorlash vaqti — oddiy boshlang'ich qiymat; keyin panelda "Do‘kon sozlamalari"da o'zgartiriladi
    const { data, error } = await supabase.rpc('register_store', {
      p_name: f.name.trim(), p_category: f.category, p_description: '', p_plan: f.plan,
      p_region: f.loc.regionId, p_district: f.loc.district, p_mfy: f.loc.mfy.trim(), p_address: f.loc.address.trim(), p_landmark: f.loc.landmark.trim(),
      p_phone: normalizePhone(f.phone) || f.phone, p_lat: (f.loc.accuracy ? null : home?.lat) ?? f.loc.lat, p_lng: (f.loc.accuracy ? null : home?.lng) ?? f.loc.lng,
      p_schedule: schedule, p_delivery_fee: dl.fee, p_free_from: f.dl.freeFrom || 0, p_areas: dl.areas,
      p_min_order: 0, p_prep: null,
      p_logo: f.logo, p_banner: f.banner, p_storefront: f.storefront, p_license: null,
      p_card_agreed: card, p_need_courier: f.needCourier,
    });
    let id = data as string | null;
    if (error) {
      // Javob yo'lda uzilgan bo'lsa ariza o'tgan bo'lishi mumkin: “xato” demasdan oldin bazadan so'raymiz
      const maybe = isLost(error) || /allaqachon (do.kon|kafe) arizasi/.test(error.message || '');
      if (maybe && profile) { const { data: got } = await supabase.from('stores').select('id').eq('owner_id', profile.id).maybeSingle(); id = (got as { id: string } | null)?.id || null; }
      if (!maybe || !id) { if (!isLost(error)) passPack.clear(); setBusy(false); setErr(errText(error)); return; }
    }
    done.current = true; clearDraft(draftKey(uid));
    const by = readDraft<string>(DOST, 720); // boshqa do'kon taklifi bilan kelgan (064)
    if (by) supabase.rpc('set_referrer', { p_slug: by }).then(({ error: x }) => { if (!x) clearDraft(DOST); });
    let { error: ep } = await supabase.rpc('set_panel_passwords', pws);
    for (let i = 0; ep && isLost(ep) && i < 3; i++) {
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
      ({ error: ep } = await supabase.rpc('set_panel_passwords', pws));
    }
    let other = false; // do'kon boshqa joydan ochilgan, parollari allaqachon berilgan: bularni ko'rsatsak yolg'on bo'ladi
    if (ep && /Parollar qo.yilgan/.test(ep.message || '')) { other = !!error && !isLost(error) && !had; ep = null; }
    removeImages(uploads.current.filter((u) => u !== f.logo && u !== f.banner && u !== f.storefront));
    const { data: s } = await supabase.rpc('stores_full').select('*').eq('id', id as string).maybeSingle();
    setBusy(false);
    if (other) passPack.clear(); else if (!ep) passPack.set({ ...pack, ready: true }); // aks holda NewPasswords o'zi tugatadi
    if (ep) toast('Ariza yuborildi. Internet tiklangach parollar chiqadi, sahifani yopmang', 'info');
    else toast(free ? 'Ariza yuborildi! Endi rasm, video va joylashuvni Telegramga yuboring.' : 'Ariza yuborildi! Endi to‘lov chekini Telegramda yuboring.');
    onDone((s as Store) || null);
  };

  let body: React.ReactNode = null;
  if (step === 1) body = (
    <div className="col g-3">
      <div className="plan-pick">
        {plans.filter((p) => !p.is_custom && !planShut(p, seats, plans) && !(used && p.is_trial)).map((p) => (
          <button key={p.id} type="button" className={'plan-opt' + (f.plan === p.id ? ' active' : '')} onClick={() => set({ plan: p.id })} aria-pressed={f.plan === p.id} disabled={planShut(p, seats, plans)}>
            <strong>{p.name}</strong><span className="tabular">{planShut(p, seats, plans) ? (p.price ? 'Bepul joy to‘lgach' : 'Joylar tugadi') : <>{promoLeft(p) ? fmt(p.first_price ?? 0) : planPrice(p).amount} {planPrice(p).per}{promoLeft(p) ? tf(', {0}-oydan {1}', promoLeft(p) + 1, fmt(p.price)) : ''}</>}</span>
          </button>
        ))}
      </div>
      {used && <p className="hint">Kirish tarifidan avval foydalangansiz, shuning uchun 30 yoki 90 kunlik tarif chiqdi.</p>}
      <div><label className="field-label" htmlFor="wz-name">Do‘kon nomi</label><input id="wz-name" className="input" value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Masalan: Navbahor oshxonasi" /></div>
      <div><label className="field-label" htmlFor="wz-cat">Turi</label>
        <select id="wz-cat" className="select" value={f.category} onChange={(e) => set({ category: e.target.value })}>{STORE_TYPES.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <div className="grid-2">
        <div><label className="field-label" htmlFor="wz-owner">Egasining ismi va familiyasi</label><input id="wz-owner" className="input" value={f.owner} onChange={(e) => set({ owner: e.target.value })} placeholder="Ism Familiya" autoComplete="name" /></div>
        <div><label className="field-label" htmlFor="wz-phone">Do‘kon telefoni</label><PhoneInput id="wz-phone" value={f.phone} onChange={(phone) => set({ phone })} /><p className="hint">Mijozlar shu raqamga qo‘ng‘iroq qiladi</p></div>
      </div>
      {keep && <details className="wz-keep"><summary>Boshqa telefonda davom ettirmoqchimisiz?</summary><p className="hint">{tj('Raqamingiz va shu parol bilan kiring: {0}', <strong className="tabular" data-raw="" style={{ userSelect: 'all' }}>{keep}</strong>)}</p></details>}
    </div>
  );
  else if (step === 2) body = (
    <div className="col g-4">
      <LocationPicker value={f.loc} onChange={(loc) => set({ loc })} />
      <div className="grid-2">
        <div><label className="field-label" htmlFor="wz-open">Ochiladi</label><input id="wz-open" className="input tabular" type="time" value={f.open} onChange={(e) => set({ open: e.target.value })} /></div>
        <div><label className="field-label" htmlFor="wz-close">Yopiladi</label><input id="wz-close" className="input tabular" type="time" value={f.close} onChange={(e) => set({ close: e.target.value })} /></div>
      </div>
      <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>Har kuni shu vaqtda ishlaydi. Dam olish kunlari va tanaffusni keyin “Do‘kon sozlamalari”da qo‘shasiz.</p>
    </div>
  );
  else if (step === 3) body = (
    <div className="col g-4">
      <ImagePicker label="Do‘kon rasmi *" hint="Eng chiroyli mahsulotingiz, zal yoki peshtaxta" ratio="2 / 1" value={f.banner} fallback={svgFallback('Do‘kon rasmi')} tip="Suring va kattalashtiring. Ramkadagi rasm saytda aynan shunday chiqadi."
        upload={(file) => track(uploadToImages(appFolder, file, 'banner'))} onChange={(banner) => set({ banner })} />
      <div className="logo-row"><div className="logo-pick"><ImagePicker label="Logo" hint="" ratio="1 / 1" value={f.logo} fallback={svgFallback(f.name || 'Logo')}
        upload={(file) => track(uploadToImages(appFolder, file, 'logo'))} onChange={(logo) => set({ logo })} /></div><p className="hint">Logongiz bo‘lmasa, qo‘ymang: sayt do‘kon nomidan chiroyli belgi yasab beradi.</p></div>
      <div className="col g-2"><span className="field-label" style={{ marginBottom: 0 }}>Mijozga shunday ko‘rinadi</span>
        <div className="card sb look"><StoreLook s={{ name: f.name || 'Do‘kon nomi', category: f.category, banner_url: f.banner, logo_url: f.logo }} tag="Ochiq" line="Yetkazish narxi" rating="Yangi" /></div></div>
    </div>
  );

  else if (step === 4) body = (
    <div className="col g-4">
      <DeliveryEditor simple value={f.dl} onChange={(dl) => set({ dl })} homeRegion={f.loc.regionId} homeDistrict={f.loc.district} />
      <div role="group" aria-label="Kuryer">
        <span className="field-label">Kuryeringiz bormi?</span>
        <div className="cj-pick">
          <button type="button" className={'chip' + (!f.needCourier ? ' active' : '')} aria-pressed={!f.needCourier} onClick={() => set({ needCourier: false })}>Bor</button>
          <button type="button" className={'chip' + (f.needCourier ? ' active' : '')} aria-pressed={f.needCourier} onClick={() => set({ needCourier: true })}>Yo‘q, kuryer kerak</button>
        </div>
      </div>
    </div>
  );
  else body = (
    <div className="col g-4">
      <div className="notice green">Parollarni sayt o‘zi yaratadi. Ariza yuborilgach 3 ta parol chiqadi: Egasi, Sotuvchi va Kuryer. Ularni saqlab olasiz.</div>
      <div className="col g-2"><strong style={{ fontSize: 15 }}>Do‘kon ochish shartlari</strong><StoreRules trial={!!plans.find((p) => p.id === f.plan)?.is_trial} free={free} /></div>
        <label className="row g-2" style={{ fontSize: 13.5, alignItems: 'flex-start' }}>
          <input id="wz-card" type="checkbox" checked={card} onChange={(e) => { setErr(''); setCard(e.target.checked); }} style={{ marginTop: 3 }} />
          <span>{tj('Yuqoridagi shartlarning hammasini bajaraman. {0}', <span style={{ color: 'var(--muted)' }}>Tayyor QR fayllarni panelingizdan bepul yuklab olasiz, chop etish do‘kon hisobidan.</span>)}</span>
        </label>
      <label className="row g-2" style={{ fontSize: 13.5, alignItems: 'flex-start' }}>
        <input id="wz-agree" type="checkbox" checked={agree} onChange={(e) => { setErr(''); setAgree(e.target.checked); }} style={{ marginTop: 3 }} />
        <span>{tj('Ma’lumotlar va suratlar haqiqiy. {0}', free ? tf('To‘lov so‘ralmaydi: Telegramga yuborganlaringizni ko‘rib, do‘konni ochamiz. {0} kun bepul muddat birinchi mahsulotdan boshlanadi.', freeTrial(plans)?.period_days ?? 10) : 'Yuborgach to‘lov kartasi chiqadi — chekni Telegramda yuborasiz, tasdiqlangach do‘kon darhol ishga tushadi.')}</span>
      </label>
    </div>
  );

  return (
    <Modal open onClose={cancel} wide={step >= 2}>
      <div ref={top} className="col g-4">
        <ModalHead title={STEPS[step - 1]} sub={tf('{0}-bosqich, jami {1} ta', step, STEPS.length)} onClose={cancel} />
        <div className="steps" aria-hidden="true">{STEPS.map((_, i) => <span key={i} className={i < step ? 'on' : ''} />)}</div>
        <form className="col g-4" onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length) next(); else submit(); }}>
          {body}
          {err && <div className="notice red wz-err" role="alert"><span>{err}</span>{fix && month && <button type="button" className="btn btn-primary btn-sm" onClick={() => { set({ plan: month.id }); setStep(2); }}>30 kunlik bilan davom etish</button>}</div>}
          <div className="grid-2 wz-acts">
            {step > 1 ? <button type="button" className="btn btn-outline" onClick={prev}>Orqaga</button> : <button type="button" className="btn btn-outline" onClick={cancel}>Keyinroq</button>}
            <button type="submit" className="btn btn-primary" disabled={busy || loading > 0}>{loading ? 'Rasm yuklanmoqda...' : step < STEPS.length ? (busy ? 'Tekshirilmoqda...' : 'Davom etish') : busy ? 'Yuborilmoqda...' : 'Arizani yuborish'}</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

const DOST = 'dost'; // taklif qilgan do'kon havolasi (064)
export default function PricingPage() {
  return <Suspense fallback={<Loader kind="cards" />}><PricingInner /></Suspense>;
}
