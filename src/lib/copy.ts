/** Nusxalash. Eski telefon va ilova ichidagi brauzerlarda (Instagram, Telegram) clipboard bo'lmasligi mumkin — eski usul bilan urinamiz */
export async function copyText(text: string): Promise<boolean> {
  try { if (navigator.clipboard) { await navigator.clipboard.writeText(text); return true; } } catch { /* pastdagi usul */ }
  try {
    const t = document.createElement('textarea');
    t.value = text; t.readOnly = true; t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    (document.querySelector('.modal') || document.body).appendChild(t);
    t.select(); t.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch { return false; }
}
