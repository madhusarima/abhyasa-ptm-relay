import { describe, it, expect } from 'vitest';
import { freshDb, cfg } from './helpers.js';
import { findBundles } from '../src/services/bundleEngine.js';
import { lockBundle } from '../src/services/bookingService.js';
import * as relay from '../src/services/relayService.js';
import { familyPass, teacherQueue } from '../src/services/views.js';
import { isBuffer } from '../src/domain/slots.js';

const wingOf = (g) => (['LKG', 'UKG'].includes(g) ? 0 : ['1st', '2nd', '3rd', '4th', '5th'].includes(g) ? 1 : 2);

describe('bundle engine', () => {
  it('never uses buffer slots and is gap-free inside a wing', () => {
    const db = freshDb(['A1,Dev,6th,601,P,9440579922']);
    for (const win of ['MORNING', 'AFTERNOON']) {
      const bundles = findBundles(db, 'FAM-9440579922', win);
      expect(bundles.length).toBeGreaterThan(0);
      for (const b of bundles) {
        expect(b.steps).toHaveLength(7);
        for (const s of b.steps) expect(isBuffer(s.slotIndex)).toBe(false);
        const slots = b.steps.map((s) => s.slotIndex);
        slots.slice(1).forEach((s, i) => {
          const skipped = [...Array(s - slots[i] - 1)].map((_, k) => slots[i] + 1 + k);
          expect(skipped.every(isBuffer)).toBe(true);
        });
      }
    }
  });
  it('leaves at least one slot between wings for siblings', () => {
    const db = freshDb(['A1,Aarav,3rd,301,P,9848011223', 'A2,Ananya,8th,802,P,9848011223']);
    const bundles = findBundles(db, 'FAM-9848011223', 'MORNING');
    expect(bundles.length).toBeGreaterThan(0);
    for (const b of bundles) {
      expect(b.totalDesks).toBe(12);
      const s = b.steps;
      for (let i = 1; i < s.length; i++) if (wingOf(s[i].grade) !== wingOf(s[i - 1].grade)) expect(s[i].slotIndex - s[i - 1].slotIndex).toBeGreaterThanOrEqual(2);
    }
  });
  it('routes around desks that are already taken', () => {
    const db = freshDb(['A1,One,3rd,301,P,9000000001', 'B1,Two,3rd,301,Q,9000000002']);
    const first = findBundles(db, 'FAM-9000000001', 'MORNING')[0];
    lockBundle(db, 'FAM-9000000001', first.steps);
    for (const b of findBundles(db, 'FAM-9000000002', 'MORNING')) {
      for (const s of b.steps) {
        const clash = first.steps.find((f) => f.teacherId === s.teacherId && f.slotIndex === s.slotIndex);
        expect(clash).toBeUndefined();
      }
    }
  });
});

