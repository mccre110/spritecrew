import { useCallback, useEffect, useRef, useState } from 'react';
import { lazy, Suspense } from 'react';
import { api } from './api.js';
import { Routines } from './Routines.jsx';
import { Memory } from './Memory.jsx';
import { Room } from './Room.jsx';
import { Preview } from './Preview.jsx';
import { Rules, AllowForm } from './Rules.jsx';
import { Activity } from './Activity.jsx';
import { Markdown, Inline, safeUrl } from './Markdown.jsx';
import { PALETTE, colorOf, avatarStyle } from './colors.js';
import { PickList, BotPicks } from './ConnectorPicks.jsx';

const Terminal = lazy(() => import('./Terminal.jsx'));

const STATUS = { provisioning: 'Setting up Sprite…', idle: 'Idle', working: 'Working…', waiting: 'Needs your OK', error: 'Error' };
const PROVIDER = { github: 'GitHub', kagi: 'Kagi', slack_bot: 'Slack', slack: 'Slack', openrouter: 'OpenRouter' };
const providerName = (p) => PROVIDER[p] || p;
const ROOM = '_room';
const AGENT_LABEL = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', mock: 'Mock agent' };
const initial = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';
// One-line preview text: Markdown marks stripped.
const plain = (t) =>
  String(t)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`~#>]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
const isPending = (m) => m.role === 'approval' && m.state === 'pending';

// A desktop notification when a teammate needs your OK and you're looking elsewhere.
const notified = new Set();
function notifyApproval(botId, m) {
  if (notified.has(m.id) || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  notified.add(m.id);
  const n = new Notification(`${botId} needs your OK`, { body: m.text || `${m.request.method} ${m.request.path}`, tag: m.id });
  n.onclick = () => {
    window.focus();
    n.close();
  };
}
const askForNotifications = () => {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
};

export default function App() {
  const [config, setConfig] = useState(null);
  const [bots, setBots] = useState(null);
  const [active, setActive] = useState(null);
  const [threads, setThreads] = useState({});
  const [view, setView] = useState('thread'); // thread | group | new | market | settings | activity
  const [groups, setGroups] = useState([]);
  const [activeGroup, setActiveGroup] = useState(ROOM);
  const [editingGroup, setEditingGroup] = useState(null); // null | 'new' | group id
  const [sideW, setSideW] = useState(() => {
    try {
      return Number(localStorage.getItem('sideWidth')) || 280;
    } catch {
      return 280;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const [online, setOnline] = useState(true);
  const [authError, setAuthError] = useState(false);
  const loaded = useRef(new Set());
  const build = useRef(null); // the server build this tab loaded; a different one after a reconnect means a deploy
  const [updated, setUpdated] = useState(false);
  const [whatsNew, setWhatsNew] = useState(false);

  const loadThread = useCallback(
    (id) =>
      (id.startsWith('_') ? api.groupMessages(id) : api.messages(id))
        .then((list) => {
          loaded.current.add(id);
          setThreads((t) => ({ ...t, [id]: list }));
        })
        .catch(() => {}),
    [],
  );

  // Full resync: on first load and after every event-stream reconnect (e.g. server restart).
  const resync = useCallback(async () => {
    try {
      const [cfg, list, gs] = await Promise.all([api.config(), api.bots(), api.groups()]);
      setConfig(cfg);
      const b = `${cfg.version}+${cfg.commit}`;
      if (!build.current) build.current = b;
      else if (build.current !== b) setUpdated(true);
      setBots(list);
      setGroups(gs);
      setActive((a) => (a && list.some((b) => b.id === a) ? a : list[0]?.id || null));
      await Promise.all([...loaded.current].filter((id) => gs.some((g) => g.id === id) || list.some((b) => b.id === id)).map(loadThread));
    } catch (e) {
      if (e.status === 401) setAuthError(true);
    }
  }, [loadThread]);

  useEffect(() => {
    resync();
    // Also resync when the tab comes back into view, so a deploy is noticed even without a reconnect.
    const back = () => document.visibilityState === 'visible' && resync();
    document.addEventListener('visibilitychange', back);
    window.addEventListener('crew:resync', resync);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('crew:resync', resync);
    };
  }, [resync]);
  useEffect(
    () =>
      api.events(
        (e) => {
          if (e.type === 'bot')
            setBots((bs) => ((bs || []).some((b) => b.id === e.bot.id) ? bs.map((b) => (b.id === e.bot.id ? e.bot : b)) : [...(bs || []), e.bot]));
          if (e.type === 'connectors')
            api
              .config()
              .then(setConfig)
              .catch(() => {});
          if (e.type === 'bot_removed') setBots((bs) => (bs || []).filter((b) => b.id !== e.botId));
          if (e.type === 'group')
            setGroups((gs) => (gs.some((g) => g.id === e.group.id) ? gs.map((g) => (g.id === e.group.id ? e.group : g)) : [...gs, e.group]));
          if (e.type === 'group_removed') setGroups((gs) => gs.filter((g) => g.id !== e.groupId));
          if (e.type === 'message' && isPending(e.message)) notifyApproval(e.botId, e.message);
          if (e.type === 'message')
            setThreads((t) => {
              const list = t[e.botId] || [];
              const i = list.findIndex((m) => m.id === e.message.id);
              return { ...t, [e.botId]: i < 0 ? [...list, e.message] : list.map((m, k) => (k === i ? e.message : m)) };
            });
        },
        () => {
          setOnline(true);
          resync();
        },
        () => setOnline(false),
      ),
    [resync],
  );

  useEffect(() => {
    if (active && !loaded.current.has(active)) loadThread(active);
  }, [active, loadThread]);
  useEffect(() => {
    if (view === 'group' && activeGroup && !loaded.current.has(activeGroup)) loadThread(activeGroup);
  }, [view, activeGroup, loadThread]);
  useEffect(() => {
    try {
      localStorage.setItem('sideWidth', String(sideW));
    } catch {
      /* private mode */
    }
  }, [sideW]);
  // Every bot's last message feeds the sidebar preview and badges.
  useEffect(() => {
    for (const b of bots || []) if (!loaded.current.has(b.id)) loadThread(b.id);
  }, [bots, loadThread]);

  if (authError) return <AuthNeeded />;

  const bot = (bots || []).find((b) => b.id === active);
  const group = groups.find((g) => g.id === activeGroup);
  const go = (v, id) => {
    setView(v);
    if (id) (v === 'group' ? setActiveGroup : setActive)(id);
    setDrawer(false);
  };
  const afterDelete = (id) => {
    const rest = (bots || []).filter((b) => b.id !== id);
    setActive(rest[0]?.id || null);
  };

  let main;
  if (view === 'activity') main = <Activity bots={bots || []} onOpenBot={(id) => go('thread', id)} />;
  else if (view === 'group' && group)
    main = (
      <Room
        key={group.id}
        group={group}
        bots={bots || []}
        messages={threads[group.id] || []}
        onOpenBot={(id) => go('thread', id)}
        onEdit={() => setEditingGroup(group.id)}
      />
    );
  else if (view === 'settings') main = <Settings onDone={bots?.length ? () => go('thread') : null} />;
  else if (view === 'market') main = <Marketplace config={config} bots={bots || []} onAdded={(b) => go('thread', b.id)} />;
  else if (view === 'new') main = <NewBot config={config} onCreated={(b) => go('thread', b.id)} onCancel={bots?.length ? () => go('thread') : null} />;
  else if (bots && !bots.length) main = <Welcome config={config} bots={bots} onAdded={(b) => go('thread', b.id)} onBuild={() => go('new')} />;
  else if (bot)
    main = (
      <Thread
        key={bot.id}
        bot={bot}
        bots={bots || []}
        onOpenBot={(id) => go('thread', id)}
        config={config}
        messages={threads[bot.id] || []}
        onDeleted={afterDelete}
        onSettings={() => go('settings')}
      />
    );
  else main = <div className="empty muted">Loading…</div>;

  const pendingIn = (id) => (threads[id] || []).filter(isPending).length;
  return (
    <div className={`app ${drawer ? 'drawer-open' : ''}`} style={{ '--side': `${sideW}px` }}>
      <button className="hamburger" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
        ☰
      </button>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <aside className="sidebar" aria-label="Your crew">
        <div className="brand">
          <span className="logo" aria-hidden>
            ✦
          </span>{' '}
          Spritecrew
          {config && <span className={`mode ${config.mode}`}>{{ sprites: 'Fly Sprites', docker: 'Docker', local: 'Local mock' }[config.mode]}</span>}
        </div>
        <div className="tagline">AI teammates on their own Fly Sprites. They can't act without your OK.</div>
        {!online && (
          <div className="offline" role="status">
            Reconnecting to the server…
          </div>
        )}
        {updated && (
          <div className="updated" role="status">
            Spritecrew was updated.{' '}
            <button className="linkish" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        )}
        <div className="side-scroll">
          {bots?.length > 0 && (
            <section className="side-section" aria-label="Groups">
              <div className="side-label">
                <span>Groups</span>
                <button className="icon-btn" aria-label="New group" title="New group" onClick={() => setEditingGroup('new')}>
                  +
                </button>
              </div>
              {groups.map((g) => {
                const current = view === 'group' && activeGroup === g.id;
                return (
                  <button
                    key={g.id}
                    className={`side-btn group-btn ${current ? 'active' : ''}`}
                    aria-current={current ? 'page' : undefined}
                    onClick={() => go('group', g.id)}
                  >
                    <span aria-hidden className="hash">
                      #
                    </span>
                    <span className="group-name">{g.name}</span>
                    <span className="muted small">{g.everyone ? 'all' : g.members.length}</span>
                  </button>
                );
              })}
              {!groups.length && <div className="muted small">No groups. Add one with +.</div>}
            </section>
          )}
          <nav className="bots side-section" aria-label="Teammates">
            {bots?.length > 0 && (
              <div className="side-label">
                <span>Teammates</span>
                <button className={`icon-btn ${view === 'new' ? 'active' : ''}`} aria-label="New teammate" title="New teammate" onClick={() => go('new')}>
                  +
                </button>
              </div>
            )}
            {(bots || []).map((b) => {
              const list = threads[b.id] || [];
              const pending = pendingIn(b.id);
              const last = [...list].reverse().find((m) => m.role === 'bot' || m.role === 'user');
              const current = b.id === active && view === 'thread';
              return (
                <button
                  key={b.id}
                  className={`botrow ${current ? 'active' : ''}`}
                  aria-current={current ? 'page' : undefined}
                  onClick={() => go('thread', b.id)}
                >
                  <span className={`avatar ${b.status === 'working' ? 'busy' : ''}`} style={avatarStyle(b)} aria-hidden>
                    {initial(b.name)}
                  </span>
                  <span className="meta">
                    <span className="name">{b.name}</span>
                    <span className={`status s-${b.status}`}>
                      {STATUS[b.status] || b.status}
                      {last && b.status === 'idle' ? ` · ${plain(last.text)}` : ''}
                    </span>
                  </span>
                  {pending > 0 && (
                    <span className="badge" aria-label={`${pending} waiting for approval`}>
                      {pending}
                    </span>
                  )}
                </button>
              );
            })}
            {bots && !bots.length && (
              <button className={`side-btn new ${view === 'new' ? 'active' : ''}`} onClick={() => go('new')}>
                + New teammate
              </button>
            )}
            <button className={`side-btn market-btn ${view === 'market' ? 'active' : ''}`} onClick={() => go('market')}>
              Marketplace
            </button>
          </nav>
        </div>
        <div className="side-foot">
          <MainMenu view={view} go={go} config={config} onWhatsNew={() => setWhatsNew(true)} />
          <Connectors config={config} />
        </div>
        <div
          className="resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          tabIndex={0}
          aria-valuemin={SIDE_MIN}
          aria-valuemax={SIDE_MAX}
          aria-valuenow={sideW}
          onPointerDown={(e) => startResize(e, sideW, setSideW)}
          onDoubleClick={() => setSideW(280)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              setSideW((w) => clampSide(w + (e.key === 'ArrowLeft' ? -20 : 20)));
            }
          }}
        />
      </aside>
      <main className="main">{main}</main>
      {whatsNew && <WhatsNew config={config} onClose={() => setWhatsNew(false)} />}
      {editingGroup && (
        <GroupDialog
          bots={bots || []}
          group={editingGroup === 'new' ? null : groups.find((g) => g.id === editingGroup)}
          onClose={() => setEditingGroup(null)}
          onSaved={(g) => {
            setGroups((gs) => (gs.some((x) => x.id === g.id) ? gs.map((x) => (x.id === g.id ? g : x)) : [...gs, g]));
            go('group', g.id);
          }}
          onDeleted={(id) => {
            setGroups((gs) => gs.filter((g) => g.id !== id));
            if (activeGroup === id) go('thread');
          }}
        />
      )}
    </div>
  );
}

const SIDE_MIN = 220,
  SIDE_MAX = 480;
const clampSide = (w) => Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(w)));
function startResize(e, from, set) {
  e.preventDefault();
  const x0 = e.clientX;
  const move = (ev) => set(clampSide(from + ev.clientX - x0));
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.classList.remove('resizing');
  };
  document.body.classList.add('resizing');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// A pop-up menu that closes on outside click or Escape.
function usePopup() {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    const esc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, box };
}

// Bottom-left menu: settings and the less frequent places.
function MainMenu({ view, go, config, onWhatsNew }) {
  const { open, setOpen, box } = usePopup();
  const [notif, setNotif] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));
  const pick = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="main-menu" ref={box}>
      {open && (
        <div className="menu-pop" role="menu" aria-label="Menu">
          <button role="menuitem" className={view === 'settings' ? 'on' : ''} onClick={pick(() => go('settings'))}>
            <span aria-hidden>⚙</span> Agent keys
          </button>
          <button role="menuitem" className={view === 'activity' ? 'on' : ''} onClick={pick(() => go('activity'))}>
            <span aria-hidden>$</span> Activity &amp; cost
          </button>
          {notif === 'default' && (
            <button
              role="menuitem"
              onClick={pick(() =>
                Notification.requestPermission()
                  .then(setNotif)
                  .catch(() => {}),
              )}
            >
              <span aria-hidden>🔔</span> Turn on notifications
            </button>
          )}
          {notif === 'denied' && <div className="menu-note muted small">Notifications are blocked in this browser's site settings.</div>}
          <hr />
          <a role="menuitem" href="https://github.com/mccre110/spritecrew#readme" target="_blank" rel="noreferrer">
            <span aria-hidden>?</span> Help &amp; docs ↗
          </a>
          {config?.version && (
            <button role="menuitem" className="menu-version" onClick={pick(onWhatsNew)}>
              <span>What's new</span>
              <span className="muted small">{versionLabel(config)}</span>
            </button>
          )}
        </div>
      )}
      <button
        className={`icon-btn menu-btn ${open || view === 'settings' || view === 'activity' ? 'active' : ''}`}
        aria-label="Menu"
        title="Settings and more"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ☰
      </button>
    </div>
  );
}

const versionLabel = (c) => `v${c.version}${c.commit ? ` · ${c.commit}` : ''}`;

// The changelog, newest first, with the running version on top.
function WhatsNew({ config, onClose }) {
  const dlg = useRef(null);
  const [log, setLog] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    dlg.current?.showModal();
    api
      .changelog()
      .then(setLog)
      .catch((x) => setErr(x.message));
  }, []);
  return (
    <dialog ref={dlg} className="modal whats-new" onClose={onClose} aria-labelledby="whats-new-title">
      <form method="dialog" className="modal-x">
        <button aria-label="Close">✕</button>
      </form>
      <h2 id="whats-new-title">What's new</h2>
      <p className="muted small">
        Running {versionLabel(config)}
        {config.built ? `, deployed ${new Date(config.built).toLocaleString()}` : ''}.
      </p>
      {err && <div className="err">{err}</div>}
      {!log && !err && <div className="muted">Loading…</div>}
      {(log || [])
        .filter((r) => r.items.length)
        .map((r) => (
          <section key={r.version} className="release">
            <h3>
              {r.version === 'Unreleased' ? 'Coming in the next release' : `v${r.version}`}
              {r.date && <span className="muted small"> · {r.date}</span>}
              {r.version === config.version && <span className="chip ok">running</span>}
            </h3>
            <ul>
              {r.items.map((t, i) => (
                <li key={i}>
                  <Inline text={t} />
                </li>
              ))}
            </ul>
          </section>
        ))}
    </dialog>
  );
}

function GroupDialog({ group, bots, onClose, onSaved, onDeleted }) {
  const dlg = useRef(null);
  const [name, setName] = useState(group?.name || '');
  const [members, setMembers] = useState(() => new Set(group ? (group.everyone ? bots.map((b) => b.id) : group.members) : []));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  const toggle = (id) =>
    setMembers((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const list = bots.map((b) => b.id).filter((id) => members.has(id));
      const unchanged = group?.everyone && list.length === bots.length;
      const g = group ? await api.updateGroup(group.id, { name, ...(unchanged ? {} : { members: list }) }) : await api.createGroup({ name, members: list });
      onSaved(g);
      dlg.current.close();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  const del = async () => {
    setBusy(true);
    setErr('');
    try {
      await api.deleteGroup(group.id);
      onDeleted(group.id);
      dlg.current.close();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <dialog ref={dlg} className="modal" onClose={onClose} aria-labelledby="group-title">
      <form method="dialog" className="modal-x">
        <button aria-label="Close">✕</button>
      </form>
      <h2 id="group-title">{group ? `Edit ${group.name}` : 'New group'}</h2>
      <form className="stack" onSubmit={save}>
        <label>
          Name
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Launch team" autoFocus required />
        </label>
        <fieldset className="member-picks">
          <legend className="small muted">Members</legend>
          {bots.map((b) => (
            <label key={b.id} className="member-pick">
              <input type="checkbox" checked={members.has(b.id)} onChange={() => toggle(b.id)} />
              <span className="avatar tiny" style={avatarStyle(b)} aria-hidden>
                {initial(b.name)}
              </span>
              {b.name}
            </label>
          ))}
          {!bots.length && <div className="muted small">Hire a teammate first.</div>}
          {group?.everyone && <div className="muted small">Everyone is in this group, and new hires join it. Unticking anyone turns that off.</div>}
        </fieldset>
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={busy || !name.trim()}>
            {group ? 'Save' : 'Create group'}
          </button>
          {group && !confirmDelete && (
            <button type="button" className="ghost danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
              Delete group
            </button>
          )}
          {group && confirmDelete && (
            <>
              <span className="small">Delete {group.name} and its messages?</span>
              <button type="button" className="ghost danger" disabled={busy} onClick={del}>
                Yes, delete
              </button>
              <button type="button" className="ghost" onClick={() => setConfirmDelete(false)}>
                Keep
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}

function AuthNeeded() {
  return (
    <div className="center-card">
      <h2>Open Spritecrew from your link</h2>
      <p className="muted">
        The server printed a link with a <code>?token=</code> when it started. Open that link once and this browser will remember it.
      </p>
    </div>
  );
}

// Sidebar shows one compact button; the connected list lives in a pop-up menu above it.
function Connectors({ config }) {
  const { open, setOpen, box } = usePopup();
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  if (!config) return null;
  const list = Array.isArray(config.connectors) ? config.connectors : [];
  const unlocked = list.filter((c) => config.unlocked?.includes(c.provider));
  const lock = async (id) => {
    setErr('');
    try {
      await api.lockConnector(id);
    } catch (x) {
      setErr(x.message);
    }
  };
  const summary = config.connectors?.error ? 'unavailable' : `${list.length} connected`;
  return (
    <section className="connectors" ref={box}>
      {open && (
        <div className="conn-menu" role="dialog" aria-label="Connectors">
          <div className="label">Connected</div>
          {config.connectors?.error && <div className="err">{config.connectors.error}</div>}
          <ul>
            {list.map((c) => {
              const isUnlocked = config.unlocked?.includes(c.provider);
              return (
                <li key={c.id} className="conn">
                  <span className={`dot ${isUnlocked ? 'warn-dot' : 'ok'}`} aria-hidden />
                  <span className="conn-name">{c.name && c.name !== c.provider ? c.name : providerName(c.provider)}</span>
                  {isUnlocked ? (
                    <button className="linkish small lock-btn" onClick={() => lock(c.id)} title="Let only the approval desk use this connector">
                      Lock to desk
                    </button>
                  ) : (
                    <span className="muted small">locked</span>
                  )}
                </li>
              );
            })}
          </ul>
          {!list.length && !config.connectors?.error && <div className="muted small">None yet.</div>}
          {err && <div className="err">{err}</div>}
          <button
            className="primary add-conn"
            onClick={() => {
              setOpen(false);
              setAdding(true);
            }}
          >
            + Add connector
          </button>
        </div>
      )}
      <button className={`side-btn conn-toggle ${open ? 'active' : ''}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <span>Connectors</span>
        <span className="muted small">{summary}</span>
        {unlocked.length > 0 && <span className="dot warn-dot" aria-label={`${unlocked.length} not locked to the desk`} />}
        <span aria-hidden className="caret">
          {open ? '▾' : '▸'}
        </span>
      </button>
      {adding && <AddConnector config={config} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddConnector({ config, onClose }) {
  const [catalog, setCatalog] = useState(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [waitingOAuth, setWaitingOAuth] = useState(false);
  const [done, setDone] = useState(false);
  const dlg = useRef(null);
  useEffect(() => {
    dlg.current?.showModal();
    api
      .connectorCatalog()
      .then(setCatalog)
      .catch((e) => setErr(e.message));
  }, []);
  const have = new Set((Array.isArray(config.connectors) ? config.connectors : []).map((c) => c.provider));
  const providers = catalog?.providers || [];
  const needle = q.trim().toLowerCase();
  const shown = needle ? providers.filter((c) => `${c.name} ${c.provider} ${c.blurb} ${c.categories.join(' ')}`.toLowerCase().includes(needle)) : providers;

  const submit = async (e, extra = {}) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api.addConnector({ provider: pick.provider, ...form, ...extra });
      if (r.authorize_url) {
        window.open(r.authorize_url, '_blank', 'noopener');
        setWaitingOAuth(true);
      } else setDone(true);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  const checkAgain = async () => {
    setBusy(true);
    setErr('');
    try {
      await api.refreshConnectors(pick.provider);
      setDone(true);
      setWaitingOAuth(false);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  const field = (k, label, props = {}) => (
    <label>
      {label}
      <input value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} autoComplete="off" {...props} />
    </label>
  );
  const choose = (c) => {
    setPick(c);
    setForm({});
    setErr('');
    setDone(false);
    setWaitingOAuth(false);
  };

  return (
    <dialog ref={dlg} className="modal" onClose={onClose} aria-labelledby="add-conn-title">
      <form method="dialog" className="modal-x">
        <button aria-label="Close">✕</button>
      </form>
      <h2 id="add-conn-title">{pick ? `Add ${pick.name}` : 'Add a connector'}</h2>
      {!pick && (
        <>
          <p className="muted">
            Connectors hold the credentials, so your bots never do. New connectors are locked to the approval desk, so every write still needs your OK.
          </p>
          <input
            className="conn-search"
            type="search"
            aria-label="Search connectors"
            placeholder={`Search ${providers.length || ''} connectors`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
          {catalog && !catalog.live && config.mode === 'sprites' && (
            <p className="warn small">Couldn't load the live list from Sprites. Showing the built-in ones.</p>
          )}
          {!catalog && !err && <p className="muted">Loading…</p>}
          <div className="catalog">
            {shown.map((c) => (
              <button key={c.provider} className="catalog-item" onClick={() => choose(c)}>
                <strong>{c.name}</strong>
                <span className="muted small">{c.blurb}</span>
                <span className="row small">
                  {have.has(c.provider) && <span className="chip ok">✓ connected</span>}
                  {c.kind === 'oauth' && <span className="chip">sign in</span>}
                  {c.kind === 'dashboard' && <span className="chip">dashboard</span>}
                </span>
              </button>
            ))}
            {catalog && !shown.length && <p className="muted">Nothing matches "{q}".</p>}
          </div>
        </>
      )}
      {pick && pick.detail && !done && <p className="muted small">{pick.detail}</p>}
      {pick && done && (
        <div className="stack">
          <p>
            ✓ {pick.kind === 'custom' ? form.name?.trim() : pick.name} is connected{config.mode === 'sprites' ? ' and locked to the approval desk' : ' (mock)'}.
          </p>
          <button className="primary" onClick={() => dlg.current.close()}>
            Done
          </button>
        </div>
      )}
      {pick && !done && pick.kind === 'oauth' && (
        <div className="stack">
          <p className="muted">You'll approve access on {pick.name} in a new tab. Come back here when you're done.</p>
          {!waitingOAuth ? (
            <button className="primary" disabled={busy} onClick={submit}>
              {busy ? 'Opening…' : `Connect with ${pick.name}`}
            </button>
          ) : (
            <>
              <p>Finished on {pick.name}?</p>
              <button className="primary" disabled={busy} onClick={checkAgain}>
                {busy ? 'Checking…' : 'Yes, check again'}
              </button>
            </>
          )}
        </div>
      )}
      {pick && !done && pick.kind === 'api_key' && (
        <form className="stack" onSubmit={submit}>
          {pick.needsBaseUrl && field('base_api_url', 'REST URL', { placeholder: 'https://…', required: true })}
          {field('api_key', pick.keyLabel, { type: 'password', required: true })}
          {pick.keyUrl && (
            <a className="small" href={pick.keyUrl} target="_blank" rel="noreferrer">
              Get a key ↗
            </a>
          )}
          <p className="muted small">The key goes straight to Fly's connector store. Spritecrew doesn't keep it.</p>
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Adding…' : `Add ${pick.name}`}
          </button>
          {pick.canProvision && (
            <button type="button" className="ghost" disabled={busy} onClick={(e) => submit(e, { mode: 'managed' })}>
              No key? Let Fly manage it (prepaid credits)
            </button>
          )}
        </form>
      )}
      {pick && !done && pick.kind === 'custom' && (
        <form className="stack" onSubmit={submit}>
          {field('name', 'Short name (bots call it by this)', { placeholder: 'acme-api', required: true })}
          {field('base_api_url', 'Base URL', { placeholder: 'https://api.acme.com', required: true })}
          {field('access_token', 'API token (sent as a Bearer header)', { type: 'password', required: true })}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add API'}
          </button>
        </form>
      )}
      {pick && !done && pick.kind === 'dashboard' && (
        <div className="stack">
          <p>{pick.name} needs credentials the Sprites API doesn't accept from apps yet, so add it in the Sprites dashboard. It shows up here right after.</p>
          <a className="chip-link" href={catalog?.dashboardUrl} target="_blank" rel="noreferrer">
            Open the Sprites dashboard ↗
          </a>
          <button className="ghost" disabled={busy} onClick={checkAgain}>
            I've added it, check again
          </button>
        </div>
      )}
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {pick && !done && (
        <button
          className="ghost back"
          onClick={() => {
            setPick(null);
            setErr('');
          }}
        >
          ← All connectors
        </button>
      )}
    </dialog>
  );
}

function Welcome({ config, bots, onAdded, onBuild }) {
  return (
    <div className="welcome">
      <h1>Hire AI teammates that live on their own Fly Sprite.</h1>
      <p className="lead">
        Each teammate is a real Linux computer running the coding agent you already use. Message it like a coworker. It can research and code all day, but it
        can't change anything on GitHub until you say yes.
      </p>
      <ol className="steps">
        <li>
          <strong>Hire</strong>
          <span>Pick a teammate. Spritecrew creates its Sprite.</span>
        </li>
        <li>
          <strong>Chat</strong>
          <span>Give it work in its own thread.</span>
        </li>
        <li>
          <strong>Approve</strong>
          <span>Every write waits for your OK. Your keys stay in the Connector.</span>
        </li>
      </ol>
      <h2 className="section">Start with a ready-made teammate</h2>
      <Marketplace config={config} bots={bots} onAdded={onAdded} embedded />
      <button className="ghost" onClick={onBuild}>
        Or build your own from scratch →
      </button>
    </div>
  );
}

function NewBot({ config, onCreated, onCancel }) {
  const agents = config?.agents || [];
  const [form, setForm] = useState(() => ({ name: '', role: '', agent: '', connectors: [], color: PALETTE[Math.floor(Math.random() * PALETTE.length)] }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const agent = form.agent || (config?.mode === 'sprites' ? 'claude' : 'mock');
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!form.name.trim()) return setErr('Give your teammate a name.');
    setBusy(true);
    setErr('');
    try {
      onCreated(await api.createBot({ ...form, name: form.name.trim(), agent }));
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <form className="newbot" onSubmit={submit}>
      <h2>Build a teammate</h2>
      <p className="muted">This creates a new Fly Sprite with its own disk, your role prompt, and a coding agent that runs each time you message it.</p>
      <label>
        Name
        <input value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Octo" />
      </label>
      <fieldset className="color-field">
        <legend>Color</legend>
        <div className="row">
          <span className="avatar" style={avatarStyle({ color: form.color })} aria-hidden>
            {initial(form.name || '?')}
          </span>
          <div className="color-pop inline">
            <Swatches value={form.color} onChange={(color) => setForm({ ...form, color })} />
          </div>
        </div>
      </fieldset>
      <label>
        Role
        <textarea
          rows={6}
          value={form.role}
          maxLength={8000}
          onChange={(e) => setForm({ ...form, role: e.target.value })}
          placeholder="What is this teammate responsible for? How should it work?"
        />
      </label>
      <label>
        Brain
        <select value={agent} onChange={(e) => setForm({ ...form, agent: e.target.value })}>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      <PickList
        config={config}
        value={form.connectors}
        onChange={(connectors) => setForm({ ...form, connectors })}
        name={form.name.trim() || 'This teammate'}
      />
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Creating Sprite…' : 'Create Sprite'}
        </button>
        {onCancel && (
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

// Agent keys: set once, every teammate's agent gets them on its next turn. The server never sends values back.
function Settings({ onDone }) {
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
      setMsg('Saved. Teammates use it from their next message.');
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
    <form className="newbot settings" onSubmit={submit}>
      <h2>Agent keys</h2>
      <p className="muted">
        Each teammate's coding agent needs to sign in. Paste a key once here and every teammate uses it. Keys stay on your Spritecrew server, and the app never
        shows them again. A teammate's Sprite receives the key for each turn only.
      </p>
      {!keys && !err && <div className="muted">Loading…</div>}
      {(keys || []).map((k) => (
        <label key={k.key}>
          <span>
            {k.label} {k.set ? <span className="ok-chip">set</span> : <span className="muted small">not set</span>}
          </span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft[k.key] || ''}
            placeholder={k.set ? '•••••••• (paste to replace)' : k.key}
            onChange={(e) => setDraft({ ...draft, [k.key]: e.target.value })}
            aria-label={k.label}
          />
          <span className="muted small">
            {k.hint}{' '}
            {k.set && (
              <button type="button" className="link" onClick={() => save({ [k.key]: '' })}>
                Remove
              </button>
            )}
          </span>
        </label>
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
          Save keys
        </button>
        {onDone && (
          <button type="button" className="ghost" onClick={onDone}>
            Back
          </button>
        )}
      </div>
    </form>
  );
}

function Thread({ bot, bots = [], onOpenBot, config, messages, onDeleted, onSettings }) {
  const [tab, setTab] = useState('chat');
  const [termOpened, setTermOpened] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const end = useRef(null);
  const input = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, messages.at(-1)?.state]);
  const busy = bot.status === 'working' || bot.status === 'waiting';
  const ready = bot.status !== 'provisioning';

  const send = async (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || sending || !ready) return;
    setSending(true);
    setErr('');
    askForNotifications();
    try {
      await api.send(bot.id, t);
      setText('');
    } catch (x) {
      setErr(`Not sent: ${x.message}`);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };
  const del = async () => {
    if (!confirm(`Delete ${bot.name}? This destroys its Sprite and everything on it.`)) return;
    try {
      await api.deleteBot(bot.id);
      onDeleted(bot.id);
    } catch (x) {
      setErr(x.message);
    }
  };
  const exportIt = async () => {
    const t = await api.exportBot(bot.id);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2) + '\n'], { type: 'application/json' }));
    a.download = `${bot.id}.json`;
    a.click();
  };

  // sbot commands are shown as approval cards; hide the raw command line to avoid saying it twice.
  const visible = messages.filter((m) => !(m.role === 'tool' && m.text.startsWith('$ sbot ')));
  const showStarters = ready && !messages.some((m) => m.role === 'user') && bot.starters?.length > 0;

  return (
    <div className="thread">
      <header>
        <ColorPicker bot={bot} />
        <div className="title">
          <h2>{bot.name}</h2>
          <div className="pill">
            <span className={`dot ${bot.status === 'error' ? 'bad' : bot.status === 'provisioning' ? 'idle' : 'ok'}`} aria-hidden />
            {config?.mode === 'sprites' ? 'Sprite' : config?.mode === 'docker' ? 'Container' : 'Local'}{' '}
            <code>{bot.spriteName?.replace(/^(local|docker):/, '') || '…'}</code>
            <span className="muted"> · {AGENT_LABEL[bot.agent] || bot.agent}</span>
          </div>
        </div>
        <div className="tabs" role="tablist" aria-label="View">
          <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            Chat
          </button>
          <button role="tab" aria-selected={tab === 'routines'} className={tab === 'routines' ? 'on' : ''} onClick={() => setTab('routines')}>
            Routines{bot.routines?.some((r) => r.enabled) ? ` · ${bot.routines.filter((r) => r.enabled).length}` : ''}
          </button>
          <button role="tab" aria-selected={tab === 'rules'} className={tab === 'rules' ? 'on' : ''} onClick={() => setTab('rules')}>
            Rules{bot.rules?.length ? ` · ${bot.rules.length}` : ''}
          </button>
          <button role="tab" aria-selected={tab === 'preview'} className={tab === 'preview' ? 'on' : ''} disabled={!ready} onClick={() => setTab('preview')}>
            Preview
          </button>
          <button role="tab" aria-selected={tab === 'memory'} className={tab === 'memory' ? 'on' : ''} disabled={!ready} onClick={() => setTab('memory')}>
            Memory
          </button>
          <button
            role="tab"
            aria-selected={tab === 'terminal'}
            className={tab === 'terminal' ? 'on' : ''}
            disabled={!ready}
            onClick={() => {
              setTab('terminal');
              setTermOpened(true);
            }}
          >
            Terminal
          </button>
        </div>
        <div className="actions">
          {busy && (
            <button className="warn-btn" onClick={() => api.stop(bot.id).catch((x) => setErr(x.message))}>
              Stop
            </button>
          )}
          <button className="ghost" onClick={exportIt} title="Download this teammate as a marketplace template">
            Export
          </button>
          <button className="ghost danger" onClick={del}>
            Delete
          </button>
        </div>
      </header>
      {termOpened && (
        <div className="term-pane" hidden={tab !== 'terminal'}>
          <Suspense fallback={<div className="muted empty">Loading terminal…</div>}>
            <Terminal bot={bot} config={config} active={tab === 'terminal'} />
          </Suspense>
        </div>
      )}
      {tab === 'routines' && <Routines bot={bot} onRan={() => setTab('chat')} />}
      {tab === 'memory' && <Memory bot={bot} />}
      {tab === 'preview' && <Preview bot={bot} active />}
      {tab === 'rules' && (
        <>
          <div className="routines-pane picks-pane">
            <div className="column">
              <BotPicks key={bot.id} bot={bot} config={config} />
            </div>
          </div>
          <Rules bot={bot} />
        </>
      )}
      <div className="chat-pane" hidden={tab !== 'chat'}>
        <div className="messages" role="log" aria-live="polite" aria-label={`Conversation with ${bot.name}`}>
          <div className="column">
            {groupSteps(visible).map((g) =>
              g.steps ? (
                <Steps key={g.steps[0].id} steps={g.steps} live={g.last && bot.status === 'working'} />
              ) : (
                <Message key={g.id} bot={bot} bots={bots} onOpenBot={onOpenBot} m={g} onSettings={onSettings} />
              ),
            )}
            {bot.status === 'working' && (
              <div className="typing" role="status">
                {bot.name} is working…
              </div>
            )}
            <div ref={end} />
          </div>
        </div>
        {showStarters && (
          <div className="starters" aria-label="Suggestions">
            {bot.starters.map((t) => (
              <button
                key={t}
                className="ghost"
                onClick={() => {
                  setText(t);
                  input.current?.focus();
                }}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        <form className="composer" onSubmit={send}>
          <textarea
            ref={input}
            aria-label={`Message ${bot.name}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && !e.shiftKey) send(e);
            }}
            placeholder={ready ? `Message ${bot.name}` : `${bot.name} is still setting up…`}
            rows={1}
            disabled={!ready}
          />
          <button className="primary" type="submit" disabled={!ready || sending || !text.trim()}>
            Send
          </button>
        </form>
        {err && (
          <div className="err composer-err" role="alert">
            {err}
          </div>
        )}
      </div>
    </div>
  );
}

// Runs of tool calls collapse into one "steps" line, so the bot's words stay readable.
function groupSteps(list) {
  const out = [];
  for (const m of list) {
    if (m.role === 'tool') {
      const prev = out.at(-1);
      if (prev?.steps) prev.steps.push(m);
      else out.push({ steps: [m] });
    } else out.push(m);
  }
  if (out.at(-1)?.steps) out.at(-1).last = true;
  return out;
}

function Steps({ steps, live }) {
  const [open, setOpen] = useState(false);
  const latest = steps.at(-1).text;
  return (
    <div className="steps-log">
      <button className="steps-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span aria-hidden className="caret">
          {open ? '▾' : '▸'}
        </span>
        {steps.length === 1 ? '1 step' : `${steps.length} steps`}
        {!open && (
          <span className="steps-last">
            {live ? '· ' : '· last: '}
            {latest.split('\n')[0]}
          </span>
        )}
      </button>
      {open && (
        <ol>
          {steps.map((m) => (
            <li key={m.id} className="tool">
              {m.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// Palette swatches plus a custom color and a random pick.
export function Swatches({ value, onChange }) {
  return (
    <>
      <div className="swatches">
        {PALETTE.map((c) => (
          <button
            type="button"
            key={c}
            className={`swatch ${value === c ? 'on' : ''}`}
            style={{ background: c }}
            aria-label={c}
            aria-pressed={value === c}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
      <div className="row small">
        <label className="custom-color">
          Custom <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
        <button type="button" className="ghost small" onClick={() => onChange(PALETTE[Math.floor(Math.random() * PALETTE.length)])}>
          Random
        </button>
      </div>
    </>
  );
}

// Click the avatar to pick the teammate's profile color.
function ColorPicker({ bot }) {
  const { open, setOpen, box } = usePopup();
  const [err, setErr] = useState('');
  const set = (c) =>
    api
      .setColor(bot.id, c)
      .then(() => setErr(''))
      .catch((x) => setErr(x.message));
  return (
    <div className="color-pick" ref={box}>
      <button
        className="avatar avatar-btn"
        style={avatarStyle(bot)}
        aria-label={`Change ${bot.name}'s color`}
        title="Change color"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {initial(bot.name)}
      </button>
      {open && (
        <div className="color-pop" role="dialog" aria-label={`${bot.name}'s color`}>
          <Swatches value={colorOf(bot)} onChange={set} />
          {err && <div className="err">{err}</div>}
        </div>
      )}
    </div>
  );
}

function Message({ bot, bots = [], onOpenBot, m, onSettings }) {
  if (m.role === 'tool') return <div className="tool">{m.text}</div>;
  if (m.role === 'system' && m.kind === 'needs-key')
    return (
      <div className="system needs-key">
        {m.text}{' '}
        {onSettings && (
          <button className="link" onClick={onSettings}>
            Open Settings
          </button>
        )}
      </div>
    );
  if (m.role === 'system') return <div className="system">{m.text}</div>;
  if (m.role === 'approval') return m.state === 'auto' ? <AutoRead m={m} /> : <Approval bot={bot} bots={bots} onOpenBot={onOpenBot} m={m} />;
  return (
    <div className={`bubble ${m.role}`}>
      {m.role === 'bot' && (
        <div className="who">
          <span className="who-dot" style={{ background: colorOf(bot) }} aria-hidden />
          {bot.name}
        </div>
      )}
      {m.routine && <div className="who routine-tag">⏰ Routine: {m.routine.name}</div>}
      {(m.group || m.room) && <div className="who room-tag"># From {m.group?.name || 'the crew room'}</div>}
      {m.handoff && (
        <div className="who handoff-tag">
          {m.handoff.reply ? '↩ Reply from ' : '↪ Handed off by '}
          <button className="linkish" onClick={() => onOpenBot?.(m.handoff.from)}>
            {m.handoff.fromName}
          </button>
        </div>
      )}
      <div className="text">{m.role === 'bot' ? <Markdown text={m.text} /> : <Inline text={m.text} />}</div>
    </div>
  );
}

function AutoRead({ m }) {
  const r = m.request;
  return (
    <div className="tool read">
      ↳ read {providerName(r.provider)} <code>{r.path}</code>
      {m.result && <span className="muted"> · {m.result.error ? 'failed' : `HTTP ${m.result.http_status}`}</span>}
    </div>
  );
}

const HEAD = { pending: 'wants to', approved: 'did', denied: 'was blocked from', expired: 'asked to' };
const VERB = { GET: 'Read', POST: 'Create', PUT: 'Update', PATCH: 'Update', DELETE: 'Delete' };

function Approval({ bot, bots = [], onOpenBot, m }) {
  const r = m.request;
  const handoffTo = r.provider === 'crew' && r.method === 'POST' && r.path.startsWith('/handoff/') ? r.path.slice(9) : null;
  const target = handoffTo && bots.find((b) => b.id === handoffTo);
  let handoffMsg = '';
  if (handoffTo) {
    try {
      handoffMsg = String(JSON.parse(r.body).message || '');
    } catch {
      /* shown raw below */
    }
  }
  const own = ownChange(r);
  const [open, setOpen] = useState(m.state === 'pending' && !own);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [allowing, setAllowing] = useState(false);
  useEffect(() => {
    if (m.state !== 'pending') {
      setOpen(false);
      setAllowing(false);
    }
  }, [m.state]);
  let body = r.body;
  try {
    body = body && JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    /* keep raw */
  }
  const decide = async (decision) => {
    if (sending) return;
    setSending(true);
    setErr('');
    try {
      await api.decide(bot.id, m.id, decision, note);
    } catch (x) {
      setErr(x.message === 'Nothing to decide' ? 'Already decided elsewhere.' : x.message);
      setSending(false);
    }
  };
  const pending = m.state === 'pending';
  const aria = own ? `${bot.name} ${HEAD[m.state]} ${own.title.toLowerCase()}` : null;
  return (
    <section
      className={`approval ${m.state}${handoffTo ? ' handoff' : ''}`}
      role={pending ? 'alert' : undefined}
      aria-label={
        aria || handoffTo
          ? aria || `${bot.name} ${HEAD[m.state]} hand off to ${target?.name || handoffTo}`
          : `${bot.name} ${HEAD[m.state]} ${VERB[r.method] || r.method} on ${providerName(r.provider)}`
      }
    >
      {pending && (
        <div className="strip">
          Needs your approval ·{' '}
          {own ? own.title : handoffTo ? `Hand off to ${target?.name || handoffTo}` : `${VERB[r.method] || r.method} on ${providerName(r.provider)}`}
        </div>
      )}
      <div className="head">
        {handoffTo ? (
          <div className="what">
            <span className="method">HANDOFF</span>
            <span className="target">
              {bot.name} →{' '}
              {target ? (
                <button className="linkish" onClick={() => onOpenBot?.(target.id)}>
                  {target.name}
                </button>
              ) : (
                <code>{handoffTo}</code>
              )}
            </span>
          </div>
        ) : own ? (
          <div className="what">
            <span className="method">{own.tag}</span>
            <span className="target">{own.title}</span>
          </div>
        ) : (
          <div className="what">
            <span className="method">{r.method}</span>
            <code className="target">
              {providerName(r.provider)} {r.path}
            </code>
          </div>
        )}
        {r.why && (
          <div className="why">
            <span className="muted small">{bot.name} says:</span> {r.why}
          </div>
        )}
      </div>
      {handoffMsg && <blockquote className="handoff-msg">{handoffMsg}</blockquote>}
      {own?.detail && <blockquote className="handoff-msg">{own.detail}</blockquote>}
      {body && !handoffMsg && (
        <>
          <button className="linkish small" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Show'} request body
          </button>
          {open && <pre>{body}</pre>}
        </>
      )}
      {pending &&
        (handoffTo ? (
          <div className="lock small">
            {target?.name || handoffTo} gets this as a message and works on it in its own thread. Its reply comes back to {bot.name}.
          </div>
        ) : own ? (
          <div className="lock small">{own.note}</div>
        ) : (
          <div className="lock small">
            🔒 Runs through your {providerName(r.provider)} Connector. {bot.name} never sees the token.
          </div>
        ))}
      {m.rule && m.state === 'approved' && <div className="rule-note small">⚡ Allowed by your rule: {m.rule.label}</div>}
      {m.preapproved && m.state === 'approved' && (
        <div className="rule-note small">
          ⚡ Read from one of {bot.name}'s connectors ({providerName(r.provider)}), no approval needed
        </div>
      )}
      {pending && allowing && <AllowForm bot={bot} m={m} onCancel={() => setAllowing(false)} />}
      {pending && !allowing && (
        <div className="buttons">
          <button className="primary big" disabled={sending} onClick={() => decide('approve')}>
            Approve
          </button>
          {!own?.noRule && (
            <button className="ghost" disabled={sending} onClick={() => setAllowing(true)}>
              Always allow…
            </button>
          )}
          <button className="ghost" disabled={sending} onClick={() => decide('deny')}>
            Deny
          </button>
          <input
            className="note"
            aria-label="Reason for denying (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Reason, if you deny (optional)"
          />
        </div>
      )}
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {m.state === 'approved' && <Outcome m={m} own={own} handoff={handoffTo ? target?.name || handoffTo : null} />}
      {m.state === 'denied' && <div className="outcome muted">🚫 You denied this{m.note ? `: ${m.note}` : '.'}</div>}
      {m.state === 'expired' && <div className="outcome muted">⌛ Expired. {m.note || 'Nobody was waiting for the answer any more.'}</div>}
    </section>
  );
}

// A bot asking to change its own routines or rules gets a plain-language card.
const DAY = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
function when(s = {}) {
  if (s.kind === 'hourly') return Number(s.every) === 1 ? 'every hour' : `every ${s.every} hours`;
  const at = `at ${s.time}`;
  if (s.kind === 'weekdays') return `weekdays ${at}`;
  if (s.kind === 'weekly') return `every ${DAY[String(s.day).slice(0, 3).toLowerCase()] || s.day} ${at}`;
  return `every day ${at}`;
}
function ownChange(r) {
  if (r.provider !== 'crew' || r.method === 'GET') return null;
  const m = /^\/(routines|rules)(?:\/([\w-]+))?$/.exec(r.path);
  if (!m) return null;
  let b = {};
  try {
    b = JSON.parse(r.body || '{}') || {};
  } catch {
    /* shown raw */
  }
  if (m[1] === 'routines') {
    const note = 'Spritecrew runs routines itself, so they keep firing when the bot is idle or restarted. You can edit or pause them in the Routines tab.';
    if (r.method === 'POST')
      return {
        tag: 'ROUTINE',
        title: `Add a routine${b.name ? `: ${b.name}` : ''}`,
        detail: `${when(b.schedule)}${b.schedule?.tz ? ` (${b.schedule.tz})` : ''}: ${b.prompt || ''}`,
        note,
        noRule: true,
      };
    if (r.method === 'DELETE') return { tag: 'ROUTINE', title: 'Remove a routine', note, noRule: true };
    const bits = [
      b.enabled === false && 'pause it',
      b.enabled === true && 'turn it on',
      b.schedule && `run ${when(b.schedule)}`,
      b.prompt && `new message: ${b.prompt}`,
      b.name && `rename to ${b.name}`,
    ].filter(Boolean);
    return { tag: 'ROUTINE', title: 'Change a routine', detail: bits.join('; '), note, noRule: true };
  }
  if (r.method === 'DELETE') return { tag: 'RULE', title: 'Remove an always-allow rule', note: 'The bot will ask you again for these requests.', noRule: true };
  const pins = Object.entries(b.pins || {})
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  return {
    tag: 'RULE',
    title: 'Add an always-allow rule',
    detail: `${b.method || ''} ${providerName(b.provider || '')} ${b.path || ''}${pins ? ` where ${pins}` : ''}`,
    note: 'Matching requests will run without asking you. You can remove the rule in the Rules tab.',
    noRule: true,
  };
}

function Outcome({ m, handoff, own }) {
  if (!m.result) return <div className="outcome muted">Running…</div>;
  if (m.result.error) return <div className="outcome err">Failed: {m.result.error}</div>;
  const ok = m.result.http_status >= 200 && m.result.http_status < 300;
  if (own) {
    let why = '';
    try {
      why = JSON.parse(m.result.preview).error || '';
    } catch {
      /* none */
    }
    return <div className={`outcome ${ok ? 'good' : 'err'}`}>{ok ? '✓ Done' : `✗ Didn't work${why ? `: ${why}` : ''}`}</div>;
  }
  if (handoff) {
    let why = '';
    try {
      why = JSON.parse(m.result.preview).error || '';
    } catch {
      /* none */
    }
    return <div className={`outcome ${ok ? 'good' : 'err'}`}>{ok ? `✓ Handed to ${handoff}` : `✗ Couldn't hand off${why ? `: ${why}` : ''}`}</div>;
  }
  const url = safeUrl((m.result.preview || '').match(/"html_url"\s*:\s*"([^"]+)"/)?.[1]);
  return (
    <div className={`outcome ${ok ? 'good' : 'err'}`}>
      {ok ? '✓ Done' : '✗ Provider said no'} <span className="muted">· HTTP {m.result.http_status} · credential added by the Connector</span>
      {url && (
        <a className="chip-link" href={url} target="_blank" rel="noreferrer">
          View on {new URL(url).hostname.replace(/^www\./, '')} ↗
        </a>
      )}
    </div>
  );
}

function Marketplace({ config, bots, onAdded, embedded }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    api
      .marketplace()
      .then(setItems)
      .catch((e) => setErr(e.message));
  }, []);
  const have = new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider));
  const hired = new Set(bots.map((b) => b.template).filter(Boolean));
  const add = async (t) => {
    if (busy) return;
    setBusy(t.id);
    setErr('');
    try {
      const have = new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider));
      onAdded(
        await api.createBot({
          name: t.name,
          role: t.role,
          setup: t.setup,
          starters: t.starters,
          template: t.id,
          agent: config?.mode === 'sprites' ? t.agent : 'mock',
          connectors: (t.connectors || []).filter((p) => have.has(p)),
        }),
      );
    } catch (e) {
      setErr(e.message);
      setBusy('');
    }
  };
  const grid = (
    <>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {!items && !err && <div className="muted">Loading…</div>}
      <div className="cards">
        {(items || []).map((t) => (
          <article className="card" key={t.source + t.id} aria-label={t.name}>
            <div className="card-head">
              <span className="avatar" aria-hidden>
                {initial(t.name)}
              </span>
              <div>
                <h3>{t.name}</h3>
                <div className="muted small">
                  by {t.author || 'unknown'}
                  {t.source !== 'built-in' ? ` · ${t.source}` : ''}
                </div>
              </div>
            </div>
            <p>{t.tagline}</p>
            <div className="chips">
              <span className="chip">Brain: {AGENT_LABEL[t.agent] || t.agent}</span>
              {(t.connectors || []).map((c) => (
                <span key={c} className={`chip ${have.has(c) ? 'ok' : 'missing'}`}>
                  {have.has(c) ? '✓' : '!'} {providerName(c)}
                  {have.has(c) ? '' : ' not connected'}
                </span>
              ))}
            </div>
            {t.setup && (
              <div className="setup small">
                <span className="muted">Runs once on its new Sprite:</span>
                <code>$ {t.setup}</code>
              </div>
            )}
            <details>
              <summary className="small muted">Read the role prompt</summary>
              <pre>{t.role}</pre>
            </details>
            <button className="primary" disabled={!!busy} onClick={() => add(t)}>
              {busy === t.id ? 'Creating Sprite…' : hired.has(t.id) ? 'Add another' : 'Add to crew'}
            </button>
            {hired.has(t.id) && <div className="muted small">✓ Already in your crew</div>}
          </article>
        ))}
        {!embedded && items && (
          <article className="card publish">
            <h3>Publish yours</h3>
            <p className="muted">
              Open any teammate, click Export, and send the JSON as a pull request to <code>marketplace/</code>. Or host a registry and add its URL to{' '}
              <code>CREW_REGISTRY_URLS</code>.
            </p>
          </article>
        )}
      </div>
    </>
  );
  if (embedded) return grid;
  return (
    <div className="market">
      <h2>Marketplace</h2>
      <p className="muted">
        Teammates other people have already defined. Adding one creates a fresh Sprite with its role. Templates carry no keys: they can only ask for Connectors,
        and every write still waits for your OK.
      </p>
      {grid}
    </div>
  );
}
