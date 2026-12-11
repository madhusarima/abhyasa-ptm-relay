import { openDb } from '../src/db/connection.js';
import { importStudents } from '../src/services/importService.js';
import { setGateRequired } from '../src/services/gateService.js';

export const cfg = { sessionSecret: 'test-secret', adminPin: '123456', eventDate: '2026-11-12', slotDurationSec: 300, changeoverSec: 60, nodeEnv: 'test' };

export function freshDb(csvRows = []) {
  const db = openDb(':memory:');
  setGateRequired(db, false); // older tests start meetings without a gate registration; gate.test.js switches it on
  if (csvRows.length) importStudents(db, ['admission_no,student_name,grade,class_code,parent_name,mobile_number', ...csvRows].join('\n'));
  return db;
}
