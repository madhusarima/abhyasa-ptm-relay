export type Status = 'PENDING' | 'IN_PROGRESS' | 'ATTENDED' | 'SKIPPED';
export type Role = 'parent' | 'teacher' | 'admin';

export interface Booking {
  id: string; familyId: string; studentId: string; studentName: string; grade: string;
  teacherId: string; teacherName: string; deskLabel: string; subjectsLabel: string;
  slotIndex: number; slotTime: string; sequenceOrder: number;
  status: Status; attendance: 'ABSENT' | 'PRESENT'; startedAtMs: number | null; completedAtMs: number | null;
}
export interface Desk { teacherName: string; deskLabel: string; subjectsLabel: string }
export interface Sibling { id: string; studentName: string; grade: string; classCode: string; wing: string; desks: Desk[] }
export interface Overview { id: string; parentName: string; mobileNumber: string; siblings: Sibling[]; totalDesks: number; hasBooking: boolean; locked: boolean }
export interface Step {
  sequenceOrder: number; studentId: string; studentName: string; grade: string; teacherId: string; teacherName: string;
  deskLabel: string; subjectsLabel: string; slotIndex: number; slotTime: string;
}
export interface Bundle { bundleId: string; startTime: string; endTime: string; totalDesks: number; steps: Step[]; justOpened?: boolean; openedCount?: number }
export interface Pass {
  family: { id: string; parentName: string }; siblings: { id: string; studentName: string; grade: string }[];
  bookings: Booking[]; live: Booking | null; next: Booking | null; waitSec: number | null;
  attendedCount: number; totalDesks: number; skippedCount: number; gatePassId: string | null; durationSec: number; serverNowMs: number;
}
export interface QueueItem extends Booking {
  parentName: string; busyAt: { teacherName: string; deskLabel: string } | null; familyProgress: { attended: number; total: number };
}
export interface Queue {
  teacher: { id: string; name: string; deskLabel: string; isPaused: boolean };
  active: QueueItem | null; queue: QueueItem[];
  counts: { total: number; attended: number; waiting: number; skipped: number };
  durationSec: number; serverNowMs: number;
}
export interface AdminSummary {
  totals: { students: number; families: number; familiesBooked: number; meetings: number; pending: number; inProgress: number; attended: number; skipped: number };
  teachers: { id: string; name: string; deskLabel: string; deskPin: string; isPaused: boolean; slots: (Status | null)[] }[];
}
export interface ImportResult { imported: number; families: number; errors: { line: number; reason: string }[] }
