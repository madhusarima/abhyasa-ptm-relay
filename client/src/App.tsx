import { useEffect, useSyncExternalStore } from 'react';
import { getSession, type Session } from './lib/api';
import { navigate, useLocation } from './lib/router';
import { useLang } from './lib/i18n';
import { Shell } from './components/Shell';
import { loadConfig, useEventDate } from './lib/config';
import LoginPage from './pages/LoginPage';
import ParentBookPage from './pages/ParentBookPage';
import ParentPassPage from './pages/ParentPassPage';
import TeacherDeskPage from './pages/TeacherDeskPage';
import AdminOpsPage from './pages/AdminOpsPage';
import GatePage from './pages/GatePage';

let cached: { raw: string | null; value: Session | null } = { raw: null, value: null };
const snapSession = () => {
  const raw = localStorage.getItem('av_session');
  if (raw !== cached.raw) cached = { raw, value: getSession() };
  return cached.value;
};
const subSession = (cb: () => void) => {
  window.addEventListener('av-session', cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener('av-session', cb); window.removeEventListener('storage', cb); };
};

const HOME = { parent: '/pass', teacher: '/desk', admin: '/admin', welcome: '/gate' } as const;

export default function App() {
  const session = useSyncExternalStore(subSession, snapSession);
  const path = useLocation().split('?')[0];
  const { t, lang } = useLang();
  const date = useEventDate();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { void loadConfig(); }, []);
  useEffect(() => { document.title = `Abhyasa Vidyalayam PTM, ${date.label}`; }, [date.label]);

  const allowed = session?.role === 'parent' ? ['/book', '/pass'] : session?.role === 'teacher' || session?.role === 'admin' ? [HOME[session.role], '/gate'] : session ? [HOME[session.role]] : ['/'];
  const ok = allowed.includes(path);
  useEffect(() => { if (!ok) navigate(session ? (session.role === 'parent' && path === '/' ? '/pass' : HOME[session.role]) : '/', true); }, [ok, session, path]);
  if (!ok) return null;

  if (!session) return <LoginPage />;
  if (session.role === 'parent') {
    return (
      <Shell tabs={[{ to: '/book', label: t('navPlan') }, { to: '/pass', label: t('navPass') }]}>
        {path === '/book' ? <ParentBookPage /> : <ParentPassPage />}
      </Shell>
    );
  }
  if (session.role === 'welcome') return <Shell><GatePage role="welcome" /></Shell>;
  if (session.role === 'teacher') {
    return <Shell tabs={[{ to: '/desk', label: 'My desk' }, { to: '/gate', label: 'Who has arrived' }]}>{path === '/gate' ? <GatePage role="teacher" /> : <TeacherDeskPage />}</Shell>;
  }
  return <Shell wide tabs={[{ to: '/admin', label: 'Office' }, { to: '/gate', label: 'Who has arrived' }]}>{path === '/gate' ? <GatePage role="admin" /> : <AdminOpsPage />}</Shell>;
}
