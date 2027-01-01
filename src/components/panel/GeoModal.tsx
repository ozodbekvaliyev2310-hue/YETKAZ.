'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { tf } from '@/lib/i18n';
import { supabase, errText } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { Modal, ModalHead } from '../ui';
import YaMap from '../YaMap';

/** 087: shu do'konda mijozga xarita chiqsinmi. Kalit bir marta yoziladi; xarita shu oynada ochilmasa, yoqib bo'lmaydi */
export function GeoModal({ s, onClose, onDone }: { s: Store; onClose: () => void; onDone: () => void }) {
  const { toast, settings, setYandexKey } = useApp();
  const [key, setKey] = useState(settings.yandex_key || '');
  const [edit, setEdit] = useState(!settings.yandex_key);
  const [works, setWorks] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const k = key.trim();
    if (!/^[0-9A-Za-z-]{20,80}$/.test(k)) { toast('Kalit noto‘g‘ri. Yandex kabinetidan to‘liq nusxalang', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('settings').update({ yandex_key: k }).eq('id', 1);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    setYandexKey(k); setEdit(false); setWorks(null); toast('Kalit saqlandi');
    if (settings.yandex_key && settings.yandex_key !== k) window.location.reload(); // eski kalit bilan yuklangan xarita almashsin
  };
  const put = async (on: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_geo', { p_store: s.id, p_on: on });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast(on ? tf('{0}: lokatsiya yoqildi', s.name) : tf('{0}: lokatsiya o‘chirildi', s.name)); onDone();
  };
  return (
    <Modal open onClose={onClose}>
      <div className="col g-3">
        <ModalHead title="Lokatsiya" sub={s.name} onClose={onClose} />
        <p className="hint">{s.geo_enabled ? 'Yoqilgan: mijoz uyini xaritada belgilaydi, kuryer shu nuqtaga boradi.' : 'O‘chirilgan: mijozga xarita chiqmaydi, manzil yoziladi.'}</p>
        {edit ? (
          <div className="col g-2">
            <label className="field-label" htmlFor="ya-key">Yandex xarita kaliti</label>
            <input id="ya-key" className="input" value={key} onChange={(e) => setKey(e.target.value)} placeholder="JavaScript API kaliti" autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <span className="hint">developer.tech.yandex.ru saytida “JavaScript API” kalitini oling, “Ограничение по HTTP Referer” joyiga yetkazgo.com yozing. Kalit 15 daqiqada ishga tushadi. Bir marta yoziladi, hamma do‘konga yetadi.</span>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>Kalitni saqlash</button>
          </div>
        ) : (
          <>
            {works !== false && <YaMap key={settings.yandex_key} apiKey={settings.yandex_key as string} lat={s.lat} lng={s.lng} onReady={() => setWorks(true)} onFail={() => setWorks(false)} />}
            {works === false && <div className="notice red">Xarita ochilmadi. Kalitni va unga yozilgan yetkazgo.com nomini tekshiring. Yangi kalit 15 daqiqada ishlaydi.</div>}
            {s.geo_enabled
              ? <button type="button" className="btn btn-danger-soft" disabled={busy} onClick={() => put(false)}>Lokatsiyani o‘chirish</button>
              : <button type="button" className="btn btn-primary" disabled={busy || !works} onClick={() => put(true)}>{works === null ? 'Xarita tekshirilmoqda...' : 'Lokatsiyani yoqish'}</button>}
            <button type="button" className="auth-link soft" onClick={() => { setEdit(true); }}>Kalitni almashtirish</button>
          </>
        )}
      </div>
    </Modal>
  );
}
