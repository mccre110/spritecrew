import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRunAt, normalizeSchedule, zonedToUtc, describe, Routines } from '../src/routines.js';

const LA = 'America/Los_Angeles';
const iso = (ms) => new Date(ms).toISOString();

test('zonedToUtc handles both sides of a DST change', () => {
  assert.equal(iso(zonedToUtc(2026, 7, 1, 9, 0, LA)), '2026-07-01T16:00:00.000Z'); // PDT, UTC-7
  assert.equal(iso(zonedToUtc(2026, 12, 1, 9, 0, LA)), '2026-12-01T17:00:00.000Z'); // PST, UTC-8
});

test('daily runs later today, or tomorrow once the time has passed', () => {
  const s = normalizeSchedule({ kind: 'daily', time: '09:00', tz: LA });
  assert.equal(iso(nextRunAt(s, Date.parse('2026-11-27T15:00:00Z'))), '2026-11-27T17:00:00.000Z'); // 7am PST -> 9am
  assert.equal(iso(nextRunAt(s, Date.parse('2026-11-27T17:00:00Z'))), '2026-11-28T17:00:00.000Z'); // exactly 9am -> tomorrow
});

test('daily keeps 9am local across the November DST change', () => {
  const s = normalizeSchedule({ kind: 'daily', time: '09:00', tz: LA });
  assert.equal(iso(nextRunAt(s, Date.parse('2026-10-31T17:00:00Z'))), '2026-11-01T17:00:00.000Z'); // Nov 1 is PST
});

test('weekdays skip the weekend', () => {
  const s = normalizeSchedule({ kind: 'weekdays', time: '09:00', tz: LA });
  // Friday Nov 27 2026, 10am PST -> Monday Nov 30
  assert.equal(iso(nextRunAt(s, Date.parse('2026-11-27T18:00:00Z'))), '2026-11-30T17:00:00.000Z');
});

test('weekly lands on the chosen day', () => {
  const s = normalizeSchedule({ kind: 'weekly', time: '16:30', day: 'Wednesday', tz: LA });
  assert.equal(s.day, 'wed');
  assert.equal(iso(nextRunAt(s, Date.parse('2026-11-27T18:00:00Z'))), '2026-12-03T00:30:00.000Z'); // Wed Dec 2, 4:30pm PST
});

test('hourly counts from now on the minute', () => {
  const s = normalizeSchedule({ kind: 'hourly', every: 4 });
  assert.equal(iso(nextRunAt(s, Date.parse('2026-11-27T18:00:42Z'))), '2026-11-27T22:00:00.000Z');
});

test('normalizeSchedule rejects bad input and defaults the zone', () => {
  assert.throws(() => normalizeSchedule({ kind: 'monthly' }), /how often/);
  assert.throws(() => normalizeSchedule({ kind: 'daily', time: '25:00' }), /time/);
  assert.throws(() => normalizeSchedule({ kind: 'daily', time: '9:00' }), /time/);
  assert.throws(() => normalizeSchedule({ kind: 'weekly', time: '09:00', day: 'funday' }), /day/);
  assert.throws(() => normalizeSchedule({ kind: 'hourly', every: 0 }), /1 to 24/);
  assert.equal(normalizeSchedule({ kind: 'daily', time: '09:00', tz: 'Not/AZone' }).tz, 'UTC');
  assert.equal(describe(normalizeSchedule({ kind: 'weekdays', time: '09:00' })), 'Weekdays at 09:00');
});

function fakes(start) {
  let now = start;
  const bots = new Map([['b', { id: 'b', status: 'idle', routines: [] }]]);
  const store = { bot: (id) => bots.get(id), bots: () => [...bots.values()], updateBot: (id, p) => Object.assign(bots.get(id), p) };
  const sent = [];
  const crew = { send: (id, text, meta) => sent.push({ id, text, meta }), emitBot() {} };
  return {
    r: new Routines({ crew, store, now: () => now }),
    sent,
    store,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('tick fires a due routine once and reschedules it', () => {
  const t0 = Date.parse('2026-11-27T16:59:00Z');
  const { r, sent, store, advance } = fakes(t0);
  const made = r.create('b', { prompt: 'post standup', schedule: { kind: 'daily', time: '09:00', tz: LA } });
  assert.equal(iso(made.nextRun), '2026-11-27T17:00:00.000Z');
  r.tick();
  assert.equal(sent.length, 0);
  advance(90_000);
  r.tick();
  r.tick();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].meta.routine, { id: made.id, name: 'post standup', why: 'scheduled' });
  assert.equal(iso(store.bot('b').routines[0].nextRun), '2026-11-28T17:00:00.000Z');
});

test('a run missed while down fires once, then goes back on schedule', () => {
  const { r, sent, store, advance } = fakes(Date.parse('2026-11-27T16:00:00Z'));
  r.create('b', { prompt: 'x', schedule: { kind: 'daily', time: '09:00', tz: LA } });
  advance(3 * 86400_000);
  r.tick();
  r.tick();
  assert.equal(sent.length, 1);
  assert.ok(store.bot('b').routines[0].nextRun > Date.parse('2026-11-30T16:00:00Z'));
});

test('paused routines, busy-provisioning bots and limits', () => {
  const { r, sent, store, advance } = fakes(Date.parse('2026-11-27T16:00:00Z'));
  const a = r.create('b', { prompt: 'x', schedule: { kind: 'hourly', every: 1 } });
  r.update('b', a.id, { enabled: false });
  advance(2 * 3600_000);
  r.tick();
  assert.equal(sent.length, 0);
  r.update('b', a.id, { enabled: true });
  store.bot('b').status = 'provisioning';
  advance(2 * 3600_000);
  r.tick();
  assert.equal(sent.length, 0);
  r.run('b', a.id); // Run now still works
  assert.equal(sent[0].meta.routine.why, 'manual');
  assert.throws(() => r.create('b', { prompt: '  ', schedule: { kind: 'hourly', every: 1 } }), /what the bot/);
  for (let i = 1; i < 20; i++) r.create('b', { prompt: `p${i}`, schedule: { kind: 'hourly', every: 1 } });
  assert.throws(() => r.create('b', { prompt: 'one more', schedule: { kind: 'hourly', every: 1 } }), /20/);
  r.remove('b', a.id);
  assert.equal(r.list('b').length, 19);
  assert.throws(() => r.run('b', a.id), /No such routine/);
});
