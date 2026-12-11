import { useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { ErrorBox, Loading } from '../components/Shell';
import SlotMatrix from '../components/SlotMatrix';
import { formatEventDate, loadConfig, setEventDateLocal, useEventDate } from '../lib/config';
import type { AdminSummary, ImportResult } from '../types';

const GRADE_LIST = ['LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

export default function AdminOpsPage() {
  const { data, error, loading, reload } = useLoad(() => api.get<AdminSummary>('/api/admin/matrix'), [], ['relay:updated', 'matrix:changed'], 5000);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [msg, setMsg] = useState('');
  const [showPins, setShowPins] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const date = useEventDate();
  const [pick, setPick] = useState('');
  const [dateMsg, setDateMsg] = useState('');
  const [teacherMsg, setTeacherMsg] = useState('');
  const [rmGrade, setRmGrade] = useState('');
  const [rmMsg, setRmMsg] = useState('');
  const [tName, setTName] = useState('');
  const [tSubject, setTSubject] = useState('');
  const [tGrades, setTGrades] = useState<string[]>([]);
  const [tCover, setTCover] = useState('');

  async function upload(f: File | undefined) {
    if (!f) return;
    setMsg(''); setResult(null);
    try { setResult(await api.postCsv<ImportResult>('/api/admin/import-students', await f.text())); await reload(); }
    catch (e) { setMsg((e as ApiError).message); }
    if (file.current) file.current.value = '';
  }
  async function exportCsv() {
    setMsg('');
    try { await api.download('/api/admin/export-csv', `Abhyasa_Vidyalayam_PTM_${date.iso}_Attendance.csv`); }
    catch (e) { setMsg((e as ApiError).message); }
  }

  async function saveDate() {
    setMsg(''); setDateMsg('');
    try {
      const r = await api.post<{ eventDate: string }>('/api/admin/event-date', { eventDate: pick });
      setEventDateLocal(r.eventDate); void loadConfig();
      setDateMsg(`Saved. The meeting is on ${formatEventDate(r.eventDate, 'en')}.`); setPick('');
    } catch (e) { setMsg((e as ApiError).message); }
  }

  async function leave(id: string, name: string, onLeave: boolean) {
    const ask = onLeave
      ? `Mark ${name} as on leave? Their desk will be removed from every family's plan, and any times already booked at this desk will be cleared.`
      : `Mark ${name} as back at school? Their desk will be needed again. Families who already have a plan will need to add this desk by changing their plan.`;
    if (!window.confirm(ask)) return;
    setMsg(''); setTeacherMsg('');
    try {
      const r = await api.post<{ removedBookings: number; familiesAffected: number }>('/api/admin/teacher-leave', { teacherId: id, onLeave });
      setTeacherMsg(onLeave ? `${name} is on leave. ${r.removedBookings} booked times were cleared for ${r.familiesAffected} families.` : `${name} is back.`);
      await reload();
    } catch (e) { setMsg((e as ApiError).message); }
  }
  async function renameDesk(id: string, name: string) {
    const nn = window.prompt('New name for this desk (for example Extra-curricular):', name);
    if (nn === null || !nn.trim()) return;
    const sub = window.prompt('New subject for this desk (leave empty to keep the subject as it is):', '');
    if (sub === null) return;
    setMsg(''); setTeacherMsg('');
    try {
      const r = await api.post<{ bookingsRelabelled: number }>('/api/admin/teacher-rename', { teacherId: id, name: nn.trim(), subject: (sub || '').trim() });
      setTeacherMsg(`Saved. This desk now shows "${nn.trim()}"${sub && sub.trim() ? ` for "${sub.trim()}"` : ''}. No booked time was changed${r.bookingsRelabelled ? ` (${r.bookingsRelabelled} bookings show the new subject)` : ''}.`);
      await reload();
    } catch (e) { setMsg((e as ApiError).message); }
  }
  async function addTeacher(e: FormEvent) {
    e.preventDefault();
    setMsg(''); setTeacherMsg('');
    try {
      const r = await api.post<{ id: string; leave: { removedBookings: number } | null }>('/api/admin/teachers', { name: tName.trim(), subject: tSubject.trim(), grades: tGrades, coverFor: tCover || undefined });
      setTeacherMsg(`${tName.trim()} is added as ${r.id}.${r.leave ? ` The teacher they cover for is now on leave (${r.leave.removedBookings} booked times cleared).` : ''} Open "Show PINs" to see the desk PIN.`);
      setTName(''); setTSubject(''); setTGrades([]); setTCover('');
      await reload();
    } catch (err) { setMsg((err as ApiError).message); }
  }
  async function removeClass() {
    if (!rmGrade) return;
    if (!window.confirm(`Remove ALL ${rmGrade} students and their bookings from the app? You can add them back later by uploading the student list again.`)) return;
    setMsg(''); setRmMsg('');
    try {
      const r = await api.post<{ students: number; bookings: number }>('/api/admin/remove-grade', { grade: rmGrade });
      setRmMsg(`${rmGrade} removed: ${r.students} students and ${r.bookings} booked times.`); setRmGrade('');
      await reload();
    } catch (e) { setMsg((e as ApiError).message); }
  }
  async function setGate(required: boolean) {
    setMsg('');
    try { await api.post('/api/admin/gate-setting', { required }); await reload(); }
    catch (e) { setMsg((e as ApiError).message); }
  }

  async function reset(scope: 'bookings' | 'all') {
    const word = window.prompt(scope === 'all' ? 'This deletes ALL students and bookings. Type RESET to confirm.' : 'This deletes all bookings and attendance (students stay). Type RESET to confirm.');
    if (word !== 'RESET') return;
    setMsg(''); setResult(null);
    try { await api.post('/api/admin/reset', { scope, confirm: 'RESET' }); await reload(); }
    catch (e) { setMsg((e as ApiError).message); }
  }

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorBox message={error?.message ?? ''} onRetry={reload} />;
  const { totals: n, teachers } = data;

  return (
    <div className="stack stack--lg">
      <h1>School office</h1>
      {msg && <p className="notice notice--error" role="alert">{msg}</p>}

      <dl className="counts counts--wide">
        <div><dt>Children</dt><dd className="figure">{n.students}</dd></div>
        <div><dt>Families</dt><dd className="figure">{n.families}</dd></div>
        <div><dt>Families booked</dt><dd className="figure">{n.familiesBooked}</dd></div>
        <div><dt>Meetings done</dt><dd className="figure">{n.attended} of {n.meetings}</dd></div>
        <div><dt>In a meeting now</dt><dd className="figure">{n.inProgress}</dd></div>
      </dl>

      <section className="stack" aria-labelledby="dt">
        <h2 id="dt">Meeting date</h2>
        <p>The meeting is on <strong>{date.label}</strong>. Parents, teachers, gate passes and the attendance file all use this date. Changing it does not remove any bookings.</p>
        <div className="field">
          <label className="field__label" htmlFor="newdate">Choose a new date</label>
          <input id="newdate" className="input" type="date" value={pick} min="2020-01-01" onChange={(e) => { setPick(e.target.value); setDateMsg(''); }} />
        </div>
        <div className="btnrow"><button type="button" className="btn btn--primary" disabled={!pick || pick === date.iso} onClick={() => void saveDate()}>Save the date</button></div>
        {dateMsg && <p className="notice notice--ok" role="status">{dateMsg}</p>}
      </section>

      <section className="stack" aria-labelledby="gt">
        <h2 id="gt">Welcome desk</h2>
        <p><strong>{data.gate.arrived}</strong> of {n.families} families have registered at the Welcome desk. Open the “Who has arrived” tab to see the list. Only the Welcome desk can register families.</p>
        <p>Welcome desk PIN: <strong className="figure">{showPins ? data.gate.pin : '••••'}</strong> (use “Show PINs” below to reveal it).</p>
        <p>{data.gate.required ? 'Teachers can start a meeting only after the family has registered.' : 'Gate check is OFF. Teachers can start meetings without registration.'}</p>
        <div className="btnrow"><button type="button" className="btn btn--ghost btn--sm" onClick={() => void setGate(!data.gate.required)}>{data.gate.required ? 'Switch gate check off' : 'Switch gate check on'}</button></div>
      </section>

      <section className="stack" aria-labelledby="imp">
        <h2 id="imp">1. Load the student list</h2>
        <p>Upload a CSV with these columns: admission_no, student_name, grade, class_code, parent_name, mobile_number. Children with the same mobile number become one family.</p>
        <div className="btnrow">
          <label className="btn btn--primary">
            Choose CSV file
            <input ref={file} className="visually-hidden-input" type="file" accept=".csv,text/csv" onChange={(e) => void upload(e.target.files?.[0])} />
          </label>
        </div>
        {result && (
          <div className={`notice ${result.errors.length ? 'notice--warn' : 'notice--live'}`} role="status">
            <p><strong>{result.imported} children loaded</strong> into {result.families} families.</p>
            {result.errors.length > 0 && (
              <>
                <p>{result.errors.length} rows need fixing:</p>
                <ul className="plain">{result.errors.slice(0, 20).map((e) => <li key={e.line}>Line {e.line}: {e.reason}</li>)}</ul>
              </>
            )}
          </div>
        )}
      </section>

      <section className="stack" aria-labelledby="mx">
        <h2 id="mx">2. Watch the desks live</h2>
        <ul className="legend">
          <li><span className="m m--free" />Free</li><li><span className="m m--pending" />Booked</li>
          <li><span className="m m--in_progress" />In meeting</li><li><span className="m m--attended" />Done</li><li><span className="m m--skipped" />Skipped</li>
        </ul>
        <SlotMatrix teachers={teachers} />
      </section>

      <section className="stack" aria-labelledby="exp">
        <h2 id="exp">3. Download attendance</h2>
        <div className="btnrow"><button type="button" className="btn btn--primary" onClick={exportCsv}>Download attendance CSV</button></div>
      </section>

      <section className="stack" aria-labelledby="rmc">
        <h2 id="rmc">Remove a class for now</h2>
        <p>Takes all students of one class out of the app, with their booked times. Use it for a class that will not take part. Upload the student list again to bring a class back.</p>
        <div className="field">
          <label className="field__label" htmlFor="rmg">Class to remove</label>
          <select id="rmg" className="input" value={rmGrade} onChange={(e) => { setRmGrade(e.target.value); setRmMsg(''); }}>
            <option value="">Choose a class</option>
            {GRADE_LIST.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className="btnrow"><button type="button" className="btn btn--ghost btn--sm" disabled={!rmGrade} onClick={() => void removeClass()}>Remove this class</button></div>
        {rmMsg && <p className="notice notice--ok" role="status">{rmMsg}</p>}
      </section>

      <section className="stack" aria-labelledby="rst">
        <h2 id="rst">Clear test data</h2>
        <p>Use after your practice run, before loading the real student list. Bookings and Welcome desk registrations are both cleared.</p>
        <div className="btnrow">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void reset('bookings')}>Clear bookings only</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void reset('all')}>Clear students and bookings</button>
        </div>
      </section>

      <section className="stack" aria-labelledby="pins">
        <h2 id="pins">Teachers and desk PINs</h2>
        {teacherMsg && <p className="notice notice--ok" role="status">{teacherMsg}</p>}
        <div className="btnrow"><button type="button" className="btn btn--ghost btn--sm" aria-pressed={showPins} onClick={() => setShowPins(!showPins)}>{showPins ? 'Hide PINs' : 'Show PINs'}</button></div>
        <div className="table-wrap"><table className="table">
          <thead><tr><th scope="col">Desk</th><th scope="col">Teacher</th><th scope="col">PIN</th><th scope="col">Status</th><th scope="col">Leave</th></tr></thead>
          <tbody>
            <tr><td>Welcome desk</td><td>Senior teacher at the gate</td><td className="num">{showPins ? data.gate.pin : '••••'}</td><td>{data.gate.required ? 'Gate check on' : 'Gate check off'}</td><td />
            </tr>
            {teachers.map((t) => (
              <tr key={t.id}><td>{t.deskLabel}</td><td>{t.name}</td><td className="num">{showPins ? t.deskPin : '••••'}</td><td>{t.onLeave ? 'On leave' : t.isPaused ? 'Paused' : 'Open'}</td>
                <td><button type="button" className="btn btn--ghost btn--sm" onClick={() => void leave(t.id, t.name, !t.onLeave)}>{t.onLeave ? 'Back at school' : 'Mark on leave'}</button> <button type="button" className="btn btn--ghost btn--sm" onClick={() => void renameDesk(t.id, t.name)}>Rename</button></td></tr>
            ))}
          </tbody>
        </table></div>
      </section>

      <form className="stack" onSubmit={(e) => void addTeacher(e)} aria-labelledby="addt">
        <h2 id="addt">Add a teacher</h2>
        <p>Use this for a new teacher, or for a substitute. Families who already have a plan will need to change their plan to meet a newly added desk.</p>
        <label className="field"><span className="field__label">Teacher name</span>
          <input className="input" value={tName} maxLength={60} onChange={(e) => setTName(e.target.value)} autoComplete="off" />
        </label>
        <label className="field"><span className="field__label">Covering for (optional). That teacher goes on leave and this teacher takes all their classes.</span>
          <select className="input" value={tCover} onChange={(e) => setTCover(e.target.value)}>
            <option value="">Not covering for anyone</option>
            {teachers.filter((t) => !t.onLeave).map((t) => <option key={t.id} value={t.id}>{t.deskLabel}, {t.name}</option>)}
          </select>
        </label>
        {!tCover && (
          <>
            <label className="field"><span className="field__label">Subject</span>
              <input className="input" value={tSubject} maxLength={60} onChange={(e) => setTSubject(e.target.value)} autoComplete="off" />
            </label>
            <fieldset className="field"><legend className="field__label">Classes this teacher meets parents for</legend>
              <div className="btnrow">
                {GRADE_LIST.map((g) => (
                  <label key={g} className="check"><input type="checkbox" checked={tGrades.includes(g)} onChange={(e) => setTGrades(e.target.checked ? [...tGrades, g] : tGrades.filter((x) => x !== g))} /><span>{g}</span></label>
                ))}
              </div>
            </fieldset>
          </>
        )}
        <div className="btnrow"><button className="btn btn--primary" disabled={!tName.trim() || (!tCover && (!tSubject.trim() || !tGrades.length))}>Add teacher</button></div>
      </form>
    </div>
  );
}
