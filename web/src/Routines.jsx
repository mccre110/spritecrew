import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';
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

export function Routines({ bot, onRan, tz: crewTz, onDirty, config }) {
  const list = bot.routines || [];
  const [form, setForm] = useState({ name: '', prompt: '', kind: 'weekdays', time: '09:00', day: 'mon', every: 4 });
  const [err, setErr] = useState('');
  // Which field the error is about ('prompt', 'every', 'time'), so it is linked to and focuses that field.
  const [errAt, setErrAt] = useState(null);
  const every = useRef(null);
  const time = useRef(null);
  const fail = (msg, at = null) => {
    setErr(msg);
    setErrAt(at);
    const el = { prompt, every, time }[at]?.current;
    if (el) setTimeout(() => el.focus(), 0);
  };
  const [saving, setSaving] = useState(false);
  const prompt = useRef(null);
  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    if (err) {
      setErr('');
      setErrAt(null);
    }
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
    if (!form.prompt.trim()) return fail('Say what it should do.', 'prompt');
    const n = Number(form.every);
    if (form.kind === 'hourly' && !(Number.isInteger(n) && n >= 1 && n <= 24)) return fail('Pick a whole number of hours from 1 to 24.', 'every');
    if (form.kind !== 'hourly' && !/^\d\d:\d\d$/.test(form.time)) return fail('Pick a time.', 'time');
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
      fail(
        x.message,
        x.status === 0 ? null : /hour/i.test(x.message) ? 'every' : /time/i.test(x.message) ? 'time' : /prompt|say what/i.test(x.message) ? 'prompt' : null,
      );
    } finally {
      setSaving(false);
    }
  };
  const act = (fn) => fn().catch((x) => fail(x.message));

  const field = 'flex flex-col gap-2 text-sm';
  return (
    <div className="routines-pane flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Scheduled messages to {bot.name}.{config?.mode === 'local' ? ' They run while Spritecrew is running.' : ' They run even when your laptop is closed.'}
      </p>
      {list.length === 0 && <p className="text-sm text-muted-foreground">No routines yet.</p>}
      <ul className="routine-list flex flex-col gap-2 empty:hidden" aria-label="Routines">
        {list.map((r) => (
          <li key={r.id} className={cn('routine flex flex-col gap-3 rounded-lg border bg-card p-3', !r.enabled && 'off')}>
            <div className="routine-main flex min-w-0 flex-col gap-0.5">
              <strong className={cn('text-sm font-semibold', !r.enabled && 'text-muted-foreground')}>{r.name}</strong>
              <span className="text-sm text-muted-foreground">
                {describe(r.schedule)}
                {r.schedule.tz && r.schedule.tz !== zone ? ` (${r.schedule.tz})` : ''}
              </span>
              <span className="text-sm">
                {r.enabled ? (
                  <>
                    Next: <time dateTime={new Date(r.nextRun).toISOString()}>{when(r.nextRun)}</time>
                  </>
                ) : (
                  'Paused'
                )}
                {r.lastRun ? <span className="text-muted-foreground"> · last ran {when(r.lastRun)}</span> : null}
              </span>
              <span className="routine-prompt line-clamp-2 text-sm text-muted-foreground">{r.prompt}</span>
            </div>
            <div className="routine-actions flex flex-wrap items-center gap-2">
              <label className="mr-auto flex items-center gap-2 text-sm">
                <Switch
                  checked={r.enabled}
                  onCheckedChange={(v) => act(() => api.updateRoutine(bot.id, r.id, { enabled: v }))}
                  aria-label={`${r.name} enabled`}
                />
                {r.enabled ? 'On' : 'Off'}
              </label>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Run now: ${r.name}`}
                disabled={bot.status === 'provisioning'}
                onClick={() =>
                  act(async () => {
                    await api.runRoutine(bot.id, r.id);
                    onRan?.();
                  })
                }
              >
                <Play aria-hidden /> Run now
              </Button>
              <ConfirmButton
                small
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

      <form className="routine-form flex flex-col gap-4 rounded-lg border p-4" onSubmit={add} aria-label="New routine" noValidate>
        <h3 className="font-semibold">New routine</h3>
        <label className={field}>
          <span className="font-medium">What should {bot.name} do?</span>
          <Textarea
            ref={prompt}
            rows={3}
            aria-invalid={errAt === 'prompt' || undefined}
            aria-describedby={errAt === 'prompt' ? 'routine-err' : undefined}
            value={form.prompt}
            maxLength={4000}
            onChange={set('prompt')}
            placeholder="e.g. Post yesterday's merged PRs to the team as a standup summary."
          />
        </label>
        <label className={field}>
          <span className="font-medium">
            Name <span className="font-normal text-muted-foreground">(optional)</span>
          </span>
          <Input value={form.name} maxLength={60} onChange={set('name')} placeholder="e.g. Morning standup" />
        </label>
        <div className="routine-when grid gap-3 sm:grid-cols-2">
          <label className={field}>
            <span className="font-medium">How often</span>
            <NativeSelect aria-label="How often" className="w-full" value={form.kind} onChange={set('kind')}>
              <NativeSelectOption value="daily">Every day</NativeSelectOption>
              <NativeSelectOption value="weekdays">Weekdays</NativeSelectOption>
              <NativeSelectOption value="weekly">Once a week</NativeSelectOption>
              <NativeSelectOption value="hourly">Every few hours</NativeSelectOption>
            </NativeSelect>
          </label>
          {form.kind === 'weekly' && (
            <label className={field}>
              <span className="font-medium">Day</span>
              <NativeSelect aria-label="Day" className="w-full" value={form.day} onChange={set('day')}>
                {DAYS.map(([k, n]) => (
                  <NativeSelectOption key={k} value={k}>
                    {n}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          )}
          {form.kind === 'hourly' ? (
            <label className={field}>
              <span className="font-medium">Every how many hours (1–24)</span>
              <Input
                ref={every}
                type="number"
                inputMode="numeric"
                min={1}
                max={24}
                value={form.every}
                onChange={set('every')}
                aria-invalid={errAt === 'every' || undefined}
                aria-describedby={errAt === 'every' ? 'routine-err' : undefined}
              />
            </label>
          ) : (
            <label className={field}>
              <span className="font-medium">Time ({zone.replaceAll('_', ' ')})</span>
              <Input
                ref={time}
                type="time"
                value={form.time}
                onChange={set('time')}
                required
                aria-invalid={errAt === 'time' || undefined}
                aria-describedby={errAt === 'time' ? 'routine-err' : undefined}
              />
            </label>
          )}
        </div>
        {err && (
          <div className="err text-sm text-destructive" role="alert" id="routine-err">
            {err}
          </div>
        )}
        <div>
          <Button type="submit" disabled={saving}>
            {saving ? 'Adding…' : 'Add routine'}
          </Button>
        </div>
      </form>
    </div>
  );
}
