// Activity and cost per bot: turns, time, tokens, cost (as the agent CLI reports it) and connector calls.
// Kept on the bot as running totals plus per-day buckets for the last 30 days.
import { store } from './store.js';

const DAYS_KEPT = 30;
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const blank = () => ({ turns: 0, seconds: 0, input: 0, output: 0, cost: 0, calls: 0, denied: 0 });

function add(into, d) {
  for (const [k, v] of Object.entries(d)) if (typeof v === 'number' && Number.isFinite(v)) into[k] = (into[k] || 0) + v;
}

export function record(botId, delta, { provider, at = Date.now() } = {}) {
  const bot = store.bot(botId);
  if (!bot) return null;
  const s = structuredClone(bot.stats || { totals: blank(), byProvider: {}, days: {} });
  add(s.totals, delta);
  const today = day(at);
  add((s.days[today] ||= blank()), delta);
  if (provider) add((s.byProvider[provider] ||= { calls: 0, denied: 0 }), { calls: delta.calls || 0, denied: delta.denied || 0 });
  if (delta.turns) s.lastTurnAt = new Date(at).toISOString();
  const keep = Object.keys(s.days).sort().slice(-DAYS_KEPT);
  s.days = Object.fromEntries(keep.map((k) => [k, s.days[k]]));
  return store.updateBot(botId, { stats: s });
}

// Crew-wide summary for the Activity view.
export function summary(days = 14, now = Date.now()) {
  const range = [...Array(days)].map((_, i) => day(now - (days - 1 - i) * 86400_000));
  const bots = store.bots().map((b) => {
    const s = b.stats || { totals: blank(), byProvider: {}, days: {} };
    const recent = blank();
    for (const d of range) if (s.days[d]) add(recent, s.days[d]);
    return {
      id: b.id,
      name: b.name,
      agent: b.agent,
      status: b.status,
      totals: { ...blank(), ...s.totals },
      recent,
      byProvider: s.byProvider || {},
      lastTurnAt: s.lastTurnAt || null,
      daily: range.map((d) => ({ day: d, ...blank(), ...(s.days[d] || {}) })),
    };
  });
  const totals = blank();
  for (const b of bots) add(totals, b.recent);
  return { days, range, totals, bots };
}
