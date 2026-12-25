'use client';

import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';

/** Xizmat haqi: summa admin sozlamasidan olinadi, matn hech qachon eskirmaydi */
export function FeeNote() {
  const { settings } = useApp();
  return settings.service_fee_enabled && settings.service_fee_amount > 0
    ? <>Har bir buyurtmaga {fmt(settings.service_fee_amount)} xizmat haqi qo‘shiladi. U buyurtma berishdan oldin alohida qatorda ko‘rinadi.</>
    : <>Hozir xizmat haqi olinmaydi: taom va yetkazish narxini to‘laysiz.</>;
}
