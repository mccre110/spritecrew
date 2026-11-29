import { useEffect, useState } from 'react';
import { api } from './api.js';

const n = (x) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}k` : String(x || 0));
const usd = (x) => (x ? `$${x < 0.01 ? x.toFixed(4) : x < 1 ? x.toFixed(3) : x.toFixed(2)}` : '—');
const dur = (s, turns) => (!turns ? '—' : s < 1 ? '<1s' : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
const ago = (t) => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

// Turns, tokens, cost and connector calls per bot, over the last N days.
export function Activity({ bots, onOpenBot, embedded }) {
  const [days, setDays] = useState(14);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  // Bot events carry fresh stats; refetch the summary when they change.
  const stamp = (bots || []).map((b) => `${b.id}:${b.stats?.totals?.turns || 0}:${b.stats?.totals?.calls || 0}:${b.stats?.totals?.denied || 0}`).join('|');
  useEffect(() => {
    api.activity(days).then(setData, (x) => setErr(x.message));
  }, [days, stamp]);

  if (err) return <div className="empty err">{err}</div>;
  if (!data) return <div className="empty muted">Loading…</div>;
  const t = data.totals;
  const rows = [...data.bots].sort((a, b) => b.recent.cost - a.recent.cost || b.recent.turns - a.recent.turns);
  const range = (
    <div className="tabs" role="group" aria-label="Range">
      {[7, 14, 30].map((d) => (
        <button key={d} aria-pressed={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>
          {d} days
        </button>
      ))}
    </div>
  );
  const body = (
    <div className="column wide">
      {embedded && (
        <div className="row activity-range">
          <span className="muted small">Cost as each agent reports it. Codex and Gemini report tokens only.</span>
          {range}
        </div>
      )}
      <div className="stat-row" aria-label="Crew totals">
        <div className="stat">
          <span className="muted small">Turns</span>
          <strong>{n(t.turns)}</strong>
        </div>
        <div className="stat">
          <span className="muted small">Tokens</span>
          <strong>{n(t.input + t.output)}</strong>
          <span className="muted small">
            {n(t.input)} in · {n(t.output)} out
          </span>
        </div>
        <div className="stat">
          <span className="muted small">Cost</span>
          <strong>{usd(t.cost)}</strong>
        </div>
        <div className="stat">
          <span className="muted small">Connector calls</span>
          <strong>{n(t.calls)}</strong>
          <span className="muted small">{t.denied} denied</span>
        </div>
      </div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Activity per teammate, scrolls sideways on small screens">
        <table className="activity" aria-label="Activity per teammate">
          <thead>
            <tr>
              <th scope="col">Teammate</th>
              <th scope="col">Turns</th>
              <th scope="col">Avg turn</th>
              <th scope="col">Tokens</th>
              <th scope="col">Cost</th>
              <th scope="col" title="Connector requests that ran: reads, approved writes, and ones your rules allowed">
                Calls
              </th>
              <th scope="col">Last active</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <th scope="row">
                  <button className="linkish" onClick={() => onOpenBot(b.id)}>
                    {b.name}
                  </button>
                </th>
                <td>{b.recent.turns}</td>
                <td>{dur(b.recent.turns ? b.recent.seconds / b.recent.turns : 0, b.recent.turns)}</td>
                <td>{n(b.recent.input + b.recent.output)}</td>
                <td>{usd(b.recent.cost)}</td>
                <td
                  title={Object.entries(b.byProvider)
                    .map(([p, c]) => `${p}: ${c.calls} calls, ${c.denied} denied`)
                    .join('\n')}
                >
                  {b.recent.calls}
                  {b.recent.denied ? <span className="muted"> · {b.recent.denied} denied</span> : null}
                </td>
                <td className="muted">{ago(b.lastTurnAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="muted">No activity yet. Message a teammate to get started.</p>}
      {data.bots.some((b) => b.totals.turns) && (
        <p className="muted small">
          All time:{' '}
          {data.bots
            .filter((b) => b.totals.turns)
            .map((b) => `${b.name} ${b.totals.turns} turn${b.totals.turns === 1 ? '' : 's'}, ${usd(b.totals.cost)}`)
            .join(' · ')}
          .
        </p>
      )}
    </div>
  );
  if (embedded) return body;
  return (
    <div className="thread">
      <header>
        <div className="title">
          <h2>Activity</h2>
          <div className="muted small">Cost as each agent reports it. Codex and Gemini report tokens only.</div>
        </div>
        {range}
      </header>
      <div className="routines-pane">{body}</div>
    </div>
  );
}
