/**
 * <head> dagi kichik kod: asosiy kod (JS) yuklanayotgan paytning o'zida kerakli ma'lumotni so'rab qo'yadi —
 * sekin internetda birinchi ochilish tezlashadi. So'rov matni fastRpc'dagi bilan bir xil bo'lishi shart (kalitlar tartibi ham).
 */
export function earlyScript(url: string, key: string): string {
  if (!url || !key) return '';
  return `(function(){try{if(window.__go)return;var L=JSON.parse(localStorage.getItem('yetkaz_location_v1')||'null')||{regionId:'fergana',city:'Farg‘ona shahri',mfy:''};var K=${JSON.stringify(key)},B=${JSON.stringify(url.replace(/\/$/, '') + '/rest/v1/rpc/')},Y=window.__yk={};function f(n,a){var b=JSON.stringify(a);Y[n+b]=fetch(B+n,{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:b}).then(function(r){return r.ok?r.json():undefined}).catch(function(){})}f('app_boot',{});var p=location.pathname;if(p==='/')f('home_stores',{p_region:L.regionId,p_district:L.city,p_mfy:L.mfy||'',p_category:null,p_q:null,p_sort:'near',p_ids:null,p_offset:0,p_limit:10});if(p==='/store/'){var s=new URLSearchParams(location.search).get('slug');if(s)f('store_page',{p_slug:s,p_limit:120})}}catch(e){}})()`;
}
