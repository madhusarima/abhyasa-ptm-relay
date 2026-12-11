import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api, setSession } from '../lib/api';
import { navigate } from '../lib/router';
import { useLang } from '../lib/i18n';
import { LangSwitch } from '../components/Shell';
import { useEventDate } from '../lib/config';
import type { Overview } from '../types';

type Mode = 'parent' | 'teacher' | 'welcome' | 'admin';

export default function LoginPage() {
  const { t } = useLang();
  const date = useEventDate();
  const [mode, setMode] = useState<Mode>('parent');
  const names = { parent: t('parent'), teacher: t('teacher'), welcome: 'Welcome desk', admin: t('admin') };
  return (
    <main className="container login">
      <div className="login__top">
        <a className="brand" href="/"><span className="brand__mark" aria-hidden="true">AV</span><span className="brand__name">Abhyasa Vidyalayam</span></a>
        <LangSwitch />
      </div>
      <section className="login__grid">
        <div className="login__intro">
          <h1>{t('ptm')}</h1>
          <p className="lead">{date.label}</p>
          <p className="lead muted">{t('sessions')}</p>
        </div>
        <div className="login__card">
          <div className="cells" role="tablist" aria-label="Sign in as">
            {(['parent', 'teacher', 'welcome', 'admin'] as Mode[]).map((m) => (
              <button key={m} type="button" role="tab" className="cell" aria-selected={mode === m} onClick={() => setMode(m)}>{names[m]}</button>
            ))}
          </div>
          {mode === 'parent' && <ParentForm />}
          {mode === 'teacher' && <TeacherForm />}
          {mode === 'welcome' && <WelcomeForm />}
          {mode === 'admin' && <AdminForm />}
        </div>
      </section>
    </main>
  );
}

function ParentForm() {
  const { t } = useLang();
  const [pin, setPin] = useState('');
  const [mobile, setMobile] = useState('');
  const [needMobile, setNeedMobile] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api.post<{ token: string; family: Overview }>('/api/auth/parent-login', { pin, mobileNumber: mobile || undefined });
      setSession({ token: r.token, role: 'parent', label: r.family.parentName });
      navigate(r.family.hasBooking ? '/pass' : '/book');
    } catch (err) {
      const a = err as ApiError;
      if (a.code === 'PIN_COLLISION_REQUIRE_MOBILE') { setNeedMobile(true); setError(''); } else setError(a.message);
    } finally { setBusy(false); }
  }
  const cls = pin.slice(0, 3), last = pin.slice(3, 6);
  return (
    <form onSubmit={submit} className="stack" noValidate>
      <h2>{t('pinTitle')}</h2>
      <div className="formula" aria-hidden="true">
        <div className="plate"><span className="plate__label">{t('classNumber')}</span><span className="figure">{cls.padEnd(3, '_')}</span></div>
        <span className="formula__op">+</span>
        <div className="plate"><span className="plate__label">{t('mobileLast3')}</span><span className="figure">{last.padEnd(3, '_')}</span></div>
      </div>
      <label className="field">
        <span className="field__label">{t('pinHelp')}</span>
        <input className="input input--pin" inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="one-time-code"
               value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="601922" autoFocus />
      </label>
      {needMobile && (
        <label className="field">
          <span className="field__label">{t('needMobile')}</span>
          <input className="input" inputMode="numeric" maxLength={14} autoComplete="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder={t('mobile10')} />
        </label>
      )}
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <button className="btn btn--primary btn--block" disabled={busy || pin.length !== 6}>{busy ? t('checking') : t('open')}</button>
    </form>
  );
}

function TeacherForm() {
  const [teachers, setTeachers] = useState<{ id: string; name: string; deskLabel: string }[]>([]);
  const [teacherId, setTeacherId] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => { void api.get<{ teachers: typeof teachers }>('/api/teachers/public').then((r) => setTeachers(r.teachers)).catch((e: ApiError) => setError(e.message)); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api.post<{ token: string; teacher: { name: string; deskLabel: string } }>('/api/auth/teacher-login', { teacherId, deskPin: pin });
      setSession({ token: r.token, role: 'teacher', label: `${r.teacher.deskLabel}, ${r.teacher.name}` });
      navigate('/desk');
    } catch (err) { setError((err as ApiError).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack">
      <h2>Open your desk</h2>
      <label className="field"><span className="field__label">Your name</span>
        <select ref={first} className="input" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
          <option value="">Choose your desk</option>
          {teachers.map((x) => <option key={x.id} value={x.id}>{x.deskLabel}, {x.name}</option>)}
        </select>
      </label>
      <label className="field"><span className="field__label">Desk PIN (4 digits)</span>
        <input className="input input--pin" inputMode="numeric" pattern="[0-9]*" maxLength={4} type="password" autoComplete="one-time-code" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      </label>
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <button className="btn btn--primary btn--block" disabled={busy || !teacherId || pin.length !== 4}>Open desk</button>
    </form>
  );
}

function AdminForm() {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api.post<{ token: string }>('/api/auth/admin-login', { adminPin: pin });
      setSession({ token: r.token, role: 'admin', label: 'School office' });
      navigate('/admin');
    } catch (err) { setError((err as ApiError).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack">
      <h2>School office</h2>
      <label className="field"><span className="field__label">Admin PIN</span>
        <input className="input input--pin" inputMode="numeric" pattern="[0-9]*" type="password" autoComplete="one-time-code" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      </label>
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <button className="btn btn--primary btn--block" disabled={busy || !pin}>Open office</button>
    </form>
  );
}

function WelcomeForm() {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api.post<{ token: string }>('/api/auth/welcome-login', { pin });
      setSession({ token: r.token, role: 'welcome', label: 'Welcome desk' });
      navigate('/gate');
    } catch (err) { setError((err as ApiError).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack">
      <h2>Welcome desk</h2>
      <p className="muted">For the senior teacher at the school gate. Parents register here before they meet the teachers.</p>
      <label className="field"><span className="field__label">Welcome desk PIN (4 digits)</span>
        <input className="input input--pin" inputMode="numeric" pattern="[0-9]*" maxLength={4} type="password" autoComplete="one-time-code" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      </label>
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <button className="btn btn--primary btn--block" disabled={busy || pin.length !== 4}>Open welcome desk</button>
    </form>
  );
}