describe('atomic locking', () => {
  it('20 families race for one start slot: exactly 1 wins, no orphan rows', () => {
    const rows = Array.from({ length: 20 }, (_, i) => `S${i},Kid${i},UKG,002,P${i},90000000${String(i).padStart(2, '0')}`);
    const db = freshDb(rows);
    const plan = findBundles(db, 'FAM-9000000000', 'MORNING')[0].steps;
    const results = Array.from({ length: 20 }, (_, i) => {
      const fam = `FAM-90000000${String(i).padStart(2, '0')}`;
      const steps = plan.map((s) => ({ ...s, studentId: `S${i}` }));
      try { lockBundle(db, fam, steps); return 201; } catch (e) { return e.code === 'SLOT_TAKEN' ? 409 : `other:${e.code}`; }
    });
    expect(results.filter((r) => r === 201)).toHaveLength(1);
    expect(results.filter((r) => r === 409)).toHaveLength(19);
    expect(db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n).toBe(1);
  });
  it('rolls back a bundle if any one slot clashes', () => {
    const db = freshDb(['A1,One,3rd,301,P,9000000001', 'B1,Two,3rd,301,Q,9000000002']);
    const a = findBundles(db, 'FAM-9000000001', 'MORNING')[0].steps;
    lockBundle(db, 'FAM-9000000001', a);
    const mine = findBundles(db, 'FAM-9000000002', 'MORNING')[0].steps.map((s) => ({ ...s }));
    mine[mine.length - 1] = { ...mine[mine.length - 1], teacherId: a[3].teacherId, slotIndex: a[3].slotIndex };
    mine[mine.length - 1].slotIndex = a[3].slotIndex;
    expect(() => lockBundle(db, 'FAM-9000000002', mine)).toThrow();
    expect(db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE family_id = 'FAM-9000000002'").get().n).toBe(0);
  });
  it('re-booking replaces the earlier pending plan', () => {
    const db = freshDb(['A1,One,UKG,002,P,9000000001']);
    const [b1, b2] = findBundles(db, 'FAM-9000000001', 'MORNING');
    lockBundle(db, 'FAM-9000000001', b1.steps);
    lockBundle(db, 'FAM-9000000001', b2.steps);
    expect(db.prepare('SELECT slot_index FROM bookings').all()).toEqual([{ slot_index: b2.steps[0].slotIndex }]);
  });
});

describe('live relay', () => {
  function setup() {
    const db = freshDb(['A1,One,3rd,301,P,9000000001']);
    const { bookings } = lockBundle(db, 'FAM-9000000001', findBundles(db, 'FAM-9000000001', 'MORNING')[0].steps);
    return { db, bookings };
  }
  it('records attendance only on Start, one desk at a time per family', () => {
    const { db, bookings } = setup();
    expect(bookings.every((b) => b.attendance === 'ABSENT')).toBe(true);
    const [b1, b2] = bookings;
    const started = relay.startMeeting(db, b1.id, b1.teacherId, 1000);
    expect(started).toMatchObject({ status: 'IN_PROGRESS', attendance: 'PRESENT', startedAtMs: 1000 });
    expect(() => relay.startMeeting(db, b2.id, b2.teacherId)).toThrow(/with .* right now/);
    const q = teacherQueue(db, b2.teacherId, cfg, 2000);
    expect(q.queue[0].busyAt.teacherName).toBe(b1.teacherName);
    expect(familyPass(db, 'FAM-9000000001', cfg, 1000 + 100_000).live.id).toBe(b1.id);
    expect(familyPass(db, 'FAM-9000000001', cfg, 1000 + 100_000).waitSec).toBe(200 + 60);
    relay.completeMeeting(db, b1.id, b1.teacherId, 5000);
    expect(relay.startMeeting(db, b2.id, b2.teacherId, 6000).status).toBe('IN_PROGRESS');
  });
  it('blocks another desk from acting on a meeting, and supports skip, requeue and undo', () => {
    const { db, bookings } = setup();
    const [b1, b2] = bookings;
    expect(() => relay.startMeeting(db, b1.id, b2.teacherId)).toThrow(/another desk/);
    expect(relay.skipMeeting(db, b1.id, b1.teacherId).status).toBe('SKIPPED');
    expect(relay.requeueMeeting(db, b1.id, b1.teacherId).status).toBe('PENDING');
    relay.startMeeting(db, b1.id, b1.teacherId);
    expect(relay.revertStart(db, b1.id, b1.teacherId)).toMatchObject({ status: 'PENDING', attendance: 'ABSENT', startedAtMs: null });
  });
  it('unlocks the gate pass only after every desk', () => {
    const { db, bookings } = setup();
    let t = 1000;
    for (const [i, b] of bookings.entries()) {
      expect(familyPass(db, 'FAM-9000000001', cfg).gatePassId).toBeNull();
      relay.startMeeting(db, b.id, b.teacherId, (t += 1000));
      relay.completeMeeting(db, b.id, b.teacherId, (t += 1000));
      if (i === bookings.length - 1) expect(familyPass(db, 'FAM-9000000001', cfg).gatePassId).toBe('PASS-AV-20261110-9000000001');
    }
  });
});
