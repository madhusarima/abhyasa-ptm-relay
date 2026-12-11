// Teachers on leave and adding teachers, through the real screens.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const ADMIN_PIN = process.env.ADMIN_PIN || '482913';
const must = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ', m); };
const post = (path, tok, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body ?? {}) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
(async () => {
  const adm = (await post('/api/auth/admin-login', null, { adminPin: ADMIN_PIN })).token;
  await post('/api/admin/reset', adm, { scope: 'bookings', confirm: 'RESET' });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(BASE); await p.click('role=tab[name="Office"]'); await p.fill('input[type=password]', ADMIN_PIN); await p.click('text=Open office');
  await p.waitForSelector('text=Add a teacher');
  await p.click('text=Show PINs');
  await p.click('tr:has-text("Priyanka") >> text=Mark on leave');
  await p.waitForSelector('text=Priyanka is on leave');
  must(await p.isVisible('tr:has-text("Priyanka") >> text=Back at school'), 'office shows the teacher on leave with a way back');
  await p.fill('input.input >> nth=1', 'Meena'); // teacher name (first input is the date)
  await p.screenshot({ path: (process.env.SHOTS || '/tmp') + '/staff-office.png', fullPage: true });
  await p.fill('input.input >> nth=1', '');
  // add a substitute for Priyanka through the form
  await p.fill('form[aria-labelledby=addt] input >> nth=0', 'Meena Rao');
  await p.selectOption('form[aria-labelledby=addt] select', { label: 'Desk 16, Vasu' }).catch(() => {});
  await p.selectOption('form[aria-labelledby=addt] select', '');
  await p.fill('form[aria-labelledby=addt] input >> nth=1', 'Art');
  await p.check('form[aria-labelledby=addt] label:has-text("UKG") input');
  await p.click('text=Add teacher'); await p.waitForSelector('text=is added as T17');
  must(await p.isVisible('tr:has-text("Meena Rao")'), 'new teacher appears in the table');

  // a UKG parent is told why the desk is missing
  await p.evaluate(() => localStorage.clear());
  await p.goto(BASE); await p.click('role=tab[name="Parent"]'); await p.fill('input.input--pin', '002102'); await p.click('text=Open my plan');
  await p.waitForSelector('text=is away today');
  await p.screenshot({ path: (process.env.SHOTS || '/tmp') + '/staff-parent.png', fullPage: true });
  must(true, 'parent sees "is away today" note');
  const ptok = await p.evaluate(() => JSON.parse(localStorage.getItem('av_session')).token);
  const ov = await fetch(BASE + '/api/family/overview', { headers: { authorization: `Bearer ${ptok}` } }).then((r) => r.json());
  must(!JSON.stringify(ov.siblings).includes('Priyanka') && JSON.stringify(ov.siblings).includes('Meena Rao'), "Priyanka's desk is gone from the plan, the new teacher's desk is in");
  const list = await fetch(BASE + '/api/teachers/public').then((r) => r.json());
  must(!list.teachers.some((t) => t.name === 'Priyanka'), 'a teacher on leave is not offered at teacher sign-in');
  // put things back
  const sum = await fetch(BASE + '/api/admin/matrix', { headers: { authorization: `Bearer ${adm}` } }).then((r) => r.json());
  await post('/api/admin/teacher-leave', adm, { teacherId: sum.teachers.find((t) => t.name === 'Priyanka').id, onLeave: false });
  await browser.close();
  must(errors.length === 0, 'no page errors ' + errors.join('|'));
  console.log('\nSTAFF E2E: ALL GOOD');
})().catch((e) => { console.error(e.message); process.exit(1); });
