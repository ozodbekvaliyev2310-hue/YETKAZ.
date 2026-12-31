/** Savatga qo'shilganda taom rasmi savatga uchib tushadi (egasi tanlagan A, 31-dekabr). Harakatni kamaytirgan telefonda faqat savat qo'shiladi */
export function flyToCart(img: Element | null | undefined) {
  try {
    navigator.vibrate?.(12); // Android; iPhone brauzeri titratmaydi
    if (!img || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = img.getBoundingClientRect(), src = (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src;
    if (!src || !a.width || !document.body.animate) return;
    // Savat tugmasi birinchi taomdan keyin paydo bo'ladi: ikki kadr kutamiz
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const to = [...document.querySelectorAll<HTMLElement>('.fc-ic, .mnav-item[href^="/cart"] svg, .header a[href^="/cart"] svg')].find((x) => x.getBoundingClientRect().width > 0);
      if (!to) return;
      const b = to.getBoundingClientRect(), size = Math.min(92, a.width), el = document.createElement('img');
      const x = a.left + (a.width - size) / 2, y = Math.max(8, Math.min(innerHeight - size, a.top + (a.height - size) / 2));
      el.src = src; el.alt = ''; el.className = 'fly-img'; el.setAttribute('aria-hidden', 'true');
      el.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px`;
      document.body.append(el);
      const dx = b.left + b.width / 2 - x - size / 2, dy = b.top + b.height / 2 - y - size / 2;
      const end = () => el.remove();
      const go = el.animate([
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.35}px,${dy * 0.35 - 46}px) scale(.82)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${dx}px,${dy}px) scale(.22)`, opacity: 0.75 },
      ], { duration: 520, easing: 'cubic-bezier(.45,.05,.55,.95)' });
      go.onfinish = () => { end(); (to.closest('.float-cart-inner, .mnav-item') || to).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)' }, { transform: 'scale(1)' }], { duration: 240, easing: 'ease-out' }); };
      go.oncancel = end; setTimeout(end, 1500);
    }));
  } catch { /* bezak: xarid bunga bog'liq emas */ }
}
