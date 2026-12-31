// The Traffic tab's numbers (12/31, lib/traffic.js), from visits put in the
// test database at fixed times, with "now" fixed too (?at=): time split
// across hours, visitors counted once per bar, per day over several days,
// owners left out, the reader's time zone, and the older daily counts used
// only before the visit history's first full day.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, writeDb } from './helpers/api.js';

const at = (iso) => Date.parse(iso) / 1000;
const NOW = at('2026-06-15T12:30:00Z');

let server, as;
before(async () => {
  server = await startServer();
  as = apiFor(server);
  const db = writeDb(server);
  const visit = db.prepare('INSERT INTO visits (visitor, place, start, end, seconds, own) VALUES (?, ?, ?, ?, ?, ?)');
  const v = (visitor, place, from, to, own = 0) => visit.run(visitor, place, at(from), at(to), at(to) - at(from), own);
  // The history's first visit: its first full day, so the cutover, is June 11.
  v(1, 'corridors-2', '2026-06-10T08:00:00Z', '2026-06-10T08:01:00Z');
  v(400, 'corridors-1', '2026-06-14T13:00:00Z', '2026-06-14T13:10:00Z');
  v(100, 'corridors-1', '2026-06-15T10:00:00Z', '2026-06-15T10:10:00Z');
  v(100, 'corridors-1', '2026-06-15T11:00:00Z', '2026-06-15T11:05:00Z'); // the same visitor again
  v(200, 'corridors-1', '2026-06-15T10:30:00Z', '2026-06-15T11:30:00Z'); // across two hours
  v(300, 'corridors-1', '2026-06-15T10:00:00Z', '2026-06-15T10:10:00Z', 1); // the owner
  v(200, 'corridors-2', '2026-06-15T11:40:00Z', '2026-06-15T11:41:40Z');
  v(100, '_island', '2026-06-15T10:00:00Z', '2026-06-15T11:10:00Z');
  // Older daily counts: two days before the cutover, and one after it (left out).
  const old = db.prepare('INSERT INTO plot_visits (plot_id, day, visitors, seconds) VALUES (?, ?, ?, ?)');
  old.run('corridors-1', '2026-06-08', 3, 600);
  old.run('corridors-1', '2026-06-10', 2, 300);
  old.run('corridors-1', '2026-06-15', 99, 9999);
  db.close();
});
after(() => server.stop());

const get = async (url) => {
  const r = await as(null).get(`${url}${url.includes('?') ? '&' : '?'}at=${NOW}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test('the last 24 hours: different visitors and their time, owners left out', async () => {
  const { places } = await get('/api/traffic?range=24h');
  assert.deepEqual(places['corridors-1'], { seconds: 5100, visits: 3 });
  assert.deepEqual(places['corridors-2'], { seconds: 100, visits: 1 }, 'June 10 is out of the window');
  assert.deepEqual(places._shops, { seconds: 5200, visits: 3 }, 'visitor 200 counts once across two shops');
  assert.deepEqual(places._island, { seconds: 4200, visits: 1 });
});

test('30 days: visitors each day, added up, with the older counts before the cutover', async () => {
  const { places } = await get('/api/traffic?range=30d&tz=UTC');
  // History: June 14 {400}, June 15 {100, 200}. Older: 3 + 2 (June 15's 99 is after the cutover).
  assert.deepEqual(places['corridors-1'], { seconds: 5100 + 900, visits: 3 + 5, old: true });
  assert.deepEqual(places['corridors-2'], { seconds: 100, visits: 1 }, "June 10's visit is before the cutover");
  assert.deepEqual(places._shops, { seconds: 5200 + 900, visits: 3 + 5, old: true });
});

test('7 and 90 days: days added up the same way, older counts only inside the range', async () => {
  const week = (await get('/api/traffic?range=7d&tz=UTC')).places;
  // From June 9: June 10's older count is in, June 8's isn't.
  assert.deepEqual(week['corridors-1'], { seconds: 5100 + 300, visits: 3 + 2, old: true });
  const chart = await get('/api/traffic/corridors-1?range=90d&tz=UTC');
  assert.equal(chart.interval, 'day');
  assert.equal(chart.bars.length, 90);
});

test("hourly bars: a visit's time split across the hours it spans; visitors once per hour", async () => {
  const chart = await get('/api/traffic/corridors-1?range=24h&tz=UTC');
  assert.equal(chart.interval, 'hour');
  assert.equal(chart.bars.length, 24);
  const bar = (iso) => chart.bars.find((b) => b.t === at(iso));
  assert.deepEqual(bar('2026-06-15T10:00:00Z'), { t: at('2026-06-15T10:00:00Z'), seconds: 600 + 1800, visits: 2 });
  assert.deepEqual(bar('2026-06-15T11:00:00Z'), { t: at('2026-06-15T11:00:00Z'), seconds: 300 + 1800, visits: 2 });
  assert.deepEqual(bar('2026-06-14T13:00:00Z'), { t: at('2026-06-14T13:00:00Z'), seconds: 600, visits: 1 });
  assert.equal(chart.bars.reduce((n, b) => n + b.seconds, 0), 5100);
});

test("daily bars start at the reader's midnight; older days are marked", async () => {
  const chart = await get('/api/traffic/corridors-1?range=30d&tz=America/New_York');
  assert.equal(chart.interval, 'day');
  assert.equal(chart.bars.length, 30);
  assert.equal(chart.bars.at(-1).t, at('2026-06-15T04:00:00Z'), 'midnight in New York in June');
  assert.equal(chart.cutover, at('2026-06-11T00:00:00Z'));
  const june8 = chart.bars.find((b) => b.t === at('2026-06-08T04:00:00Z'));
  assert.deepEqual(june8, { t: june8.t, seconds: 600, visits: 3, old: true });
});

test('across daylight saving, every day still starts at midnight', async () => {
  const r = await as(null).get(`/api/traffic/corridors-1?range=30d&tz=America/New_York&at=${at('2026-11-10T12:00:00Z')}`);
  const starts = r.body.bars.map((b) => new Date(b.t * 1000).toISOString().slice(11, 13));
  assert.equal(starts[0], '04', 'October: four hours behind UTC');
  assert.equal(starts.at(-1), '05', 'November: five');
});

test('All starts at the oldest day; the whole market is a place', async () => {
  const chart = await get('/api/traffic/_shops?range=all&tz=UTC');
  assert.equal(chart.bars[0].t, at('2026-06-08T00:00:00Z'));
  assert.equal(chart.bars.find((b) => b.t === at('2026-06-15T00:00:00Z')).visits, 2, 'visitors 100 and 200, once each');
});

test('bad ranges, zones and plots are refused', async () => {
  assert.equal((await as(null).get('/api/traffic/corridors-1?range=1y')).status, 400);
  assert.equal((await as(null).get('/api/traffic?tz=Mars/Olympus')).status, 400);
  assert.equal((await as(null).get('/api/traffic/no-such-plot')).status, 404);
});
