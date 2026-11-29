import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { api } from './api.js';
import { Routines } from './Routines.jsx';
import { Memory } from './Memory.jsx';
import { Rules } from './Rules.jsx';
import { BotPicks } from './ConnectorPicks.jsx';
import { Swatches } from './Swatches.jsx';
import { Tabs, panelId, tabId } from './Tabs.jsx';
import { Announcer, ConfirmButton, toast } from './Confirm.jsx';
import { colorOf, avatarStyle } from './colors.js';
import { day } from './time.js';

const AGENT_LABEL = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', mock: 'Mock agent' };
const initial = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';

export const TEAMMATE_SECTIONS = [
  ['profile', 'Profile'],
  ['access', 'Access'],
  ['routines', 'Routines'],
  ['memory', 'Memory'],
];

// One teammate's less-often-changed settings, in a drawer on the right so the chat stays in view.
export function TeammateSettings({ bot, config, tz, section, onSection, onClose, onDeleted, onRan }) {
  const dlg = useRef(null);
  const tab = useRef(null);
  // Unsaved edits (profile, memory, a routine draft) aren't thrown away by Esc or ✕: you're asked first.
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
  const [seen, setSeen] = useState(() => new Set([section]));
  useEffect(() => {
    setSeen((s) => (s.has(section) ? s : new Set([...s, section])));
  }, [section]);
  // While edits are unsaved, Back, links and shortcuts ask first too (App checks this before it navigates).
  useEffect(() => {
    window.crewGuard = () => {
      if (discarding.current || !anyUnsaved()) return false;
      setLeaving(true);
      setTimeout(() => keep.current?.focus(), 0);
      return true;
    };
    return () => {
      window.crewGuard = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tryClose = (e) => {
    if (anyUnsaved()) {
      e?.preventDefault();
      setLeaving(true);
    } else if (!e) dlg.current?.close();
  };
  useEffect(() => {
    dlg.current?.showModal();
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
  // Chrome can close a modal on Esc without a cancelable cancel event (a second Esc with no click between),
  // so a close with unsaved edits reopens the drawer and asks instead.
  const discarding = useRef(false);
  const downOutside = useRef(false);
  const outside = (e) => {
    if (e.target !== dlg.current) return false;
    const r = dlg.current.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const closed = () => {
    if (anyUnsaved() && !discarding.current) {
      dlg.current?.showModal();
      setLeaving(true);
      setTimeout(() => keep.current?.focus(), 0);
      return;
    }
    onClose();
  };
  return (
    <dialog
      ref={dlg}
      className="drawer"
      onClose={closed}
      onCancel={tryClose}
      // A click on the dimmed page beside the drawer closes it (or asks, with unsaved edits).
      // Only when the press started there too, so a text selection dragged out of the drawer doesn't close it.
      onPointerDown={(e) => (downOutside.current = outside(e))}
      onClick={(e) => {
        if (downOutside.current && outside(e)) tryClose();
        downOutside.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && anyUnsaved()) {
          e.preventDefault();
          setLeaving(true);
        }
      }}
      aria-labelledby="mate-title"
    >
      <Announcer />
      <div className="drawer-head">
        <span className="avatar" style={avatarStyle(bot)} aria-hidden>
          {initial(bot.name)}
        </span>
        <h2 id="mate-title">{bot.name} settings</h2>
        <button className="icon-btn close-x" aria-label="Close" onClick={() => tryClose()}>
          <Icon name="close" />
        </button>
      </div>
      {leaving && (
        <div className="leave-bar" role="alertdialog" aria-label="Unsaved changes" aria-describedby="leave-msg">
          <span id="leave-msg">
            You have unsaved changes to {bot.name}'s {whatText}.
          </span>
          <button
            className="ghost danger small"
            onClick={() => {
              discarding.current = true;
              dlg.current?.close();
            }}
          >
            Discard and close
          </button>
          <button
            className="ghost small"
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
          </button>
        </div>
      )}
      <Tabs
        className="tabs drawer-tabs"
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
                  <span aria-hidden> •</span>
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
            className="drawer-body"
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
              <>
                <div className="drawer-section">
                  <h3>Connectors</h3>
                  <BotPicks key={bot.id} bot={bot} config={config} />
                </div>
                <div className="drawer-section">
                  <h3>Always-allow rules</h3>
                  <Rules bot={bot} />
                </div>
              </>
            )}
            {k === 'routines' && (
              <Routines
                bot={bot}
                config={config}
                tz={tz}
                onDirty={onDirty.routines}
                onRan={() => {
                  // With edits still unsaved elsewhere in the drawer, stay here and just say it started.
                  if (anyUnsaved()) return toast('Started. Its reply shows up in the chat.');
                  dlg.current?.close();
                  onRan?.();
                }}
              />
            )}
            {k === 'memory' && ready && <Memory bot={bot} onDirty={onDirty.memory} />}
          </div>
        ) : null,
      )}
    </dialog>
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
    <div className="stack drawer-section">
      <form className="stack" onSubmit={save} noValidate>
        <label>
          Name
          <input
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
          <div className="err" role="alert" id="profile-err">
            {err}
          </div>
        )}
        <fieldset className="color-field">
          <legend>Color</legend>
          <div className="row">
            <span className="avatar" style={avatarStyle({ color })} aria-hidden>
              {initial(name || bot.name)}
            </span>
            <div className="color-pop inline">
              <Swatches value={color} onChange={setColor} />
            </div>
          </div>
        </fieldset>
        <label>
          Role
          <textarea rows={7} value={role} maxLength={8000} onChange={(e) => setRole(e.target.value)} aria-describedby="role-hint" />
        </label>
        <span className="muted small field-hint" id="role-hint">
          What {bot.name} owns and how it should work. Changes apply from the next message.
        </span>
        {err && !nameErr && (
          <div className="err" role="alert" id="profile-err">
            {err}
          </div>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          {dirty && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setName(bot.name);
                setColor(colorOf(bot));
                setRole(bot.role || '');
                setErr('');
              }}
            >
              Discard
            </button>
          )}
        </div>
      </form>
      <dl className="facts">
        <dt>Agent</dt>
        <dd>{AGENT_LABEL[bot.agent] || bot.agent}</dd>
        <dt>Computer</dt>
        <dd>
          <code>{bot.spriteName?.replace(/^(local|docker):/, '') || '…'}</code>
        </dd>
        {bot.created && (
          <>
            <dt>Hired</dt>
            <dd>{day(bot.created)}</dd>
          </>
        )}
      </dl>
      {config?.previewPort && <PreviewPortSetting bot={bot} sprites={config.mode === 'sprites'} />}
      <DesktopSetting bot={bot} />
      <div className="danger-zone">
        <button className="ghost" onClick={exportIt} title="Download as a marketplace template">
          Export template
        </button>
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
    <form className="desktop-field preview-port-field" onSubmit={save} noValidate>
      <div className="setting-line">
        <div className="setting-text">
          <label htmlFor="preview-port">Preview port</label>
          <span className="small muted" id="port-hint">
            Where {bot.name}'s app listens. Empty means {sprites ? '8080' : 'the default'}.
          </span>
        </div>
        <div className="row">
          <input
            id="preview-port"
            className="port-input"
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
          {dirty && (
            <button className="secondary small" type="submit" disabled={busy || !ready}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </div>
      {err && (
        <div className="err small" role="alert" id="port-err">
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
    <div className="desktop-field">
      <div className="setting-line">
        <div className="setting-text">
          <span id="desktop-label">Desktop</span>
          <span className="small muted" id="desktop-hint">
            Watch or take over a browser on {bot.name}'s computer.
          </span>
        </div>
        <button
          ref={sw}
          type="button"
          role="switch"
          className="switch"
          aria-checked={on || d?.state === 'installing'}
          aria-labelledby="desktop-label"
          aria-describedby={['desktop-hint', status && 'desktop-state', err && 'desktop-err'].filter(Boolean).join(' ')}
          // Stays focusable while it works (a disabled button drops focus); clicks wait until it's done.
          disabled={!ready}
          aria-disabled={busy || working || asking || undefined}
          onClick={() => {
            if (busy || working || asking) return;
            on ? setAsking(true) : set(true);
          }}
        >
          <span className="knob" aria-hidden />
        </button>
      </div>
      <div id="desktop-state" className={`small desktop-state${d?.state === 'error' ? ' err' : ''}`} aria-live="polite">
        {status}
        {d?.state === 'error' && d.on && (
          <button type="button" className="ghost small" disabled={busy} onClick={() => set(false)}>
            Turn off
          </button>
        )}
      </div>
      {asking && (
        <div
          className="confirm"
          role="group"
          aria-label={`Close everything open on ${bot.name}'s screen and turn the desktop off?`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            setAsking(false);
            setTimeout(() => sw.current?.focus(), 0);
          }}
        >
          <span className="small">Close everything open on {bot.name}'s screen and turn the desktop off?</span>
          <button type="button" className="ghost danger small" onClick={() => set(false)}>
            Yes, turn off
          </button>
          <button
            type="button"
            ref={keep}
            className="ghost small"
            onClick={() => {
              setAsking(false);
              setTimeout(() => sw.current?.focus(), 0);
            }}
          >
            Keep
          </button>
        </div>
      )}
      {err && (
        <div className="err small" role="alert" id="desktop-err">
          {err}
        </div>
      )}
    </div>
  );
}
