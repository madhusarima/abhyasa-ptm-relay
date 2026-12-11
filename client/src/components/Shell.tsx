import type { ReactNode } from 'react';
import { getSession, setSession } from '../lib/api';
import { navigate, useLocation } from '../lib/router';
import { setLang, useLang } from '../lib/i18n';
import { usePlanEvents } from '../lib/events';
import PlanToast from './PlanToast';

export function LangSwitch() {
  const { lang } = useLang();
  return (
    <div className="cells cells--sm" role="group" aria-label="Language">
      <button type="button" className="cell" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
      <button type="button" className="cell" aria-pressed={lang === 'te'} onClick={() => setLang('te')} lang="te">తెలుగు</button>
    </div>
  );
}

export function Shell({ children, tabs, wide }: { children: ReactNode; tabs?: { to: string; label: string }[]; wide?: boolean }) {
  const s = getSession();
  const path = useLocation().split('?')[0];
  const { t } = useLang();
  usePlanEvents();
  return (
    <>
      <PlanToast />
      <header className="topbar">
        <div className="container topbar__in">
          <a className="brand" href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
            <span className="brand__mark" aria-hidden="true">AV</span>
            <span className="brand__name">Abhyasa Vidyalayam</span>
          </a>
          <div className="topbar__end">
            {s?.role === 'parent' && <LangSwitch />}
            {s && (
              <>
                <span className="who">{s.label}</span>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setSession(null); navigate('/'); }}>{t('signOut')}</button>
              </>
            )}
          </div>
        </div>
        {tabs && (
          <nav className="container tabs" aria-label="Pages">
            {tabs.map((x) => (
              <a key={x.to} href={x.to} className="cell" aria-current={path === x.to ? 'page' : undefined}
                 onClick={(e) => { e.preventDefault(); navigate(x.to); }}>{x.label}</a>
            ))}
          </nav>
        )}
      </header>
      <main className={`container page${wide ? ' page--wide' : ''}`}>{children}</main>
    </>
  );
}

export function Loading({ label }: { label?: string }) {
  const { t } = useLang();
  return <div className="skeleton" role="status"><span className="visually-hidden">{label ?? t('loading')}</span></div>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLang();
  return (
    <div className="notice notice--error" role="alert">
      <p>{message}</p>
      {onRetry && <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry}>{t('retry')}</button>}
    </div>
  );
}
