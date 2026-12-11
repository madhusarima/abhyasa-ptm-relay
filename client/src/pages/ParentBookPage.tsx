import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { useLang } from '../lib/i18n';
import { navigate, setQuery, useLocation } from '../lib/router';
import { ErrorBox, Loading } from '../components/Shell';
import CancelPlan from '../components/CancelPlan';
import LeaveNotes from '../components/LeaveNotes';
import type { Booking, Bundle, Overview, Step } from '../types';

type Win = 'MORNING' | 'AFTERNOON';

export default function ParentBookPage() {
  const { t } = useLang();
  const search = useLocation().split('?')[1] ?? '';
  const win: Win = new URLSearchParams(search).get('w') === 'AFTERNOON' ? 'AFTERNOON' : 'MORNING';
  const overview = useLoad(() => api.get<Overview>('/api/family/overview'), []);
  const mine = useLoad(() => api.get<{ bookings: Booking[] }>('/api/family/pass').then((p) => p), []);
  const [notice, setNotice] = useState('');
  const [okNote, setOkNote] = useState('');
  const bundles = useLoad(
    () => api.get<{ bundles: Bundle[] }>(`/api/bookings/bundles?window=${win}`),
    [win], ['matrix:changed'], 8000,
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setPicked(null); }, [win]);
  // The moment anyone gives times back, look again so those plans appear without waiting.
  useEffect(() => {
    const again = () => { void bundles.reload(); };
    window.addEventListener('av-plan-event', again);
    return () => window.removeEventListener('av-plan-event', again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win]);
  const list = bundles.data?.bundles ?? [];
  const chosen = useMemo(() => list.find((b) => b.bundleId === picked) ?? null, [list, picked]);
  // If the chosen plan vanished because someone else took a slot, say so and clear it.
  useEffect(() => { if (picked && bundles.data && !chosen) { setPicked(null); setNotice(t('slotTaken')); } }, [bundles.data, chosen, picked, t]);

  const lock = useCallback(async () => {
    if (!chosen) return;
    setBusy(true); setError('');
    try {
      await api.post('/api/bookings/lock', { steps: chosen.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }: Step) => ({ studentId, teacherId, slotIndex, sequenceOrder })) });
      navigate('/pass');
    } catch (e) {
      const a = e as ApiError;
      if (a.code === 'SLOT_TAKEN') { setNotice(t('slotTaken')); setPicked(null); void bundles.reload(); } else setError(a.message);
    } finally { setBusy(false); }
  }, [chosen, bundles, t]);

  if (overview.loading && !overview.data) return <Loading />;
  if (overview.error || !overview.data) return <ErrorBox message={overview.error?.message ?? ''} onRetry={overview.reload} />;
  const fam = overview.data;
  const first = mine.data?.bookings?.[0];

  return (
    <div className="stack stack--lg">
      <h1>{t('bookTitle')}</h1>
      <LeaveNotes notes={fam.leaveNotes} />

      {okNote && <p className="notice notice--ok" role="status">{okNote}</p>}

      {fam.locked && <p className="notice">{t('locked')} <a href="/pass" onClick={(e) => { e.preventDefault(); navigate('/pass'); }}>{t('seePass')}</a></p>}
      {!fam.locked && fam.hasBooking && (
        <div className="notice notice--live">
          <p><strong>{t('hasPlan', { t: first?.slotTime ?? '' })}</strong> {t('changePlan')}</p>
          <div className="btnrow">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate('/pass')}>{t('seePass')}</button>
          </div>
        </div>
      )}
      {!fam.locked && fam.hasBooking && (
        <CancelPlan meetings={fam.totalDesks} onDone={() => { setOkNote(t('cancelledOk')); void overview.reload(); void mine.reload(); void bundles.reload(); }} />
      )}

      <section className="stack" aria-labelledby="kids">
        <h2 id="kids">{t('children')}</h2>
        <ul className="rows">
          {fam.siblings.map((s) => (
            <li key={s.id} className="row row--kid">
              <span className="row__main"><strong>{s.studentName}</strong> <span className="muted">{s.grade}</span></span>
              <span className="row__side figure">{t('desks', { n: s.desks.length })}</span>
              <span className="row__sub muted">{s.desks.map((d) => d.teacherName).join(', ')}</span>
            </li>
          ))}
        </ul>
        <div className="plate plate--wide">
          <span className="figure figure--lg">{fam.totalDesks}</span>
          <span>{t('desks', { n: fam.totalDesks }).replace(/^\d+\s*/, '')}, {t('minutes', { n: fam.totalDesks * 6 })}</span>
        </div>
      </section>

      {!fam.locked && (
        <>
          <section className="stack" aria-labelledby="s1">
            <h2 id="s1">{t('step1')}</h2>
            <div className="cells cells--big" role="group" aria-labelledby="s1">
              <button type="button" className="cell" aria-pressed={win === 'MORNING'} onClick={() => setQuery('w', 'MORNING')}>
                <strong>{t('morning')}</strong><span>{t('morningTime')}</span>
              </button>
              <button type="button" className="cell" aria-pressed={win === 'AFTERNOON'} onClick={() => setQuery('w', 'AFTERNOON')}>
                <strong>{t('afternoon')}</strong><span>{t('afternoonTime')}</span>
              </button>
            </div>
          </section>

          <section className="stack" aria-labelledby="s2">
            <h2 id="s2">{t('step2')}</h2>
            {notice && <p className="notice notice--warn" role="status">{notice}</p>}
            {bundles.loading && !bundles.data && <Loading />}
            {bundles.error && <ErrorBox message={bundles.error.message} onRetry={bundles.reload} />}
            {bundles.data && !list.length && <p className="notice">{t('noPlans')}</p>}
            <ul className="plans">
              {list.map((b) => {
                const on = b.bundleId === picked;
                return (
                  <li key={b.bundleId} className={`plan${on ? ' plan--on' : ''}${b.justOpened ? ' plan--fresh' : ''}`}>
                    <button type="button" className="plan__head" aria-pressed={on} onClick={() => { setPicked(on ? null : b.bundleId); setNotice(''); }}>
                      <span className="figure figure--md">{b.startTime}</span>
                      <span className="plan__meta">{t('noWait', { n: b.totalDesks })}<br /><span className="muted">{t('ends', { t: b.endTime })}</span></span>
                      <span className="plan__pick">{on ? t('selected') : t('choose')}</span>
                    </button>
                    {b.justOpened && <p className="plan__fresh"><span className="badge badge--next">{t('justOpened')}</span> {t('justOpenedNote')}</p>}
                    {on && <Route steps={b.steps} />}
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="actionbar">
            <div className="container actionbar__in">
              <span className="actionbar__text">{chosen ? `${chosen.startTime}, ${t('desks', { n: chosen.totalDesks })}` : t('step2')}</span>
              <button type="button" className="btn btn--primary" disabled={!chosen || busy} onClick={lock}>{busy ? t('locking') : t('lock')}</button>
            </div>
            {error && <p className="container notice notice--error" role="alert">{error}</p>}
          </div>
        </>
      )}
    </div>
  );
}

const WING: Record<string, string> = { LKG: 'PRE_PRIMARY', UKG: 'PRE_PRIMARY', '1st': 'PRIMARY', '2nd': 'PRIMARY', '3rd': 'PRIMARY', '4th': 'PRIMARY', '5th': 'PRIMARY' };
const wingOf = (g: string) => WING[g] ?? 'HIGH_SCHOOL';

function Route({ steps }: { steps: Step[] }) {
  const { t } = useLang();
  return (
    <ol className="route" aria-label={t('route')}>
      {steps.map((s, i) => {
        const prev = steps[i - 1];
        const walk = prev && wingOf(prev.grade) !== wingOf(s.grade);
        return (
          <li key={s.teacherId + s.studentId}>
            {walk && <p className="route__walk">{t('walk', { w: t(wingOf(s.grade) as 'PRIMARY') })}</p>}
            <div className="route__stop">
              <span className="route__n figure">{s.sequenceOrder}</span>
              <span className="route__time figure">{s.slotTime}</span>
              <span className="route__what"><strong>{s.deskLabel}, {s.teacherName}</strong><br /><span className="muted">{s.subjectsLabel}, {s.studentName}</span></span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
