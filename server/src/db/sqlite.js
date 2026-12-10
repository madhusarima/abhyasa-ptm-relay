// Picks a SQLite driver. better-sqlite3 is used when it installs; otherwise Node's own
// built-in node:sqlite (Node 22+) is wrapped so the rest of the code does not change.
let Native = null;
let Builtin = null;
if (process.env.PTM_SQLITE_DRIVER !== 'node') {
  try { Native = (await import('better-sqlite3')).default; } catch { /* not installed or not built */ }
}
if (!Native) Builtin = (await import('node:sqlite')).DatabaseSync;

export const driverName = Native ? 'better-sqlite3' : 'node:sqlite';

// Make node:sqlite errors look like better-sqlite3 errors so callers can test err.code.
const tag = (e) => {
  if (e && (e.errcode === 2067 || e.errcode === 1555 || /UNIQUE constraint failed/.test(e.message ?? ''))) e.code = 'SQLITE_CONSTRAINT_UNIQUE';
  return e;
};
const guard = (fn) => (...a) => { try { return fn(...a); } catch (e) { throw tag(e); } };

class Wrapped {
  constructor(path) { this.raw = new Builtin(path); this.depth = 0; }
  pragma(text) { this.raw.exec(`PRAGMA ${text}`); }
  exec(sql) { return guard(() => this.raw.exec(sql))(); }
  prepare(sql) {
    const s = this.raw.prepare(sql);
    return { run: guard((...p) => s.run(...p)), get: guard((...p) => s.get(...p)), all: guard((...p) => s.all(...p)) };
  }
  transaction(fn) {
    return (...args) => {
      if (this.depth > 0) return fn(...args);
      this.raw.exec('BEGIN IMMEDIATE');
      this.depth = 1;
      try {
        const r = fn(...args);
        this.raw.exec('COMMIT');
        return r;
      } catch (e) {
        try { this.raw.exec('ROLLBACK'); } catch { /* already rolled back */ }
        throw tag(e);
      } finally { this.depth = 0; }
    };
  }
  close() { this.raw.close(); }
}

export const openSqlite = (path) => (Native ? new Native(path) : new Wrapped(path));
