'use client';

import { tf, tj } from '@/lib/i18n';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useApp } from '@/lib/app';
import { useBack } from '@/lib/back';
import { unsaved } from '@/lib/unsaved';
import type { Profile, Role } from '@/lib/types';
import { Loader } from '../ui';
import { IconUser, TIcon } from '../Icons';

export const ROLE_THEME: Record<Role, { color: string; icon: string; title: string; path: string }> = {
  customer: { color: '#119B55', icon: 'users', title: 'Mijoz', path: '/orders/' },
  seller: { color: '#119B55', icon: 'building-store', title: 'Egasi paneli', path: '/seller/' },
  manager: { color: '#0F8C82', icon: 'list-check', title: 'Sotuvchi paneli', path: '/seller/' },
  courier: { color: '#2563C9', icon: 'motorbike', title: 'Kuryer paneli', path: '/courier/' },
  pro_admin: { color: '#B07A0A', icon: 'chart-bar', title: 'Hudud boshqaruvi', path: '/admin/' },
  super_admin: { color: '#17211C', icon: 'shield-check', title: 'Sayt boshqaruvi', path: '/admin/' },
};

export function panelPath(role: Role | undefined | null): string {
  if (!role || role === 'customer') return '/panel/';
  return ROLE_THEME[role].path;
}

/** Panelga kirish huquqini tekshiradi: kirmagan → login, boshqa rol → o'z paneliga yo'naltirish taklifi */
export function usePanelAccess(allowed: Role[], path: string): { status: 'loading' | 'ok' | 'denied'; profile: Profile | null } {
  const { ready, session, profile } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (!ready || session) return;
    // Kirishdan keyin sessiya bir lahzada yetib keladi — darhol login sahifasiga otib yubormaslik uchun kutib turamiz.
    // Qaytish manzili so'rov qismi bilan (masalan /admin/?b=apps) saqlanadi.
    const t = setTimeout(() => {
      const qs = typeof window !== 'undefined' ? window.location.search : '';
      router.replace('/login/?next=' + encodeURIComponent(path + qs));
    }, 600);
    return () => clearTimeout(t);
  }, [ready, session, router, path]);
  if (!ready || !session || !profile) return { status: 'loading', profile: null };
  return { status: allowed.includes(profile.role) ? 'ok' : 'denied', profile };
}

