import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { api } from './api.js';
import { Activity } from './Activity.jsx';
import { Inline } from './Markdown.jsx';
import { Announcer, ConfirmButton, toast } from './Confirm.jsx';
import { when } from './time.js';

export const SECTIONS = [
  ['general', 'General'],
  ['keys', 'Agent keys'],
  ['usage', 'Usage & cost'],
  ['about', 'About'],
];
export const versionLabel = (c) => (c?.version ? `v${c.version}${c.commit ? ` · ${c.commit}` : ''}` : '');
export const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

// Global settings in one modal, so the thread you were in stays put behind it.
export function SettingsDialog({ section, onSection, onClose, config, bots, prefs, onPrefs, onOpenBot }) {
  const dlg = useRef(null);
  const nav = useRef(null);
  useEffect(() => {
    dlg.current?.showModal();
    nav.current?.querySelector('[aria-current]')?.focus();
  }, []);
  const label = SECTIONS.find(([k]) => k === section)?.[1] || 'General';
  return (
    <dialog ref={dlg} className="modal settings-modal" onClose={onClose} aria-labelledby="settings-title">
      <Announcer />
      <h2 id="settings-title" className="sr-only">
        Settings
      </h2>
      <nav className="settings-nav" aria-label="Settings sections" ref={nav}>
        <div className="settings-nav-title">Settings</div>
        {SECTIONS.map(([k, name]) => (
          <button key={k} className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined} onClick={() => onSection(k)}>
            {name}
          </button>
        ))}
      </nav>
      <div className="settings-pane">
        <div className="settings-head">
          <h3>{label}</h3>
          <form method="dialog">
            <button className="icon-btn close-x" aria-label="Close settings">
              <Icon name="close" />
            </button>
          </form>
        </div>
        {section === 'general' && <General prefs={prefs} onPrefs={onPrefs} />}
        {section === 'keys' && <AgentKeys allMock={bots.length > 0 && bots.every((b) => b.agent === 'mock')} />}
        {section === 'usage' && (
          <Activity
            embedded
            bots={bots}
            onOpenBot={(id) => {
              dlg.current?.close();
              onOpenBot(id);
            }}
          />
        )}
        {section === 'about' && <About config={config} />}
      </div>
    </dialog>
  );
}

function zones() {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [browserTz()];
  }
}

