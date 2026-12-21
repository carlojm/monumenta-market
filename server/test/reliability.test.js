// The reliability score (12/21): the last five reports that say something,
// the newest counting most, older ones fading, weekly-update locks skipped
// for shops that lock then.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reliability, reportValue } from '../lib/reliability.js';

const NOW = new Date('2026-12-20T12:00:00Z');
const ago = (days) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
const r = (activity, lock, days) => ({ activity, lock, created_at: ago(days) });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} is not about ${b}`);

test('what each report says', () => {
  assert.equal(reportValue({ activity: 'active', lock: 'unlocked' }), 1);
  assert.equal(reportValue({ activity: 'active', lock: 'locked' }), 0.5);
  assert.equal(reportValue({ activity: 'wip', lock: 'locked' }), 0.25);
  assert.equal(reportValue({ activity: 'inactive', lock: 'unlocked' }), 0);
  assert.equal(reportValue({ activity: 'unclear', lock: 'locked' }), null);
  assert.equal(reportValue({ activity: null, lock: 'unlocked' }), 1);
});

test('forgiving: the newest counts most', () => {
  assert.equal(reliability([], null, NOW), null);
  assert.equal(reliability([r('unclear', 'locked', 1)], null, NOW), null, 'only unclear: no score');
  assert.equal(reliability([r('active', 'unlocked', 1), r('active', 'unlocked', 2)], null, NOW), 1);
  // Reports a day apart (age barely matters): about the plain halving.
  const fresh = reliability([r('active', 'unlocked', 0), ...[1, 2, 3, 4].map((d) => r('inactive', 'locked', d))], null, NOW);
  assert.ok(fresh > 0.45 && fresh < 0.6, `one good after four bad: ${fresh}`);
  const dip = reliability([r('inactive', 'locked', 0), ...[1, 2, 3, 4].map((d) => r('active', 'unlocked', d))], null, NOW);
  assert.ok(dip > 0.4 && dip < 0.55, `one bad after four good: ${dip}`);
  near(reliability([r('unclear', null, 0), r('active', 'unlocked', 0)], null, NOW), 1, 'unclear is skipped');
});

test('after a long gap, the newer reports count for far more', () => {
  const s = reliability([r('active', 'unlocked', 1), r('inactive', 'locked', 60), r('inactive', 'locked', 61)], null, NOW);
  assert.ok(s > 0.9, `${s}`);
});

test('a locked report in the day after weekly update is skipped for a shop that locks then', () => {
  // Wednesday 16 December 2026, 11pm Eastern = 04:00 UTC on the 17th.
  const inWindow = { activity: 'active', lock: 'locked', created_at: '2026-12-17 10:00:00' };
  const later = { activity: 'active', lock: 'unlocked', created_at: '2026-12-15 10:00:00' };
  assert.equal(reliability([inWindow, later], 'yes', NOW), 1, 'skipped');
  assert.ok(reliability([inWindow, later], null, NOW) < 1, 'counted when unknown');
  const outside = { ...inWindow, created_at: '2026-12-18 10:00:00' };
  assert.ok(reliability([outside, later], 'yes', NOW) < 1, 'counted after the window');
});
