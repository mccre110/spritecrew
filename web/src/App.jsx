import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { lazy, Suspense } from 'react';
import { api, deletedHere, OFFLINE } from './api.js';
import { Room } from './Room.jsx';
import { Preview } from './Preview.jsx';
import { AllowForm } from './Rules.jsx';
import { Markdown, Inline, safeUrl } from './Markdown.jsx';
import { PALETTE, colorOf, avatarStyle } from './colors.js';
import { PickList } from './ConnectorPicks.jsx';
import { Swatches } from './Swatches.jsx';
import { SettingsDialog, versionLabel, singleKeysOn } from './SettingsDialog.jsx';
import { TeammateSettings, TEAMMATE_SECTIONS } from './TeammateSettings.jsx';
import { Tabs, panelId, tabId } from './Tabs.jsx';
import { Announcer, ConfirmButton, Toasts, toast } from './Confirm.jsx';
import { setCrewTz, hhmm } from './time.js';
import { Stamp, withDays, DayDivider } from './Chat.jsx';

const Terminal = lazy(() => import('./Terminal.jsx'));
const Desktop = lazy(() => import('./Desktop.jsx'));

const STATUS = { provisioning: 'Setting up…', idle: 'Idle', working: 'Working…', waiting: 'Needs your OK', error: 'Error' };
const PROVIDER = { github: 'GitHub', kagi: 'Kagi', slack_bot: 'Slack', slack: 'Slack', openrouter: 'OpenRouter', linear: 'Linear', openai: 'OpenAI' };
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

