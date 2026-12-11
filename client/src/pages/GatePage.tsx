import { useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { clock } from '../lib/time';
import { ErrorBox, Loading } from '../components/Shell';
import type { GateEntry, GateList, GateResult } from '../types';

// Everyone on the staff can look at who has arrived. Only the Welcome desk can register a family.
export default function GatePage({ role }: { role: 'welcome' | 'teacher' | 'admin' }) {
  const { data, error, loading, reload } = useLoad(() => api.get<GateList>('/api/gate/list'), [], [], 4000);
  const [code, setCode] = useState('');
  const [slip, setSlip] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState<(GateResult & { code: string }) | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const canRegister = role === 'welcome';

  async function register(e: FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setBusy(true); setMsg(''); setDone(null);
    try {
      const r = await api.post<GateResult>('/api/gate/checkin', { code: c, reflection: slip });
      setDone({ ...r, code: c }); setCode(''); await reload();
    } catch (err) { setMsg((err as ApiError).message); } finally { setBusy(false); box.current?.focus(); }
  }
  async function undo(c: string) {
    if (!window.confirm('Remove this registration? Use this only if the wrong code was typed.')) return;
    setMsg('');
    try { await api.post('/api/gate/undo', { code: c }); setDone(null); await reload(); }
    catch (err) { setMsg((err as ApiError).message); }
  }

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorBox message={error?.message ?? ''} onRetry={reload} />;
  const notYet = Math.max(0, data.familiesBooked - data.arrivedBooked);

  return (
    <div className="stack stack--lg">
      <h1>{canRegister ? 'Welcome desk' : 'Who has arrived'}</h1>
      {!data.required && <p className="notice notice--warn" role="status">Gate check is switched off. Teachers can start meetings even if a family has not registered.</p>}
      {msg && <p className="notice notice--error" role="alert">{msg}</p>}

      {canRegister && (
        <form className="stack" onSubmit={register} noValidate aria-labelledby="reg">
          <h2 id="reg">Register a family</h2>
          <label className="field">
            <span className="field__label">Student code number, the short number in the student list, for example 101 (any one child of the family)</span>
            <input ref={box} className="input input--pin" autoFocus autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20}
                   value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, '').toUpperCase())} placeholder="101" />
          </label>
          <label className="check">
            <input type="checkbox" checked={slip} onChange={(e) => setSlip(e.target.checked)} />
            <span>Teacher reflection slip handed over</span>
          </label>
          <button className="btn btn--primary btn--big btn--block" disabled={busy || !code.trim()}>{busy ? 'Saving' : 'Register arrival'}</button>
          {done && (
            <div className="notice notice--ok" role="status">
              <p><strong>{done.already ? 'Already registered' : 'Registered'} at {clock(done.atMs)}</strong></p>
              <p>{done.children.map((c) => `${c.name} (${c.grade})`).join(', ')}. Parent: {done.parentName}.</p>
              {!done.already && !done.reflection && <p>No reflection slip was given.</p>}
              {!done.already && <div className="btnrow"><button type="button" className="btn btn--ghost btn--sm" onClick={() => void undo(done.code)}>Wrong code? Undo</button></div>}
            </div>
          )}
        </form>
      )}

      <dl className="counts">
        <div><dt>Families arrived</dt><dd className="figure">{data.arrived}</dd></div>
        <div><dt>Booked and arrived</dt><dd className="figure">{data.arrivedBooked}</dd></div>
        <div><dt>Booked, not here yet</dt><dd className="figure">{notYet}</dd></div>
        <div><dt>Families in school list</dt><dd className="figure">{data.familiesTotal}</dd></div>
      </dl>

      <section className="stack" aria-labelledby="lst">
        <h2 id="lst">Arrived on campus</h2>
        {!data.entries.length && <p className="notice">No family has registered yet.</p>}
        <ul className="rows">
          {data.entries.map((e) => <Entry key={e.children[0]?.code ?? e.atMs} e={e} canUndo={canRegister} onUndo={(c) => void undo(c)} />)}
        </ul>
      </section>
    </div>
  );
}

function Entry({ e, canUndo, onUndo }: { e: GateEntry; canUndo: boolean; onUndo: (code: string) => void }) {
  const code = e.children[0]?.code ?? '';
  return (
    <li className="row row--q">
      <span className="figure row__time">{clock(e.atMs)}</span>
      <span className="row__main">
        <strong>{e.children.map((c) => `${c.name} (${c.grade})`).join(', ')}</strong><br />
        <span className="muted">{e.parentName}. Code {e.children.map((c) => c.code).join(', ')}</span>
      </span>
      <span className="row__side">
        <span className={`badge ${e.reflection ? 'badge--done' : 'badge--skip'}`}>{e.reflection ? 'Reflection slip given' : 'No slip'}</span>
        <span className="badge">{!e.booked ? 'No plan yet' : e.met === e.meetings ? 'All meetings done' : `Met ${e.met} of ${e.meetings}`}</span>
        {canUndo && e.met === 0 && <button type="button" className="btn btn--ghost btn--sm" onClick={() => onUndo(code)}>Undo</button>}
      </span>
    </li>
  );
}
