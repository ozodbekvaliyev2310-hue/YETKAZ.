'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { tf } from '@/lib/i18n';
import { supabase, errText } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { Modal, ModalHead } from '../ui';

/** Shu do'konda mijozga xarita chiqsinmi (087; 088 dan o'z xaritamiz, kalit kerak emas) */
export function GeoModal({ s, onClose, onDone }: { s: Store; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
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
        {s.geo_enabled
          ? <button type="button" className="btn btn-danger-soft" disabled={busy} onClick={() => put(false)}>Lokatsiyani o‘chirish</button>
          : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => put(true)}>Lokatsiyani yoqish</button>}
      </div>
    </Modal>
  );
}
