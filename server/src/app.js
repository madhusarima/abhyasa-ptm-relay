import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server as IoServer } from 'socket.io';
import { AppError } from './errors.js';
import { signToken, verifyToken, requireRole, limiter, safeEqual } from './auth.js';
import { WINDOWS, SLOT_MINUTES } from './domain/slots.js';
import { normalizeMobile, tenthPinFor } from './domain/normalize.js';
import { findBundles } from './services/bundleEngine.js';
import { lockBundle, bookingViews } from './services/bookingService.js';
import { cancelPlan, eventsSince } from './services/eventService.js';
import { getEventDate, setEventDate } from './services/settingsService.js';
import { gateCheckin, gateUndo, gateList, gateRequired, setGateRequired, welcomePin } from './services/gateService.js';
import { setLeave, addTeacher, removeGrade, renameDesk } from './services/staffService.js';
import { onLeaveIds } from './domain/roster.js';
import * as relay from './services/relayService.js';
import { importStudents } from './services/importService.js';
import { familyOverview, familyPass, teacherQueue, adminSummary, attendanceCsv } from './services/views.js';

const here = dirname(fileURLToPath(import.meta.url));

export function createApp(db, cfg) {
  const app = express();
  if (cfg.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const http = createServer(app);
  const io = new IoServer(http);
  const wrap = (fn) => (req, res, next) => { try { Promise.resolve(fn(req, res)).catch(next); } catch (e) { next(e); } };
  const parent = requireRole(cfg.sessionSecret, 'parent');
  const teacher = requireRole(cfg.sessionSecret, 'teacher');
  const admin = requireRole(cfg.sessionSecret, 'admin');
  const welcome = requireRole(cfg.sessionSecret, 'welcome');
  const anyStaffOrParent = requireRole(cfg.sessionSecret, 'parent', 'teacher', 'admin', 'welcome');

  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use(express.json({ limit: '100kb' }));
  app.use(express.text({ type: 'text/csv', limit: '2mb' }));

  // ---- realtime ----
  io.use((socket, next) => {
    const t = verifyToken(socket.handshake.auth?.token, cfg.sessionSecret);
    if (!t) return next(new Error('UNAUTHENTICATED'));
    socket.data.auth = t;
    next();
  });
  io.on('connection', (socket) => {
    const t = socket.data.auth;
    if (t.role === 'parent') { socket.join(`family:${t.familyId}`); socket.join('parents'); }
    if (t.role === 'teacher') socket.join(`teacher:${t.teacherId}`);
    if (t.role === 'admin') socket.join('admin:global');
    socket.emit('hello', { serverNowMs: Date.now() });
  });
  const touchSlots = (changed) => {
    io.to('admin:global').to('parents').emit('matrix:changed', { slots: changed, serverNowMs: Date.now() });
    for (const teacherId of new Set(changed.map((c) => c.teacherId))) io.to(`teacher:${teacherId}`).emit('queue:shifted', { serverNowMs: Date.now() });
  };
  const announce = (b) => {
    const payload = { booking: b, serverNowMs: Date.now() };
    io.to(`family:${b.familyId}`).to(`teacher:${b.teacherId}`).to('admin:global').emit('relay:updated', payload);
    const waiting = db.prepare("SELECT DISTINCT family_id FROM bookings WHERE teacher_id = ? AND status = 'PENDING'").all(b.teacherId);
    for (const w of waiting) io.to(`family:${w.family_id}`).emit('queue:shifted', { serverNowMs: Date.now() });
  };

  // ---- public ----
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/config', (_req, res) =>
    res.json({
      eventDate: getEventDate(db, cfg), durationSec: cfg.slotDurationSec, slotMinutes: SLOT_MINUTES,
      windows: { MORNING: '09:00 AM to 12:00 PM', AFTERNOON: '01:00 PM to 03:00 PM' }, serverNowMs: Date.now(),
    }));
  app.get('/api/teachers/public', (_req, res) =>
    res.json({ teachers: db.prepare('SELECT id, name, desk_label AS deskLabel FROM teachers ORDER BY id').all().filter((t) => !onLeaveIds(db).includes(t.id)) }));

  const pinLimit = limiter(30, 5 * 60 * 1000);
  const staffLimit = limiter(10, 5 * 60 * 1000);

  app.post('/api/auth/parent-login', pinLimit, wrap((req, res) => {
    const pin = String(req.body?.pin ?? '').trim();
    if (!/^\d{6}$/.test(pin)) throw new AppError(401, 'INVALID_PIN', 'The PIN is 6 digits.');
    let fams = [...new Set([
      ...db.prepare('SELECT family_id FROM students WHERE login_pin = ?').all(pin).map((r) => r.family_id),
      ...db.prepare("SELECT id, family_id, mobile_number FROM students WHERE grade = '10th'").all().filter((s) => tenthPinFor(s) === pin).map((s) => s.family_id),
    ])];
    if (fams.length > 1) {
      const mobile = normalizeMobile(req.body?.mobileNumber);
      if (!mobile) throw new AppError(409, 'PIN_COLLISION_REQUIRE_MOBILE', 'Please also enter your 10-digit mobile number.');
      fams = fams.filter((f) => f === `FAM-${mobile}`);
    }
    if (fams.length !== 1) throw new AppError(401, 'INVALID_PIN', 'That PIN does not match any child. Check it and try again.');
    const family = familyOverview(db, fams[0]);
    res.json({ token: signToken({ role: 'parent', familyId: family.id }, cfg.sessionSecret), family, serverNowMs: Date.now() });
  }));

  app.post('/api/auth/teacher-login', staffLimit, wrap((req, res) => {
    const t = db.prepare('SELECT id, name, desk_label AS deskLabel, desk_pin FROM teachers WHERE id = ?').get(String(req.body?.teacherId ?? ''));
    if (!t || !safeEqual(t.desk_pin, String(req.body?.deskPin ?? ''))) throw new AppError(401, 'INVALID_PIN', 'Wrong desk PIN.');
    res.json({ token: signToken({ role: 'teacher', teacherId: t.id }, cfg.sessionSecret), teacher: { id: t.id, name: t.name, deskLabel: t.deskLabel } });
  }));

  app.post('/api/auth/admin-login', staffLimit, wrap((req, res) => {
    if (!safeEqual(cfg.adminPin, String(req.body?.adminPin ?? ''))) throw new AppError(401, 'INVALID_PIN', 'Wrong admin PIN.');
    res.json({ token: signToken({ role: 'admin' }, cfg.sessionSecret, 12 * 3600 * 1000) });
  }));

  app.post('/api/auth/welcome-login', staffLimit, wrap((req, res) => {
    if (!safeEqual(welcomePin(db), String(req.body?.pin ?? ''))) throw new AppError(401, 'INVALID_PIN', 'Wrong welcome desk PIN.');
    res.json({ token: signToken({ role: 'welcome' }, cfg.sessionSecret, 12 * 3600 * 1000) });
  }));

  // ---- parent ----
  app.get('/api/family/overview', parent, wrap((req, res) => res.json({ ...familyOverview(db, req.auth.familyId), serverNowMs: Date.now() })));
  app.get('/api/family/pass', parent, wrap((req, res) => res.json(familyPass(db, req.auth.familyId, cfg))));
  app.get('/api/bookings/bundles', parent, wrap((req, res) => {
    const win = String(req.query.window ?? '').toUpperCase();
    if (!WINDOWS[win]) throw new AppError(400, 'BAD_WINDOW', 'Choose MORNING or AFTERNOON.');
    res.json({ bundles: findBundles(db, req.auth.familyId, win), serverNowMs: Date.now() });
  }));
  app.post('/api/bookings/lock', parent, wrap((req, res) => {
    const { bookings, changed } = lockBundle(db, req.auth.familyId, req.body?.steps);
    touchSlots(changed);
    res.status(201).json({ bookings, serverNowMs: Date.now() });
  }));

  app.post('/api/bookings/cancel', parent, wrap((req, res) => {
    const { cancelled, changed } = cancelPlan(db, req.auth.familyId);
    touchSlots(changed);
    res.json({ cancelled, serverNowMs: Date.now() });
  }));

  // ---- notice board: every signed-in screen asks this every few seconds ----
  const anyRole = (req, res, next) => {
    const t = verifyToken((req.get('x-auth-token') || (req.get('authorization') || '').replace(/^Bearer /, '')) || '', cfg.sessionSecret);
    if (!t) return res.status(401).json({ code: 'UNAUTHENTICATED', message: 'Please sign in again.' });
    req.auth = t; next();
  };
  app.get('/api/events', anyRole, wrap((req, res) => {
    const since = /^\d+$/.test(String(req.query.since ?? '')) ? Number(req.query.since) : null;
    res.json({ ...eventsSince(db, since, req.auth.role === 'parent' ? req.auth.familyId : null), serverNowMs: Date.now() });
  }));

  // ---- welcome desk: everyone signed in may look; only the welcome desk may register ----
  app.get('/api/gate/list', anyStaffOrParent, wrap((req, res) => res.json(gateList(db, req.auth.role !== 'parent'))));
  app.post('/api/gate/checkin', welcome, wrap((req, res) => res.status(201).json(gateCheckin(db, req.body?.code, req.body?.reflection !== false))));
  app.post('/api/gate/undo', welcome, wrap((req, res) => res.json(gateUndo(db, req.body?.code))));

  // ---- teacher ----
  app.get('/api/teacher/queue', teacher, wrap((req, res) => res.json(teacherQueue(db, req.auth.teacherId, cfg))));
  app.post('/api/teacher/pause', teacher, wrap((req, res) => {
    const isPaused = req.body?.isPaused ? 1 : 0;
    db.prepare('UPDATE teachers SET is_paused = ? WHERE id = ?').run(isPaused, req.auth.teacherId);
    io.to('parents').to('admin:global').emit('teacher:paused', { teacherId: req.auth.teacherId, isPaused: !!isPaused });
    io.to(`teacher:${req.auth.teacherId}`).emit('queue:shifted', { serverNowMs: Date.now() });
    res.json({ isPaused: !!isPaused });
  }));
  const action = { start: relay.startMeeting, complete: relay.completeMeeting, skip: relay.skipMeeting, requeue: relay.requeueMeeting, revert: relay.revertStart };
  app.post('/api/relay/:id/:action', teacher, wrap((req, res) => {
    const fn = action[req.params.action];
    if (!fn) throw new AppError(404, 'NOT_FOUND', 'Unknown action.');
    const booking = fn(db, req.params.id, req.auth.teacherId);
    announce(booking);
    res.json({ booking, serverNowMs: Date.now() });
  }));

  // ---- admin ----
  app.get('/api/admin/matrix', admin, wrap((_req, res) => res.json(adminSummary(db, cfg))));
  app.post('/api/admin/import-students', admin, wrap((req, res) => {
    if (typeof req.body !== 'string') throw new AppError(400, 'BAD_FILE', 'Send the roster as a CSV file.');
    const result = importStudents(db, req.body);
    io.to('admin:global').emit('matrix:changed', { slots: [], serverNowMs: Date.now() });
    res.json(result);
  }));
  app.post('/api/admin/event-date', admin, wrap((req, res) => res.json({ eventDate: setEventDate(db, req.body?.eventDate) })));
  app.post('/api/admin/teacher-leave', admin, wrap((req, res) => res.json(setLeave(db, String(req.body?.teacherId ?? ''), !!req.body?.onLeave))));
  app.post('/api/admin/teacher-rename', admin, wrap((req, res) => res.json(renameDesk(db, String(req.body?.teacherId ?? ''), req.body?.name, req.body?.subject))));
  app.post('/api/admin/teachers', admin, wrap((req, res) => res.status(201).json(addTeacher(db, req.body))));
  app.post('/api/admin/remove-grade', admin, wrap((req, res) => res.json(removeGrade(db, String(req.body?.grade ?? '')))));
  app.post('/api/admin/gate-setting', admin, wrap((req, res) => { setGateRequired(db, !!req.body?.required); res.json({ required: gateRequired(db) }); }));
  app.post('/api/admin/reset', admin, wrap((req, res) => {
    if (req.body?.confirm !== 'RESET') throw new AppError(400, 'CONFIRM_NEEDED', 'Type RESET to confirm.');
    db.transaction(() => {
      db.prepare('DELETE FROM bookings').run();
      db.prepare('DELETE FROM events').run();
      db.prepare('DELETE FROM arrivals').run();
      if (req.body?.scope === 'all') { db.prepare('DELETE FROM students').run(); db.prepare('DELETE FROM families').run(); }
    })();
    io.to('admin:global').to('parents').emit('matrix:changed', { slots: [], serverNowMs: Date.now() });
    res.json({ ok: true });
  }));
  app.get('/api/admin/export-csv', admin, wrap((_req, res) => {
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="Abhyasa_Vidyalayam_PTM_${getEventDate(db, cfg)}_Attendance.csv"` });
    res.send('﻿' + attendanceCsv(db, cfg));
  }));

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Not found.')));

  // ---- built client ----
  const dist = resolve(here, '../../client/dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) return res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
    if (err?.type === 'entity.too.large') return res.status(413).json({ code: 'TOO_BIG', message: 'That file is too large.' });
    if (err instanceof SyntaxError) return res.status(400).json({ code: 'BAD_JSON', message: 'Bad request.' });
    console.error(err);
    res.status(500).json({ code: 'SERVER_ERROR', message: 'Something went wrong on the server.' });
  });

  return { app, http, io, bookingViews };
}
