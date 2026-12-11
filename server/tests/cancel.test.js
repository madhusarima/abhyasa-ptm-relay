import { describe, it, expect } from 'vitest';
import { freshDb } from './helpers.js';
import { findBundles } from '../src/services/bundleEngine.js';
import { lockBundle } from '../src/services/bookingService.js';
import { cancelPlan, eventsSince } from '../src/services/eventService.js';
import * as relay from '../src/services/relayService.js';

const steps = (b) => b.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }) => ({ studentId, teacherId, slotIndex, sequenceOrder }));
const ROWS = ['C1,Chitra,LKG,001,Lata,9111111103', 'C2,Chandu,UKG,021,Lata,9111111103', 'D9,Dev,LKG,001,Devi,9111111104', 'W1,Watcher,3rd,301,Wati,9111111106'];

describe('cancel my plan', () => {
  it('frees the times, posts one anonymous notice, and offers the times first to others', () => {
    const db = freshDb(ROWS);
    const mine = 'FAM-9111111103';
    lockBundle(db, mine, steps(findBundles(db, mine, 'MORNING')[0]));
    expect(db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE family_id = ?').get(mine).n).toBe(2);
    const mark = eventsSince(db, null, mine);
    expect(mark.events).toEqual([]);

    expect(cancelPlan(db, mine).cancelled).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE family_id = ?').get(mine).n).toBe(0);
    expect(() => cancelPlan(db, mine)).toThrow(/no plan/i);

    const seen = eventsSince(db, mark.latest, 'FAM-9111111106');
    expect(seen.events).toHaveLength(1);
    expect(seen.events[0]).toMatchObject({ kind: 'cancel', mine: false });
    expect(seen.events[0].freed).toHaveLength(2);
    expect(eventsSince(db, mark.latest, mine).events[0].mine).toBe(true);
    const raw = JSON.stringify(seen);
    for (const secret of ['Lata', 'Chitra', 'Chandu', mine, 'family']) expect(raw).not.toContain(secret);

    const other = 'FAM-9111111104';
    const plans = findBundles(db, other, 'MORNING');
    expect(plans[0].justOpened).toBe(true);
    expect(plans.length).toBeLessThanOrEqual(4);
    lockBundle(db, other, steps(plans[0]));
    expect(db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE family_id = ?').get(other).n).toBe(1);
  });

  it('refuses once a meeting has started', () => {
    const db = freshDb(ROWS);
    const fam = 'FAM-9111111104';
    lockBundle(db, fam, steps(findBundles(db, fam, 'MORNING')[0]));
    const b = db.prepare('SELECT id, teacher_id FROM bookings WHERE family_id = ?').get(fam);
    relay.startMeeting(db, b.id, b.teacher_id);
    expect(() => cancelPlan(db, fam)).toThrow(/already started/i);
  });

  it('changing a plan also announces the times it gave back', () => {
    const db = freshDb(ROWS);
    const fam = 'FAM-9111111104';
    const first = findBundles(db, fam, 'MORNING');
    lockBundle(db, fam, steps(first[0]));
    const mark = eventsSince(db, null, fam).latest;
    const next = findBundles(db, fam, 'MORNING').find((b) => b.bundleId !== first[0].bundleId);
    lockBundle(db, fam, steps(next));
    expect(eventsSince(db, mark, 'x').events).toHaveLength(1);
  });
});

describe('meeting date', () => {
  it('starts from the configured date, can be changed by the office, and refuses nonsense', async () => {
    const { setEventDate, getEventDate } = await import('../src/services/settingsService.js');
    const { cfg } = await import('./helpers.js');
    const db = freshDb(ROWS);
    expect(getEventDate(db, cfg)).toBe('2026-12-12');
    expect(setEventDate(db, '2026-11-19')).toBe('2026-11-19');
    expect(getEventDate(db, cfg)).toBe('2026-11-19');
    for (const bad of ['2026-02-30', 'tomorrow', '', '2026-13-01', '1999-01-01', null]) expect(() => setEventDate(db, bad)).toThrow(/real date/);
    expect(getEventDate(db, cfg)).toBe('2026-11-19');
  });
});
