import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { SidePanel, Title, CloseX } from './Modal.jsx';
import { api } from './api.js';
import { Routines } from './Routines.jsx';
import { Memory } from './Memory.jsx';
import { Rules } from './Rules.jsx';
import { BotPicks } from './ConnectorPicks.jsx';
import { Swatches } from './Swatches.jsx';
import { Tabs, panelId, tabId } from './Tabs.jsx';
import { ConfirmButton, toast } from './Confirm.jsx';
import { colorOf, avatarStyle } from './colors.js';
import { day } from './time.js';
import { avatar } from '@/lib/styles';

const AGENT_LABEL = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', mock: 'Mock agent' };
const initial = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';

export const TEAMMATE_SECTIONS = [
  ['profile', 'Profile'],
  ['access', 'Access'],
  ['routines', 'Routines'],
  ['memory', 'Memory'],
];

// One teammate's less-often-changed settings, in a panel on the right (shadcn Sheet) so the chat stays in view.
export function TeammateSettings({ bot, config, tz, section, onSection, onClose, onDeleted, onRan }) {
  const tab = useRef(null);
  // Unsaved edits (profile, memory, a routine draft) aren't thrown away by Esc, ✕ or a click beside the panel: you're asked first.
  const [dirtyBy, setDirtyBy] = useState({});
  // The ref is read by the close handlers, so they never see a stale render.
  const dirtyNow = useRef({});
  const onDirty = useMemo(
    () =>
      Object.fromEntries(
        ['profile', 'memory', 'routines'].map((k) => [
          k,
          (d) => {
            dirtyNow.current = { ...dirtyNow.current, [k]: d };
            setDirtyBy((m) => (!!m[k] === d ? m : { ...m, [k]: d }));
          },
        ]),
      ),
    [],
  );
  const unsaved = Object.keys(dirtyBy).filter((k) => dirtyBy[k]);
  const anyUnsaved = () => Object.values(dirtyNow.current).some(Boolean);
  const [leaving, setLeaving] = useState(false);
  const keep = useRef(null);
  const lastField = useRef(null);
  const discarding = useRef(false);
  const [seen, setSeen] = useState(() => new Set([section]));
  useEffect(() => {
    setSeen((s) => (s.has(section) ? s : new Set([...s, section])));
  }, [section]);
  const ask = () => {
    setLeaving(true);
    setTimeout(() => keep.current?.focus(), 0);
  };
  // While edits are unsaved, Back, links and shortcuts ask first too (App checks this before it navigates).
  useEffect(() => {
    window.crewGuard = () => {
      if (discarding.current || !anyUnsaved()) return false;
      ask();
      return true;
    };
    return () => {
      window.crewGuard = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tryClose = () => {
    if (anyUnsaved() && !discarding.current) return ask();
    onClose();
  };
  useEffect(() => {
    tab.current?.focus();
  }, []);
  // Focus "Keep editing" once when the bar appears; drop the bar once nothing is unsaved.
  useEffect(() => {
    if (leaving) keep.current?.focus();
  }, [leaving]);
  useEffect(() => {
    if (leaving && !unsaved.length) setLeaving(false);
  }, [leaving, unsaved.length]);
  const what = unsaved.map((k) => ({ profile: 'profile', memory: 'memory', routines: 'new routine' })[k]);
  const whatText = new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(what);
  const ready = bot.status !== 'provisioning';
  const count = { routines: (bot.routines || []).length, access: (bot.rules || []).length };
  const base = 'mate';
  return (
    <SidePanel
      onClose={tryClose}
      // With unsaved edits, Esc and a click on the dimmed page beside the panel ask instead of closing.
      onEscapeKeyDown={(e) => {
        if (anyUnsaved()) {
          e.preventDefault();
          ask();
        }
      }}
      onPointerDownOutside={(e) => {
        if (anyUnsaved()) {
          e.preventDefault();
          ask();
        }
      }}
      className="drawer"
    >
      <div className="drawer-head flex items-center gap-3 px-4 pt-4 pb-3">
        <span className={avatar()} style={avatarStyle(bot)} aria-hidden>
          {initial(bot.name)}
        </span>
        <Title className="min-w-0 flex-1 truncate">{bot.name} settings</Title>
        <CloseX className="static" label="Close" onClick={tryClose} />
      </div>
      {leaving && (
        <div
          className="leave-bar mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-warn/45 bg-warn/8 px-3 py-2 text-sm"
          role="alertdialog"
          aria-label="Unsaved changes"
          aria-describedby="leave-msg"
          data-esc-local
        >
          <span id="leave-msg" className="flex-[1_1_200px]">
            You have unsaved changes to {bot.name}'s {whatText}.
          </span>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => {
              discarding.current = true;
              onClose();
            }}
          >
            Discard and close
          </Button>
          <Button
            variant="outline"
            size="sm"
            data-autofocus
            onClick={() => {
              setLeaving(false);
              // Back to the section with the unsaved edits, and to where you were typing in it.
              const go = unsaved.includes(section) ? section : unsaved[0];
              if (go && go !== section) onSection(go);
              setTimeout(() => {
                const panel = document.getElementById(panelId(base, go || section));
                const f = lastField.current;
                (f?.isConnected && panel?.contains(f) ? f : panel?.querySelector('input, textarea, select') || tab.current)?.focus();
              }, 30);
            }}
            ref={keep}
          >
            Keep editing
          </Button>
        </div>
      )}
      <Tabs
        className="drawer-tabs mx-4 flex-none"
        base={base}
        label="Sections"
        value={section}
        onChange={onSection}
        tabRef={tab}
        items={TEAMMATE_SECTIONS.map(([k, name]) => ({
          key: k,
          // A dot marks a section with unsaved edits.
          label: (
            <>
              {`${name}${count[k] ? ` · ${count[k]}` : ''}`}
              {dirtyBy[k] && (
                <>
                  <span aria-hidden className="text-warn">
                    {' '}
                    •
                  </span>
                  <span className="sr-only"> (unsaved)</span>
                </>
              )}
            </>
          ),
          disabled: k === 'memory' && !ready,
          title: k === 'memory' && !ready ? `Available once ${bot.name} is set up` : undefined,
        }))}
      />
      {/* Sections you've visited stay mounted (just hidden), so switching tabs never throws away an edit. */}
      {TEAMMATE_SECTIONS.map(([k]) =>
        seen.has(k) ? (
          <div
            key={k}
            className="drawer-body flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-6 [&[hidden]]:hidden"
            role="tabpanel"
            id={panelId(base, k)}
            aria-labelledby={tabId(base, k)}
            hidden={k !== section}
            onFocus={(e) => {
              if (e.target.matches('input, textarea, select')) lastField.current = e.target;
            }}
          >
            {k === 'profile' && <Profile bot={bot} config={config} onDeleted={onDeleted} onDirty={onDirty.profile} />}
            {k === 'access' && (
              <div className="flex flex-col gap-6">
                <section className="drawer-section flex flex-col gap-2">
                  <h3 className="font-semibold">Connectors</h3>
                  <BotPicks key={bot.id} bot={bot} config={config} />
                </section>
                <Separator />
                <section className="drawer-section flex flex-col gap-2">
                  <h3 className="font-semibold">Always-allow rules</h3>
                  <Rules bot={bot} />
                </section>
              </div>
            )}
            {k === 'routines' && (
              <Routines
                bot={bot}
                config={config}
                tz={tz}
                onDirty={onDirty.routines}
                onRan={() => {
                  // With edits still unsaved elsewhere in the panel, stay here and just say it started.
                  if (anyUnsaved()) return toast('Started. Its reply shows up in the chat.');
                  onClose();
                  onRan?.();
                }}
              />
            )}
            {k === 'memory' && ready && <Memory bot={bot} onDirty={onDirty.memory} />}
          </div>
        ) : null,
      )}
    </SidePanel>
  );
}

// Name, color and role save together with one button.
function Profile({ bot, config, onDeleted, onDirty }) {
  const [name, setName] = useState(bot.name);
  const [color, setColor] = useState(colorOf(bot));
  const [role, setRole] = useState(bot.role || '');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const nameRef = useRef(null);
  const changes = {
    ...(name.trim() !== bot.name ? { name: name.trim() } : {}),
    ...(color !== colorOf(bot) ? { color } : {}),
    ...(role !== (bot.role || '') ? { role } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  // A layout effect, so the drawer knows before the next key press (an Esc right after typing).
  useLayoutEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setErr('Give your teammate a name.');
      nameRef.current?.focus();
      return;
    }
    if (!dirty || saving) return;
    setSaving(true);
    setErr('');
    try {
      await api.updateBot(bot.id, changes);
      toast(changes.role !== undefined ? 'Saved. The new role applies from the next message.' : 'Saved.');
    } catch (x) {
      setErr(x.message);
      if (/name/i.test(x.message)) nameRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };
  const exportIt = async () => {
    try {
      const t = await api.exportBot(bot.id);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2) + '\n'], { type: 'application/json' }));
      a.download = `${bot.id}.json`;
      a.click();
      toast(`Downloaded ${bot.id}.json.`);
    } catch (x) {
      setErr(x.message);
    }
  };
  const del = async () => {
    try {
      await api.deleteBot(bot.id);
      onDeleted(bot.id);
      // After the drawer is gone, so the page's own live region reads it out.
      setTimeout(() => toast(`Deleted ${bot.name}.`), 150);
    } catch (x) {
      setErr(x.message);
    }
  };
  const nameErr = err && /name/i.test(err);
  // Say what else goes with it, so nothing disappears by surprise.

  const routines = (bot.routines || []).length;
  const rules = (bot.rules || []).length;
  const lose = [
    bot.status === 'waiting' && 'its request waiting for your OK',
    routines && `${routines} routine${routines === 1 ? '' : 's'}`,
    rules && `${rules} always-allow rule${rules === 1 ? '' : 's'}`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="drawer-section flex flex-col gap-5">
      <form className="flex flex-col gap-4" onSubmit={save} noValidate>
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-2 text-sm">
            <span className="font-medium">Name</span>
            <Input
              ref={nameRef}
              value={name}
              maxLength={40}
              onChange={(e) => {
                setName(e.target.value);
                if (nameErr) setErr('');
              }}
              aria-invalid={nameErr || undefined}
              aria-describedby={nameErr ? 'profile-err' : undefined}
            />
          </label>
          {nameErr && (
            <div className="err text-sm text-destructive" role="alert" id="profile-err">
              {err}
            </div>
          )}
        </div>
        <fieldset className="color-field flex flex-col">
          <legend className="mb-2 text-sm font-medium">Color</legend>
          <div className="flex items-start gap-3">
            <span className={cn(avatar(), 'size-12 text-lg')} style={avatarStyle({ color })} aria-hidden>
              {initial(name || bot.name)}
            </span>
            <Swatches value={color} onChange={setColor} />
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-2 text-sm">
            <span className="font-medium">Role</span>
            <Textarea rows={7} className="min-h-36" value={role} maxLength={8000} onChange={(e) => setRole(e.target.value)} aria-describedby="role-hint" />
          </label>
          <span className="field-hint text-sm text-muted-foreground" id="role-hint">
            What {bot.name} owns and how it should work. Changes apply from the next message.
          </span>
        </div>
        {err && !nameErr && (
          <div className="err text-sm text-destructive" role="alert" id="profile-err">
            {err}
          </div>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
          {dirty && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setName(bot.name);
                setColor(colorOf(bot));
                setRole(bot.role || '');
                setErr('');
              }}
            >
              Discard
            </Button>
          )}
        </div>
      </form>
      <Separator />
      <dl className="facts grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Agent</dt>
        <dd>{AGENT_LABEL[bot.agent] || bot.agent}</dd>
        <dt className="text-muted-foreground">Computer</dt>
        <dd>
          <code>{bot.spriteName?.replace(/^(local|docker):/, '') || '…'}</code>
        </dd>
        {bot.created && (
          <>
            <dt className="text-muted-foreground">Hired</dt>
            <dd>{day(bot.created)}</dd>
          </>
        )}
      </dl>
      <div className="flex flex-col divide-y rounded-lg border px-4">
        {config?.previewPort && <PreviewPortSetting bot={bot} sprites={config.mode === 'sprites'} />}
        <DesktopSetting bot={bot} />
      </div>
      <div className="danger-zone flex flex-wrap gap-2">
        <Button variant="outline" onClick={exportIt} title="Download as a marketplace template">
          <Download aria-hidden /> Export template
        </Button>
        <ConfirmButton
          label={`Delete ${bot.name}…`}
          question={`Delete ${bot.name} and its computer${lose ? `, with ${lose}` : ''}? This can't be undone.`}
          yes="Yes, delete"
          onConfirm={del}
        />
      </div>
    </div>
  );
}

