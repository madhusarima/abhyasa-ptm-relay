// Reads every visible piece of text on the main screens and checks its colour against the colour behind it.
// Needs the dev server with the sample students (see cancel.e2e.cjs). WCAG AA: 4.5 for normal text, 3 for large text.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const ADMIN_PIN = process.env.ADMIN_PIN || '482913';

const audit = () => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (top, under) => top[3] >= 1 ? top : [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const backdrop = (el) => {
    const chain = []; for (let e = el; e; e = e.parentElement) chain.push(e);
    let bg = [255, 255, 255, 1];
    for (const e of chain.reverse()) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) bg = over(c, bg); }
    return bg;
  };
  const bad = [];
  let seen = 0;
  for (const el of document.body.querySelectorAll('*')) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
    if (!own) continue;
    const r = el.getBoundingClientRect(); const st = getComputedStyle(el);
    if (el.closest('.visually-hidden') || !r.width || !r.height || st.visibility === 'hidden' || st.display === 'none' || +st.opacity === 0) continue;
    seen++;
    const bg = backdrop(el); const fg = over(rgba(st.color), bg);
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const px = parseFloat(st.fontSize); const bold = +st.fontWeight >= 700;
    const need = px >= 24 || (px >= 18.66 && bold) ? 3 : 4.5;
    if (ratio < need) bad.push(`${ratio.toFixed(2)} < ${need}  "${own.slice(0, 40)}"  <${el.tagName.toLowerCase()} class="${el.className}">`);
  }
  return { seen, bad };
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  let total = 0, fails = 0;
  const run = async (name) => { await p.waitForTimeout(700); const r = await p.evaluate(audit); total += r.seen; fails += r.bad.length; console.log(`${r.bad.length ? 'FAIL' : 'ok  '} ${name}: ${r.seen} texts${r.bad.length ? '\n   ' + r.bad.join('\n   ') : ''}`); };
  const adm = (await (await fetch(`${BASE}/api/auth/admin-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adminPin: ADMIN_PIN }) })).json()).token;
  await fetch(`${BASE}/api/admin/reset`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${adm}` }, body: JSON.stringify({ scope: 'bookings', confirm: 'RESET' }) });
  await fetch(`${BASE}/api/admin/gate-setting`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${adm}` }, body: JSON.stringify({ required: true }) });
  const sum = await (await fetch(`${BASE}/api/admin/matrix`, { headers: { authorization: `Bearer ${adm}` } })).json();

  await p.goto(BASE); await run('login, parent');
  await p.click('role=tab[name="Teacher"]'); await run('login, teacher');
  await p.click('role=tab[name="Welcome desk"]'); await run('login, welcome desk');
  await p.click('role=tab[name="Office"]'); await run('login, office');
  await p.evaluate(() => localStorage.setItem('av_lang', 'te')); await p.goto(BASE); await run('login, Telugu');
  await p.evaluate(() => localStorage.setItem('av_lang', 'en'));

  await p.goto(BASE); await p.click('role=tab[name="Parent"]'); await p.fill('input.input--pin', '002102'); await p.click('text=Open my plan'); await p.waitForSelector('text=Live pass');
  // make sure this family has a plan, so the pass and the cancel button exist
  await p.evaluate(async () => {
    const tok = JSON.parse(localStorage.getItem('av_session')).token; const h = { 'content-type': 'application/json', authorization: `Bearer ${tok}` };
    const b = (await (await fetch('/api/bookings/bundles?window=MORNING', { headers: h })).json()).bundles[0];
    await fetch('/api/bookings/lock', { method: 'POST', headers: h, body: JSON.stringify({ steps: b.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }) => ({ studentId, teacherId, slotIndex, sequenceOrder })) }) });
  });
  await p.goto(BASE + '/pass'); await p.waitForSelector('text=Your live pass');
  await run('parent pass');
  await p.goto(BASE + '/book'); await p.waitForSelector('text=Cancel my plan'); await run('parent book, has a plan');
  await p.click('text=Cancel my plan'); await run('parent book, cancel question');
  await p.click('text=No, keep my plan');
  await p.click('text=Cancel my plan').catch(() => {}); await p.click('text=No, keep my plan').catch(() => {});
  await p.locator('.plan__head').first().click(); await run('parent book, a plan opened');

  // the pop-up and the just-opened plans: another UKG parent cancels while this one watches
  await p.goto(BASE + '/book'); await p.waitForSelector('text=Cancel my plan');
  const post = (path, tok, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
  const other = (await post('/api/auth/parent-login', null, { pin: '002301' })).token;
  const ob = (await (await fetch(BASE + '/api/bookings/bundles?window=MORNING', { headers: { authorization: `Bearer ${other}` } })).json()).bundles[0];
  await post('/api/bookings/lock', other, { steps: ob.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }) => ({ studentId, teacherId, slotIndex, sequenceOrder })) });
  await p.waitForTimeout(5200);
  await post('/api/bookings/cancel', other);
  await p.waitForSelector('.toast', { timeout: 12000 }); await run('pop-up on a parent screen');
  await p.waitForSelector('.plan--fresh', { timeout: 12000 }); await run('parent book, just-opened plans');

  // a live meeting, and the one-minute warning look
  const mine = (await (await fetch(BASE + '/api/family/pass', { headers: { authorization: `Bearer ${await p.evaluate(() => JSON.parse(localStorage.getItem('av_session')).token)}` } })).json()).bookings[0];
  const tdesk = sum.teachers.find((x) => x.id === mine.teacherId);
  const ttok = (await post('/api/auth/teacher-login', null, { teacherId: tdesk.id, deskPin: tdesk.deskPin })).token;
  // the welcome desk: register the family, and audit its screens
  const wpin = sum.gate.pin;
  const wtok = (await post('/api/auth/welcome-login', null, { pin: wpin })).token;
  await p.goto(BASE + '/pass'); await p.waitForSelector('text=Please register at the Welcome desk'); await run('parent pass, not registered yet');
  await post('/api/gate/checkin', wtok, { code: mine.studentId, reflection: true });
  await p.goto(BASE + '/pass'); await p.waitForSelector('text=Registered at the Welcome desk'); await run('parent pass, registered');
  await post(`/api/relay/${mine.id}/start`, ttok);
  await p.goto(BASE + '/pass'); await p.waitForSelector('.status--live'); await run('parent pass, meeting live');
  await p.evaluate(() => document.querySelector('.status--live').classList.add('status--warn')); await run('parent pass, one minute left');
  await post(`/api/relay/${mine.id}/complete`, ttok);

  const t = sum.teachers[0];
  await p.evaluate(([tok]) => { localStorage.setItem('av_session', JSON.stringify({ token: tok, role: 'welcome', label: 'Welcome desk' })); }, [wtok]);
  await p.goto(BASE + '/gate'); await p.waitForSelector('text=Register a family'); await run('welcome desk');
  await p.fill('input.input--pin', 'zzz'); await p.click('text=Register arrival'); await p.waitForSelector('.notice--error'); await run('welcome desk, unknown code');
  await p.evaluate(([tok, l]) => { localStorage.setItem('av_session', JSON.stringify({ token: tok, role: 'admin', label: l })); }, [adm, 'Office']);
  await p.goto(BASE + '/admin'); await p.waitForSelector('#newdate'); await run('office');
  await p.click('text=Show PINs'); await run('office, PINs shown');
  await p.goto(BASE + '/gate'); await p.waitForSelector('text=Arrived on campus'); await run('who has arrived, office');
  const tt = await (await fetch(`${BASE}/api/auth/teacher-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ teacherId: t.id, deskPin: t.deskPin }) })).json();
  await p.evaluate(([tok]) => { localStorage.setItem('av_session', JSON.stringify({ token: tok, role: 'teacher', label: 'Desk' })); }, [tt.token]);
  await p.goto(BASE + '/desk'); await p.waitForSelector('h1'); await run('teacher desk');
  await p.goto(BASE + '/gate'); await p.waitForSelector('text=Arrived on campus'); await run('who has arrived, teacher');
  await browser.close();
  console.log(fails ? `\n${fails} low-contrast texts of ${total}` : `\nAll ${total} texts pass`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