// Where you are lives in the URL hash, so reload, Back and links all work:
// #/t/ada[/preview|/terminal], #/g/<group>, #/new, #/market, plus ?settings=<section> or ?mate=<section> for the overlays.
const TABS = ['chat', 'preview', 'terminal', 'desktop'];
// Phones, and short landscape screens, get the drawer layout (keep in step with styles.css).
const PHONE = '(max-width: 760px), (max-height: 500px) and (max-width: 1000px)';
function parseHash(h = location.hash) {
  const [path, q = ''] = h.replace(/^#\/?/, '').split('?');
  const p = path.split('/').filter(Boolean).map(decodeURIComponent);
  const qs = new URLSearchParams(q);
  const r = {
    view: 'thread',
    id: null,
    tab: 'chat',
    settings: qs.get('settings'),
    mate: qs.get('mate') && (TEAMMATE_SECTIONS.some(([k]) => k === qs.get('mate')) ? qs.get('mate') : 'profile'),
    groupEdit: qs.get('group'),
  };
  if (p[0] === 't') {
    r.id = p[1] || null;
    r.tab = TABS.includes(p[2]) ? p[2] : 'chat';
  } else if (p[0] === 'g') {
    r.view = 'group';
    r.id = p[1] || ROOM;
  } else if (p[0] === 'new' || p[0] === 'market') r.view = p[0];
  return r;
}
// Does going from route a to b close (or swap) the teammate drawer?
const leavesDrawer = (a, b) => !!a.mate && (!b.mate || b.id !== a.id || b.view !== a.view);
function formatRoute(r) {
  let path = '';
  if (r.view === 'group') path = `g/${encodeURIComponent(r.id || ROOM)}`;
  else if (r.view === 'new' || r.view === 'market') path = r.view;
  else if (r.id) path = `t/${encodeURIComponent(r.id)}${r.tab && r.tab !== 'chat' ? `/${r.tab}` : ''}`;
  const qs = new URLSearchParams();
  if (r.settings) qs.set('settings', r.settings);
  if (r.mate && r.view === 'thread') qs.set('mate', r.mate);
  if (r.groupEdit) qs.set('group', r.groupEdit);
  const q = qs.toString();
  return `#/${path}${q ? `?${q}` : ''}`;
}

export default function App() {
  const [config, setConfig] = useState(null);
  const [bots, setBots] = useState(null);
  const [threads, setThreads] = useState({});
  const [route, setRoute] = useState(() => parseHash());
  const [prefs, setPrefsState] = useState(null);
  const [groups, setGroups] = useState([]);
  const [switcher, setSwitcher] = useState(false);
  const [help, setHelp] = useState(false);
  const [sideW, setSideW] = useState(() => {
    try {
      return Number(localStorage.getItem('sideWidth')) || 280;
    } catch {
      return 280;
    }
  });
  const [drawer, setDrawer] = useState(false);
  // Back or a link moves on: the phone menu shouldn't stay open over the new view.
  useEffect(() => setDrawer(false), [route.view, route.id]);
  const [online, setOnline] = useState(true);
  const [authError, setAuthError] = useState(false);
  const loaded = useRef(new Set());
  const opened = useRef(false);
  const build = useRef(null); // the server build this tab loaded; a different one after a reconnect means a deploy
  const [updated, setUpdated] = useState(false);

  const setPrefs = useCallback((p) => {
    setCrewTz(p?.tz);
    setPrefsState(p);
  }, []);
  // Navigation: a new place is a new history entry; a tab or an overlay's section replaces the current one.
  const routeRef = useRef(route);
  routeRef.current = route;
  const nav = useCallback((patch, { replace = false } = {}) => {
    const next = { ...routeRef.current, ...patch };
    if (leavesDrawer(routeRef.current, next) && window.crewGuard?.()) return;
    const url = formatRoute(next);
    const parsed = parseHash(url);
    routeRef.current = parsed;
    if (url !== location.hash) {
      const overlay = !!(next.settings || next.mate || next.groupEdit);
      if (replace) history.replaceState({ overlay: overlay && !!history.state?.overlay }, '', url);
      else history.pushState({ overlay: !!(patch.settings || patch.mate || patch.groupEdit) }, '', url);
    }
    setRoute(parsed);
  }, []);
  // Closing an overlay goes back if opening it made a history entry, so Back and ✕ agree.
  const closeOverlay = useCallback(
    (key) => {
      if (!routeRef.current[key]) return;
      if (history.state?.overlay) history.back();
      else nav({ [key]: null }, { replace: true });
    },
    [nav],
  );
  useEffect(() => {
    const on = () => {
      const next = parseHash();
      // Back with unsaved edits in the teammate drawer: stay put and ask instead.
      if (leavesDrawer(routeRef.current, next) && window.crewGuard?.()) {
        history.pushState({ overlay: true }, '', formatRoute(routeRef.current));
        return;
      }
      routeRef.current = next;
      setRoute(next);
    };
    window.addEventListener('popstate', on);
    window.addEventListener('hashchange', on);
    return () => {
      window.removeEventListener('popstate', on);
      window.removeEventListener('hashchange', on);
    };
  }, []);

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
      const [cfg, list, gs, pf] = await Promise.all([api.config(), api.bots(), api.groups(), api.prefs()]);
      setConfig(cfg);
      setPrefs(pf);
      const b = `${cfg.version}+${cfg.commit}`;
      if (!build.current) build.current = b;
      else if (build.current !== b) setUpdated(true);
      setBots(list);
      setGroups(gs);
      await Promise.all([...loaded.current].filter((id) => gs.some((g) => g.id === id) || list.some((b) => b.id === id)).map(loadThread));
    } catch (e) {
      if (e.status === 401) setAuthError(true);
    }
  }, [loadThread, setPrefs]);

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
          if (e.type === 'bot' && e.bot?.id)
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
          window.dispatchEvent(new Event('crew:online'));
          // The first connect happens right after the initial load, which already fetched everything.
          if (opened.current) resync();
          opened.current = true;
        },
        () => setOnline(false),
      ),
    [resync],
  );
  // The browser knows about a dropped network before the event stream does.
  useEffect(() => {
    const off = () => setOnline(false);
    const on = () =>
      api.config().then(
        () => {
          setOnline(true);
          window.dispatchEvent(new Event('crew:online'));
        },
        () => {},
      );
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  // The teammate on screen: the one in the URL, else the first. A stale link (deleted teammate) is fixed in place.
  const known = (bots || []).some((b) => b.id === route.id);
  const active = route.view === 'thread' ? (known ? route.id : bots?.[0]?.id || null) : null;
  const activeGroup = route.view === 'group' ? route.id : null;
  const view = route.view;
  useEffect(() => {
    if (!bots) return;
    if (route.view === 'thread' && route.id !== active) {
      if (route.id && !deletedHere.has(route.id))
        toast(
          `That teammate link is out of date (the teammate was deleted or renamed). Showing ${bots.find((b) => b.id === active)?.name || 'the crew'} instead.`,
        );
      nav({ id: active, tab: 'chat', mate: null }, { replace: true });
    }
    if (route.view === 'group' && groups.length && !groups.some((g) => g.id === route.id)) {
      if (!deletedHere.has(route.id)) toast('That group link is out of date (the group was deleted). Showing the Crew room instead.');
      nav({ view: 'group', id: ROOM }, { replace: true });
    }
  }, [bots, groups, route, active, nav]);
  useEffect(() => {
    if (active && !loaded.current.has(active)) loadThread(active);
  }, [active, loadThread]);
  useEffect(() => {
    if (activeGroup && !loaded.current.has(activeGroup)) loadThread(activeGroup);
  }, [activeGroup, loadThread]);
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

  // Keyboard shortcuts (listed in the ? sheet): Ctrl/Cmd+K jumps anywhere, Ctrl/Cmd+, opens Settings,
  // Alt+↑/↓ moves between teammates, Alt+A goes to the next approval, ? shows the list.
  const jumpRef = useRef(null);
  useEffect(() => {
    const key = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable || e.target.closest?.('.xterm');
      // Inside a settings window or another modal, its own keys win; nothing jumps out from under it.
      if (document.querySelector('dialog[open]:modal')) return;
      if (mod && e.key === ',') {
        e.preventDefault();
        if (!routeRef.current.settings) nav({ settings: 'general', mate: null });
      } else if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSwitcher(true);
      } else if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !(typing && e.target.value)) {
        // (With text in the field, Alt/Option+arrows move the caret instead.)
        e.preventDefault();
        jumpRef.current?.(e.key === 'ArrowUp' ? -1 : 1);
      } else if (e.altKey && !mod && e.code === 'KeyA') {
        e.preventDefault();
        jumpRef.current?.('approval');
      } else if (e.key === '?' && !typing && !mod && singleKeysOn()) {
        e.preventDefault();
        setHelp(true);
      }
    };
    const show = () => setHelp(true);
    window.addEventListener('keydown', key);
    window.addEventListener('crew:shortcuts', show);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('crew:shortcuts', show);
    };
  }, [nav]);

  // On a phone the sidebar is a drawer: while closed it's inert (out of the Tab order and the screen reader).
  const [phone, setPhone] = useState(() => matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const hamburger = useRef(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (drawer) document.querySelector('.sidebar button')?.focus();
    else if (wasOpen.current) hamburger.current?.focus();
    wasOpen.current = drawer;
  }, [drawer]);

  // Waiting approvals show in the tab title, and each new one is announced once.
  const waiting = Object.values(threads).reduce((n, list) => n + list.filter(isPending).length, 0);
  const [announce, setAnnounce] = useState('');
  const seen = useRef(null);
  useEffect(() => {
    const ids = new Set();
    for (const [id, list] of Object.entries(threads)) for (const m of list) if (isPending(m)) ids.add(`${id}:${m.id}`);
    if (seen.current) {
      const fresh = [...ids].filter((k) => !seen.current.has(k));
      if (fresh.length) {
        const who = (bots || []).find((b) => b.id === fresh[0].split(':')[0])?.name || 'A teammate';
        setAnnounce(`${who} needs your OK.`);
      }
    }
    seen.current = ids;
  }, [threads, bots]);

  // When the control you were on disappears or gets disabled (a confirm resolves, a form swaps in, a save
  // finishes), focus would fall to the page. Put it on the nearest sensible place instead: the dialog or view
  // you were in, its first field or button, else its heading.
  useEffect(() => {
    const out = (e) => {
      const el = e.target;
      if (e.relatedTarget || !(el instanceof HTMLElement)) return;
      const home = el.closest('dialog[open], main, aside');
      setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        if (el.isConnected && !el.disabled) return;
        const scope = home?.isConnected ? home : document.querySelector('dialog[open]') || document.querySelector('main');
        const target =
          scope?.querySelector('[data-autofocus]:not(:disabled)') ||
          scope?.querySelector('.composer textarea:not(:disabled)') ||
          scope?.querySelector('h1, h2, h3');
        if (!target) return;
        if (/^H\d$/.test(target.tagName) && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }, 0);
    };
    document.addEventListener('focusout', out);
    return () => document.removeEventListener('focusout', out);
  }, []);

  // Escape closes the phone sidebar.
  useEffect(() => {
    if (!drawer) return;
    const esc = (e) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [drawer]);

  // A new view gets focus on its heading when nothing else claimed it (e.g. after picking from a menu).
  useEffect(() => {
    const t = setTimeout(() => {
      const a = document.activeElement;
      if (document.querySelector('dialog[open]')) return;
      if (!a || a === document.body || !a.isConnected) document.querySelector('main h1')?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [view, route.id, !!bots]);
  if (authError) return <AuthNeeded />;

  const bot = (bots || []).find((b) => b.id === active);
  const group = groups.find((g) => g.id === activeGroup);
  const go = (v, id) => {
    nav({
      view: v,
      id: id || (v === 'thread' ? active || bots?.[0]?.id || null : v === 'group' ? activeGroup || ROOM : null),
      tab: 'chat',
      mate: null,
      groupEdit: null,
    });
    setDrawer(false);
  };
  const afterDelete = (id) => {
    const rest = (bots || []).filter((b) => b.id !== id);
    nav({ view: 'thread', id: rest[0]?.id || null, tab: 'chat', mate: null }, { replace: true });
    // The button you pressed is gone; land on the next teammate's composer (or the page heading).
    setTimeout(() => document.querySelector('.composer textarea:not(:disabled), main h1')?.focus(), 50);
  };
  const pendingIn = (id) => (threads[id] || []).filter(isPending).length;
  jumpRef.current = (dir) => {
    const list = bots || [];
    if (!list.length) return;
    if (dir === 'approval') {
      const i = list.findIndex((b) => b.id === active);
      const order = [...list.slice(i + 1), ...list.slice(0, i + 1)];
      const next = order.find((b) => pendingIn(b.id) > 0);
      if (!next) return toast('Nothing is waiting for your OK.');
      go('thread', next.id);
      // Land on the waiting card's Approve button, not the composer.
      setTimeout(() => {
        const card = [...document.querySelectorAll('main .approval.pending')].at(0);
        card?.scrollIntoView({ block: 'nearest' });
        card?.querySelector('.buttons .primary')?.focus();
      }, 120);
      return;
    }
    const i = view === 'thread' ? list.findIndex((b) => b.id === active) : dir > 0 ? -1 : 0;
    go('thread', list[(i + dir + list.length) % list.length].id);
  };
  const setSettings = (sec) => (sec ? nav({ settings: sec, mate: null }, { replace: !!route.settings }) : closeOverlay('settings'));
  const setMate = (sec) => (sec ? nav({ mate: sec, settings: null }, { replace: !!route.mate }) : closeOverlay('mate'));
  const editingGroup = route.groupEdit;
  const setEditingGroup = (g) => (g ? nav({ groupEdit: g }) : closeOverlay('groupEdit'));
  const settings = route.settings;
  const mate = route.mate;
  const place = view === 'group' ? `# ${group?.name || ''}` : view === 'new' ? 'New teammate' : view === 'market' ? 'Marketplace' : bot?.name;
  document.title = `${waiting ? `(${waiting}) ` : ''}${place ? `${place} · ` : ''}Spritecrew`;

  let main;
  if (view === 'group' && group)
    main = (
      <Room
        key={group.id}
        group={group}
        bots={bots || []}
        messages={threads[group.id] || []}
        onOpenBot={(id) => go('thread', id)}
        onEdit={() => setEditingGroup(group.id)}
        online={online}
      />
    );
  else if (view === 'market')
    main = <Marketplace config={config} bots={bots || []} onAdded={(b) => go('thread', b.id)} onRegistries={() => setSettings('marketplace')} />;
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
        onSettings={() => setSettings('keys')}
        onMate={setMate}
        tab={route.tab}
        onTab={(t) => nav({ tab: t }, { replace: true })}
        online={online}
      />
    );
  else main = <div className="empty muted">Loading…</div>;

  return (
    <div className={`app ${drawer ? 'drawer-open' : ''}`} style={{ '--side': `${sideW}px` }}>
      <button
        ref={hamburger}
        className="hamburger"
        inert={phone && drawer ? true : undefined}
        aria-label={waiting ? `Open menu, ${waiting} waiting for your OK` : 'Open menu'}
        aria-expanded={drawer}
        onClick={() => setDrawer(!drawer)}
      >
        <Icon name="menu" size={20} />
        {waiting > 0 && !drawer && <span className="badge ham-badge">{waiting}</span>}
      </button>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
      <aside className="sidebar" aria-label="Your crew" inert={phone && !drawer ? true : undefined}>
        <div className="brand">
          <span className="logo" aria-hidden>
            ✦
          </span>{' '}
          Spritecrew
          {config && config.mode !== 'sprites' && <span className="mode">{{ docker: 'Docker', local: 'Local' }[config.mode]}</span>}
          {phone && (
            <button className="icon-btn side-close" aria-label="Close menu" onClick={() => setDrawer(false)}>
              <Icon name="close" />
            </button>
          )}
        </div>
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
                <button className="icon-btn add-btn" aria-label="New group" title="New group" onClick={() => setEditingGroup('new')}>
                  <Icon name="plus" />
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
            </section>
          )}
          <nav className="bots side-section" aria-label="Teammates">
            {bots?.length > 0 && (
              <div className="side-label">
                <span>Teammates</span>
                <AddMenu active={view === 'new' || view === 'market'} onBuild={() => go('new')} onMarket={() => go('market')} />
              </div>
            )}
            {(bots || []).map((b) => {
              const list = threads[b.id] || [];
              const pending = pendingIn(b.id);
              const last = [...list].reverse().find((m) => (m.role === 'bot' || m.role === 'user') && !m.group && !m.room);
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
          </nav>
        </div>
        <div className="side-foot">
          <button
            className={`icon-btn menu-btn ${settings ? 'active' : ''}`}
            aria-label="Settings"
            title={`Settings (${MOD} ,)${config?.version ? ` · ${versionLabel(config)}` : ''}`}
            onClick={() => setSettings('general')}
          >
            <Icon name="gear" />
          </button>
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
          title="Drag, or click to switch between narrow, normal and wide"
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
      <main className="main" inert={phone && drawer ? true : undefined}>
        {!online && (
          <div className="offline-bar" role="status">
            <span>Can't reach Spritecrew. Trying again…</span>
            <button className="ghost small" onClick={() => window.dispatchEvent(new Event('crew:reconnect'))}>
              Retry now
            </button>
          </div>
        )}
        {main}
      </main>
      <Toasts />
      {switcher && <Switcher bots={bots || []} groups={groups} pendingIn={pendingIn} onClose={() => setSwitcher(false)} onGo={go} />}
      {help && <Shortcuts onClose={() => setHelp(false)} />}
      {settings && (
        <SettingsDialog
          section={settings}
          onSection={setSettings}
          onClose={() => setSettings(null)}
          config={config}
          bots={bots || []}
          prefs={prefs}
          onPrefs={setPrefs}
          onOpenBot={(id) => go('thread', id)}
        />
      )}
      {mate && bot && view === 'thread' && (
        <TeammateSettings
          key={bot.id}
          bot={bot}
          config={config}
          tz={prefs?.tz}
          section={mate}
          onSection={setMate}
          onClose={() => setMate(null)}
          onDeleted={afterDelete}
        />
      )}
      {editingGroup && (editingGroup === 'new' || groups.some((g) => g.id === editingGroup)) && (
        <GroupDialog
          bots={bots || []}
          group={editingGroup === 'new' ? null : groups.find((g) => g.id === editingGroup)}
          onClose={() => setEditingGroup(null)}
          onSaved={(g) => {
            setGroups((gs) => (gs.some((x) => x.id === g.id) ? gs.map((x) => (x.id === g.id ? g : x)) : [...gs, g]));
            nav({ view: 'group', id: g.id, groupEdit: null, mate: null }, { replace: true });
          }}
          onDeleted={(id) => {
            setGroups((gs) => gs.filter((g) => g.id !== id));
            nav(activeGroup === id ? { view: 'thread', id: active || bots?.[0]?.id || null, groupEdit: null } : { groupEdit: null }, { replace: true });
          }}
        />
      )}
    </div>
  );
}

const SIDE_MIN = 220,
  SIDE_MAX = 480;
const clampSide = (w) => Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(w)));
// A click without a drag steps through three widths, so resizing never needs a drag.
const STEPS = [240, 280, 360];
function startResize(e, from, set) {
  e.preventDefault();
  const x0 = e.clientX;
  let moved = false;
  const move = (ev) => {
    if (Math.abs(ev.clientX - x0) > 3) moved = true;
    if (moved) set(clampSide(from + ev.clientX - x0));
  };
  const up = () => {
    if (!moved) set(STEPS.find((w) => w > from) || STEPS[0]);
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
    box.current?.querySelector('[role=menu] button, [role=dialog] button')?.focus();
    const away = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    const esc = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      box.current?.querySelector('[aria-haspopup]')?.focus();
    };
    // Tabbing out closes it too, so it never covers what has focus.
    const left = (e) => {
      if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) setOpen(false);
    };
    const el = box.current;
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    el?.addEventListener('focusout', left);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
      el?.removeEventListener('focusout', left);
    };
  }, [open]);
  return { open, setOpen, box };
}

