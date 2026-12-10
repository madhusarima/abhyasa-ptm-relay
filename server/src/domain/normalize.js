import { GRADES } from './roster.js';

// Keep the last 10 digits: strips +91, a leading 0, spaces and hyphens.
export const normalizeMobile = (raw) => String(raw ?? '').replace(/\D/g, '').slice(-10);
export const isValidMobile = (m) => /^\d{10}$/.test(m);

export const padClassCode = (raw) => String(raw ?? '').replace(/\D/g, '').padStart(3, '0').slice(-3);
export const makePin = (classCode, mobile) => `${classCode}${mobile.slice(-3)}`;

const ordinal = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
export function normalizeGrade(raw) {
  const s = String(raw ?? '').trim().toUpperCase().replace(/^(CLASS|GRADE|STD)\s*/, '');
  if (s === 'LKG' || s === 'UKG') return s;
  const n = Number.parseInt(s, 10);
  if (Number.isInteger(n) && n >= 1 && n <= 10) return ordinal(n);
  return GRADES.includes(raw) ? raw : null;
}

export const familyIdOf = (mobile) => `FAM-${mobile}`;
