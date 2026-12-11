import { useState } from 'react';
import { api } from '../lib/api';
import { useCountdown, useLoad } from '../lib/hooks';
import { useLang } from '../lib/i18n';
import { navigate } from '../lib/router';
import { ErrorBox, Loading } from '../components/Shell';
import ExitGatePass from '../components/ExitGatePass';
import LeaveNotes from '../components/LeaveNotes';
import CancelPlan from '../components/CancelPlan';
import type { Booking, Pass } from '../types';

import { clock } from '../lib/time';

const EVENTS = ['relay:updated', 'queue:shifted', 'teacher:paused'];

export default function ParentPassPage() {
  const { t } = useLang();
  const { data, error, loading, reload } = useLoad(() => api.get<Pass>('/api/family/pass'), [], EVENTS, 5000);
  const [cancelled, setCancelled] = useState(false);
  const liveCount = useCountdown(data?.live?.startedAtMs, data?.durationSec ?? 300);

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorBox message={error?.message ?? ''} onRetry={reload} />;
  if (!data.bookings.length) {
    return (
      <div className="stack">
        <h1>{t('passTitle')}</h1>
        {cancelled && <p className="notice notice--ok" role="status">{t('cancelledOk')}</p>}
        {!cancelled && <p className="notice">{t('noPlan')}</p>}
        <button type="button" className="btn btn--primary" onClick={() => navigate('/book')}>{t('choosePlan')}</button>
      </div>
    );
  }
  const { live, next } = data;
  const pct = Math.round((data.attendedCount / data.totalDesks) * 100);
  const wait = data.waitSec ? Math.max(1, Math.ceil(data.waitSec / 60)) : 0;

  return (
    <div className="stack stack--lg">
      <h1>{t('passTitle')}</h1>
      <LeaveNotes notes={data.leaveNotes} />

      {data.gate.required && !data.gate.arrived && !data.gatePassId && <p className="notice notice--warn" role="status"><strong>{t('gateFirst')}</strong></p>}
      {data.gate.arrived && data.gate.atMs && !data.gatePassId && <p className="notice notice--ok" role="status">{t('gateDone', { t: clock(data.gate.atMs) })}</p>}

      {data.gatePassId ? (
        <ExitGatePass pass={data} />
      ) : live ? (
        <section className={`status status--live${liveCount.warn ? ' status--warn' : ''}`} aria-live="polite">
          <h2>{t('nowMeeting')}</h2>
          <p className="status__where">{live.deskLabel}, {live.teacherName}</p>
          <p className="status__timer figure" aria-label={liveCount.label}>{liveCount.label}</p>
          <p>{live.subjectsLabel}, {live.studentName}</p>
          {liveCount.warn && <p className="status__warn">{t('wrapUp')}</p>}
        </section>
      ) : next ? (
        <section className="status">
          <h2>{t('upNext')}</h2>
          <p className="status__where">{next.deskLabel}, {next.teacherName}</p>
          <p>{next.subjectsLabel}, {next.studentName}</p>
          <p className="status__line">{wait === 0 ? t('freeNow') : t('waitAbout', { n: wait })}</p>
          <p className="muted">{t('scheduled', { t: next.slotTime })}</p>
        </section>
      ) : (
        <section className="status"><p>{t('skipped')}</p></section>
      )}

      <section className="stack" aria-labelledby="prog">
        <h2 id="prog">{t('progress', { a: data.attendedCount, b: data.totalDesks })}</h2>
        <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={data.totalDesks} aria-valuenow={data.attendedCount}>
          <span style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
      </section>

      <section className="stack" aria-labelledby="list">
        <h2 id="list">{t('checklist')}</h2>
        <ol className="rows rows--steps">
          {data.bookings.map((b) => <StepRow key={b.id} b={b} nextId={next?.id} />)}
        </ol>
      </section>

      {!live && !data.attendedCount && !data.skippedCount && (
        <CancelPlan meetings={data.totalDesks} onDone={() => { setCancelled(true); void reload(); }} />
      )}
    </div>
  );
}

function StepRow({ b, nextId }: { b: Booking; nextId?: string }) {
  const { t } = useLang();
  const state = b.status === 'ATTENDED' ? 'done' : b.status === 'IN_PROGRESS' ? 'live' : b.status === 'SKIPPED' ? 'skip' : b.id === nextId ? 'next' : 'wait';
  const label = { done: t('attended'), live: t('now'), skip: t('skipped'), next: t('next'), wait: t('waiting') }[state];
  const when = b.status === 'ATTENDED' && b.completedAtMs ? new Date(b.completedAtMs).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : b.slotTime;
  return (
    <li className={`row row--step row--${state}`}>
      <span className="row__n figure">{b.sequenceOrder}</span>
      <span className="row__main"><strong>{b.deskLabel}, {b.teacherName}</strong><br /><span className="muted">{b.subjectsLabel}, {b.studentName}</span></span>
      <span className="row__side"><span className={`badge badge--${state}`}>{label}</span><span className="figure muted">{when}</span></span>
    </li>
  );
}
