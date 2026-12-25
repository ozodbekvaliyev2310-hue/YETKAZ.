'use client';

import { notifyInfo } from './notify';
import { supabase } from './supabase';

/**
 * "Telegramni ulash" — do'kon egasi, sotuvchi, kuryer va admin xabarlarni Telegramda oladi (034).
 * Havola: t.me/<bot>?start=u<bir martalik kod>. Odam Telegramda Start bosadi — bot shu hisobni ulaydi.
 * Bot hali ishga tushmagan bo'lsa null qaytadi va tugma ko'rinmaydi. Bot kaliti faqat serverda.
 */
export async function telegramLinkUrl(): Promise<string | null> {
  const { bot } = await notifyInfo();
  if (!bot) return null;
  const { data, error } = await supabase.rpc('tg_link_code');
  if (error) throw error;
  return data ? 'https://t.me/' + bot + '?start=' + data : null;
}

/** Shu hisobga ulangan hamma Telegramni uzish */
export async function telegramUnlink(): Promise<void> {
  const { error } = await supabase.rpc('unlink_telegram');
  if (error) throw error;
}
