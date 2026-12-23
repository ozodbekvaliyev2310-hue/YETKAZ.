'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { notifyState, pushOn, showNotify, type NotifyState } from '@/lib/notify';
import { TIcon } from '../Icons';

/** "Bildirishnoma" tugmasi: telefon/kompyuter ekraniga yangi buyurtma xabari */
export function NotifyToggle({ testTitle, testUrl, wide }: { testTitle: string; testUrl: string; wide?: boolean }) {
  const { toast } = useApp();
  const [st, setSt] = useState<NotifyState>('default');
  // Ruxsat berilgan bo'lsa — qurilma har kirishda serverga qayta yoziladi (sayt yopiq bo'lsa ham xabar kelishi uchun)
  useEffect(() => { const s = notifyState(); setSt(s); if (s === 'granted') pushOn().catch(() => undefined); }, []);

  const click = async () => {
    if (st === 'granted') {
      const ok = await showNotify(testTitle, 'Sinov: xabar shunday ko‘rinadi.', testUrl, true);
      toast(ok ? 'Sinov bildirishnomasi yuborildi' : 'Bildirishnoma ko‘rsatilmadi', ok ? 'success' : 'error');
      return;
    }
    if (st === 'ios-install') { toast('iPhone’da: Safari → “Ulashish” → “Bosh ekranga qo‘shish”, keyin saytni o‘sha belgidan ochib yoqing', 'info'); return; }
    if (st === 'unsupported') { toast('Bu brauzer bildirishnomani qo‘llab-quvvatlamaydi. Telegram bildirishnomasini yoqing', 'info'); return; }
    if (st === 'denied') { toast('Bildirishnoma bloklangan. Brauzer sozlamalarida shu sayt uchun “Ruxsat berish”ni yoqing', 'error'); return; }
    const how = await pushOn();
    setSt(notifyState());
    if (how === 'off') { toast('Ruxsat berilmadi', 'error'); return; }
    toast(how === 'push' ? 'Yoqildi — sayt yopiq bo‘lsa ham xabar keladi' : 'Yoqildi — sayt ochiq turganda xabar keladi');
    showNotify(testTitle, 'Bildirishnoma yoqildi — xabar shunday keladi.', testUrl, true);
  };

  return (
    <button type="button" className={'btn ' + (wide ? '' : 'btn-sm ') + (st === 'granted' ? 'btn-soft' : 'btn-outline')} onClick={click}
      title={st === 'granted' ? 'Bildirishnoma yoniq — bosib sinab ko‘ring' : 'Yangi buyurtma telefon/kompyuter ekraniga chiqsin'}>
      <TIcon name="bell" size={15} sw={2} />{st === 'granted' ? 'Bildirishnoma yoniq' : 'Bildirishnomani yoqish'}
    </button>
  );
}
