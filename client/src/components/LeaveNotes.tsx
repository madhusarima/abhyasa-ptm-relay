import { useLang } from '../lib/i18n';
import type { LeaveNote } from '../types';

// Tells a parent which teachers are away, so they know why a desk is missing from their plan.
export default function LeaveNotes({ notes }: { notes: LeaveNote[] }) {
  const { t } = useLang();
  if (!notes.length) return null;
  return (
    <div className="stack" role="status">
      {notes.map((n) => (
        <p key={`${n.teacherName}|${n.studentName}`} className="notice notice--warn">{t('leaveNote', { teacher: n.teacherName, subjects: n.subjectsLabel, child: n.studentName })}</p>
      ))}
    </div>
  );
}
