import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { approvalButtons } from '@/lib/styles';
import { api } from './api.js';
import { when } from './time.js';
import { ConfirmButton, refocusAfterRemove, toast } from './Confirm.jsx';

const DEFAULT_PINS = ['channel', 'channel_id', 'repo', 'owner', 'project', 'to', 'chat_id', 'base', 'head'];

// The list of always-allow rules for one bot.
export function Rules({ bot }) {
  const rules = bot.rules || [];
  const [err, setErr] = useState('');
  return (
    <div className="routines-pane flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Things {bot.name} may do without asking. Add one from an approval card with <strong className="text-foreground">Always allow</strong>.
      </p>
      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rules yet.</p>
      ) : (
        <ul className="routine-list flex flex-col gap-2" aria-label="Rules">
          {rules.map((r) => (
            <li key={r.id} className="routine flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-card p-3">
              <div className="routine-main flex min-w-0 flex-1 flex-col gap-1">
                <strong className="text-sm font-semibold">{r.label}</strong>
                <span className="text-sm break-all text-muted-foreground">
                  <code>
                    {r.method} {r.provider} {r.path}
                  </code>
                  {Object.keys(r.pins || {}).length ? (
                    <>
                      {' '}
                      where{' '}
                      {Object.entries(r.pins).map(([k, v]) => (
                        <code key={k}>
                          {' '}
                          {k}={String(v)}
                        </code>
                      ))}
                    </>
                  ) : (
                    ' (any body)'
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  Used {r.uses || 0} time{r.uses === 1 ? '' : 's'}
                  {r.lastUsed ? `, last ${when(r.lastUsed)}` : ''} · added {when(r.created)}
                </span>
              </div>
              <div className="routine-actions">
                <ConfirmButton
                  small
                  label="Remove"
                  name={`Remove rule: ${r.label || 'this rule'}`}
                  question="Ask every time again?"
                  yes="Yes, remove"
                  onConfirm={() => {
                    refocusAfterRemove(() => document.querySelector('[data-crew-modal] [role="tab"][aria-selected="true"]'));
                    return api
                      .deleteRule(bot.id, r.id)
                      .then(() => toast(`Removed the rule “${r.label}”.`))
                      .catch((x) => setErr(x.message));
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {err && (
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}

// "Always allow…" form inside a pending approval card.
export function AllowForm({ bot, m, onCancel }) {
  const r = m.request;
  let body = {};
  try {
    body = JSON.parse(r.body || '{}') || {};
  } catch {
    /* not an object */
  }
  const fields =
    typeof body === 'object' && !Array.isArray(body)
      ? Object.entries(body).filter(([k, v]) => ['string', 'number', 'boolean'].includes(typeof v) && /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k))
      : [];
  const [path, setPath] = useState(r.path.split('?')[0]);
  const [pins, setPins] = useState(() => Object.fromEntries(fields.map(([k]) => [k, DEFAULT_PINS.includes(k)])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const chosen = Object.fromEntries(fields.filter(([k]) => pins[k]));
  const summary = `${r.method} ${r.provider} ${path}${
    Object.keys(chosen).length
      ? ` where ${Object.entries(chosen)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')}`
      : ' with any body'
  }`;

  const pathRef = useRef(null);
  const go = async () => {
    // Check the path here first, so the error sits on the field and says what to do.
    const p = path.trim();
    const problem = !p
      ? 'Enter a path, e.g. /repos/acme/*/issues.'
      : !p.startsWith('/')
        ? 'The path starts with /, e.g. /repos/acme/*/issues.'
        : /\s/.test(p)
          ? "Paths can't have spaces. Use * for a part that changes."
          : p.includes('//')
            ? 'The path has an empty part (//). Remove the extra /.'
            : p.length > 1 && p.endsWith('/')
              ? 'Remove the / at the end of the path.'
              : '';
    if (problem) {
      setErr(problem);
      pathRef.current?.focus();
      return;
    }
    setBusy(true);
    setErr('');
    try {
      // Rule first: if it's refused, nothing has run yet. The server approves anything waiting that the rule covers.
      await api.addRule(bot.id, { provider: r.provider, method: r.method, path: p, pins: chosen });
      await api.decide(bot.id, m.id, 'approve').catch((x) => {
        if (x.message !== 'Nothing to decide') throw x;
      });
      toast(`Approved, and ${bot.name} won't ask for this again.`);
    } catch (x) {
      setErr(x.message);
      setBusy(false);
      if (/path/i.test(x.message)) setTimeout(() => pathRef.current?.focus(), 0);
    }
  };
  const pathErr = /path/i.test(err);
  const box = useRef(null);
  useEffect(() => {
    // Focus first without scrolling, then bring the whole form (its buttons too) into view.
    box.current?.querySelector('input')?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <div
      className="allow-form flex flex-col gap-2 rounded-lg border bg-background/40 p-3"
      role="group"
      aria-label="Always allow"
      ref={box}
      data-esc-local
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <label className="flex flex-col gap-2 text-sm">
        <span className="font-medium">Rule path</span>
        <Input
          ref={pathRef}
          value={path}
          onChange={(e) => {
            setPath(e.target.value);
            if (err) setErr('');
          }}
          aria-invalid={pathErr || undefined}
          aria-describedby={`path-hint-${m.id}${pathErr ? ` path-err-${m.id}` : ''}`}
        />
      </label>
      <span className="text-sm text-muted-foreground" id={`path-hint-${m.id}`}>
        * matches one part, ** at the end matches the rest. For example /repos/acme/*/issues.
      </span>
      {pathErr && (
        <div className="err text-sm text-destructive" role="alert" id={`path-err-${m.id}`}>
          {err}
        </div>
      )}
      {fields.length > 0 && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-sm font-medium">Only if</legend>
          {fields.map(([k, v]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={!!pins[k]} onCheckedChange={(on) => setPins({ ...pins, [k]: on === true })} />
              <span className="min-w-0">
                <code>{k}</code> = <code className="pin-val [overflow-wrap:anywhere]">{String(v).slice(0, 60)}</code>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="text-sm break-all">
        {bot.name} may always: <code>{summary}</code>
      </div>
      {err && !pathErr && (
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
      <div className={approvalButtons}>
        <Button disabled={busy} onClick={go}>
          Approve and always allow
        </Button>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
