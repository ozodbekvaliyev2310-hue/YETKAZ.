export const PATH_KEY = 'yetkaz_resume_v1';
export const ALIVE_KEY = 'yetkaz_alive';
export const HOUR = 36e5;
export const RESUME_HOURS = 24 * 30; // 30 kun
/** Faqat bor sahifalarga qaytariladi: noto'g'ri havola (404) bosgan odam keyin har safar o'sha 404 ga tushib qolmasin */
export const PAGES = 'store|cart|orders|track|pricing|login|panel|seller|courier|admin|profile|yordam|shartlar|maxfiylik|hisobni-ochirish';

/**
 * Sahifa chizilishidan OLDIN ishlaydigan kichik kod (layout <head>): sayt yangidan ochilsa va bosh sahifaga kelinsa —
 * oxirgi sahifaga o'tkazadi. Aniq havola (QR, Telegram, kuzatish) bilan kelingan bo'lsa — o'sha havola ochiladi.
 * O'sha oynada boshqa saytga o'tib, manzilni qayta terib kirsa ham shunday (n — kirish turi; sayt ichidagi o'tish va "orqaga" bundan mustasno).
 * Telefon ilovasida (Capacitor) buni Resume komponenti sayt ichida, qayta yuklamasdan bajaradi.
 */
export const RESUME_SCRIPT = `(function(){try{if(window.Capacitor)return;var n=(performance.getEntriesByType&&performance.getEntriesByType('navigation')[0]||{}).type;if(sessionStorage.getItem('${ALIVE_KEY}')&&(n!=='navigate'||document.referrer.indexOf(location.origin+'/')===0))return;sessionStorage.setItem('${ALIVE_KEY}','1');if(location.pathname!=='/'||location.search||location.hash)return;var r=JSON.parse(localStorage.getItem('${PATH_KEY}')||'null');if(!r||r.path==='/'||Date.now()-r.at>${RESUME_HOURS * HOUR}||!/^\\/(${PAGES})\\/(\\?|$)/.test(r.path))return;window.__go=1;location.replace(r.path.replace(/[&]panel=[^&]*/,''))}catch(e){}})()`;
