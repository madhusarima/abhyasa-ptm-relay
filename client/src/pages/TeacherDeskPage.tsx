import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../lib/api';
import { chime, enableChime, useCountdown, useLoad } from '../lib/hooks';
import { ErrorBox, Loading } from '../components/Shell';
import type { Queue, QueueItem } from '../types';

const EVENTS = ['relay:updated', 'queue:shifted', 'teacher:paused'];

export default function TeacherDeskPage() {
  const { data, error, loading, reload } = useLoad(() => api.get<Queue>('/api/teacher/queue'), [], EVENTS, 3000);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(false);
  const active = data?.active ?? null;
  const cd = useCountdown(active?.startedAtMs, data?.durationSec ?? 300);

  // Chime once at 1 minute left and once at zero (only after the teacher turned sound on).
  const fired = useRef<string>('');
  useEffect(() => {
    if (!sound || !active) return;
    const mark = (n: number) => `${active.id}:${n}`;
    if (cd.remaining === 60 && fired.current !== mark(60)) { fired.current = mark(60); chime(1); }
    if (cd.remaining === 0 && cd.running && fired.current !== mark(0)) { fired.current = mark(0); chime(3); }
  }, [cd.remaining, cd.running, active, sound]);

  async function act(id: string, action: string) {
    setBusy(true); setMsg('');
    try { await api.post(`/api/relay/${id}/${action}`); await reload(); }
    catch (e) { setMsg((e as ApiError).message); await reload(); }
    finally { setBusy(false); }
  }
  async function pause(isPaused: boolean) {
    setBusy(true);
    try { await api.post('/api/teacher/pause', { isPaused }); await reload(); } finally { setBusy(false); }
  }

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorBox message={error?.message ?? ''} onRetry={reload} />;
  const { teacher, queue, counts } = data;
  const waiting = queue.filter((q) => q.status === 'PENDING');
  const gateOn = data.gateRequired;
  const nextUp = waiting.find((q) => !q.busyAt && (!gateOn || q.arrived)) ?? waiting.find((q) => !q.busyAt) ?? waiting[0] ?? null;
  const blocked = (q: QueueItem) => gateOn && !q.arrived;

  return (
    <div className="stack stack--lg">
      <div className="deskhead">
        <h1>{teacher.deskLabel}, {teacher.name}</h1>
        <div className="deskhead__tools">
          <button type="button" className="btn btn--ghost btn--sm" aria-pressed={sound} onClick={() => { if (!sound) enableChime(); setSound(!sound); }}>
            {sound ? 'Chime on' : 'Chime off'}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" aria-pressed={teacher.isPaused} disabled={busy || !!active} onClick={() => pause(!teacher.isPaused)}>
            {teacher.isPaused ? 'Resume desk' : 'Pause desk'}
          </button>
        </div>
      </div>
      {teacher.isPaused && <p className="notice notice--warn" role="status">Your desk is paused. Waiting parents can see this. Resume when you are back.</p>}
      {msg && <p className="notice notice--error" role="alert">{msg}</p>}

      <dl className="counts">
        <div><dt>Done</dt><dd className="figure">{counts.attended}</dd></div>
        <div><dt>Waiting</dt><dd className="figure">{counts.waiting}</dd></div>
        <div><dt>Skipped</dt><dd className="figure">{counts.skipped}</dd></div>
        <div><dt>Total</dt><dd className="figure">{counts.total}</dd></div>
      </dl>

      {active ? (
        <section className={`status status--live${cd.warn ? ' status--warn' : ''}`} aria-live="polite">
          <h2>Meeting now</h2>
          <p className="status__where">{active.parentName}</p>
          <p>{active.studentName}, {active.grade}, {active.subjectsLabel}</p>
          <p className="status__timer figure" aria-label={cd.label}>{cd.label}</p>
          {cd.over > 0 ? <p className="status__warn">Time is up by {cd.over} seconds. Please wrap up.</p> : cd.warn && <p className="status__warn">1 minute left</p>}
          <div className="status__actions">
            <button type="button" className="btn btn--primary btn--big" disabled={busy} onClick={() => act(active.id, 'complete')}>Complete and release</button>
            <button type="button" className="btn btn--ghost btn--sm on-ink" disabled={busy} onClick={() => act(active.id, 'revert')}>Undo start</button>
          </div>
        </section>
      ) : nextUp ? (
        <section className="status">
          <h2>Next parent</h2>
          <p className="status__where">{nextUp.parentName}</p>
          <p>{nextUp.studentName}, {nextUp.grade}, {nextUp.subjectsLabel}</p>
          <p className="status__line"><Ready q={nextUp} /></p>
          <button type="button" className="btn btn--primary btn--big" disabled={busy || teacher.isPaused || !!nextUp.busyAt || blocked(nextUp)} onClick={() => act(nextUp.id, 'start')}>Start meeting</button>
          {blocked(nextUp) && <p className="notice notice--warn" role="status"><strong>Not registered at the Welcome desk yet.</strong> Ask the parent to register there first, then come back.</p>}
        </section>
      ) : (
        <section className="status"><p>No one is waiting at your desk.</p></section>
      )}

      <section className="stack" aria-labelledby="q">
        <h2 id="q">Your queue</h2>
        {!queue.length && <p className="notice">No parent has booked your desk yet.</p>}
        <ul className="rows">
          {queue.map((q) => (
            <li key={q.id} className={`row row--q row--${q.status.toLowerCase()}`}>
              <span className="figure row__time">{q.slotTime}</span>
              <span className="row__main"><strong>{q.parentName}</strong><br /><span className="muted">{q.studentName}, {q.grade}, {q.familyProgress.attended} of {q.familyProgress.total} desks done</span></span>
              <span className="row__side">
                {q.status === 'PENDING' && <Ready q={q} />}
                {q.status === 'IN_PROGRESS' && <span className="badge badge--live">In meeting</span>}
                {q.status === 'ATTENDED' && <span className="badge badge--done">Done</span>}
                {q.status === 'SKIPPED' && <span className="badge badge--skip">Skipped</span>}
                {q.status === 'PENDING' && !active && (
                  <>
                    <button type="button" className="btn btn--ghost btn--sm" disabled={busy || teacher.isPaused || !!q.busyAt || blocked(q)} onClick={() => act(q.id, 'start')}>Start</button>
                    <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => act(q.id, 'skip')}>Skip</button>
                  </>
                )}
                {q.status === 'SKIPPED' && <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => act(q.id, 'requeue')}>Put back</button>}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Ready({ q }: { q: QueueItem }) {
  if (q.busyAt) return <span className="badge badge--busy">Busy at {q.busyAt.teacherName} ({q.busyAt.deskLabel})</span>;
  if (!q.arrived) return <span className="badge badge--skip">Not at Welcome desk</span>;
  return <><span className="badge badge--ready">Registered, ready</span>{q.reflection && <span className="badge badge--done">Reflection slip given</span>}</>;
}
