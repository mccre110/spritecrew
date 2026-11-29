import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';
import { inlineLink } from '@/lib/styles';
import { Modal, Title, CloseX } from './Modal.jsx';
import { api } from './api.js';
import { Activity } from './Activity.jsx';
import { Inline } from './Markdown.jsx';
import { ConfirmButton, toast } from './Confirm.jsx';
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
  const nav = useRef(null);
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.focus();
  }, []);
  const label = SECTIONS.find(([k]) => k === section)?.[1] || 'General';
  const seenKeys = useRef(false);
  if (section === 'keys') seenKeys.current = true;
  return (
    <Modal
      onClose={onClose}
      showClose={false}
      className="settings-modal flex h-[min(640px,calc(100dvh-2rem))] flex-row gap-0 overflow-hidden p-0 sm:max-w-3xl phone:h-[calc(100dvh-1rem)] phone:max-w-[calc(100%-1rem)] phone:flex-col"
    >
      <Title className="sr-only">Settings</Title>
      <nav
        className="settings-nav flex w-48 flex-none flex-col gap-0.5 border-r bg-sidebar p-2 phone:w-auto phone:flex-row phone:overflow-x-auto phone:border-r-0 phone:border-b"
        aria-label="Settings sections"
        ref={nav}
      >
        <div className="px-2 py-2 text-sm font-semibold phone:hidden">Settings</div>
        {SECTIONS.map(([k, name]) => (
          <Button
            key={k}
            variant="ghost"
            size="sm"
            className={cn(
              'flex-none justify-start px-2 font-normal hover:bg-sidebar-accent',
              section === k ? 'on bg-sidebar-accent font-medium' : 'text-muted-foreground hover:text-foreground',
            )}
            aria-current={section === k ? 'page' : undefined}
            onClick={() => onSection(k)}
          >
            {name}
          </Button>
        ))}
      </nav>
      <div className="settings-pane flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="settings-head flex h-14 flex-none items-center justify-between border-b px-5">
          <h3 className="font-semibold">{label}</h3>
          <CloseX className="static" label="Close settings" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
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
                onClose();
                onOpenBot(id);
              }}
            />
          )}
          {section === 'about' && <About config={config} />}
        </div>
      </div>
    </Modal>
  );
}

