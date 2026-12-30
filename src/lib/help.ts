import { supabase } from './supabase';

/** YETKAZGO bilan suhbat (063). Hisobsiz odamning kaliti shu telefonda saqlanadi: suhbatni faqat o'zi ko'radi */
export interface HelpMsg { id: number; admin: boolean; body: string; at: string }
export interface HelpThread { id: string; no: number; name: string; phone: string; store: string; kind: string; closed: boolean; wait: boolean; msgs: HelpMsg[] }
export interface HelpRow { id: string; no: number; name: string; phone: string; store: string; kind: string; closed: boolean; wait: boolean; last_at: string; last: string }

const KEY = 'yetkaz_yordam';
export const helpKey = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
let memo = '';
export function newHelpKey(): string {
  const old = helpKey() || memo; if (old) return old;
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  memo = h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  try { localStorage.setItem(KEY, memo); } catch { /* */ }
  return memo;
}
export const helpGet = () => supabase.rpc('help_get', { p_key: helpKey() || memo || null });
export const helpFresh = () => supabase.rpc('help_fresh', { p_key: helpKey() || null });
export const helpSend = (body: string, name = '', phone = '') => supabase.rpc('help_send', { p_key: newHelpKey(), p_body: body, p_name: name, p_phone: phone });
export const HELP_SEEN = 'yetkaz:suhbat-ochildi';
export const HELP_KIND: Record<string, string> = { mijoz: 'Mijoz', dokon: 'Do‘kon', kuryer: 'Kuryer' };
