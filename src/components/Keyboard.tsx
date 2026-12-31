'use client';

import { useEffect } from 'react';

/**
 * Telefon klaviaturasi (076). Ochilganda oynalar qolgan joyga sig'adi (--kb-h, --kb-t), yopilganda esa iPhone'da
 * qotirilgan bloklar pastga surilib qolmaydi: Safari ularni faqat sahifa qimirlaganda joyiga qaytaradi.
 */
export function Keyboard() {
  useEffect(() => {
    const vv = window.visualViewport, root = document.documentElement;
    if (!vv) return;
    const typing = () => { const a = document.activeElement as HTMLElement | null; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };
    let was = false, t: ReturnType<typeof setTimeout> | undefined;
    const fit = () => {
      const on = Math.abs(vv.scale - 1) < 0.01 && root.clientHeight - vv.height > 120 && typing();
      if (on) { root.style.setProperty('--kb-h', Math.round(vv.height) + 'px'); root.style.setProperty('--kb-t', Math.round(vv.offsetTop) + 'px'); }
      else { root.style.removeProperty('--kb-h'); root.style.removeProperty('--kb-t'); }
      if (on && !was) requestAnimationFrame(() => { const a = document.activeElement; if (a?.closest('.modal')) a.scrollIntoView({ block: 'center' }); });
      was = on;
    };
    const away = () => { clearTimeout(t); t = setTimeout(() => { if (typing()) return; fit(); window.scrollBy(0, 1); window.scrollBy(0, -1); }, 120); };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); document.addEventListener('focusout', away);
    return () => { clearTimeout(t); vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); document.removeEventListener('focusout', away); };
  }, []);
  return null;
}
