import { openSqlite } from './sqlite.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedTeachers } from './seed.js';

const here = dirname(fileURLToPath(import.meta.url));

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = openSqlite(path);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(readFileSync(`${here}/schema.sql`, 'utf8'));
  seedTeachers(db);
  return db;
}
