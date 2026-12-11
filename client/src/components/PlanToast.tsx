import { useEffect } from 'react';
import { dismissEvent, useEventQueue } from '../lib/events';
import { getSession } from '../lib/api';
import { useLang } from '../lib/i18n';
import { navigate } from '../lib/router';

const SHOW_MS = 25000;
const MAX_LISTED = 3;

// A banner every signed-in screen shows when someone gives times back. Parents can jump straight to the open times.
export default function PlanToast() {
  const queue = useEventQueue();
  const { t } = useLang();
  const e = queue[0];
  useEffect(() => {
    if (!e) return;
    const id = setTimeout(dismissEvent, SHOW_MS);
    return () => clearTimeout(id);
  }, [e?.id]);
  if (!e) return null;
  const parent = getSession()?.role === 'parent';
  const shown = e.freed.slice(0, MAX_LISTED);
  const more = e.freed.length - shown.length;
  const session = e.freed[0]?.session ?? 'MORNING';
  return (
    <div className="toast" role="status" aria-live="polite" key={e.id}>
      <div className="toast__in">
        <h2 className="toast__title">{e.kind === 'cancel' ? t('toastCancel') : t('toastChange')}</h2>
        <p className="toast__lead">{t('toastFree', { n: e.freed.length })}</p>
        <ul className="toast__times">
          {shown.map((f) => (
            <li key={f.teacherId + f.slotIndex}><span className="figure">{f.slotTime}</span> {f.deskLabel}, {f.teacherName}</li>
          ))}
          {more > 0 && <li className="muted">{t('plusMore', { n: more })}</li>}
        </ul>
        <div className="btnrow">
          {parent && (
            <button type="button" className="btn btn--primary" onClick={() => { dismissEvent(); navigate(`/book?w=${session}`); }}>{t('toastSee')}</button>
          )}
          <button type="button" className="btn btn--ghost" onClick={dismissEvent}>{t('toastClose')}{queue.length > 1 ? `, ${t('plusMore', { n: queue.length - 1 })}` : ''}</button>
        </div>
        <span className="toast__timer" aria-hidden="true" />
      </div>
    </div>
  );
}
