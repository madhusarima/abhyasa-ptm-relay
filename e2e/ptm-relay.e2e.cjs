// Two-window real-time check: a parent and a teacher. Needs the server running with the demo roster
// (npm run seed:demo), plus ADMIN_PIN in the environment, and Playwright installed.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const SHOTS = process.env.SHOTS || '.';
const ADMIN_PIN = process.env.ADMIN_PIN;
const LIVE_MS = Number(process.env.LIVE_MS || 2000);
const must = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ', m); };

(async () => {
  const adminToken = (await (await fetch(`${BASE}/api/auth/admin-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPin: ADMIN_PIN }) })).json()).token;
  await fetch(`${BASE}/api/admin/gate-setting`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ required: false }) });
  const sum = await (await fetch(`${BASE}/api/admin/matrix`, { headers: { authorization: `Bearer ${adminToken}` } })).json();
  const pins = Object.fromEntries(sum.teachers.map((t) => [t.id, t.deskPin]));

  const browser = await chromium.launch();
  const parentCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const teacherCtx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const parent = await parentCtx.newPage();
  const teacher = await teacherCtx.newPage();
  const errors = [];
  for (const p of [parent, teacher]) p.on('pageerror', (e) => errors.push(e.message));

  await parent.goto(BASE);
  await parent.screenshot({ path: `${SHOTS}/01-login-parent.png` });
  await parent.fill('input.input--pin', '601922');
  await parent.click('text=Open my plan');
  await parent.waitForSelector('text=Choose your meeting plan');
  await parent.waitForSelector('.plan');
  await parent.click('.plan__head >> nth=0');
  await parent.waitForSelector('.route');
  await parent.screenshot({ path: `${SHOTS}/02-book-parent.png`, fullPage: true });
  await parent.click('text=Lock this plan');
  await parent.waitForSelector('text=Your live pass');
  must(await parent.locator('.row--step').count() === 7, 'parent sees 7 desks for a 6th-class child');
  await parent.screenshot({ path: `${SHOTS}/03-pass-waiting.png`, fullPage: true });

  // teacher T01 (Bhavani) has the first desk of this plan if Telugu is first; find the desk label from the pass
  const firstDesk = (await parent.locator('.row--step strong').first().innerText()).split(',')[0].trim();
  const tid = 'T' + firstDesk.replace('Desk ', '');
  await teacher.goto(BASE);
  await teacher.click('role=tab[name="Teacher"]');
  await teacher.selectOption('select.input', tid);
  await teacher.fill('input[type=password]', pins[tid]);
  await teacher.click('text=Open desk');
  await teacher.waitForSelector('text=Next parent');
  await teacher.screenshot({ path: `${SHOTS}/04-teacher-next.png`, fullPage: true });
  await teacher.click('text=Start meeting');
  await teacher.waitForSelector('text=Complete and release');
  const t0 = Date.now();
  await parent.waitForSelector('text=Meeting now', { timeout: LIVE_MS });
  must(Date.now() - t0 < LIVE_MS, 'parent screen flips to live without reload');
  const a = await parent.locator('.status__timer').innerText();
  await parent.waitForTimeout(1300);
  const b = await parent.locator('.status__timer').innerText();
  must(a !== b, `countdown ticks (${a} -> ${b})`);
  await parent.screenshot({ path: `${SHOTS}/05-pass-live.png`, fullPage: true });
  await teacher.screenshot({ path: `${SHOTS}/06-teacher-live.png`, fullPage: true });
  await teacher.click('text=Complete and release');
  await parent.waitForSelector('.row--done', { timeout: LIVE_MS });
  must(await parent.locator('.row--done').count() === 1, 'parent checklist shows one attended desk');

  const admin = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await admin.goto(BASE);
  await admin.click('role=tab[name="Office"]');
  await admin.fill('input[type=password]', ADMIN_PIN);
  await admin.click('text=Open office');
  await admin.waitForSelector('.matrix');
  await admin.screenshot({ path: `${SHOTS}/07-admin.png`, fullPage: true });

  must(errors.length === 0, 'no page errors ' + errors.join('; '));
  await browser.close();
  console.log('e2e passed');
})().catch((e) => { console.error(e); process.exit(1); });
