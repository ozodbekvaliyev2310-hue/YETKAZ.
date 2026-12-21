'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { enableNotify, notifyState, showNotify, type NotifyState } from '@/lib/notify';
import { TIcon } from '../Icons';

/** "Bildirishnoma" tugmasi: telefon/kompyuter ekraniga yangi buyurtma xabari */
export function NotifyToggle({ testTitle, testUrl }: { testTitle: string; testUrl: string }) {
  const { toast } = useApp();
  const [st, setSt] = useState<NotifyState>('default');
  useEffect(() => { setSt(notifyState()); }, []);

  const click = async () => {
    if (st === 'granted') {
      const ok = await showNotify(testTitle, 'Sinov: yangi buyurtma shunday ko‘rinadi.', testUrl);
      toast(ok ? 'Sinov bildirishnomasi yuborildi' : 'Bildirishnoma ko‘rsatilmadi', ok ? 'success' : 'error');
      return;
    }
    if (st === 'ios-install') { toast('iPhone’da: Safari → “Ulashish” → “Bosh ekranga qo‘shish”, keyin saytni o‘sha belgidan ochib yoqing', 'info'); return; }
    if (st === 'unsupported') { toast('Bu brauzer bildirishnomani qo‘llab-quvvatlamaydi. Telegram bildirishnomasini yoqing', 'info'); return; }
    if (st === 'denied') { toast('Bildirishnoma bloklangan. Brauzer sozlamalarida shu sayt uchun “Ruxsat berish”ni yoqing', 'error'); return; }
    const r = await enableNotify();
    setSt(r);
    if (r === 'granted') { toast('Bildirishnoma yoqildi'); showNotify(testTitle, 'Bildirishnoma yoqildi — yangi buyurtma shunday keladi.', testUrl); }
    else if (r === 'denied') toast('Ruxsat berilmadi', 'error');
  };

  return (
    <button type="button" className={'btn btn-sm ' + (st === 'granted' ? 'btn-soft' : 'btn-outline')} onClick={click}
      title={st === 'granted' ? 'Bildirishnoma yoniq — bosib sinab ko‘ring' : 'Yangi buyurtma telefon/kompyuter ekraniga chiqsin'}>
      <TIcon name="bell" size={15} sw={2} />{st === 'granted' ? 'Bildirishnoma yoniq' : 'Bildirishnomani yoqish'}
    </button>
  );
}
