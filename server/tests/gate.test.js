import { describe, it, expect } from 'vitest';
import { freshDb, cfg } from './helpers.js';
import { findBundles } from '../src/services/bundleEngine.js';
import { lockBundle } from '../src/services/bookingService.js';
import * as relay from '../src/services/relayService.js';
import { gateCheckin, gateUndo, gateList, familyGate, setGateRequired, welcomePin } from '../src/services/gateService.js';
import { teacherQueue, adminSummary } from '../src/services/views.js';

const steps = (b) => b.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }) => ({ studentId, teacherId, slotIndex, sequenceOrder }));
const ROWS = ['H1,Hari,LKG,001,Hema,9111111105', 'H2,Harsha,UKG,021,Hema,9111111105'];

describe('welcome desk', () => {
  it('blocks meetings until the family is registered, then lets them start', () => {
    const db = freshDb(ROWS);
    setGateRequired(db, true);
    const fid = 'FAM-9111111105';
    lockBundle(db, fid, steps(findBundles(db, fid, 'MORNING')[0]));
    const b = db.prepare("SELECT id, teacher_id FROM bookings WHERE family_id = ? ORDER BY sequence_order").get(fid);
    expect(() => relay.startMeeting(db, b.id, b.teacher_id)).toThrow(/welcome desk/i);
    expect(familyGate(db, fid)).toMatchObject({ required: true, arrived: false });
    expect(() => gateCheckin(db, 'NOPE')).toThrow(/No student/);
    const r = gateCheckin(db, 'h2', true);   // a sibling's code, any letter case
    expect(r.already).toBe(false);
    expect(r.children.map((c) => c.name)).toEqual(['Hari', 'Harsha']);
    expect(gateCheckin(db, 'H1', false).already).toBe(true);
    expect(db.prepare('SELECT COUNT(*) AS n FROM arrivals').get().n).toBe(1);
    const q = teacherQueue(db, b.teacher_id, cfg);
    expect(q.gateRequired).toBe(true);
    expect(q.queue[0]).toMatchObject({ arrived: true, reflection: true });
    expect(relay.startMeeting(db, b.id, b.teacher_id).status).toBe('IN_PROGRESS');
    expect(() => gateUndo(db, 'H1')).toThrow(/already started/);
  });

  it('parents get counts only; staff get names; undo works before a meeting', () => {
    const db = freshDb(ROWS);
    gateCheckin(db, 'H1');
    expect(JSON.stringify(gateList(db, false))).not.toMatch(/Hema|Hari/);
    expect(gateList(db, true).entries[0].parentName).toBe('Hema');
    gateUndo(db, 'H1');
    expect(gateList(db, true).arrived).toBe(0);
  });

  it('can be switched off, and the office can see the welcome PIN', () => {
    const db = freshDb(ROWS);
    expect(welcomePin(db)).toMatch(/^\d{4}$/);
    expect(adminSummary(db, cfg).gate.pin).toBe(welcomePin(db));
    setGateRequired(db, true);
    expect(adminSummary(db, cfg).gate.required).toBe(true);
    setGateRequired(db, false);
    expect(adminSummary(db, cfg).gate.required).toBe(false);
  });
});
