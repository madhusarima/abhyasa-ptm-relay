// Loads a few made-up families so you can try the app. Not for PTM day.
import { loadConfig } from '../config.js';
import { openDb } from './connection.js';
import { importStudents } from '../services/importService.js';

const csv = `admission_no,student_name,grade,class_code,parent_name,mobile_number
DEMO-1001,Aarav (demo),3rd,301,Demo Parent A,9848011223
DEMO-1002,Ananya (demo),8th,802,Demo Parent A,+91 98480-11223
DEMO-1003,Devika (demo),6th,601,Demo Parent B,9440579922
DEMO-1004,Kiran (demo),UKG,002,Demo Parent C,9000000001
DEMO-1005,Meghana (demo),10th,101,Demo Parent D,9000000002
`;
const cfg = loadConfig();
const db = openDb(cfg.databasePath);
console.log(importStudents(db, csv));
console.log('Demo PINs: 301223 or 802223 (two children), 601922, 002001, 101002');
