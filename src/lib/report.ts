/**
 * Saytdagi xatolar jurnali: mijozda sahifa buzilsa, sayt admini "Yana → Audit jurnal"da ko'radi.
 * Ism, telefon, manzil va buyurtma kaliti yuborilmaydi: faqat xato matni, sahifa nomi va telefon turi.
 */
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL || '', KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
// Internet uzilishi, brauzer qo'shimchalari va begona skriptlar — bizning xatomiz emas
const SKIP = /(^|: )Script error\.?$|ResizeObserver|extension:\/\/|Load failed|Failed to fetch|NetworkError|network connection|abort|timeout|timed out|chunk|dynamically imported|module script failed|webkit\.messageHandlers|zaloJS|AutofillCallback|instantSearch|_AutoFill|Java object is gone|play\(\) request|user gesture|NotAllowedError/i;
const seen = new Set<string>();

export function report(kind: string, e: unknown, stack = '') {
  try {
    const x = e as { message?: string; stack?: string; name?: string } | string | null;
    const msg = (kind + ': ' + (typeof x === 'string' ? x : [x?.name, x?.message].filter(Boolean).join(' '))).slice(0, 300);
    const st = stack || (typeof x === 'object' && x?.stack) || '';
    if (!URL_ || SKIP.test(msg) || /extension:\/\//.test(st) || seen.has(msg) || seen.size >= 5 || /bot|crawl|spider/i.test(navigator.userAgent)) return;
    seen.add(msg);
    fetch(URL_ + '/rest/v1/rpc/log_client_error', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY },
      body: JSON.stringify({ p_msg: msg, p_stack: st.slice(0, 1200), p_page: window.location.pathname, p_device: navigator.userAgent.slice(0, 160) }),
    }).catch(() => undefined);
  } catch { /* jurnal hech qachon saytga xalaqit bermaydi */ }
}

let on = false;
export function watchErrors() {
  if (on || typeof window === 'undefined') return;
  on = true;
  window.addEventListener('error', (e) => { if (e.error || e.message) report('sahifa', e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => report('kutilmagan', e.reason));
}