// Which port the Preview tab shows. Empty means the default (8080 on a Sprite).
function PreviewPortSetting({ bot, sprites }) {
  const saved = bot.previewPort ? String(bot.previewPort) : '';
  const [port, setPort] = useState(saved);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setPort(saved), [saved]);
  const ready = bot.status !== 'provisioning' && bot.status !== 'error';
  const dirty = port.trim() !== saved;
  const save = async (e) => {
    e.preventDefault();
    if (!dirty || busy) return;
    setBusy(true);
    setErr('');
    try {
      const p = await api.setPreviewPort(bot.id, port.trim() || null);
      toast(`Preview shows port ${p.port}.`);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="desktop-field preview-port-field flex flex-col gap-1 py-3" onSubmit={save} noValidate>
      <div className="setting-line flex items-center justify-between gap-4">
        <div className="setting-text flex min-w-0 flex-col gap-0.5">
          <label htmlFor="preview-port" className="text-sm font-medium">
            Preview port
          </label>
          <span className="text-sm text-muted-foreground" id="port-hint">
            Where {bot.name}'s app listens. Empty means {sprites ? '8080' : 'the default'}.
          </span>
        </div>
        <div className="flex flex-none items-center gap-2">
          {dirty && (
            <Button variant="secondary" size="sm" type="submit" disabled={busy || !ready}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          )}
          <Input
            id="preview-port"
            className="port-input h-8 w-20"
            inputMode="numeric"
            value={port}
            placeholder={sprites ? '8080' : 'Default'}
            maxLength={5}
            disabled={!ready}
            onChange={(e) => {
              setPort(e.target.value.replace(/\D/g, ''));
              setErr('');
            }}
            aria-invalid={!!err || undefined}
            aria-describedby={err ? 'port-hint port-err' : 'port-hint'}
          />
        </div>
      </div>
      {err && (
        <div className="err text-sm text-destructive" role="alert" id="port-err">
          {err}
        </div>
      )}
    </form>
  );
}

