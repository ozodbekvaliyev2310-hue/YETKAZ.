'use client';

import { tf, tr } from '@/lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { copyText } from '@/lib/copy';
import { prettyPhone, siteUrl } from '@/lib/format';
import { isLost } from '@/lib/sure';
import { PANELS } from '@/lib/panels';
import { makePassword, PASS_EVENT, passPack, type PassPack } from '@/lib/pass-pack';
import { errText, supabase } from '@/lib/supabase';
import { TIcon } from './Icons';
import { ownerKey } from './OwnerFlow';
import { Modal, ModalHead } from './ui';

/** Ariza yuborilgach: parollar bitta oynada. "Saqlab oldim" deyilguncha har kirganda yana chiqadi */
export function NewPasswords() {
  const { session, ask, toast } = useApp();
  const uid = session?.user.id;
  const [p, setP] = useState<PassPack | null>(null);
  const [copied, setCopied] = useState('');
  useEffect(() => { const f = () => setP(passPack.get(uid)); f(); window.addEventListener(PASS_EVENT, f); return () => window.removeEventListener(PASS_EVENT, f); }, [uid]);

  // Ariza ketgan, lekin parollarni saqlash javobi uzilib qolgan bo'lsa — o'zi tugatadi
  const busy = useRef(false), tries = useRef(0);
  const waiting = !!p && !p.ready;
  const finish = useCallback(async () => {
    const v = passPack.get(uid);
    if (!v || v.ready || busy.current || tries.current > 60) return;
    busy.current = true;
    try {
      const { data, error } = await supabase.from('stores').select('id').eq('owner_id', v.uid).maybeSingle();
      if (error || !data) { tries.current++; return; } // ariza hali yuborilmagan
      passPack.set({ ...v, ready: true });
    } finally { busy.current = false; }
  }, [uid]);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(finish, 5000), one = setTimeout(finish, 1500);
    window.addEventListener('yetkaz:online', finish);
    return () => { clearInterval(t); clearTimeout(one); window.removeEventListener('yetkaz:online', finish); };
  }, [waiting, finish]);

  // Oldin ochilgan akkaunt: egasi parolini sayt bilmaydi. Yangisini yaratsa uchalasi birga nusxalanadi
  const [making, setMaking] = useState(false);
  const makePro = async () => {
    if (!p || making || !(await ask('Admin paneliga yangi parol yaratiladi. Eski parolingiz ishlamay qoladi.', 'Yaratish'))) return;
    const key = makePassword(); setMaking(true);
    ownerKey.set({ phone: p.phone, key }); // javob uzilsa ham yo'qolmasin
    const { error } = await supabase.auth.updateUser({ password: key });
    setMaking(false);
    if (error) { if (!isLost(error)) ownerKey.clear(); toast(errText(error), 'error'); if (!isLost(error)) return; }
    else supabase.rpc('mark_password_set').then(() => undefined);
    passPack.set({ ...(passPack.get(uid) || p), pro: key });
  };

  if (!p?.ready) return null;
  const rows = [{ k: 'pro' as const, info: PANELS[0], pass: p.pro ?? null }];
  const copy = async (id: string, text: string) => {
    if (await copyText(text)) { setCopied(id); setTimeout(() => setCopied((c) => (c === id ? '' : c)), 1800); } else toast('Nusxalab bo‘lmadi. Skrinshot oling', 'error');
  };
  const all = [tf('«{0}» — YETKAZGO paroli', p.name), ...rows.map((r) => r.info.title + ': ' + prettyPhone(p.phone) + ' • ' + (r.pass || tr('o‘zingiz qo‘ygan parol'))), siteUrl()].join('\n');
  const close = async () => {
    if (!(await ask('Parolni saqlab oldingizmi? U qayta ko‘rsatilmaydi.', 'Ha, saqlab oldim'))) return;
    passPack.clear(); ownerKey.clear(); setP(null);
  };
  return (
    <Modal open onClose={close}>
      <div className="col g-3 np">
        <ModalHead title="Parolingiz tayyor" sub={p.name} onClose={close} />
        <div className="notice red"><strong>Parolni saqlab oling, u qayta ko‘rsatilmaydi.</strong></div>
        {rows.map((r) => (
          <div key={r.k} className="np-row">
            <span className="door-ic"><TIcon name={r.info.icon} size={20} sw={1.9} /></span>
            <span className="door-txt"><strong>{r.info.title}</strong><span>{r.info.text}</span><span className="tabular">{prettyPhone(p.phone)}</span></span>
            {r.pass ? <><code id={'np-' + r.k} data-raw="">{r.pass}</code><button type="button" className="btn btn-outline btn-sm" onClick={() => copy(r.k, r.pass as string)}>{copied === r.k ? 'Nusxalandi ✓' : 'Nusxalash'}</button></>
              : <><em>O‘zingiz qo‘ygan parol</em><button type="button" className="btn btn-soft btn-sm" disabled={making} onClick={makePro}>{making ? 'Yaratilmoqda...' : 'Yangi parol yaratish'}</button></>}
          </div>
        ))}
        <button type="button" className="btn btn-soft" onClick={() => copy('all', all)}>{copied === 'all' ? 'Nusxalandi ✓' : 'Raqam va parolni nusxalash'}</button>
        <p className="hint">Sotuvchi va kuryerga hisobni do‘kon tasdiqlangach “Do‘kon” → “Jamoa”da ochasiz: har biriga alohida parol.</p>
        <button type="button" className="btn btn-primary" onClick={close}>Saqlab oldim</button>
      </div>
    </Modal>
  );
}