// The + beside Teammates: build one from scratch or pick a ready-made one.
function AddMenu({ active, onBuild, onMarket }) {
  const { open, setOpen, box } = usePopup();
  const pick = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="add-menu" ref={box}>
      <button
        className={`icon-btn add-btn ${open || active ? 'active' : ''}`}
        aria-label="New teammate"
        title="New teammate"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="plus" />
      </button>
      {open && (
        <div
          className="menu-pop down"
          role="menu"
          aria-label="New teammate"
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const items = [...e.currentTarget.querySelectorAll('[role=menuitem]')];
            const i = items.indexOf(document.activeElement);
            const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
            items[(next + items.length) % items.length]?.focus();
          }}
        >
          <button role="menuitem" onClick={pick(onBuild)}>
            Build from scratch
          </button>
          <button role="menuitem" onClick={pick(onMarket)}>
            Pick from the marketplace
          </button>
        </div>
      )}
    </div>
  );
}

function GroupDialog({ group, bots, onClose, onSaved, onDeleted }) {
  const dlg = useRef(null);
  const [name, setName] = useState(group?.name || '');
  const [members, setMembers] = useState(() => new Set(group ? (group.everyone ? bots.map((b) => b.id) : group.members) : []));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const nameRef = useRef(null);
  useEffect(() => {
    dlg.current?.showModal();
    nameRef.current?.focus();
  }, []);
  const toggle = (id) => {
    if (err === MEMBER_ERR) setErr('');
    setMembers((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const list = bots.map((b) => b.id).filter((id) => members.has(id));
    if (!name.trim()) {
      setErr('Give the group a name.');
      return nameRef.current?.focus();
    }
    if (!list.length && bots.length) {
      setErr(MEMBER_ERR);
      // Put focus where the fix is: the first member box.
      setTimeout(() => document.querySelector('.member-picks input[type="checkbox"]')?.focus(), 0);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const unchanged = group?.everyone && list.length === bots.length;
      const g = group ? await api.updateGroup(group.id, { name, ...(unchanged ? {} : { members: list }) }) : await api.createGroup({ name, members: list });
      onSaved(g);
      dlg.current.close();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
      // After the button re-enables, so the focus rescue for the disabled button doesn't win.
      if (/name|called/i.test(x.message)) setTimeout(() => nameRef.current?.focus(), 50);
    }
  };
  const del = async () => {
    setBusy(true);
    setErr('');
    try {
      await api.deleteGroup(group.id);
      toast(`Deleted ${group.name}.`);
      onDeleted(group.id);
      dlg.current.close();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <dialog ref={dlg} className="modal" onClose={onClose} aria-labelledby="group-title">
      <Announcer />
      <form method="dialog" className="modal-x">
        <button aria-label="Close">
          <Icon name="close" />
        </button>
      </form>
      <h2 id="group-title">{group ? `${group.name} settings` : 'New group'}</h2>
      <form className="stack" onSubmit={save} noValidate>
        <label>
          Name
          <input
            ref={nameRef}
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Launch team"
            aria-invalid={(err && err !== MEMBER_ERR && /name|called/i.test(err)) || undefined}
            aria-describedby={err && err !== MEMBER_ERR ? 'group-err' : undefined}
          />
        </label>
        <fieldset className="member-picks" aria-describedby={err === MEMBER_ERR ? 'group-err' : undefined}>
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
          {group?.everyone && <div className="muted small">Includes everyone, and new teammates join it. Unticking anyone turns that off.</div>}
        </fieldset>
        {err && (
          <div className="err" role="alert" id="group-err">
            {err}
          </div>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={busy}>
            {group ? 'Save' : 'Create group'}
          </button>
          <button type="button" className="ghost" onClick={() => dlg.current.close()}>
            Cancel
          </button>
          {group && !group.everyone && (
            <ConfirmButton label="Delete group" question={`Delete ${group.name} and its messages?`} yes="Yes, delete" disabled={busy} onConfirm={del} />
          )}
        </div>
      </form>
    </dialog>
  );
}

const MEMBER_ERR = 'Pick at least one teammate.';
function AuthNeeded() {
  return (
    <main className="center-card">
      <h1>Open Spritecrew from your link</h1>
      <p className="muted">
        Open the link the server printed at startup (it ends in <code>?token=…</code>). This browser remembers it after that.
      </p>
    </main>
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
          {config.connectors?.error && (
            <div className="err" role="alert">
              {config.connectors.error}
            </div>
          )}
          <ul>
            {list.map((c) => {
              const isUnlocked = config.unlocked?.includes(c.provider);
              return (
                <li key={c.id} className="conn">
                  <span className={`dot ${isUnlocked ? 'warn-dot' : 'ok'}`} aria-hidden />
                  <span className="conn-text">
                    <span className="conn-name">{c.name && c.name !== c.provider ? c.name : providerName(c.provider)}</span>
                    {isUnlocked ? (
                      <button className="linkish small lock-btn" onClick={() => lock(c.id)} title="Route it through Spritecrew, so every write asks you first">
                        Make writes ask me
                      </button>
                    ) : (
                      <span className="muted small">Writes ask you first</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {!list.length && !config.connectors?.error && <div className="muted small">None yet.</div>}
          {err && (
            <div className="err" role="alert">
              {err}
            </div>
          )}
          {config.mode === 'sprites' && list.length > 0 && (
            <a className="small" href="https://sprites.dev/account" target="_blank" rel="noreferrer">
              Remove or revoke one in the Sprites dashboard ↗
            </a>
          )}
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
          {open ? '▾' : '▴'}
        </span>
      </button>
      {adding && (
        <AddConnector
          config={config}
          onClose={() => {
            setAdding(false);
            box.current?.querySelector('[aria-haspopup]')?.focus();
          }}
        />
      )}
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
  // Substring on name and description, or letters in order on the name, so "linar" still finds Linear.
  const inOrder = (s) => {
    let i = 0;
    for (const ch of s.toLowerCase()) if (ch === needle[i]) i++;
    return i === needle.length;
  };
  const shown = needle
    ? providers.filter((c) => `${c.name} ${c.provider} ${c.blurb} ${c.categories.join(' ')}`.toLowerCase().includes(needle) || inOrder(c.name))
    : providers;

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
      setTimeout(() => dlg.current?.querySelector('[aria-invalid=true]')?.focus(), 0);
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
  // An error about a key or a URL shows under that field, linked to it; anything else shows at the bottom.
  let claimed = false;
  const field = (k, label, props = {}) => {
    const isUrl = /url/i.test(k);
    // A network failure isn't about any one field.
    const mine = !!err && err !== OFFLINE && !claimed && (/url/i.test(err) ? isUrl : props.type === 'password');
    if (mine) claimed = true;
    return (
      <>
        <label>
          {label}
          <input
            value={form[k] || ''}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            autoComplete="off"
            {...(isUrl ? { type: 'url', inputMode: 'url' } : {})}
            {...props}
            aria-invalid={mine || undefined}
            aria-describedby={mine ? 'conn-err' : undefined}
          />
        </label>
        {mine && (
          <span className="err field-err" id="conn-err" role="alert">
            {err}
          </span>
        )}
      </>
    );
  };
  const choose = (c) => {
    setPick(c);
    setForm({});
    setErr('');
    setDone(false);
    setWaitingOAuth(false);
  };

  return (
    <dialog ref={dlg} className="modal" onClose={onClose} aria-labelledby="add-conn-title">
      <Announcer />
      <form method="dialog" className="modal-x">
        <button aria-label="Close">
          <Icon name="close" />
        </button>
      </form>
      <h2 id="add-conn-title">{pick ? `Add ${pick.name}` : 'Add a connector'}</h2>
      {!pick && (
        <>
          <p className="muted">Connectors hold your credentials, so teammates never see them. Every write still needs your OK.</p>
          <input
            className="conn-search"
            type="search"
            aria-label="Search connectors"
            placeholder={`Search ${providers.length || ''} connectors`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
          {catalog && !catalog.live && config.mode === 'sprites' && <p className="warn small">Couldn't reach Sprites. Showing the built-in connectors.</p>}
          {!catalog && !err && <p className="muted">Loading…</p>}
          <div className="catalog">
            {shown.map((c) => (
              <button key={c.provider} className="catalog-item" onClick={() => choose(c)}>
                <strong>{c.name}</strong>
                <span className="muted small">{c.blurb}</span>
                <span className="row small">
                  {have.has(c.provider) ? (
                    <span className="ok-text">✓ Connected</span>
                  ) : c.kind === 'oauth' ? (
                    <span className="muted">Signs in with {c.name}</span>
                  ) : c.kind === 'dashboard' ? (
                    <span className="muted">Added in the Sprites dashboard</span>
                  ) : null}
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
          <p className="muted">Opens {pick.name} in a new tab. Come back here when you're done.</p>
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
          {config.mode === 'sprites' && <p className="muted small">Stored by Fly, not Spritecrew.</p>}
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
          <p>Add {pick.name} in the Sprites dashboard. It shows up here right after.</p>
          <a className="chip-link" href={catalog?.dashboardUrl} target="_blank" rel="noreferrer">
            Open the Sprites dashboard ↗
          </a>
          <button className="ghost" disabled={busy} onClick={checkAgain}>
            I've added it, check again
          </button>
        </div>
      )}
      {err && !claimed && (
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
      <h1 tabIndex={-1}>Hire AI teammates that each get their own computer.</h1>
      <p className="lead">
        Each one is a Linux machine{config?.mode === 'sprites' ? ' (a Fly Sprite)' : ''} running the coding agent you already use. Message it like a coworker.
        It asks you before it touches anything outside its machine.
      </p>
      <ol className="steps">
        <li>
          <strong>Hire</strong>
          <span>Pick one below, or build your own.</span>
        </li>
        <li>
          <strong>Chat</strong>
          <span>Message it like a coworker.</span>
        </li>
        <li>
          <strong>Approve</strong>
          <span>You OK everything it does outside.</span>
        </li>
      </ol>
      <h2 className="section">Start with a ready-made teammate</h2>
      <Marketplace config={config} bots={bots} onAdded={onAdded} embedded />
      <button className="primary" onClick={onBuild}>
        Build your own →
      </button>
    </div>
  );
}

function NewBot({ config, onCreated, onCancel }) {
  const agents = config?.agents || [];
  const [form, setForm] = useState(() => ({
    name: '',
    role: '',
    agent: '',
    connectors: [],
    desktop: false,
    color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
  }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const agent = form.agent || (config?.mode === 'sprites' ? 'claude' : 'mock');
  const nameRef = useRef(null);
  useEffect(() => {
    nameRef.current?.focus();
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!form.name.trim()) {
      setErr('Give your teammate a name.');
      return nameRef.current?.focus();
    }
    setBusy(true);
    setErr('');
    try {
      onCreated(await api.createBot({ ...form, name: form.name.trim(), agent }));
    } catch (x) {
      setErr(x.message);
      setBusy(false);
      if (/name/i.test(x.message)) nameRef.current?.focus();
    }
  };
  const nameErr = /name/i.test(err);
  return (
    <form className="newbot" onSubmit={submit} noValidate>
      <h1>New teammate</h1>
      <label>
        Name
        <input
          ref={nameRef}
          value={form.name}
          maxLength={40}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="e.g. Atlas"
          aria-invalid={nameErr || undefined}
          aria-describedby={nameErr ? 'newbot-err' : undefined}
        />
      </label>
      {/* Outside the label, so the field's name stays "Name" and the error is read once, as its description. */}
      {err && nameErr && (
        <span className="err field-err" role="alert" id="newbot-err">
          {err}
        </span>
      )}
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
          placeholder="What does it own, and how should it work?"
        />
      </label>
      <label>
        Agent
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
      <label className="toggle desktop-toggle">
        <input type="checkbox" checked={form.desktop} onChange={(e) => setForm({ ...form, desktop: e.target.checked })} aria-describedby="desktop-hint" />
        <span>Give it a desktop</span>
      </label>
      <span className="small muted field-hint" id="desktop-hint">
        A screen with a browser you can watch, or take control of, in a Desktop tab. It uses a bit more memory.
      </span>
      {err && !nameErr && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Hiring…' : form.name.trim() ? `Hire ${form.name.trim()}` : 'Hire'}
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

const DEFAULT_STARTERS = ['What can you do?', "What's on your computer so far?", 'Read your memory and tell me what you know about us.'];

const drafts = new Map();
function Thread({ bot, bots = [], onOpenBot, config, messages, onSettings, onMate, tab = 'chat', onTab, online = true }) {
  const setTab = onTab;
  const [termOpened, setTermOpened] = useState(tab === 'terminal');
  useEffect(() => {
    if (tab === 'terminal') setTermOpened(true);
  }, [tab]);
  // The Desktop tab only exists while the teammate's desktop is on; it stays connected once opened, like the terminal.
  const hasDesktop = !!bot.desktop?.on;
  const [deskOpened, setDeskOpened] = useState(false);
  useEffect(() => {
    if (tab === 'desktop' && hasDesktop) setDeskOpened(true);
    if (!hasDesktop) setDeskOpened(false);
    if (tab === 'desktop' && !hasDesktop) {
      toast(`${bot.name} has no desktop. Turn it on in ${bot.name}'s settings, under Profile.`);
      setTab('chat');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, hasDesktop]);
  const tabBtn = useRef(null);
  useEffect(() => {
    if (tab === 'chat' && matchMedia('(pointer: fine)').matches && !document.querySelector('dialog[open]')) input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A half-written message waits for you when you come back to this teammate.
  const [text, setTextState] = useState(() => drafts.get(bot.id) || '');
  const setText = (t) => {
    if (t) drafts.set(bot.id, t);
    else drafts.delete(bot.id);
    setTextState(t);
  };
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const end = useRef(null);
  const input = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, messages.at(-1)?.state]);
  const ready = bot.status !== 'provisioning';

  useEffect(() => {
    if (online) setErr('');
  }, [online]);
  // The event stream can survive a failed send, so also clear a stale "can't reach" error once the server answers again.
  useEffect(() => {
    const back = () => setErr((e) => (e === OFFLINE ? '' : e));
    window.addEventListener('crew:online', back);
    return () => window.removeEventListener('crew:online', back);
  }, []);
  // "/" puts you in the composer from anywhere in the thread.
  useEffect(() => {
    const k = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || tab !== 'chat' || !singleKeysOn()) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.closest?.('.xterm, dialog')) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [tab]);
  const send = async (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || sending || !ready) return;
    if (!online) return setErr("You're offline. Your message is still here; send it when the connection is back.");
    setSending(true);
    setErr('');
    try {
      await api.send(bot.id, t);
      setText('');
    } catch (x) {
      setErr(x.status ? `Couldn't send that. ${x.message}` : x.message);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };
  // sbot commands are shown as approval cards; hide the raw command line to avoid saying it twice.
  const visible = messages.filter((m) => !(m.role === 'tool' && m.text.startsWith('$ sbot ')));
  const showStarters = ready && !messages.some((m) => m.role === 'user');
  const starters = bot.starters?.length ? bot.starters : DEFAULT_STARTERS;
  const tabs = [
    { key: 'chat', label: 'Chat' },
    { key: 'preview', label: 'Preview', disabled: !ready, title: ready ? 'What it serves on the web' : `Available once ${bot.name} is set up` },
    { key: 'terminal', label: 'Terminal', disabled: !ready, title: ready ? `A shell on ${bot.name}'s computer` : `Available once ${bot.name} is set up` },
    ...(hasDesktop
      ? [{ key: 'desktop', label: 'Desktop', disabled: !ready, title: ready ? `${bot.name}'s screen` : `Available once ${bot.name} is set up` }]
      : []),
  ];

  return (
    <div className="thread">
      <header>
        <button
          className="avatar avatar-btn"
          style={avatarStyle(bot)}
          aria-label={`${bot.name}'s profile`}
          title="Profile and color"
          onClick={() => onMate('profile')}
        >
          {initial(bot.name)}
        </button>
        <div className="title">
          <h1>{bot.name}</h1>
          <div className={`status s-${bot.status}`}>
            {STATUS[bot.status] || bot.status}
            <span className="muted"> · {AGENT_LABEL[bot.agent] || bot.agent}</span>
          </div>
        </div>
        <Tabs base="view" label="View" items={tabs} value={tab} onChange={setTab} tabRef={tabBtn} />
        <div className="actions">
          {bot.status === 'working' && (
            <button className="warn-btn" onClick={() => api.stop(bot.id).catch((x) => setErr(x.message))}>
              Stop
            </button>
          )}
          <button className="icon-btn gear" aria-label={`${bot.name} settings`} title="Routines, access, memory and profile" onClick={() => onMate('profile')}>
            <Icon name="gear" />
          </button>
        </div>
      </header>
      {termOpened && (
        <div className="term-pane" hidden={tab !== 'terminal'} role="tabpanel" id={panelId('view', 'terminal')} aria-labelledby={tabId('view', 'terminal')}>
          <Suspense fallback={<div className="muted empty">Loading terminal…</div>}>
            <Terminal bot={bot} config={config} active={tab === 'terminal'} onLeave={() => tabBtn.current?.focus()} />
          </Suspense>
        </div>
      )}
      {deskOpened && (
        <div className="term-pane" hidden={tab !== 'desktop'} role="tabpanel" id={panelId('view', 'desktop')} aria-labelledby={tabId('view', 'desktop')}>
          <Suspense fallback={<div className="muted empty">Loading desktop…</div>}>
            <Desktop bot={bot} active={tab === 'desktop'} onLeave={() => tabBtn.current?.focus()} />
          </Suspense>
        </div>
      )}
      {tab === 'preview' && (
        <div className="preview-wrap" role="tabpanel" id={panelId('view', 'preview')} aria-labelledby={tabId('view', 'preview')}>
          <Preview bot={bot} active />
        </div>
      )}
      <div className="chat-pane" hidden={tab !== 'chat'} role="tabpanel" id={panelId('view', 'chat')} aria-labelledby={tabId('view', 'chat')}>
        <div className="messages" role="log" aria-live="polite" aria-label={`Conversation with ${bot.name}`} tabIndex={0}>
          <div className="column">
            {withDays(groupSteps(visible)).map((g) =>
              g.day ? (
                <DayDivider key={g.key} day={g.day} />
              ) : g.steps ? (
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
            {starters.map((t) => (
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
            onChange={(e) => {
              setText(e.target.value);
              if (err) setErr('');
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && !e.shiftKey) send(e);
            }}
            placeholder={ready ? `Message ${bot.name}` : `${bot.name} is still setting up…`}
            rows={1}
            disabled={!ready}
            aria-describedby={err ? 'thread-err' : undefined}
          />
          <button className="primary" type="submit" disabled={!ready || sending || !text.trim()} title={text.trim() ? undefined : 'Type a message first'}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
        {err && (
          <div className="err composer-err" role="alert" id="thread-err">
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

function Message({ bot, bots = [], onOpenBot, m, onSettings }) {
  if (m.role === 'tool') return <div className="tool">{m.text}</div>;
  if (m.role === 'system' && m.kind === 'needs-key')
    return (
      <div className="system needs-key">
        {m.text}{' '}
        {onSettings && (
          <button className="link" onClick={onSettings}>
            Add key
          </button>
        )}
      </div>
    );
  if (m.role === 'system' && m.kind === 'error')
    return (
      <div className="system error-note" role="note">
        <span aria-hidden>⚠ </span>
        {m.text}
        {m.detail && (
          <details>
            <summary className="small">Details</summary>
            <pre>{m.detail}</pre>
          </details>
        )}
      </div>
    );
  if (m.role === 'system') return <div className="system">{m.text}</div>;
  if (m.role === 'approval') return m.state === 'auto' ? <AutoRead m={m} /> : <Approval bot={bot} bots={bots} onOpenBot={onOpenBot} m={m} />;
  return (
    // A handoff arrives as input to this bot, but another teammate wrote it, so it isn't styled as yours.
    <div className={`bubble ${m.role}${m.role === 'user' && m.handoff ? ' from-mate' : ''}`}>
      {m.role === 'bot' && (
        <div className="who">
          <span className="who-dot" style={{ background: colorOf(bot) }} aria-hidden />
          {bot.name}
          {m.ts && <Stamp ts={m.ts} />}
        </div>
      )}
      {m.role === 'user' && !m.handoff && (
        <div className="who you">
          You
          {m.ts && <Stamp ts={m.ts} />}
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
          {m.role === 'user' && m.ts && <Stamp ts={m.ts} />}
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
  // A "can't reach the server" error is stale once the connection is back.
  useEffect(() => {
    const back = () => setErr((e) => (e === OFFLINE ? '' : e));
    window.addEventListener('crew:online', back);
    return () => window.removeEventListener('crew:online', back);
  }, []);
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
  const card = useRef(null);
  const allowBtn = useRef(null);
  const decided = useRef(false);
  useEffect(() => {
    if (m.state !== 'pending') {
      setOpen(false);
      setAllowing(false);
      // The buttons you pressed are gone; keep your place on the card instead of dropping focus to the page.
      if (decided.current && (document.activeElement === document.body || !document.activeElement)) card.current?.focus();
      decided.current = false;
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
    // Disabling the button you pressed would drop focus to the page, so hold it on the card first.
    if (card.current?.contains(document.activeElement)) card.current.focus();
    setSending(true);
    setErr('');
    decided.current = true;
    try {
      await api.decide(bot.id, m.id, decision, note);
      toast(decision === 'approve' ? `Approved. ${bot.name} carries on.` : `Denied. ${bot.name} has been told.`);
    } catch (x) {
      decided.current = false;
      setErr(x.message === 'Nothing to decide' ? 'Already decided elsewhere.' : x.message);
      setSending(false);
    }
  };
  const pending = m.state === 'pending';
  const aria = own ? `${bot.name} ${HEAD[m.state]} ${own.title.toLowerCase()}` : null;
  return (
    <section
      ref={card}
      tabIndex={-1}
      className={`approval ${m.state}${handoffTo ? ' handoff' : ''}`}
      aria-label={
        aria || handoffTo
          ? aria || `${bot.name} ${HEAD[m.state]} hand off to ${target?.name || handoffTo}`
          : `${bot.name} ${HEAD[m.state]} ${VERB[r.method] || r.method} on ${providerName(r.provider)}`
      }
    >
      {pending && (
        <div className="strip">
          Needs your OK ·{' '}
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
            {target?.name || handoffTo} works on it in its own thread. The reply comes back to {bot.name}.
          </div>
        ) : own ? (
          <div className="lock small">{own.note}</div>
        ) : null)}
      {m.rule && m.state === 'approved' && (
        <div className="rule-note small">
          {m.rule.saved ? `✓ You approved this and saved a rule: ${m.rule.label}` : `⚡ Allowed by your rule: ${m.rule.label}`}
        </div>
      )}
      {m.preapproved && m.state === 'approved' && (
        <div className="rule-note small">⚡ Read from a picked connector ({providerName(r.provider)}), no approval needed</div>
      )}
      {pending && allowing && (
        <AllowForm
          bot={bot}
          m={m}
          onCancel={() => {
            setAllowing(false);
            setTimeout(() => allowBtn.current?.focus(), 0);
          }}
        />
      )}
      {pending && !allowing && (
        <div className="buttons">
          <button className="primary big" disabled={sending} onClick={() => decide('approve')}>
            Approve
          </button>
          {!own?.noRule && (
            <button ref={allowBtn} className="ghost" disabled={sending} onClick={() => setAllowing(true)}>
              Always allow…
            </button>
          )}
          <label className="note">
            <span className="small muted">Reason if you deny (optional)</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                // Only with a reason typed, so a stray Enter after tabbing in can't deny by accident.
                if (e.key === 'Enter' && note.trim() && !e.nativeEvent.isComposing && !sending) {
                  e.preventDefault();
                  decide('deny');
                }
              }}
            />
          </label>
          <button className="ghost" disabled={sending} onClick={() => decide('deny')}>
            Deny
          </button>
        </div>
      )}
      {pending && <AlertsOffer />}
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {m.state === 'approved' && <Outcome m={m} own={own} handoff={handoffTo ? target?.name || handoffTo : null} />}
      {m.state === 'denied' && <div className="outcome muted">🚫 You denied this{m.note ? `: ${m.note}` : '.'}</div>}
      {m.state === 'expired' && <div className="outcome muted">⌛ Expired{m.note ? `. ${m.note}` : ''}</div>}
    </section>
  );
}

// Desktop alerts are offered where they make sense: on a card that's waiting for you.
function AlertsOffer() {
  const [state, setState] = useState(() => {
    if (!('Notification' in window) || Notification.permission !== 'default') return 'hidden';
    try {
      return localStorage.getItem('alertsOffer') === 'no' ? 'hidden' : 'ask';
    } catch {
      return 'ask';
    }
  });
  if (state === 'hidden') return null;
  return (
    <div className="alerts-offer small">
      Want a desktop alert when a teammate needs your OK and this tab is in the background?{' '}
      <button
        className="linkish"
        onClick={() =>
          Notification.requestPermission()
            .catch(() => {})
            .finally(() => setState('hidden'))
        }
      >
        Turn on alerts
      </button>{' '}
      <button
        className="linkish"
        onClick={() => {
          try {
            localStorage.setItem('alertsOffer', 'no');
          } catch {
            /* private mode */
          }
          setState('hidden');
        }}
      >
        No thanks
      </button>
    </div>
  );
}

// A bot asking to change its own routines or rules gets a plain-language card.
const DAY = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
function when(s = {}) {
  if (s.kind === 'hourly') return Number(s.every) === 1 ? 'every hour' : `every ${s.every} hours`;
  const at = `at ${hhmm(s.time)}`;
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
    const note = 'Spritecrew runs routines on schedule, even while the bot is idle. Edit or pause them under Routines in its settings.';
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
  if (r.method === 'DELETE') return { tag: 'RULE', title: 'Remove an always-allow rule', note: "It'll ask you again for these.", noRule: true };
  const pins = Object.entries(b.pins || {})
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  return {
    tag: 'RULE',
    title: 'Add an always-allow rule',
    detail: `${b.method || ''} ${providerName(b.provider || '')} ${b.path || ''}${pins ? ` where ${pins}` : ''}`,
    note: 'Matching requests run without asking. Remove it under Access in its settings.',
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
      {ok ? '✓ Done' : '✗ Failed'} <span className="muted">· HTTP {m.result.http_status}</span>
      {url && (
        <a className="chip-link" href={url} target="_blank" rel="noreferrer">
          View on {new URL(url).hostname.replace(/^www\./, '')} ↗
        </a>
      )}
    </div>
  );
}

function Marketplace({ config, bots, onAdded, embedded, onRegistries }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    const load = () =>
      api
        .marketplace()
        .then((l) => (setItems(l), setErr('')))
        .catch((e) => setErr(e.message));
    load();
    window.addEventListener('crew:registries', load);
    return () => window.removeEventListener('crew:registries', load);
  }, []);
  const have = new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider));
  const hired = new Set(bots.map((b) => b.template).filter(Boolean));
  const add = async (t) => {
    if (busy) return;
    setBusy(t.id);
    setErr('');
    try {
      const have = new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider));
      const missing = (t.connectors || []).filter((p) => !have.has(p)).map(providerName);
      const made = await api.createBot({
        name: t.name,
        role: t.role,
        setup: t.setup,
        starters: t.starters,
        template: t.id,
        // The template's color, unless a teammate already wears it (then the server picks a free one).
        color: t.color && !bots.some((b) => b.color === t.color) ? t.color : undefined,
        desktop: t.desktop === true,
        agent: config?.mode === 'sprites' ? t.agent : 'mock',
        connectors: (t.connectors || []).filter((p) => have.has(p)),
      });
      onAdded(made);
      // Hiring goes ahead without them, so say what it still needs.
      if (missing.length)
        toast(
          `Hired ${made.name}. It still needs ${new Intl.ListFormat('en', { type: 'conjunction' }).format(missing)}; add ${missing.length > 1 ? 'them' : 'it'} from Connectors in the sidebar.`,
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
              <span className="avatar" style={avatarStyle({ id: t.id, color: t.color })} aria-hidden>
                {initial(t.name)}
              </span>
              <div>
                {embedded ? <h3>{t.name}</h3> : <h2 className="card-title">{t.name}</h2>}
                <div className="muted small">
                  {/* Where it came from first: a registry's own author line could claim anything. */}
                  {t.source !== 'built-in' ? `From ${t.source}` : t.author ? `by ${t.author}` : ''}
                  {t.source !== 'built-in' && t.author ? ` · says it's by ${t.author}` : ''}
                </div>
              </div>
            </div>
            <p>{t.tagline}</p>
            <div className="chips">
              {config?.mode === 'sprites' && <span className="chip">{AGENT_LABEL[t.agent] || t.agent}</span>}
              {t.desktop && (
                <span className="chip" title="Gets a screen with a browser when hired">
                  Desktop
                </span>
              )}
              {(t.connectors || []).map((c) => (
                <span key={c} className={`chip ${have.has(c) ? 'ok' : 'missing'}`}>
                  {have.has(c) ? `✓ ${providerName(c)}` : `Needs ${providerName(c)}`}
                </span>
              ))}
            </div>
            <details>
              <summary className="small muted">
                What {t.name} is told{t.setup ? ' and installs' : ''}
              </summary>
              <pre>{t.role}</pre>
              {t.setup && (
                <div className="setup small">
                  <span className="muted">Runs once when hired:</span>
                  <code>$ {t.setup}</code>
                </div>
              )}
            </details>
            <button className="secondary" disabled={!!busy} onClick={() => add(t)}>
              {busy === t.id ? 'Hiring…' : hired.has(t.id) ? 'Hire another' : `Hire ${t.name}`}
            </button>
          </article>
        ))}
        {!embedded && items && (
          <article className="card publish">
            <h2 className="card-title">Publish yours</h2>
            <p className="muted">
              Export a teammate from its settings (Profile › Export template) and share the file. Or host a list of them, and anyone can add it as a registry.
            </p>
            {onRegistries && (
              <button className="link" onClick={onRegistries}>
                Add a registry
              </button>
            )}
          </article>
        )}
      </div>
    </>
  );
  if (embedded) return grid;
  return (
    <div className="market">
      <h1 tabIndex={-1}>Marketplace</h1>
      <p className="muted">Ready-made teammates. Templates carry no keys, and every write still waits for your OK.</p>
      {grid}
    </div>
  );
}

// Ctrl/Cmd+K: type a few letters of a teammate or group and press Enter. Waiting approvals sort first.
function Switcher({ bots, groups, pendingIn, onClose, onGo }) {
  const dlg = useRef(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(0);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  const all = [
    ...bots.map((b) => ({
      key: `t:${b.id}`,
      view: 'thread',
      id: b.id,
      name: b.name,
      note: pendingIn(b.id) ? `${pendingIn(b.id)} waiting for your OK` : STATUS[b.status] || b.status,
      bot: b,
      waiting: pendingIn(b.id),
    })),
    ...groups.map((g) => ({ key: `g:${g.id}`, view: 'group', id: g.id, name: g.name, note: 'Group', waiting: 0 })),
  ];
  const needle = q.trim().toLowerCase().replace(/^#\s*/, '');
  // Letters in order, so "ad" finds Ada and "lnch" finds Launch.
  const fuzzy = (name) => {
    let i = 0;
    for (const c of name.toLowerCase()) if (c === needle[i]) i++;
    return i === needle.length;
  };
  const shown = (needle ? all.filter((x) => x.name.toLowerCase().includes(needle) || fuzzy(x.name.replace(/^# /, ''))) : all).sort(
    (a, b) => b.waiting - a.waiting,
  );
  const go = (x) => {
    if (!x) return;
    dlg.current?.close();
    onGo(x.view, x.id);
  };
  return (
    <dialog ref={dlg} className="modal switcher" onClose={onClose} aria-label="Go to">
      <Announcer />
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="switch-list"
        aria-activedescendant={shown[pick] ? `switch-${pick}` : undefined}
        aria-label="Go to a teammate or group"
        placeholder="Go to a teammate or group…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPick(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % Math.max(1, shown.length));
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            go(shown[pick]);
          }
        }}
      />
      <ul id="switch-list" role="listbox" aria-label="Matches" className="switch-list">
        {shown.map((x, i) => (
          <li key={x.key} id={`switch-${i}`} role="option" aria-selected={i === pick} className={i === pick ? 'on' : ''} onClick={() => go(x)}>
            {x.bot ? (
              <span className="avatar tiny" style={avatarStyle(x.bot)} aria-hidden>
                {initial(x.bot.name)}
              </span>
            ) : (
              <span className="avatar tiny hash-av" aria-hidden>
                #
              </span>
            )}
            <span className="switch-name">{x.name}</span>
            <span className={`small ${x.waiting ? 'warn' : 'muted'}`}>{x.note}</span>
          </li>
        ))}
      </ul>
      <p className="muted small switch-status" role="status">
        {!shown.length ? `Nothing matches “${q}”.` : q.trim() ? `${shown.length} ${shown.length === 1 ? 'match' : 'matches'}` : ''}
      </p>
    </dialog>
  );
}

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
const SHORTCUTS = [
  [`${MOD} K`, 'Go to a teammate or group'],
  ['Alt ↑ / Alt ↓', 'Previous or next teammate'],
  ['Alt A', 'Next teammate waiting for your OK'],
  ['/', 'Write a message'],
  ['Enter / Shift Enter', 'Send / new line'],
  [`${MOD} ,`, 'Settings'],
  ['F6', 'Leave the terminal or desktop'],
  ['Esc', 'Close a window or menu'],
  ['?', 'This list'],
];
function Shortcuts({ onClose }) {
  const dlg = useRef(null);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  return (
    <dialog ref={dlg} className="modal" onClose={onClose} aria-labelledby="keys-title">
      <Announcer />
      <h2 id="keys-title">Keyboard shortcuts</h2>
      <form method="dialog" className="modal-x">
        <button aria-label="Close">
          <Icon name="close" />
        </button>
      </form>
      <dl className="facts keys">
        {SHORTCUTS.filter(([k]) => singleKeysOn() || (k !== '/' && k !== '?')).map(([k, what]) => (
          <div key={k} className="key-row">
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}
