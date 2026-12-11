// Welcome desk journey: parent told to register, welcome desk registers by code, teacher can then start; everyone can view.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const ADMIN_PIN = process.env.ADMIN_PIN || '482913';
const must = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ', m); };
const post = (path, tok, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body ?? {}) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (path, tok) => fetch(BASE + path, { headers: { authorization: `Bearer ${tok}` } }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
(async () => {
  const adm = (await post('/api/auth/admin-login', null, { adminPin: ADMIN_PIN })).token;
  await post('/api/admin/reset', adm, { scope: 'bookings', confirm: 'RESET' });
  await post('/api/admin/gate-setting', adm, { required: true });
  const sum = await get('/api/admin/matrix', adm);
  const wpin = sum.gate.pin;
  must(/^\d{4}$/.test(wpin), 'office can see a 4-digit welcome PIN');
  must((await post('/api/auth/welcome-login', null, { pin: wpin === '0000' ? '1111' : '0000' })).status === 401, 'wrong welcome PIN refused');
  const wtok = (await post('/api/auth/welcome-login', null, { pin: wpin })).token;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE); await p.click('role=tab[name="Parent"]'); await p.fill('input.input--pin', '002102'); await p.click('text=Open my plan'); await p.waitForSelector('text=Live pass');
  const ptok = await p.evaluate(() => JSON.parse(localStorage.getItem('av_session')).token);
  const bundle = (await get('/api/bookings/bundles?window=MORNING', ptok)).bundles[0];
  await post('/api/bookings/lock', ptok, { steps: bundle.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }) => ({ studentId, teacherId, slotIndex, sequenceOrder })) });
  const pass = await get('/api/family/pass', ptok);
  const b = pass.bookings[0];
  const tdesk = sum.teachers.find((x) => x.id === b.teacherId);
  const ttok = (await post('/api/auth/teacher-login', null, { teacherId: tdesk.id, deskPin: tdesk.deskPin })).token;

  await p.goto(BASE + '/pass');
  await p.waitForSelector('text=Please register at the Welcome desk first');
  must(true, 'parent is told to register at the welcome desk first');
  const early = await post(`/api/relay/${b.id}/start`, ttok);
  must(early.status === 409 && early.code === 'NOT_REGISTERED', 'teacher cannot start before registration');

  must((await post('/api/gate/checkin', ptok, { code: b.studentId })).status === 403, 'a parent cannot register');
  must((await post('/api/gate/checkin', ttok, { code: b.studentId })).status === 403, 'a teacher cannot register');
  must((await post('/api/gate/checkin', adm, { code: b.studentId })).status === 403, 'the office cannot register either');
  must((await get('/api/gate/list', ptok)).entries.length === 0, 'a parent sees counts only, no names');

  // the welcome desk screen
  await p.evaluate((tok) => localStorage.setItem('av_session', JSON.stringify({ token: tok, role: 'welcome', label: 'Welcome desk' })), wtok);
  await p.goto(BASE + '/gate'); await p.waitForSelector('text=Register a family');
  await p.fill('input.input--pin', b.studentId.toLowerCase());
  await p.click('text=Register arrival'); await p.waitForSelector('text=Registered at');
  await p.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/gate-welcome.png` : '/tmp/gate-welcome.png', fullPage: true });
  must(await p.isVisible('text=Arrived on campus') && await p.isVisible('text=Reflection slip given'), 'welcome desk shows the new arrival with its reflection slip');
  await p.fill('input.input--pin', b.studentId); await p.click('text=Register arrival'); await p.waitForSelector('text=Already registered');
  must(true, 'a second entry says already registered');

  const ok = await post(`/api/relay/${b.id}/start`, ttok);
  must(ok.status === 200 || ok.status === 201 || ok.booking?.status === 'IN_PROGRESS', 'teacher can start once registered');
  must((await post('/api/gate/undo', wtok, { code: b.studentId })).status === 409, 'registration cannot be undone after a meeting starts');
  await post(`/api/relay/${b.id}/revert`, ttok);

  // everyone signed in can view the list
  for (const [role, tok] of [['teacher', ttok], ['office', adm], ['welcome', wtok]]) {
    const l = await get('/api/gate/list', tok);
    must(l.status === 200 && l.entries.length === 1, `${role} can view the arrived list`);
  }
  must((await post('/api/admin/gate-setting', adm, { required: false })).required === false, 'office can switch the gate check off');
  must((await post(`/api/relay/${b.id}/start`, ttok)).status !== 409, 'with the check off, teachers can start');
  await post(`/api/relay/${b.id}/revert`, ttok);
  await post('/api/admin/gate-setting', adm, { required: true });
  await browser.close();
  must(errors.length === 0, 'no page errors ' + errors.join('|'));
  console.log('\nGATE E2E: ALL GOOD');
})().catch((e) => { console.error(e.message); process.exit(1); });