// One line of a settings list: what it is on the left, its control on the right.
function Row({ title, hint, children, className }) {
  return (
    <div className={cn('setting-row flex items-center justify-between gap-4 py-3 [&>:last-child:not(:first-child)]:flex-none', className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-sm font-medium">{title}</div>
        {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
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
    <div className="settings-section flex flex-col divide-y">
      <div className="flex flex-col gap-2 pb-4">
        <label className="flex flex-col gap-2 text-sm">
          <span className="font-medium">Time zone</span>
          <NativeSelect
            aria-label="Time zone"
            className="w-full"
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
            <NativeSelectOption value="">Automatic ({prefs?.tz && !prefs.tzPinned ? prefs.tz : here})</NativeSelectOption>
            {(list.includes(value) || !value ? list : [value, ...list]).map((z) => (
              <NativeSelectOption key={z} value={z}>
                {z.replaceAll('_', ' ')}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <span className="text-muted-foreground">
            Used for routines and to tell teammates your local time.
            {!prefs?.tzPinned && ' Automatic follows the browser you last messaged from.'}
          </span>
        </label>
        {!prefs?.tzPinned && prefs?.tz && prefs.tz !== here && (
          <div className="text-warn tz-fix text-sm">
            Another browser set it to {prefs.tz}, but this one is in {here}.{' '}
            <Button variant="link" className={cn(inlineLink, 'text-sm')} onClick={() => setTz(here)}>
              Use {here}
            </Button>
          </div>
        )}
      </div>
      <Row title="Browser alerts" hint="When a teammate needs your OK and this tab isn't in front.">
        {notif === 'granted' && (
          <Badge variant="outline" className="ok-chip text-ok">
            On
          </Badge>
        )}
        {notif === 'default' && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              Notification.requestPermission()
                .then(setNotif)
                .catch(() => {})
            }
          >
            Turn on
          </Button>
        )}
        {notif === 'denied' && <span className="text-sm text-muted-foreground">Blocked by the browser</span>}
        {notif === 'unsupported' && <span className="text-sm text-muted-foreground">Not supported here</span>}
      </Row>
      <Row title="Keyboard shortcuts" hint={<ShortcutsHint />}>
        <Button variant="outline" size="sm" onClick={() => window.dispatchEvent(new Event('crew:shortcuts'))}>
          Show
        </Button>
      </Row>
      <SingleKeys />
      {err && (
        <div className="err text-sm text-destructive pt-3" role="alert">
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
    <form className="settings-section flex flex-col gap-4" onSubmit={submit}>
      <p className="text-sm text-muted-foreground">Shared by every teammate. Saved on your server and never shown again.</p>
      {allMock && <p className="text-sm text-muted-foreground">Your teammates all use the mock agent, which doesn't need keys.</p>}
      {!keys && !err && <div className="text-sm text-muted-foreground">Loading…</div>}
      {(keys || []).map((k) => (
        <div key={k.key} className="key-field flex flex-col gap-2">
          <label className="flex flex-col gap-2 text-sm">
            <span className="flex items-center gap-2 font-medium">
              {k.label}{' '}
              {k.set ? (
                <Badge id={`state-${k.key}`} variant="outline" className="ok-chip text-ok">
                  set
                </Badge>
              ) : (
                <span id={`state-${k.key}`} className="text-xs font-normal text-muted-foreground">
                  not set
                </span>
              )}
            </span>
            <Input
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
          <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" id={`hint-${k.key}`}>
            <span>
              <Inline text={k.hint || ''} />
            </span>
            {k.set && (
              <ConfirmButton small label={`Remove ${k.label}`} question={`Remove the ${k.label}?`} yes="Yes, remove" onConfirm={() => save({ [k.key]: '' })} />
            )}
          </span>
        </div>
      ))}
      {err && (
        <div className="err text-sm text-destructive" role="alert" id="keys-err">
          {err}
        </div>
      )}
      {msg && (
        <div className="text-ok text-sm" role="status">
          {msg}
        </div>
      )}
      <div>
        <Button type="submit" disabled={!Object.values(draft).some((v) => v.trim())}>
          Save
        </Button>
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
    <div className="settings-section flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Add teammates from other registries to your Marketplace.</p>
      {!list && !loadErr && <div className="text-sm text-muted-foreground">Loading…</div>}
      {loadErr && (
        <div className="err text-sm text-destructive" role="alert">
          {loadErr}
        </div>
      )}
      {list && (
        <ul className="registries flex flex-col divide-y rounded-lg border px-4" aria-label="Registries">
          <li className="setting-row flex items-center justify-between gap-4 py-3">
            <div className="flex flex-col">
              <div className="text-sm font-medium">Built-in</div>
              <span className="text-sm text-muted-foreground">Ships with Spritecrew</span>
            </div>
          </li>
          {list.map((r) => (
            <li key={r.url} className="setting-row flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="registry-url flex min-w-0 flex-col">
                <div className="text-sm font-medium break-all">{r.url}</div>
                <span className={cn('text-sm', r.error ? 'warn' : 'text-muted-foreground')}>
                  {r.error ? `Can't load: ${r.error}` : `${r.count} teammate${r.count === 1 ? '' : 's'}`}
                </span>
              </div>
              {r.from === 'env' ? (
                <span className="text-sm text-muted-foreground" title="Set on the server in CREW_REGISTRY_URLS">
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
      <form className="flex flex-col gap-2" onSubmit={add} noValidate>
        <label className="flex flex-col gap-2 text-sm">
          <span className="font-medium">Add a registry</span>
          <Input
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
        <span id="registry-hint" className={err ? 'err' : 'text-sm text-muted-foreground'} role={err ? 'alert' : undefined}>
          {err || 'A link to a JSON list of teammate templates.'}
        </span>
        <div className="pt-1">
          <Button type="submit" disabled={busy || !url.trim()}>
            {busy ? 'Checking…' : 'Add'}
          </Button>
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
    <div className="settings-section about flex flex-col gap-5">
      <dl className="facts grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Version</dt>
        <dd>{versionLabel(config) || '—'}</dd>
        {config?.built && (
          <>
            <dt className="text-muted-foreground">Deployed</dt>
            <dd>{when(config.built)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Running on</dt>
        <dd>{MODE[config?.mode] || config?.mode}</dd>
        <dt className="text-muted-foreground">Help</dt>
        <dd>
          <a href="https://github.com/mccre110/spritecrew#readme" target="_blank" rel="noreferrer">
            README ↗
          </a>
        </dd>
      </dl>
      <div className="flex flex-col gap-1">
        <h4 className="mb-2 font-semibold">What's new</h4>
        {err && <div className="err text-sm text-destructive">{err}</div>}
        {!log && !err && <div className="text-sm text-muted-foreground">Loading…</div>}
        {(log || [])
          .map((r) => ({ ...r, items: r.items.filter((t) => !/^For developers:/i.test(t)) }))
          .filter((r) => r.items.length)
          .map((r) => (
            <section key={r.version} className="release" aria-label={r.version === 'Unreleased' ? 'Next release' : `v${r.version}`}>
              <h5 className="flex items-center gap-2 text-sm font-semibold">
                {r.version === 'Unreleased' ? 'Next release' : `v${r.version}`}
                {r.date && <span className="text-xs font-normal text-muted-foreground">{r.date}</span>}
                {r.version === config?.version && <Badge variant="secondary">running</Badge>}
              </h5>
              <ul className="mt-1 mb-3 flex list-disc flex-col gap-1 pl-5 text-sm">
                {r.items.map((t, i) => (
                  <li key={i}>
                    <Inline text={t} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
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
  return <span>Jump between teammates, approvals and settings.{on ? ' Press ? anywhere to see them.' : ''}</span>;
}
function SingleKeys() {
  const [on, setOn] = useState(singleKeysOn);
  return (
    <div className="setting-row single-keys flex items-center justify-between gap-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor="single-keys" className="text-sm font-medium">
          Single-key shortcuts
        </label>
        <span className="text-sm text-muted-foreground" id="single-keys-hint">
          / to write and ? for the list. Turn off if they get in the way of speech input.
        </span>
      </div>
      <Switch
        id="single-keys"
        aria-describedby="single-keys-hint"
        checked={on}
        onCheckedChange={(v) => {
          setOn(v);
          try {
            localStorage.setItem('crewSingleKeys', v ? 'on' : 'off');
          } catch {
            /* private window: on for this visit only */
          }
          window.dispatchEvent(new Event('crew:singlekeys'));
        }}
      />
    </div>
  );
}
