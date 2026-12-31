'use client';

import { tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';

/** Xizmat haqi: summa admin sozlamasidan olinadi, matn hech qachon eskirmaydi */
export function FeeNote() {
  const { settings } = useApp();
  return settings.service_fee_enabled && settings.service_fee_amount > 0
    ? <>{tj('Har bir buyurtmaga {0} xizmat haqi qo‘shiladi. U buyurtma berishdan oldin alohida qatorda ko‘rinadi.', fmt(settings.service_fee_amount))}</>
    : <>Hozir xizmat haqi olinmaydi: mahsulot va yetkazish narxini to‘laysiz.</>;
}
