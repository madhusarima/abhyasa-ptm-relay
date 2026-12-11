// Cancel flow: parent A books then cancels; parent B and the office see the notice and can take the freed time.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const SHOTS = process.env.SHOTS || '.';
const must = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok  ', m); };
(async () => {
  const ADMIN_PIN = process.env.ADMIN_PIN || '482913';
  const tok = (await (await fetch(`${BASE}/api/auth/admin-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPin: ADMIN_PIN }) })).json()).token;
  await fetch(`${BASE}/api/admin/reset`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: JSON.stringify({ scope: 'bookings', confirm: 'RESET' }) });
  const browser = await chromium.launch();
  const mk = (w, h) => browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const [ca, cb, co] = [await mk(390, 844), await mk(390, 844), await mk(1100, 800)];
  const [a, b, office] = [await ca.newPage(), await cb.newPage(), await co.newPage()];
  const errors = [];
  for (const p of [a, b, office]) p.on('pageerror', (e) => errors.push(e.message));

  const login = async (p, pin) => { await p.goto(BASE); await p.fill('input.input--pin', pin); await p.click('text=Open my plan'); await p.waitForSelector('text=Live pass'); };
  await login(a, '002301');
  await a.goto(BASE + '/book');
  await a.waitForSelector('.plan');
  await a.click('.plan__head >> nth=0');
  await a.click('text=Lock this plan');
  await a.waitForSelector('text=Your live pass');
  await a.goto(BASE + '/book');
  await a.waitForSelector('text=Cancel my plan');
  await a.screenshot({ path: `${SHOTS}/10-book-has-plan.png`, fullPage: true });

  await login(b, '002102');
  await b.goto(BASE + '/book');
  await b.waitForSelector('.plan');
  const before = await b.locator('.plan--fresh').count();
  must(before === 0, 'no plan is marked just-opened before any cancel');

  // the office screen too
  const adm = (await (await fetch(`${BASE}/api/auth/admin-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPin: ADMIN_PIN }) })).json()).token;
  await office.goto(BASE);
  await office.evaluate((t) => { localStorage.setItem('av_session', JSON.stringify({ token: t, role: 'admin', label: 'Office' })); }, adm);
  await office.goto(BASE + '/admin');
  await office.waitForTimeout(1500);

  await a.click('text=Cancel my plan');
  await a.waitForSelector('text=Cancel your whole plan?');
  await a.screenshot({ path: `${SHOTS}/11-confirm.png` });
  await a.click('text=No, keep my plan');
  must(await a.locator('text=Cancel your whole plan?').count() === 0, 'keeping the plan closes the question');
  await a.click('text=Cancel my plan');
  await a.click('text=Yes, cancel my plan');
  await a.waitForSelector('text=Your plan is cancelled');
  await a.screenshot({ path: `${SHOTS}/12-after-cancel.png` });
  must(await a.locator('.toast').count() === 0, 'the canceller gets no pop-up about their own cancel');

  await b.waitForSelector('.toast', { timeout: 12000 });
  must((await b.locator('.toast__title').innerText()).includes('cancelled'), 'parent B sees the cancelled-plan pop-up');
  await b.screenshot({ path: `${SHOTS}/13-toast-b.png` });
  await office.waitForSelector('.toast', { timeout: 12000 });
  must(true, 'the office screen sees the pop-up too');
  await office.screenshot({ path: `${SHOTS}/14-toast-office.png` });

  await b.waitForSelector('.plan--fresh', { timeout: 12000 });
  must(await b.locator('.plan--fresh').count() >= 1, 'parent B is offered a just-opened plan');
  await b.screenshot({ path: `${SHOTS}/15-fresh-plans.png`, fullPage: true });
  await b.click('text=See open times');
  must(await b.locator('.toast').count() === 0, 'the see-open-times button closes the pop-up');
  await b.click('.plan--fresh .plan__head');
  await b.click('text=Lock this plan');
  await b.waitForSelector('text=Your live pass');
  must(await b.locator('.row--step').count() >= 1, 'parent B locked a plan using the freed time');

  // the office changes the meeting date; every screen follows
  await office.goto(BASE + '/admin');
  await office.waitForSelector('#newdate');
  await office.screenshot({ path: `${SHOTS}/17-office-date.png`, fullPage: true });
  await office.fill('#newdate', '2026-11-19');
  await office.click('text=Save the date');
  await office.waitForSelector('text=Thursday, 19 November 2026');
  must(true, 'the office saved a new date');
  const anon = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await anon.goto(BASE);
  await anon.waitForSelector('text=Thursday, 19 November 2026');
  must(true, 'the login page shows the new date');
  await office.fill('#newdate', '2026-11-12');
  await office.click('text=Save the date');
  await office.waitForSelector('text=Thursday, 12 November 2026');

  // Telugu on a phone
  await b.evaluate(() => localStorage.setItem('av_lang', 'te'));
  await b.goto(BASE + '/book');
  await b.waitForSelector('text=ప్లాన్ రద్దు చేయండి');
  await b.screenshot({ path: `${SHOTS}/16-telugu.png`, fullPage: true });
  must(errors.length === 0, 'no page errors: ' + errors.join('; '));
  await browser.close();
  console.log('ALL GOOD');
})().catch((e) => { console.error(e); process.exit(1); });
