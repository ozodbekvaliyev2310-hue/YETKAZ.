'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { STORE_TYPES, WEEKDAYS, defaultSchedule, fmt, hoursLabel, normalizePhone, scheduleError, svgFallback, deliveryError, districtIdOf, freeLabel, planPrice, SUPPORT_TG, SUPPORT_TG_URL } from '@/lib/format';
import { TIcon } from '@/components/Icons';
import { PlatformPay } from '@/components/PlatformPay';
import { docSignedUrl, removeDoc, removeImages, uploadDoc, uploadToImages } from '@/lib/upload';
import type { Store } from '@/lib/types';
import { ErrorBox, Loader, Modal, ModalHead } from '@/components/ui';
import { ImagePicker } from '@/components/ImagePicker';
import { DeliveryEditor, LocationPicker, MoneyInput, ScheduleEditor, type DeliveryValue, type LocValue } from '@/components/StoreForm';

function PricingInner() {
  const { plans, session, profile, ready } = useApp();
  const router = useRouter();
  const [myStore, setMyStore] = useState<Store | null | undefined>(undefined);
  const [wizPlan, setWizPlan] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!session) { setMyStore(null); return; }
    supabase.from('stores').select('*').eq('owner_id', session.user.id).maybeSingle()
      .then(({ data }) => setMyStore((data as Store) || null));
  }, [ready, session]);

  // /pricing/?ulanish=TRIAL — ariza oynasi darhol ochiladi (tarif tanlangan holda)
  const wanted = useSearchParams().get('ulanish');
  useEffect(() => {
    if (!wanted || !ready || !session || !profile || myStore !== null || !plans.length) return;
    const p = plans.find((x) => x.id === wanted && !x.is_custom) || plans.find((x) => x.is_trial);
    if (p) setWizPlan(p.id);
  }, [wanted, ready, session, profile, myStore, plans]);

  const start = (planId: string) => {
    if (!session) { router.push('/login/?next=/pricing/'); return; }
    setWizPlan(planId);
  };

  return (
    <div className="col g-6">
      <div style={{ textAlign: 'center', maxWidth: 580, margin: '0 auto' }} className="col g-2">
        <span className="badge badge-green" style={{ width: 'fit-content', margin: '0 auto' }}>Biznes hamkorlik</span>
        <h1 style={{ fontSize: 30, fontWeight: 800 }}>Kafe va oshxonalar uchun tariflar</h1>
        <p style={{ fontSize: 14.5, color: 'var(--muted)' }}>Menyu, buyurtmalar, kuryer va hisobot — bitta panelda. 7 bosqichda ariza yuboring — tasdiqlangach menyuni qo‘shasiz.</p>
      </div>

      {myStore && (
        <div className={'notice ' + (myStore.status === 'APPROVED' ? 'green' : myStore.status === 'BLOCKED' ? 'red' : '')}>
          Do‘koningiz: <strong>{myStore.name}</strong> —{' '}
          {myStore.status === 'PENDING' && 'ariza yuborildi va ko‘rib chiqilmoqda. To‘lov chekini yuboring — tasdiqlangach panel ochiladi.'}
          {myStore.status === 'APPROVED' && (myStore.plan_paid_until && new Date(myStore.plan_paid_until) > new Date()
            ? <>faol, tarif {new Date(myStore.plan_paid_until).toLocaleDateString('uz-UZ')} gacha to‘langan. <Link href="/panel/" style={{ textDecoration: 'underline' }}>Panelga o‘tish</Link></>
            : <>tasdiqlangan, lekin tarif to‘lanmagan — do‘kon mijozlarga ko‘rinmaydi. To‘lov: <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a></>)}
          {myStore.status === 'BLOCKED' && 'bloklangan. Administrator bilan bog‘laning.'}
        </div>
      )}
      {myStore && (myStore.status === 'PENDING' || (myStore.status === 'APPROVED' && !(myStore.plan_paid_until && new Date(myStore.plan_paid_until) > new Date()))) && (() => {
        const pl = plans.find((p) => p.id === myStore.plan_id);
        return <PlatformPay amount={myStore.custom_price ?? (pl && !pl.is_custom ? pl.price : null)} planName={pl?.name} storeName={myStore.name} />;
      })()}

      {(() => {
        const trial = plans.find((p) => p.is_trial); const monthly = plans.find((p) => !p.is_trial && !p.is_custom);
        return trial && monthly ? (
          <div className="plan-flow">
            <span><b>{trial.period_days} kun sinov</b> — {fmt(trial.price)}</span><TIcon name="arrow-right" size={16} />
            <span>keyin <b>har oy {fmt(monthly.price)}</b> — {monthly.max_products} tagacha taom, narx oshmaydi</span>
          </div>
        ) : null;
      })()}

      <div className="grid-3">
        {plans.length === 0 && (ready
          ? <ErrorBox text="Tariflar yuklanmadi. Internetni tekshirib, qayta urinib ko‘ring." onRetry={() => window.location.reload()} />
          : <Loader kind="cards" />)}
        {plans.map((pl) => {
          const featured = !pl.is_trial && !pl.is_custom;
          const pr = planPrice(pl);
          return (
            <div key={pl.id} className={'card col g-4 plan-card' + (featured ? ' featured' : '')}>
              <div className="between">
                <strong style={{ fontSize: 19 }}>{pl.name}</strong>
                {pl.is_trial && <span className="badge badge-green">Boshlash uchun</span>}
                {featured && <span className="badge badge-solid">Sinovdan keyin</span>}
              </div>
              <div className="tabular plan-price">{pr.amount}{pr.per && <small> {pr.per}</small>}</div>
              <p style={{ fontSize: 13, color: 'var(--muted)' }}>{pl.description}</p>
              <div className="plan-feats col g-2">
                {pl.is_custom ? (
                  <>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Taom va xodim soni — kelishuv bo‘yicha</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Filiallar va maxsus shartlar</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Telegramda yozing: {SUPPORT_TG}</span></div>
                  </>
                ) : (
                  <>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Menyu: <strong>{pl.max_products}</strong> tagacha taom</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Jamoa: <strong>{pl.max_staff}</strong> xodim</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>{pl.is_trial ? 'Har bir kafe uchun 1 marta' : 'QR kod, promokod, o‘z yetkazish narxi'}</span></div>
                    <div><TIcon name="check" size={16} sw={2.4} /><span>Tugashidan 1 kun oldin eslatma</span></div>
                  </>
                )}
              </div>
              {pl.is_custom ? (
                <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="btn btn-telegram" style={{ marginTop: 'auto' }}>
                  <TIcon name="brand-telegram" size={18} />Telegramda yozish
                </a>
              ) : (
                <button type="button" className={'btn ' + (featured ? 'btn-primary' : 'btn-outline')} style={{ marginTop: 'auto' }}
                  disabled={!!myStore} onClick={() => start(pl.id)}>
                  {myStore ? 'Ariza yuborilgan' : pl.is_trial ? 'Sinovdan boshlash' : 'Ulanish'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {wizPlan && profile && (
        <Wizard initialPlan={wizPlan} onClose={() => setWizPlan(null)} onDone={(s) => { setMyStore(s); setWizPlan(null); }} />
      )}
    </div>
  );
}

const STEPS = ['Kafe haqida', 'Egasi va aloqa', 'Manzil', 'Ish vaqti', 'Yetkazish', 'Suratlar va hujjat', 'Tasdiqlash'];

function Wizard({ initialPlan, onClose, onDone }: { initialPlan: string; onClose: () => void; onDone: (s: Store) => void }) {
  const { plans, regions, districts, profile, location, toast, refreshProfile } = useApp();
  const [step, setStep] = useState(1);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const uploads = useRef<string[]>([]);
  const [f, setF] = useState({
    plan: initialPlan, name: '', category: STORE_TYPES[0], description: '',
    owner: profile?.full_name || '', phone: profile?.phone || '+998 ',
    loc: { regionId: location.regionId, district: location.city, mfy: '', address: '', landmark: '', lat: location.lat, lng: location.lng } as LocValue,
    schedule: defaultSchedule(), dl: { fee: null, freeFrom: null, areas: [] } as DeliveryValue,
    minOrder: '30000', prep: '25',
    logo: null as string | null, banner: null as string | null, storefront: null as string | null,
    licPath: null as string | null, licPreview: null as string | null,
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const uid = profile?.id || 'anon';
  const appFolder = 'applications/' + uid;
  const track = async (p: Promise<string>) => { const u = await p; uploads.current.push(u); return u; };

  const validate = (): string => {
    if (step === 1 && f.name.trim().length < 2) return 'Kafe nomini kiriting';
    if (step === 2 && f.owner.trim().length < 3) return 'Ism va familiyangizni kiriting';
    if (step === 2 && !normalizePhone(f.phone)) return 'Telefon +998 90 123 45 67 ko‘rinishida bo‘lsin';
    if (step === 3 && districtIdOf(districts, f.loc.regionId, f.loc.district) === null) return 'Tuman yoki shaharni tanlang';
    if (step === 3 && f.loc.mfy.trim().length < 2) return 'Mahallani (MFY) ro‘yxatdan tanlang';
    if (step === 3 && f.loc.address.trim().length < 5) return 'Ko‘cha va uy raqamini aniq yozing';
    if (step === 4) return scheduleError(f.schedule);
    if (step === 5) {
      const z = deliveryError(f.dl.fee, f.dl.freeFrom, f.dl.areas); if (z) return z;
      const m = Number(f.minOrder); if (!(m >= 0 && m <= 1000000)) return 'Eng kam buyurtma 0 – 1 000 000 so‘m';
      const pr = Number(f.prep); if (!(pr >= 5 && pr <= 180)) return 'Tayyorlash vaqti 5 – 180 daqiqa';
    }
    if (step === 6) {
      if (!f.banner) return 'Muqova suratini yuklang — mijozlar birinchi shuni ko‘radi';
      if (!f.storefront) return 'Kafening tashqi suratini yuklang (peshtaxta / kirish eshigi)';
      if (!f.licPath) return 'Guvohnoma (yoki patent) suratini yuklang';
    }
    if (step === 7 && !agree) return 'Ma’lumotlar to‘g‘riligini tasdiqlang';
    return '';
  };

  // Yetkazish bosqichiga kelganda kafening o'z tumani oldindan belgilanadi (sotuvchi o'zgartira oladi)
  useEffect(() => {
    if (step !== 5 || f.dl.areas.length) return;
    const id = districtIdOf(districts, f.loc.regionId, f.loc.district);
    if (id !== null) setF((x) => ({ ...x, dl: { ...x.dl, areas: [{ district_id: id, fee: null }] } }));
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = () => { const e = validate(); setErr(e); if (!e) setStep((s) => Math.min(STEPS.length, s + 1)); };
  const prev = () => { setErr(''); setStep((s) => Math.max(1, s - 1)); };
  const cancel = () => { removeImages(uploads.current); removeDoc(f.licPath); onClose(); };

  const submit = async () => {
    const e = validate(); if (e) { setErr(e); return; }
    setBusy(true); setErr('');
    if (profile && f.owner.trim() !== profile.full_name) {
      await supabase.from('profiles').update({ full_name: f.owner.trim() }).eq('id', profile.id);
      refreshProfile();
    }
    const { data, error } = await supabase.rpc('register_store', {
      p_name: f.name.trim(), p_category: f.category, p_description: f.description.trim(), p_plan: f.plan,
      p_region: f.loc.regionId, p_district: f.loc.district, p_mfy: f.loc.mfy.trim(), p_address: f.loc.address.trim(), p_landmark: f.loc.landmark.trim(),
      p_phone: normalizePhone(f.phone) || f.phone, p_lat: f.loc.lat, p_lng: f.loc.lng,
      p_schedule: f.schedule, p_delivery_fee: f.dl.fee, p_free_from: f.dl.freeFrom, p_areas: f.dl.areas,
      p_min_order: Math.round(Number(f.minOrder) || 0), p_prep: Math.round(Number(f.prep)),
      p_logo: f.logo, p_banner: f.banner, p_storefront: f.storefront, p_license: f.licPath,
    });
    if (error) { setBusy(false); setErr(errText(error)); return; }
    removeImages(uploads.current.filter((u) => u !== f.logo && u !== f.banner && u !== f.storefront));
    const { data: s } = await supabase.from('stores').select('*').eq('id', data as string).single();
    setBusy(false);
    toast('Ariza yuborildi! Endi to‘lov chekini Telegramda yuboring.');
    onDone(s as Store);
  };

  const plan = plans.find((p) => p.id === f.plan);
  let body: React.ReactNode = null;
  if (step === 1) body = (
    <div className="col g-3">
      <div className="plan-pick">
        {plans.filter((p) => !p.is_custom).map((p) => (
          <button key={p.id} type="button" className={'plan-opt' + (f.plan === p.id ? ' active' : '')} onClick={() => set({ plan: p.id })} aria-pressed={f.plan === p.id}>
            <strong>{p.name}</strong><span className="tabular">{planPrice(p).amount} {planPrice(p).per}</span>
          </button>
        ))}
      </div>
      <div><label className="field-label">Kafe nomi</label><input className="input" value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Masalan: Navbahor oshxonasi" autoFocus /></div>
      <div><label className="field-label">Turi</label>
        <select className="select" value={f.category} onChange={(e) => set({ category: e.target.value })}>{STORE_TYPES.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <div><label className="field-label">Qisqa tavsif (ixtiyoriy)</label><textarea className="textarea" rows={2} maxLength={300} value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="Masalan: Farg‘ona oshi, sho‘rva va manti — har kuni yangi" /></div>
    </div>
  );
  else if (step === 2) body = (
    <div className="col g-3">
      <div><label className="field-label">Egasining ismi va familiyasi</label><input className="input" value={f.owner} onChange={(e) => set({ owner: e.target.value })} placeholder="Ism Familiya" /></div>
      <div><label className="field-label">Kafe telefoni (kuryer va mijozlar uchun)</label><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" placeholder="+998 90 123 45 67" /></div>
    </div>
  );
  else if (step === 3) body = <LocationPicker value={f.loc} onChange={(loc) => set({ loc })} />;
  else if (step === 4) body = <ScheduleEditor value={f.schedule} onChange={(schedule) => set({ schedule })} />;
  else if (step === 5) body = (
    <div className="col g-4">
      <div className="col g-2"><strong style={{ fontSize: 14 }}>Yetkazib berish narxi va hududlar</strong>
        <DeliveryEditor value={f.dl} onChange={(dl) => set({ dl })} homeRegion={f.loc.regionId} homeDistrict={f.loc.district} /></div>
      <div className="grid-2">
        <div><label className="field-label">Eng kam buyurtma, so‘m</label><MoneyInput value={f.minOrder === '' ? null : Number(f.minOrder)} onChange={(v) => set({ minOrder: v === null ? '' : String(v) })} placeholder="0 — cheklovsiz" label="Eng kam buyurtma" /></div>
        <div><label className="field-label">O‘rtacha tayyorlash, daqiqa</label><input className="input tabular" type="number" inputMode="numeric" min={5} max={180} value={f.prep} onChange={(e) => set({ prep: e.target.value })} /></div>
      </div>
    </div>
  );
  else if (step === 6) body = (
    <div className="col g-4">
      <div className="grid-2">
        <div className="logo-pick"><ImagePicker label="Logo (ixtiyoriy)" hint="Kvadrat, 1:1" ratio="1 / 1" value={f.logo} fallback={svgFallback(f.name || 'Logo')}
          upload={(file) => track(uploadToImages(appFolder, file, 'logo'))} onChange={(logo) => set({ logo })} /></div>
        <ImagePicker label="Kafe tashqi surati *" hint="Kirish eshigi yoki peshtaxta, nomi ko‘rinsin" ratio="4 / 3" value={f.storefront} fallback={svgFallback('Kafe surati')}
          upload={(file) => track(uploadToImages(appFolder, file, 'storefront'))} onChange={(storefront) => set({ storefront })} />
      </div>
      <ImagePicker label="Muqova surati *" hint="Eng chiroyli taomingiz yoki zal — mijozlar birinchi shuni ko‘radi (16:7)" ratio="16 / 7" value={f.banner} fallback={svgFallback('Muqova')}
        upload={(file) => track(uploadToImages(appFolder, file, 'banner'))} onChange={(banner) => set({ banner })} />
      <ImagePicker label="Guvohnoma yoki patent *" hint="Faqat administrator ko‘radi, mijozlarga ko‘rsatilmaydi. Matn o‘qiladigan bo‘lsin." ratio="4 / 3" value={f.licPreview} fallback={svgFallback('Guvohnoma')}
        upload={async (file) => { const path = await uploadDoc(uid, file); removeDoc(f.licPath); set({ licPath: path }); return (await docSignedUrl(path)) || ''; }}
        onChange={(v) => { if (!v) { removeDoc(f.licPath); set({ licPath: null, licPreview: null }); } else set({ licPreview: v }); }} />
    </div>
  );
  else body = (
    <div className="col g-3">
      <div className="review">
        <div><span>Kafe</span><strong>{f.name} • {f.category}</strong></div>
        <div><span>Tarif</span><strong>{plan ? plan.name + ' — ' + planPrice(plan).amount + ' ' + planPrice(plan).per : f.plan}</strong></div>
        <div><span>Egasi</span><strong>{f.owner} • {f.phone}</strong></div>
        <div><span>Manzil</span><strong>{regions.find((r) => r.id === f.loc.regionId)?.name}, {f.loc.district}, {f.loc.mfy}, {f.loc.address}{f.loc.landmark ? ' (' + f.loc.landmark + ')' : ''}</strong></div>
        <div><span>Ish vaqti</span><strong>{hoursLabel({ schedule: f.schedule })}{f.schedule.some((d) => d.off) ? ' • dam olish: ' + f.schedule.map((d, i) => (d.off ? WEEKDAYS[i] : '')).filter(Boolean).join(', ') : ''}</strong></div>
        <div><span>Yetkazish</span><strong>{f.dl.fee === null ? 'Yoqilmagan — buyurtma qabul qilinmaydi' : (f.dl.fee ? fmt(f.dl.fee) : 'Bepul') + (f.dl.freeFrom ? ' • ' + freeLabel({ free_from: f.dl.freeFrom }) : '') + ' • ' + f.dl.areas.length + ' ta tuman'}</strong></div>
        <div><span>Eng kam buyurtma</span><strong>{Number(f.minOrder) ? fmt(Number(f.minOrder)) : 'Cheklovsiz'} • tayyorlash ~{f.prep} daq</strong></div>
      </div>
      <label className="row g-2" style={{ fontSize: 13.5, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
        <span>Ma’lumotlar to‘g‘ri, hujjat haqiqiy. To‘lov tekshirilib tasdiqlangach kafe mijozlarga ko‘rinadi.</span>
      </label>
      <PlatformPay amount={plan && !plan.is_custom ? plan.price : null} planName={plan ? plan.name : undefined} storeName={f.name.trim() || undefined} compact />
    </div>
  );

  return (
    <Modal open onClose={cancel} wide={step >= 3 && step <= 6}>
      <div className="col g-4">
        <ModalHead title={STEPS[step - 1]} sub={`${step}-bosqich, jami ${STEPS.length} ta`} onClose={cancel} />
        <div className="steps" aria-hidden="true">{STEPS.map((_, i) => <span key={i} className={i < step ? 'on' : ''} />)}</div>
        <form className="col g-4" onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length) next(); else submit(); }}>
          {body}
          {err && <div className="notice red" role="alert">{err}</div>}
          <div className="grid-2">
            {step > 1 ? <button type="button" className="btn btn-outline" onClick={prev}>Orqaga</button> : <button type="button" className="btn btn-outline" onClick={cancel}>Bekor qilish</button>}
            <button type="submit" className="btn btn-primary" disabled={busy}>{step < STEPS.length ? 'Davom etish' : busy ? 'Yuborilmoqda...' : 'Arizani yuborish'}</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

export default function PricingPage() {
  return <Suspense fallback={<Loader kind="cards" />}><PricingInner /></Suspense>;
}
