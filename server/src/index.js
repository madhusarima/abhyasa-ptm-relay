import { driverName } from './db/sqlite.js';
import { loadConfig } from './config.js';
import { openDb } from './db/connection.js';
import { createApp } from './app.js';

try { process.loadEnvFile('.env'); } catch { /* no .env file: the host supplies the variables */ }
const cfg = loadConfig();
const db = openDb(cfg.databasePath);
const { http } = createApp(db, cfg);
http.listen(cfg.port, cfg.host, () => {
  console.log(`SQLite driver: ${driverName}`);
  console.log(`PTM relay on http://${cfg.host}:${cfg.port}`);
});

const stop = () => { http.close(); db.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
