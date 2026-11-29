import { clock, dayLong, when } from './time.js';

// The time on a message, with the full date on hover.
export function Stamp({ ts }) {
  return (
    <time className="stamp" dateTime={new Date(ts).toISOString()} title={when(ts)}>
      {clock(ts)}
    </time>
  );
}

// A divider whenever the day changes, in the crew time zone.
export function withDays(list) {
  const out = [];
  let last = '';
  for (const g of list) {
    const ts = g.steps ? g.steps[0].ts : g.ts;
    if (ts) {
      const d = dayLong(ts);
      if (d !== last) {
        out.push({ day: d, key: `day-${ts}` });
        last = d;
      }
    }
    out.push(g);
  }
  return out;
}

export function DayDivider({ day }) {
  return (
    <div className="day-divider" role="separator" aria-label={day}>
      <span>{day}</span>
    </div>
  );
}
