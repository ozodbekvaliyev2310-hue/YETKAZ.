// Hududlar tartibi (GPS va xarita ishlatilmaydi — manzil viloyat → tuman → mahalla bo'yicha tanlanadi)

/** Har viloyatning markazi — ro'yxatda birinchi turadi */
const CAPITALS: Record<string, string> = {
  karakalpakstan: 'Nukus shahri', andijan: 'Andijon shahri', bukhara: 'Buxoro shahri', jizzakh: 'Jizzax shahri',
  kashkadarya: 'Qarshi shahri', navoi: 'Navoiy shahri', namangan: 'Namangan shahri', samarkand: 'Samarqand shahri',
  surkhandarya: 'Termiz shahri', syrdarya: 'Guliston shahri', tashkent: 'Nurafshon shahri', fergana: 'Farg‘ona shahri',
  khorezm: 'Urganch shahri',
};

/** Tartib: viloyat markazi → boshqa shaharlar → tumanlar (alifbo bo'yicha) */
export function sortDistricts<T extends { region_id: string; name: string }>(list: T[]): T[] {
  const rank = (d: T) => (CAPITALS[d.region_id] === d.name ? 0 : / shahri$/.test(d.name) ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'uz', { numeric: true, sensitivity: 'base' }));
}
