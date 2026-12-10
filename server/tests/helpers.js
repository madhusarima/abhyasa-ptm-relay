import { openDb } from '../src/db/connection.js';
import { importStudents } from '../src/services/importService.js';

export const cfg = { sessionSecret: 'test-secret', adminPin: '123456', eventDate: '2026-11-10', slotDurationSec: 300, changeoverSec: 60, nodeEnv: 'test' };

export function freshDb(csvRows = []) {
  const db = openDb(':memory:');
  if (csvRows.length) importStudents(db, ['admission_no,student_name,grade,class_code,parent_name,mobile_number', ...csvRows].join('\n'));
  return db;
}
