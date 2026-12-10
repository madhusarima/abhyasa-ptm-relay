// Builds the screens into hostinger/ beside the PHP files (polling mode, no WebSockets needed).
import { rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

const out = resolve('hostinger');
rmSync(`${out}/assets`, { recursive: true, force: true });
rmSync(`${out}/index.html`, { force: true });
execSync('npx vite build --config client/vite.config.ts', { stdio: 'inherit', env: { ...process.env, VITE_OUT: out, VITE_KEEP_OUT: '1' } });
