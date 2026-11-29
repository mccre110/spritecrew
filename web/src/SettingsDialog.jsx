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
  ['marketplace', 'Marketplace'],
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
  const seenKeys = useRef(false);
  if (section === 'keys') seenKeys.current = true;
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
        {/* Kept mounted once opened, so a key you typed survives a look at another section. */}
        {(section === 'keys' || seenKeys.current) && (
          <div hidden={section !== 'keys'}>
            <AgentKeys allMock={bots.length > 0 && bots.every((b) => b.agent === 'mock')} />
          </div>
        )}
        {section === 'marketplace' && <Registries />}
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
  const [shown, setShown] = useState(null);
  const tzTimer = useRef(null);
  const tzPending = useRef(undefined);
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
  // Closing Settings right after picking still saves the pick.
  useEffect(
    () => () => {
      clearTimeout(tzTimer.current);
      if (tzPending.current !== undefined) setTz(tzPending.current || null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const value = prefs?.tzPinned ? prefs.tz : '';
  const list = zones();
  return (
    <div className="stack settings-section">
      <label>
        Time zone
        <select
          aria-label="Time zone"
          value={shown ?? value}
          onChange={(e) => {
            // Arrowing through a closed select fires a change per step; save once the person settles.
            const v = e.target.value;
            setShown(v);
            tzPending.current = v;
            clearTimeout(tzTimer.current);
            tzTimer.current = setTimeout(() => {
              tzPending.current = undefined;
              setTz(v || null).finally(() => setShown(null));
            }, 900);
          }}
        >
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
          <div>Browser alerts</div>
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
          <ShortcutsHint />
        </div>
        <button className="ghost" onClick={() => window.dispatchEvent(new Event('crew:shortcuts'))}>
          Show
        </button>
      </div>
      <SingleKeys />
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
      const k = (keys || []).find((k) => x.message.startsWith(k.label));
      if (k) setTimeout(() => document.getElementById(`key-${k.key}`)?.focus(), 0);
    }
  };
  // A key the server refused names it by its label; link the error to that field.
  const errKey = err ? (keys || []).find((k) => err.startsWith(k.label))?.key : null;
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
              {k.label}{' '}
              <span id={`state-${k.key}`} className={k.set ? 'ok-chip' : 'muted small'}>
                {k.set ? 'set' : 'not set'}
              </span>
            </span>
            <input
              id={`key-${k.key}`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft[k.key] || ''}
              placeholder={k.set ? '••••••••' : 'Paste the key'}
              onChange={(e) => setDraft({ ...draft, [k.key]: e.target.value })}
              aria-invalid={errKey === k.key || undefined}
              aria-describedby={`state-${k.key} hint-${k.key}${errKey === k.key ? ' keys-err' : ''}`}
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
        <div className="err" role="alert" id="keys-err">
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

// Extra marketplace registries: anyone can host a JSON array of templates, and its teammates show up in the Marketplace.
function Registries() {
  const [list, setList] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const input = useRef(null);
  useEffect(() => {
    const load = () =>
      api
        .registries()
        .then((l) => {
          setList(l);
          setLoadErr('');
        })
        .catch((x) => setLoadErr(x.message));
    load();
    // Offline when this opened? Load again once the server answers.
    window.addEventListener('crew:online', load);
    return () => window.removeEventListener('crew:online', load);
  }, []);
  const add = async (e) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    if (!/^https?:\/\/[^\s/]+\.?[^\s]*$/i.test(url.trim())) {
      setErr('Enter the full address, starting with https:// (or http://), e.g. https://example.com/crew.json.');
      input.current?.focus();
      return;
    }
    setBusy(true);
    setErr('');
    try {
      setList(await api.addRegistry(url.trim()));
      window.dispatchEvent(new Event('crew:registries'));
      setUrl('');
      toast('Registry added. Its teammates are in the Marketplace.');
      // Add disables itself once the field is empty, so keep focus on the field.
      setTimeout(() => input.current?.focus(), 0);
    } catch (x) {
      // A network error isn't the URL's fault, so it doesn't go under the field.
      if (x.status === 0) return toast(x.message);
      setErr(x.message);
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };
  const remove = async (u) => {
    try {
      setList(await api.removeRegistry(u));
      window.dispatchEvent(new Event('crew:registries'));
      setErr('');
      setLoadErr('');
      if (url.trim() === u) setUrl('');
      toast('Registry removed.');
      // Its row is gone; land on the field below.
      setTimeout(() => input.current?.focus(), 0);
    } catch (x) {
      setLoadErr(x.message);
    }
  };
  return (
    <div className="stack settings-section">
      <p className="muted">Add teammates from other registries to your Marketplace.</p>
      {!list && !loadErr && <div className="muted">Loading…</div>}
      {loadErr && (
        <div className="err" role="alert">
          {loadErr}
        </div>
      )}
      {list && (
        <ul className="registries" aria-label="Registries">
          <li className="setting-row">
            <div>
              <div>Built-in</div>
              <span className="muted small">Ships with Spritecrew</span>
            </div>
          </li>
          {list.map((r) => (
            <li key={r.url} className="setting-row">
              <div className="registry-url">
                <div>{r.url}</div>
                <span className={`small ${r.error ? 'warn' : 'muted'}`}>
                  {r.error ? `Can't load: ${r.error}` : `${r.count} teammate${r.count === 1 ? '' : 's'}`}
                </span>
              </div>
              {r.from === 'env' ? (
                <span className="muted small" title="Set on the server in CREW_REGISTRY_URLS">
                  Set on server
                </span>
              ) : (
                <ConfirmButton
                  small
                  label="Remove"
                  name={`Remove registry ${r.url}`}
                  question="Remove this registry?"
                  yes="Yes, remove"
                  onConfirm={() => remove(r.url)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="stack" onSubmit={add} noValidate>
        <label>
          Add a registry
          <input
            ref={input}
            type="url"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            placeholder="https://example.com/crew.json"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setErr('');
            }}
            aria-invalid={!!err || undefined}
            aria-describedby="registry-hint"
          />
        </label>
        <span id="registry-hint" className={err ? 'err small' : 'muted small'} role={err ? 'alert' : undefined}>
          {err || 'A link to a JSON list of teammate templates.'}
        </span>
        <div className="row">
          <button className="primary" type="submit" disabled={busy || !url.trim()}>
            {busy ? 'Checking…' : 'Add'}
          </button>
        </div>
      </form>
    </div>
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

// / and ? work without a modifier; people using speech input or a switch can turn that off.
export const singleKeysOn = () => {
  try {
    return localStorage.getItem('crewSingleKeys') !== 'off';
  } catch {
    return true;
  }
};
function ShortcutsHint() {
  const [on, setOn] = useState(singleKeysOn);
  useEffect(() => {
    const f = () => setOn(singleKeysOn());
    window.addEventListener('crew:singlekeys', f);
    return () => window.removeEventListener('crew:singlekeys', f);
  }, []);
  return <span className="muted small">Jump between teammates, approvals and settings.{on ? ' Press ? anywhere to see them.' : ''}</span>;
}
function SingleKeys() {
  const [on, setOn] = useState(singleKeysOn);
  return (
    <label className="setting-row single-keys">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          try {
            localStorage.setItem('crewSingleKeys', e.target.checked ? 'on' : 'off');
          } catch {
            /* private window: on for this visit only */
          }
          window.dispatchEvent(new Event('crew:singlekeys'));
        }}
      />
      <span>
        Single-key shortcuts
        <span className="muted small block"> / to write and ? for the list. Turn off if they get in the way of speech input.</span>
      </span>
    </label>
  );
}
