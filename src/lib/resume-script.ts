export const PATH_KEY = 'yetkaz_resume_v1';
export const ALIVE_KEY = 'yetkaz_alive';
export const HOUR = 36e5;
export const RESUME_HOURS = 24;

/**
 * Sahifa chizilishidan OLDIN ishlaydigan kichik kod (layout <head>): sayt yangidan ochilsa va bosh sahifaga kelinsa —
 * oxirgi sahifaga o'tkazadi. Aniq havola (QR, Telegram, kuzatish) bilan kelingan bo'lsa — o'sha havola ochiladi.
 * Telefon ilovasida (Capacitor) buni Resume komponenti sayt ichida, qayta yuklamasdan bajaradi.
 */
export const RESUME_SCRIPT = `(function(){try{if(window.Capacitor)return;if(sessionStorage.getItem('${ALIVE_KEY}'))return;sessionStorage.setItem('${ALIVE_KEY}','1');if(location.pathname!=='/'||location.search||location.hash)return;var r=JSON.parse(localStorage.getItem('${PATH_KEY}')||'null');if(!r||r.path==='/'||Date.now()-r.at>${RESUME_HOURS * HOUR}||!/^\\/[a-z-]+\\/(\\?|$)/.test(r.path))return;window.__go=1;location.replace(r.path)}catch(e){}})()`;