function General({ prefs, onPrefs }) {
  const [err, setErr] = useState('');
  const [notif, setNotif] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));
  const here = browserTz();
  const setTz = (tz) =>
    api
      .setPrefs({ tz })
      .then((p) => {
        setErr('');
        onPrefs(p);
        toast(p.tzPinned ? `Time zone set to ${p.tz.replaceAll('_', ' ')}.` : 'Time zone follows your browser now.');
      })
      .catch((x) => setErr(x.message));
  const value = prefs?.tzPinned ? prefs.tz : '';
  const list = zones();
  return (
    <div className="stack settings-section">
      <label>
        Time zone
        <select aria-label="Time zone" value={value} onChange={(e) => setTz(e.target.value || null)}>
          <option value="">Automatic ({prefs?.tz && !prefs.tzPinned ? prefs.tz : here})</option>
          {(list.includes(value) || !value ? list : [value, ...list]).map((z) => (
            <option key={z} value={z}>
              {z.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
        <span className="muted small">
          Used for routines and to tell teammates your local time.
          {!prefs?.tzPinned && ' Automatic follows the browser you last messaged from.'}
        </span>
      </label>
      {!prefs?.tzPinned && prefs?.tz && prefs.tz !== here && (
        <div className="warn small tz-fix">
          Another browser set it to {prefs.tz}, but this one is in {here}.{' '}
          <button className="link" onClick={() => setTz(here)}>
            Use {here}
          </button>
        </div>
      )}
      <div className="setting-row">
        <div>
          <div>Desktop notifications</div>
          <span className="muted small">When a teammate needs your OK and this tab isn't in front.</span>
        </div>
        {notif === 'granted' && <span className="ok-chip">On</span>}
        {notif === 'default' && (
          <button
            className="ghost"
            onClick={() =>
              Notification.requestPermission()
                .then(setNotif)
                .catch(() => {})
            }
          >
            Turn on
          </button>
        )}
        {notif === 'denied' && <span className="muted small">Blocked by the browser</span>}
        {notif === 'unsupported' && <span className="muted small">Not supported here</span>}
      </div>
      <div className="setting-row">
        <div>
          <div>Keyboard shortcuts</div>
          <span className="muted small">Jump between teammates, approvals and settings. Press ? anywhere to see them.</span>
        </div>
        <button className="ghost" onClick={() => window.dispatchEvent(new Event('crew:shortcuts'))}>
          Show
        </button>
      </div>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}

// Agent keys: set once, every teammate's agent gets them on its next turn. The server never sends values back.
function AgentKeys({ allMock }) {
  const [keys, setKeys] = useState(null);
  const [draft, setDraft] = useState({});
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    api
      .settings()
      .then((r) => setKeys(r.keys))
      .catch((x) => setErr(x.message));
  }, []);
  const save = async (patch) => {
    setErr('');
    setMsg('');
    try {
      const r = await api.saveSettings(patch);
      setKeys(r.keys);
      setDraft({});
      setMsg('Saved.');
    } catch (x) {
      setErr(x.message);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    const patch = Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim()));
    if (Object.keys(patch).length) save(patch);
  };
  return (
    <form className="stack settings-section" onSubmit={submit}>
      <p className="muted">Shared by every teammate. Saved on your server and never shown again.</p>
      {allMock && <p className="muted small">Your teammates all use the mock agent, which doesn't need keys.</p>}
      {!keys && !err && <div className="muted">Loading…</div>}
      {(keys || []).map((k) => (
        <div key={k.key} className="stack key-field">
          <label>
            <span>
              {k.label} {k.set ? <span className="ok-chip">set</span> : <span className="muted small">not set</span>}
            </span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft[k.key] || ''}
              placeholder={k.set ? '••••••••' : 'Paste the key'}
              onChange={(e) => setDraft({ ...draft, [k.key]: e.target.value })}
              aria-label={k.label}
              aria-describedby={`hint-${k.key}`}
            />
          </label>
          <span className="muted small" id={`hint-${k.key}`}>
            <Inline text={k.hint || ''} />{' '}
            {k.set && (
              <ConfirmButton small label={`Remove ${k.label}`} question={`Remove the ${k.label}?`} yes="Yes, remove" onConfirm={() => save({ [k.key]: '' })} />
            )}
          </span>
        </div>
      ))}
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {msg && (
        <div className="ok small" role="status">
          {msg}
        </div>
      )}
      <div className="row">
        <button className="primary" type="submit" disabled={!Object.values(draft).some((v) => v.trim())}>
          Save
        </button>
      </div>
    </form>
  );
}

const MODE = { sprites: 'Fly Sprites', docker: 'Docker', local: 'Local mock' };

function About({ config }) {
  const [log, setLog] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api
      .changelog()
      .then(setLog)
      .catch((x) => setErr(x.message));
  }, []);
  return (
    <div className="settings-section about">
      <dl className="facts">
        <dt>Version</dt>
        <dd>{versionLabel(config) || '—'}</dd>
        {config?.built && (
          <>
            <dt>Deployed</dt>
            <dd>{when(config.built)}</dd>
          </>
        )}
        <dt>Running on</dt>
        <dd>{MODE[config?.mode] || config?.mode}</dd>
        <dt>Help</dt>
        <dd>
          <a href="https://github.com/mccre110/spritecrew#readme" target="_blank" rel="noreferrer">
            README ↗
          </a>
        </dd>
      </dl>
      <h4>What's new</h4>
      {err && <div className="err">{err}</div>}
      {!log && !err && <div className="muted">Loading…</div>}
      {(log || [])
        .map((r) => ({ ...r, items: r.items.filter((t) => !/^For developers:/i.test(t)) }))
        .filter((r) => r.items.length)
        .map((r) => (
          <section key={r.version} className="release" aria-label={r.version === 'Unreleased' ? 'Next release' : `v${r.version}`}>
            <h5>
              {r.version === 'Unreleased' ? 'Next release' : `v${r.version}`}
              {r.date && <span className="muted small"> · {r.date}</span>}
              {r.version === config?.version && <span className="chip ok">running</span>}
            </h5>
            <ul>
              {r.items.map((t, i) => (
                <li key={i}>
                  <Inline text={t} />
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
