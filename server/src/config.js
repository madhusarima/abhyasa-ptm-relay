// Reads settings from the environment. No secrets live in the code.
export function loadConfig(env = process.env) {
  const need = (k) => {
    const v = env[k];
    if (!v || v.startsWith('replace_with')) throw new Error(`Missing ${k}. Copy .env.example to .env and set it.`);
    return v;
  };
  return {
    nodeEnv: env.NODE_ENV || 'development',
    port: Number(env.PORT || 4000),
    host: env.HOST || '0.0.0.0',
    databasePath: env.DATABASE_PATH || './server/data/abhyasa_ptm_2026.db',
    sessionSecret: need('SESSION_SECRET'),
    adminPin: need('ADMIN_MASTER_PIN'),
    eventDate: env.EVENT_DATE || '2026-11-10',
    slotDurationSec: Number(env.SLOT_DURATION_SECONDS || 300),
    changeoverSec: Number(env.CHANGEOVER_SECONDS || 60),
    trustProxy: env.TRUST_PROXY === '1',
  };
}