export function AccessDenied({ profile, need }: { profile: Profile; need: string }) {
  const own = ROLE_THEME[profile.role];
  return (
    <div className="card col g-3" style={{ padding: 28, maxWidth: 520, margin: '0 auto', textAlign: 'center', alignItems: 'center' }}>
      <span style={{ width: 56, height: 56, borderRadius: 16, background: 'var(--red-soft)', color: 'var(--red)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><TIcon name="shield" size={28} /></span>
      <h1 style={{ fontSize: 20, fontWeight: 800 }}>{tj('Bu panel {0} uchun', need)}</h1>
      <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{tj('Siz {0} sifatida kirgansiz.', <strong>{own.title.replace(' paneli', '').replace(' ilovasi', '')}</strong>)}</p>
      <Link href={panelPath(profile.role)} className="btn btn-primary">{profile.role === 'customer' ? 'Buyurtmalarimga o‘tish' : 'O‘z panelimga o‘tish'}</Link>
    </div>
  );
}

export function PanelLoading() { return <Loader />; }

/** O'z do'koni ham bor Super Admin: bitta bosishda admin paneli va do'kon paneli orasida o'tadi */
export const adminWithStore = (p: Profile | null | undefined) => p?.role === 'super_admin' && !!p.store_id;

export interface NavItem { key: string; label: string; icon: string; badge?: number; /** sahifa bo'lsa — bosilganda o'sha ochiladi */ href?: string }
/** “Do‘kon”, “Yana” ichidagi qatorlar: nomi va hozirgi holati */
export interface HubRow { key: string; label: string; icon: string; text?: string; badge?: number; href?: string; onClick?: () => void }

export function PanelHub({ groups, onPick }: { groups: { title: string; rows: HubRow[] }[]; onPick: (k: string) => void }) {
  const inner = (r: HubRow) => <>
    <span className="pg-ic"><TIcon name={r.icon} size={19} sw={1.9} /></span>
    <span className="pg-txt"><strong>{r.label}</strong>{r.text ? <span className="truncate">{r.text}</span> : null}</span>
    {r.badge ? <span className="panel-pill tabular">{r.badge}</span> : null}
    <TIcon name="chevron-right" size={17} sw={2} />
  </>;
  return (
    <div className="col g-4">
      {groups.map((g) => (
        <section key={g.title} className="pg hub">
          <h3>{g.title}</h3>
          <ul>{g.rows.map((r) => <li key={r.key} data-hub={r.key}>{r.href ? <Link href={r.href}>{inner(r)}</Link> : <button type="button" onClick={r.onClick || (() => onPick(r.key))}>{inner(r)}</button>}</li>)}</ul>
        </section>
      ))}
    </div>
  );
}

/**
 * Panel qobig'i (062, egasi tanlagan A ko'rinish): telefonda pastda ko'pi bilan 4 ta tugma, tepada faqat nom va holat.
 * Kam kerak bo'limlar oxirgi tugma ichida: ochilganda tepada "orqaga" (parent) turadi.
 */
export function PanelShell({ role, title, icon, subtitle, nav, section, onSection, parent, sectionTitle, warn, status, children }: {
  role: Role; title?: string; icon?: string; subtitle?: string; nav: NavItem[]; section: string; onSection: (k: string) => void; parent?: string; sectionTitle?: string; warn?: ReactNode; status?: ReactNode; children: ReactNode;
}) {
  const th = ROLE_THEME[role];
  const { profile, ask } = useApp();
  const go = async (k: string) => {
    if (k === section) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (unsaved.on && !(await ask('O‘zgarishlar saqlanmagan. Saqlamasdan chiqilsinmi?', 'Saqlamasdan chiqish'))) return;
    unsaved.on = false; onSection(k); window.scrollTo({ top: 0 });
  };
  // Telefonning “Orqaga”si: ichki bo'limdan ro'yxatga, ro'yxatdan birinchi bo'limga; paneldan chiqarib yubormaydi
  const first = nav[0]?.key;
  useBack(section !== first && !!first, () => { go(parent || first); });
  const at = parent || section;
  const up = parent ? nav.find((n) => n.key === parent) : undefined;
  const cell = (n: NavItem) => <>
    <span className="panel-lbl"><TIcon name={n.icon} size={22} sw={at === n.key ? 2.1 : 1.8} /><span>{n.label}</span></span>
    {n.badge ? <span className="panel-pill tabular">{n.badge}</span> : null}
  </>;
  return (
    <div className="card panel-shell themed" style={{ ['--role' as string]: th.color } as React.CSSProperties}>
      <aside className="panel-aside">
        <div className="panel-top">
          <span className="panel-logo" style={{ background: th.color }}><TIcon name={icon || th.icon} size={20} /></span>
          <div className="col" style={{ minWidth: 0, flex: 1 }}>
            <strong className="panel-ttl truncate">{title || th.title}</strong>
            <span className="truncate panel-sub">{subtitle || profile?.full_name}</span>
          </div>
          {status || <Link href="/profile/" className="panel-me" aria-label="Profil: parol va chiqish">{tj('{0}Profil', <IconUser size={15} sw={2} />)}</Link>}
        </div>
        {adminWithStore(profile) && (
          <div className="panel-switch" aria-label="Panelni almashtirish">
            {([['super_admin', '/admin/', 'shield-check', 'Sayt boshqaruvi'], ['seller', '/seller/', 'building-store', 'Do‘konim']] as const).map(([r, href, ic, t]) => (
              <Link key={r} href={href} className={role === r ? 'on' : ''} aria-current={role === r ? 'page' : undefined}><TIcon name={ic} size={17} sw={2} />{t}</Link>
            ))}
          </div>
        )}
        <nav className="panel-nav" aria-label={th.title} style={{ ['--n' as string]: nav.length } as React.CSSProperties}>
          {nav.map((n) => n.href
            ? <Link key={n.key} href={n.href} className="panel-btn">{cell(n)}</Link>
            : <button key={n.key} type="button" className={'panel-btn' + (at === n.key ? ' active' : '')} onClick={() => go(n.key)} aria-current={at === n.key ? 'page' : undefined}>{cell(n)}</button>)}
        </nav>
      </aside>
      <div className="panel-body">
        {warn && <div className="notice red panel-warn" role="alert" style={{ marginBottom: 14 }}>{warn}</div>}
        {up && <div className="panel-back"><button type="button" onClick={() => go(up.key)} aria-label={tf('Orqaga: {0}', up.label)}><TIcon name="chevron-left" size={22} sw={2.2} /></button><h2>{sectionTitle}</h2></div>}
        {children}
      </div>
    </div>
  );
}
