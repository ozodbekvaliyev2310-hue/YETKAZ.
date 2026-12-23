/** Rasmning kichik nusxasi: ".../uuid-t.webp" → ".../uuid-t-s.webp". Kichigi yo'q rasmlar o'zgarishsiz qaytadi */
export function thumbUrl<T extends string | null | undefined>(url: T): T {
  return (url ? url.replace(/-t\.(webp|jpg)$/, '-t-s.$1') : url) as T;
}
