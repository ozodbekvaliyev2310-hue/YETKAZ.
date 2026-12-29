'use client';

import { useEffect, useRef } from 'react';

/**
 * Telefonning "Orqaga" tugmasi (yoki chetdan surish) ochiq oynani yopadi — sahifadan chiqarib yubormaydi.
 * Oyna ochilganda tarixga bitta belgili yozuv qo'shiladi. Oyna tugma bilan yopilsa, yozuv joyida qoladi va
 * keyingi "Orqaga"da o'zi o'tkazib yuboriladi: history.back() darhol chaqirilsa, shu paytdagi sahifa almashishi bekor bo'lardi.
 */
type Layer = { close: () => void; href: string };
type Mark = { ykOyna?: 1; __NA?: boolean } | null;
const layers: Layer[] = [];
let onMark = false; // hozirgi yozuv belgilimi

const marked = () => !!(window.history.state as Mark)?.ykOyna;
function put(l: Layer, n = 0) {
  if (!layers.includes(l) || l.href !== window.location.href || marked()) return;
  if (!(window.history.state as Mark)?.__NA && n < 40) { setTimeout(() => put(l, n + 1), 50); return; } // sahifa hali jonlanyapti
  window.history.pushState({ ykOyna: 1 }, '');
}
function start() {
  onMark = marked();
  for (const k of ['pushState', 'replaceState'] as const) {
    const old = window.history[k].bind(window.history);
    window.history[k] = (...a: Parameters<History['pushState']>) => { old(...a); onMark = marked(); };
  }
  window.addEventListener('popstate', () => {
    const was = onMark;
    onMark = marked();
    if (onMark) return;
    const top = layers[layers.length - 1];
    if (top) {
      if (top.href !== window.location.href) return; // boshqa sahifaga o'tildi
      top.close();
      setTimeout(() => { const l = layers[layers.length - 1]; if (l) put(l); }, 60); // ostida yana oyna bor yoki yopilmadi (saqlanyapti)
    } else if (was) window.history.back(); // yopilgan oynadan qolgan yozuv — o'tkazib yuboramiz
  }, true);
}

if (typeof window !== 'undefined') start(); // sayt jonlanishidan oldin: Next o'z tinglovchisida yozuvni darhol qayta yozadi, biz undan oldin ko'rishimiz kerak

/** on — ochiq turibdi; "Orqaga" bosilsa close chaqiriladi */
export function useBack(on: boolean, close: () => void) {
  const f = useRef(close);
  f.current = close;
  useEffect(() => {
    if (!on) return;
    const l: Layer = { close: () => f.current(), href: window.location.href };
    layers.push(l); put(l);
    return () => { layers.splice(layers.indexOf(l), 1); };
  }, [on]);
}
