import type { AdminSummary } from '../types';

const clock = (i: number) => {
  const m = i < 30 ? 540 + i * 6 : 780 + (i - 30) * 6;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const LABEL: Record<string, string> = { PENDING: 'Booked', IN_PROGRESS: 'In meeting', ATTENDED: 'Done', SKIPPED: 'Skipped' };

export default function SlotMatrix({ teachers }: { teachers: AdminSummary['teachers'] }) {
  return (
    <div className="matrix-wrap">
      <table className="matrix">
        <caption className="visually-hidden">Desk bookings by slot</caption>
        <thead>
          <tr>
            <th scope="col">Desk</th>
            {Array.from({ length: 50 }, (_, i) => (
              <th key={i} scope="col" className={i % 10 === 9 ? 'is-buffer' : ''}>{i % 10 === 0 ? clock(i).replace(':00 ', ' ') : <span className="visually-hidden">{clock(i)}</span>}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {teachers.map((t) => (
            <tr key={t.id}>
              <th scope="row">{t.deskLabel.replace('Desk ', '')} {t.name}{t.onLeave ? ' (on leave)' : ''}</th>
              {t.slots.map((s, i) => (
                <td key={i} className={`m m--${s ? s.toLowerCase() : 'free'}${i % 10 === 9 ? ' is-buffer' : ''}`} title={`${t.name}, ${clock(i)}: ${s ? LABEL[s] : i % 10 === 9 ? 'Buffer' : 'Free'}`}>
                  <span className="visually-hidden">{s ? LABEL[s] : 'Free'}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
