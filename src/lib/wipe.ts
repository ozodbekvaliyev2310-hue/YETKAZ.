import { supabase } from './supabase';
import { removeImages } from './upload';
import type { Store } from './types';

/** Yopilgan do'konni butunlay o'chiradi (faqat Super Admin — baza ham tekshiradi), keyin rasmlarini ombordan tozalaydi */
export async function wipeStore(s: Pick<Store, 'id' | 'logo_url' | 'banner_url' | 'storefront_url'>): Promise<unknown> {
  const { data: ps } = await supabase.from('products').select('image_url,extra_images').eq('store_id', s.id).limit(1000);
  const { error } = await supabase.rpc('admin_delete_store', { p_store: s.id });
  if (error) return error;
  removeImages([s.logo_url, s.banner_url, s.storefront_url, ...((ps as { image_url: string | null; extra_images: string[] | null }[]) || []).flatMap((p) => [p.image_url, ...(p.extra_images || [])])]);
  return null;
}
