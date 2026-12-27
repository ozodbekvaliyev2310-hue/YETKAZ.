'use client';

import { tj } from '@/lib/i18n';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useApp } from '@/lib/app';
import type { Profile, Role } from '@/lib/types';
import { Loader } from '../ui';
import { PanelGuide } from './PanelGuide';
import { IconUser, TIcon } from '../Icons';

export const ROLE_THEME: Record<Role, { color: string; icon: string; title: string; path: string }> = {
  customer: { color: '#119B55', icon: 'users', title: 'Mijoz', path: '/orders/' },
  seller: { color: '#119B55', icon: 'building-store', title: 'PRO paneli', path: '/seller/' },
  manager: { color: '#0F8C82', icon: 'list-check', title: 'Menejer paneli', path: '/seller/' },
  courier: { color: '#2563C9', icon: 'motorbike', title: 'Kuryer ilovasi', path: '/courier/' },
  pro_admin: { color: '#B07A0A', icon: 'chart-bar', title: 'Pro Admin paneli', path: '/admin/' },
  super_admin: { color: '#17211C', icon: 'shield-check', title: 'Super Admin paneli', path: '/admin/' },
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

export interface NavItem { key: string; label: string; icon: string; badge?: number }

export function PanelShell({ role, title, icon, subtitle, nav, section, onSection, warn, hero, noGuide, viewOrders, children }: {
  role: Role; title?: string; icon?: string; subtitle?: string; nav: NavItem[]; section: string; onSection: (k: string) => void; warn?: ReactNode; hero?: ReactNode; noGuide?: boolean; viewOrders?: boolean; children: ReactNode;
}) {
  const th = ROLE_THEME[role];
  const { profile } = useApp();
  return (
    <div className="card panel-shell themed" style={{ ['--role' as string]: th.color } as React.CSSProperties}>
      <aside className="panel-aside">
        <div className="row g-3">
          <span style={{ width: 40, height: 40, borderRadius: 12, background: th.color, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <TIcon name={icon || th.icon} size={22} />
          </span>
          <div className="col" style={{ minWidth: 0, flex: 1 }}>
            <strong className="panel-ttl truncate" style={{ fontSize: 15, letterSpacing: '-0.02em' }}>{title || th.title}</strong>
            <span className="truncate" style={{ fontSize: 12, color: 'var(--muted)' }}>{subtitle || profile?.full_name}</span>
          </div>
          <Link href="/profile/" className="panel-me" aria-label="Profil: parol va chiqish">{tj('{0}Profil', <IconUser size={15} sw={2} />)}</Link>
        </div>
        {adminWithStore(profile) && (
          <div className="panel-switch" aria-label="Panelni almashtirish">
            {([['super_admin', '/admin/', 'shield-check', 'Admin panel'], ['seller', '/seller/', 'building-store', 'Do‘konim']] as const).map(([r, href, ic, t]) => (
              <Link key={r} href={href} className={role === r ? 'on' : ''} aria-current={role === r ? 'page' : undefined}><TIcon name={ic} size={17} sw={2} />{t}</Link>
            ))}
          </div>
        )}
        <nav className={'panel-nav' + (nav.length < 2 ? ' single' : '')} aria-label={th.title}>
          {nav.map((n) => (
            <button key={n.key} type="button" className={'panel-btn' + (section === n.key ? ' active' : '')} onClick={() => onSection(n.key)} aria-current={section === n.key ? 'page' : undefined}>
              <span className="panel-lbl"><TIcon name={n.icon} size={19} /><span>{n.label}</span></span>
              {n.badge ? <span className="panel-pill tabular">{n.badge}</span> : null}
            </button>
          ))}
        </nav>
      </aside>
      <div className="panel-body">
        {hero}
        {warn && <div className="notice red panel-warn" role="alert" style={{ marginBottom: 16 }}>{warn}</div>}
        {children}
        {!noGuide && <PanelGuide role={role} keys={nav.map((n) => n.key)} view={viewOrders} onPick={onSection} />}
      </div>
    </div>
  );
}
