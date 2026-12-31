/**
 * <head> dagi kichik kod: asosiy kod (JS) yuklanayotgan paytning o'zida kerakli ma'lumotni so'rab qo'yadi —
 * sekin internetda birinchi ochilish tezlashadi. So'rov matni fastRpc'dagi bilan bir xil bo'lishi shart (kalitlar tartibi ham).
 */
/** Asosiy domenda javob Cloudflare xotirasidan (worker/index.js → /tez/): 100-400 ms tezroq. Bo'lmasa bazaning o'zidan */
const EDGE = (process.env.NEXT_PUBLIC_SITE_URL || '').includes('yetkazgo.com');
export function earlyScript(url: string, key: string): string {
  if (!url || !key) return '';
  return `(function(){try{if(window.__go)return;var L=JSON.parse(localStorage.getItem('yetkaz_location_v1')||'null')||{regionId:'fergana',city:'Farg‘ona shahri',mfy:''};var K=${JSON.stringify(key)},B=${JSON.stringify(url.replace(/\/$/, '') + '/rest/v1/rpc/')},Y=window.__yk={},T=${JSON.stringify(EDGE)},E=encodeURIComponent;function f(n,a,t){var b=JSON.stringify(a),g=function(){return fetch(B+n,{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:b}).then(function(r){return r.ok?r.json():undefined}).catch(function(){})};Y[n+b]=T?fetch('/tez/'+n+t).then(function(r){var y=r.headers.get('x-yosh');if(!r.ok||y===null)throw 0;return r.json().then(function(d){if(d&&typeof d==='object'){d._yosh=+y;if(d.now)d.now=+r.headers.get('x-soat')||d.now}return d})}).catch(g):g()}f('app_boot',{},'');var p=location.pathname;if(p==='/')f('home_stores',{p_region:L.regionId,p_district:L.city,p_mfy:L.mfy||'',p_category:null,p_q:null,p_sort:'near',p_ids:null,p_offset:0,p_limit:10},'?r='+E(L.regionId)+'&d='+E(L.city)+'&m='+E(L.mfy||''));if(p==='/store/'){var s=new URLSearchParams(location.search).get('slug');if(s)f('store_page',{p_slug:s,p_limit:120},'?s='+E(s))}}catch(e){}})()`;
}
