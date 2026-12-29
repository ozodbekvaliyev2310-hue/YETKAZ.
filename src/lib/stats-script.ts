/**
 * Saytga nechta odam kirgani: Cloudflare Web Analytics (bepul, cookie yo'q, ism va raqam yuborilmaydi).
 * Faqat ommaviy sahifalarda va faqat jonli domenda: panel, savat va zakaz kuzatuvi (havolasida maxfiy kalit bor) hisobga olinmaydi.
 * spa: false — sayt ichidagi keyingi sahifalar ham yuborilmaydi. Natija: Cloudflare → Analytics → Web analytics.
 */
const TOKEN = '87ca419233db41a6989e4d94e0e83023'; // ochiq belgi, maxfiy emas
export const STATS_SCRIPT = `(function(){try{if(window.__go||location.hostname!=='yetkazgo.com'||'Capacitor' in window||!/^\\/(store\\/|pricing\\/|yordam\\/)?$/.test(location.pathname))return;addEventListener('load',function(){setTimeout(function(){var s=document.createElement('script');s.defer=true;s.src='https://static.cloudflareinsights.com/beacon.min.js';s.setAttribute('data-cf-beacon','{"token":"${TOKEN}","spa":false}');document.body.appendChild(s)},1500)})}catch(e){}})()`;
