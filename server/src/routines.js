// Routines: scheduled messages to a bot ("every weekday at 9, post the standup").
// They run on the server, which in real mode is the home Sprite, so they fire with your laptop closed.
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { existsSync } from 'node:fs';

export const KINDS = ['daily', 'weekdays', 'weekly', 'hourly'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Wall-clock parts of an instant in a time zone.
function partsIn(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  });
  const o = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, s: +o.second, dow: DAYS.indexOf(o.weekday.toLowerCase().slice(0, 3)) };
}
// UTC instant for a wall-clock time in a zone (handles DST by re-checking the offset).
export function zonedToUtc(y, m, d, h, min, tz) {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const offsetAt = (ms) => {
    const p = partsIn(ms, tz);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - ms;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t);
  return t;
}

export function validTz(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function normalizeSchedule(s = {}) {
  const kind = KINDS.includes(s.kind) ? s.kind : null;
  if (!kind) throw new Error('Pick how often it runs.');
  const tz = validTz(s.tz) ? s.tz : 'UTC';
  if (kind === 'hourly') {
    const every = Math.round(Number(s.every));
    if (!(every >= 1 && every <= 24)) throw new Error('Every 1 to 24 hours.');
    return { kind, every, tz };
  }
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s.time || ''));
  if (!m) throw new Error('Pick a time like 09:00.');
  const out = { kind, time: s.time, tz };
  if (kind === 'weekly') {
    const day = DAYS.indexOf(
      String(s.day || '')
        .toLowerCase()
        .slice(0, 3),
    );
    if (day < 0) throw new Error('Pick a day of the week.');
    out.day = DAYS[day];
  }
  return out;
}

// Next run strictly after `from` (ms).
export function nextRunAt(sched, from) {
  if (sched.kind === 'hourly') return from + sched.every * 3600_000 - (from % 60_000);
  const [hh, mm] = sched.time.split(':').map(Number);
  const today = partsIn(from, sched.tz);
  for (let i = 0; i < 9; i++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
    const t = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hh, mm, sched.tz);
    if (t <= from) continue;
    const dow = partsIn(t, sched.tz).dow;
    if (sched.kind === 'weekdays' && (dow === 0 || dow === 6)) continue;
    if (sched.kind === 'weekly' && DAYS[dow] !== sched.day) continue;
    return t;
  }
  throw new Error('could not schedule');
}

export function describe(sched) {
  if (sched.kind === 'hourly') return sched.every === 1 ? 'Every hour' : `Every ${sched.every} hours`;
  const at = `at ${sched.time}`;
  if (sched.kind === 'daily') return `Every day ${at}`;
  if (sched.kind === 'weekdays') return `Weekdays ${at}`;
  return `Every ${sched.day[0].toUpperCase() + sched.day.slice(1)} ${at}`;
}

export class Routines {
  constructor({ crew, store, now = () => Date.now() }) {
    this.crew = crew;
    this.store = store;
    this.now = now;
    this.timer = null;
    this.awake = null;
  }
  list(botId) {
    return this.store.bot(botId)?.routines || [];
  }
  save(botId, list) {
    this.store.updateBot(botId, { routines: list });
    this.crew.emitBot(this.store.bot(botId));
    this.keepAwake();
  }

  create(botId, body = {}) {
    if (!this.store.bot(botId)) throw new Error('No such bot');
    const prompt = String(body.prompt || '')
      .trim()
      .slice(0, 4000);
    if (!prompt) throw new Error('Say what the bot should do.');
    if (this.list(botId).length >= 20) throw new Error('A bot can have up to 20 routines.');
    const schedule = normalizeSchedule(body.schedule);
    const r = {
      id: randomUUID().slice(0, 8),
      name:
        String(body.name || '')
          .trim()
          .slice(0, 60) || prompt.slice(0, 40),
      prompt,
      schedule,
      enabled: true,
      created: this.now(),
      nextRun: nextRunAt(schedule, this.now()),
      lastRun: null,
    };
    this.save(botId, [...this.list(botId), r]);
    return r;
  }
  update(botId, rid, patch = {}) {
    const list = this.list(botId).map((r) => {
      if (r.id !== rid) return r;
      const n = { ...r };
      if ('enabled' in patch) n.enabled = !!patch.enabled;
      if (patch.prompt) n.prompt = String(patch.prompt).trim().slice(0, 4000);
      if (patch.name) n.name = String(patch.name).trim().slice(0, 60);
      if (patch.schedule) n.schedule = normalizeSchedule(patch.schedule);
      n.nextRun = nextRunAt(n.schedule, this.now());
      return n;
    });
    if (!list.some((r) => r.id === rid)) throw new Error('No such routine');
    this.save(botId, list);
    return list.find((r) => r.id === rid);
  }
  remove(botId, rid) {
    this.save(
      botId,
      this.list(botId).filter((r) => r.id !== rid),
    );
  }

  run(botId, rid, why = 'manual') {
    const r = this.list(botId).find((x) => x.id === rid);
    if (!r) throw new Error('No such routine');
    this.crew.send(botId, r.prompt, { routine: { id: r.id, name: r.name, why } });
    this.save(
      botId,
      this.list(botId).map((x) =>
        x.id === rid ? { ...x, lastRun: this.now(), ...(why === 'scheduled' ? { nextRun: nextRunAt(x.schedule, this.now()) } : {}) } : x,
      ),
    );
  }

  // Fires due routines. A run missed while the server was down fires once, then goes back on schedule.
  tick() {
    const now = this.now();
    for (const bot of this.store.bots()) {
      if (bot.status === 'error' || bot.status === 'provisioning') continue;
      for (const r of bot.routines || []) {
        if (r.enabled && r.nextRun && r.nextRun <= now) {
          try {
            this.run(bot.id, r.id, 'scheduled');
          } catch (e) {
            console.warn(`routine ${r.id}: ${e.message}`);
          }
        }
      }
    }
  }
  start() {
    this.timer = setInterval(() => this.tick(), 20_000);
    this.tick();
    this.keepAwake();
  }
  stop() {
    clearInterval(this.timer);
    clearInterval(this.awake);
  }

  // On a Sprite, an idle machine can be suspended. While any routine is on, hold a Sprite "task"
  // (local API at /.sprite/api.sock) so the home Sprite stays up to fire it.
  keepAwake() {
    const any = this.store.bots().some((b) => (b.routines || []).some((r) => r.enabled));
    clearInterval(this.awake);
    this.awake = null;
    if (!any || !existsSync('/.sprite/api.sock')) return;
    const ping = () => {
      const req = request(
        { socketPath: '/.sprite/api.sock', host: 'sprite', path: '/v1/tasks', method: 'PUT', headers: { 'Content-Type': 'application/json' } },
        (res) => res.resume(),
      );
      req.on('error', () => {});
      req.end(JSON.stringify({ name: 'spritecrew-routines', expire: '15m' }));
    };
    ping();
    this.awake = setInterval(ping, 5 * 60_000);
  }
}
