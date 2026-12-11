import { useState } from 'react';
import { ApiError, api } from '../lib/api';
import { useLang } from '../lib/i18n';

// Two big taps, so a slip of the thumb never cancels a plan: ask, then confirm.
export default function CancelPlan({ meetings, onDone }: { meetings: number; onDone: () => void }) {
  const { t } = useLang();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try { await api.post('/api/bookings/cancel'); setAsk(false); onDone(); }
    catch (e) { setError((e as ApiError).message); }
    finally { setBusy(false); }
  };
  if (!ask) return <button type="button" className="btn btn--danger" onClick={() => setAsk(true)}>{t('cancelPlan')}</button>;
  return (
    <section className="confirm" role="alertdialog" aria-labelledby="cp-t" aria-describedby="cp-b">
      <h2 id="cp-t">{t('cancelAsk')}</h2>
      <p id="cp-b">{t('cancelBody', { n: meetings })}</p>
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <div className="btnrow">
        <button type="button" className="btn btn--danger btn--solid" disabled={busy} onClick={go}>{busy ? t('cancelling') : t('cancelYes')}</button>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setAsk(false)} autoFocus>{t('cancelKeep')}</button>
      </div>
    </section>
  );
}
