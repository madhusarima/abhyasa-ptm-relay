export const SLOT_COUNT = 50;
export const SLOT_MINUTES = 6;
export const WINDOWS = { MORNING: { from: 0, to: 29 }, AFTERNOON: { from: 30, to: 49 } };

// Every 10th slot (9, 19, 29, 39, 49) is an overflow buffer and is never booked.
export const isBuffer = (i) => i % 10 === 9;
export const skipBuffer = (i) => { while (isBuffer(i)) i += 1; return i; };
export const windowOfSlot = (i) => (i < 30 ? 'MORNING' : 'AFTERNOON');

export const slotStartMinutes = (i) => (i < 30 ? 9 * 60 + i * SLOT_MINUTES : 13 * 60 + (i - 30) * SLOT_MINUTES);

export function formatClock(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
export const slotTime = (i) => formatClock(slotStartMinutes(i));
export const slotEndTime = (i) => formatClock(slotStartMinutes(i) + SLOT_MINUTES);
