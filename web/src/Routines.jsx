import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { whenDay, hhmm } from './time.js';
import { ConfirmButton, refocusAfterRemove, toast } from './Confirm.jsx';

const DAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
];
const localTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

export function describe(s) {
  if (s.kind === 'hourly') return s.every === 1 ? 'Every hour' : `Every ${s.every} hours`;
  const at = `at ${hhmm(s.time)}`;
  if (s.kind === 'daily') return `Every day ${at}`;
  if (s.kind === 'weekdays') return `Weekdays ${at}`;
  return `Every ${DAYS.find(([k]) => k === s.day)?.[1] || s.day} ${at}`;
}
const when = (ms) => (ms ? whenDay(ms) : '—');

export function Routines({ bot, onRan, tz: crewTz, onDirty }) {
  const list = bot.routines || [];
  const [form, setForm] = useState({ name: '', prompt: '', kind: 'weekdays', time: '09:00', day: 'mon', every: 4 });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const prompt = useRef(null);
  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    if (err) setErr('');
  };
  const dirty = !!(form.prompt.trim() || form.name.trim());
  // A layout effect, so the drawer knows before the next key press (an Esc right after typing).
  useLayoutEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  const zone = crewTz || localTz();

  const add = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!form.prompt.trim()) {
      setErr('Say what it should do.');
      prompt.current?.focus();
      return;
    }
    setSaving(true);
    setErr('');
    const schedule =
      form.kind === 'hourly'
        ? { kind: 'hourly', every: Number(form.every), tz: zone }
        : { kind: form.kind, time: form.time, ...(form.kind === 'weekly' ? { day: form.day } : {}), tz: zone };
    try {
      await api.addRoutine(bot.id, { name: form.name, prompt: form.prompt, schedule });
      setForm({ ...form, name: '', prompt: '' });
      toast('Routine added.');
      setTimeout(() => prompt.current?.focus(), 0);
    } catch (x) {
      setErr(x.message);
    } finally {
      setSaving(false);
    }
  };
  const act = (fn) => fn().catch((x) => setErr(x.message));

  return (
    <div className="routines-pane">
      <div className="column">
        <p className="muted small">Scheduled messages to {bot.name}. They run even when your laptop is closed.</p>
        {list.length === 0 && <p className="muted small">No routines yet.</p>}
        <ul className="routine-list" aria-label="Routines">
          {list.map((r) => (
            <li key={r.id} className={`routine ${r.enabled ? '' : 'off'}`}>
              <div className="routine-main">
                <strong>{r.name}</strong>
                <span className="muted small">
                  {describe(r.schedule)}
                  {r.schedule.tz && r.schedule.tz !== zone ? ` (${r.schedule.tz})` : ''}
                </span>
                <span className="small">
                  {r.enabled ? (
                    <>
                      Next: <time dateTime={new Date(r.nextRun).toISOString()}>{when(r.nextRun)}</time>
                    </>
                  ) : (
                    'Paused'
                  )}
                  {r.lastRun ? <span className="muted"> · last ran {when(r.lastRun)}</span> : null}
                </span>
                <span className="muted small routine-prompt">{r.prompt}</span>
              </div>
              <div className="routine-actions">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => act(() => api.updateRoutine(bot.id, r.id, { enabled: e.target.checked }))}
                    aria-label={`${r.name} enabled`}
                  />
                  {r.enabled ? 'On' : 'Off'}
                </label>
                <button
                  className="ghost"
                  aria-label={`Run now: ${r.name}`}
                  disabled={bot.status === 'provisioning'}
                  onClick={() =>
                    act(async () => {
                      await api.runRoutine(bot.id, r.id);
                      onRan?.();
                    })
                  }
                >
                  Run now
                </button>
                <ConfirmButton
                  label="Delete"
                  name={`Delete “${r.name}”`}
                  question={`Delete “${r.name}”?`}
                  yes="Yes, delete"
                  onConfirm={() => {
                    refocusAfterRemove(() => prompt.current);
                    return act(() => api.deleteRoutine(bot.id, r.id).then(() => toast(`Deleted the routine “${r.name}”.`)));
                  }}
                />
              </div>
            </li>
          ))}
        </ul>

        <form className="routine-form" onSubmit={add} aria-label="New routine">
          <h3>New routine</h3>
          <label>
            What should {bot.name} do?
            <textarea
              ref={prompt}
              rows={3}
              aria-invalid={err === 'Say what it should do.' || undefined}
              aria-describedby={err ? 'routine-err' : undefined}
              value={form.prompt}
              maxLength={4000}
              onChange={set('prompt')}
              placeholder="e.g. Post yesterday's merged PRs to the team as a standup summary."
            />
          </label>
          <label>
            <span>
              Name <span className="small">(optional)</span>
            </span>
            <input value={form.name} maxLength={60} onChange={set('name')} placeholder="e.g. Morning standup" />
          </label>
          <div className="routine-when">
            <label>
              How often
              <select aria-label="How often" value={form.kind} onChange={set('kind')}>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Once a week</option>
                <option value="hourly">Every few hours</option>
              </select>
            </label>
            {form.kind === 'weekly' && (
              <label>
                Day
                <select aria-label="Day" value={form.day} onChange={set('day')}>
                  {DAYS.map(([k, n]) => (
                    <option key={k} value={k}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {form.kind === 'hourly' ? (
              <label>
                Every how many hours (1–24)
                <input type="number" inputMode="numeric" min={1} max={24} value={form.every} onChange={set('every')} />
              </label>
            ) : (
              <label>
                Time ({zone.replaceAll('_', ' ')})
                <input type="time" value={form.time} onChange={set('time')} required />
              </label>
            )}
          </div>
          {err && (
            <div className="err" role="alert" id="routine-err">
              {err}
            </div>
          )}
          <button className="primary" type="submit" disabled={saving}>
            {saving ? 'Adding…' : 'Add routine'}
          </button>
        </form>
      </div>
    </div>
  );
}
