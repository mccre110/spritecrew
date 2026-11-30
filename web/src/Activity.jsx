import { useEffect, useState } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api } from './api.js';
import { cn } from '@/lib/utils';
import { column, inlineLink } from '@/lib/styles';
import { Button } from '@/components/ui/button';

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
  if (!data) return <div className="empty text-muted-foreground">Loading…</div>;
  const t = data.totals;
  const rows = [...data.bots].sort((a, b) => b.recent.cost - a.recent.cost || b.recent.turns - a.recent.turns);
  const range = (
    <ToggleGroup type="single" variant="outline" size="sm" aria-label="Range" value={String(days)} onValueChange={(v) => v && setDays(Number(v))}>
      {[7, 14, 30].map((d) => (
        <ToggleGroupItem key={d} value={String(d)} className="text-xs">
          {d} days
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
  const stat = 'stat flex flex-col gap-0.5 rounded-lg border bg-card p-3';
  const body = (
    <div className={cn(column, 'wide flex w-full max-w-[960px] flex-col gap-4')}>
      {embedded && (
        <div className="activity-range flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">Cost as each agent reports it. Codex and Gemini report tokens only.</span>
          {range}
        </div>
      )}
      <div className="stat-row grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Crew totals">
        <div className={stat}>
          <span className="text-xs text-muted-foreground">Turns</span>
          <strong className="text-xl font-semibold">{n(t.turns)}</strong>
        </div>
        <div className={stat}>
          <span className="text-xs text-muted-foreground">Tokens</span>
          <strong className="text-xl font-semibold">{n(t.input + t.output)}</strong>
          <span className="text-xs text-muted-foreground">
            {n(t.input)} in · {n(t.output)} out
          </span>
        </div>
        <div className={stat}>
          <span className="text-xs text-muted-foreground">Cost</span>
          <strong className="text-xl font-semibold">{usd(t.cost)}</strong>
        </div>
        <div className={stat}>
          <span className="text-xs text-muted-foreground">Connector calls</span>
          <strong className="text-xl font-semibold">{n(t.calls)}</strong>
          <span className="text-xs text-muted-foreground">{t.denied} denied</span>
        </div>
      </div>
      <div
        className="table-wrap overflow-x-auto rounded-lg border"
        tabIndex={0}
        role="region"
        aria-label="Activity per teammate, scrolls sideways on small screens"
      >
        <table
          className="activity w-full [&_td]:border-b [&_td]:px-3 [&_td]:py-2 [&_td]:text-left [&_td]:text-sm [&_td]:whitespace-nowrap [&_th]:border-b [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-sm [&_th]:whitespace-nowrap [&_thead_th]:text-xs [&_thead_th]:font-medium [&_thead_th]:text-muted-foreground"
          aria-label="Activity per teammate"
        >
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
          <tbody className="[&_tr:last-child>*]:border-b-0">
            {rows.map((b) => (
              <tr key={b.id}>
                <th scope="row">
                  <Button variant="link" className={cn(inlineLink, 'text-sm')} onClick={() => onOpenBot(b.id)}>
                    {b.name}
                  </Button>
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
                  {b.recent.denied ? <span className="text-muted-foreground"> · {b.recent.denied} denied</span> : null}
                </td>
                <td className="text-muted-foreground">{ago(b.lastTurnAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="text-sm text-muted-foreground">No activity yet. Message a teammate to get started.</p>}
      {data.bots.some((b) => b.totals.turns) && (
        <p className="text-sm text-muted-foreground">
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
          <h2 className="text-lg font-semibold">Activity</h2>
          <div className="text-sm text-muted-foreground">Cost as each agent reports it. Codex and Gemini report tokens only.</div>
        </div>
        {range}
      </header>
      <div className="overflow-y-auto p-5">{body}</div>
    </div>
  );
}