// Off by default. Turning it on installs a virtual screen and a browser on the teammate's computer and adds the Desktop tab.
// One compact row with a switch. Turning it off closes whatever is open there, so it asks first.
function DesktopSetting({ bot }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const sw = useRef(null);
  const keep = useRef(null);
  const d = bot.desktop;
  const working = d?.state === 'installing' || d?.state === 'removing';
  const ready = bot.status !== 'provisioning' && bot.status !== 'error';
  const on = !!d?.on && d.state !== 'error';
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  const set = async (next) => {
    setBusy(true);
    setErr('');
    if (asking) setTimeout(() => sw.current?.focus(), 0);
    setAsking(false);
    try {
      await api.setDesktop(bot.id, next);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  // Only say something when it isn't plain on or off; the switch already shows that.
  const status =
    d?.state === 'installing'
      ? 'Setting up. This can take a couple of minutes.'
      : d?.state === 'removing'
        ? 'Turning off…'
        : d?.state === 'error'
          ? `It didn't work: ${d.error || 'unknown error'}`
          : '';
  return (
    <div className="desktop-field flex flex-col gap-2 py-3">
      <div className="setting-line flex items-center justify-between gap-4">
        <div className="setting-text flex min-w-0 flex-col gap-0.5">
          <span id="desktop-label" className="text-sm font-medium">
            Desktop
          </span>
          <span className="text-sm text-muted-foreground" id="desktop-hint">
            Watch or take over a browser on {bot.name}'s computer.
          </span>
        </div>
        <Switch
          ref={sw}
          className="switch"
          checked={on || d?.state === 'installing'}
          aria-labelledby="desktop-label"
          aria-describedby={['desktop-hint', status && 'desktop-state', err && 'desktop-err'].filter(Boolean).join(' ')}
          // Stays focusable while it works (a disabled button drops focus); clicks wait until it's done.
          disabled={!ready}
          aria-disabled={busy || working || asking || undefined}
          onCheckedChange={() => {
            if (busy || working || asking) return;
            on ? setAsking(true) : set(true);
          }}
        />
      </div>
      <div
        id="desktop-state"
        className={cn('desktop-state flex items-center gap-2 text-sm empty:hidden', d?.state === 'error' && 'err text-destructive')}
        aria-live="polite"
      >
        {status}
        {d?.state === 'error' && d.on && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => set(false)}>
            Turn off
          </Button>
        )}
      </div>
      {asking && (
        <div
          className="confirm inline-flex flex-wrap items-center gap-2"
          role="group"
          aria-label={`Close everything open on ${bot.name}'s screen and turn the desktop off?`}
          data-esc-local
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            setAsking(false);
            setTimeout(() => sw.current?.focus(), 0);
          }}
        >
          <span className="text-sm">Close everything open on {bot.name}'s screen and turn the desktop off?</span>
          <Button type="button" variant="destructive" size="sm" onClick={() => set(false)}>
            Yes, turn off
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            ref={keep}
            onClick={() => {
              setAsking(false);
              setTimeout(() => sw.current?.focus(), 0);
            }}
          >
            Keep
          </Button>
        </div>
      )}
      {err && (
        <div className="err text-sm text-destructive" role="alert" id="desktop-err">
          {err}
        </div>
      )}
    </div>
  );
}
