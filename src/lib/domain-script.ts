/**
 * Eski manzil (app.yetkaz.workers.dev) ochilsa, xuddi shu sahifaning asosiy domendagisiga o'tkaziladi.
 * Eski havola, QR va Telegram tugmalari ishlayveradi; kirish, savat va bildirishnoma esa bitta domenda turadi.
 */
const TO = (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/$/, '');
const OLD = 'app.yetkaz.workers.dev';
export const DOMAIN_SCRIPT = TO && !TO.includes(OLD)
  ? `(function(){if(location.hostname==='${OLD}'&&!window.Capacitor)location.replace('${TO}'+location.pathname+location.search+location.hash)})()` : '';
