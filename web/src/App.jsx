import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronUp, ChevronRight, ChevronDown, Sparkles, ExternalLink, ArrowLeft, Hash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Kbd } from '@/components/ui/kbd';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  forcedOn,
  approvalCard,
  approvalMethod,
  approvalButtons,
  quoteBlock,
  outcome,
  bubble,
  who,
  whoDot,
  inlineLink,
  systemNote,
  typing,
  toolLine,
  avatar,
  countBadge,
  dot,
  statusClass,
  messages as messagesClass,
  column,
  composer,
  composerErr,
  chatPane,
  threadHeader,
} from '@/lib/styles';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Icon } from './Icon.jsx';
import { Modal, Title } from './Modal.jsx';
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
import { ConfirmButton, Toasts, toast, topModal } from './Confirm.jsx';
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
      if (topModal()) return;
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
      const home = el.closest('[data-crew-modal], main, aside');
      setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        if (el.isConnected && !el.disabled) return;
        const scope = home?.isConnected ? home : topModal() || document.querySelector('main');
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
      if (topModal()) return;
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
        card?.querySelector('.buttons .approve')?.focus();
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
  else main = <div className="empty grid place-items-center text-muted-foreground">Loading…</div>;

  const sideLabel = 'flex h-8 items-center justify-between px-2 text-xs font-medium text-muted-foreground';
  const sideRow = 'side-btn h-auto w-full min-w-0 justify-start gap-2 rounded-lg px-2 py-1.5 text-left font-normal hover:bg-sidebar-accent';
  return (
    <div
      className={cn('app grid h-dvh grid-cols-[var(--side,280px)_minmax(0,1fr)] phone:grid-cols-[minmax(0,1fr)]', drawer && 'drawer-open')}
      style={{ '--side': `${sideW}px` }}
    >
      <Button
        ref={hamburger}
        variant="outline"
        size="icon"
        className="hamburger fixed top-2.5 left-2.5 z-30 hidden bg-background phone:inline-flex"
        inert={phone && drawer ? true : undefined}
        aria-label={waiting ? `Open menu, ${waiting} waiting for your OK` : 'Open menu'}
        aria-expanded={drawer}
        onClick={() => setDrawer(!drawer)}
      >
        <Icon name="menu" size={20} />
        {waiting > 0 && !drawer && <Badge className={cn(countBadge, 'ham-badge absolute -top-1.5 -right-1.5')}>{waiting}</Badge>}
      </Button>
      {drawer && <div className="scrim hidden phone:fixed phone:inset-0 phone:z-[35] phone:block phone:bg-black/55" onClick={() => setDrawer(false)} />}
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
      <aside
        className={cn(
          'sidebar relative flex min-h-0 min-w-0 flex-col gap-2 border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground',
          // On a phone it's a drawer that slides in from the left.
          'phone:fixed phone:inset-y-0 phone:left-0 phone:z-40 phone:w-[min(86vw,320px)] phone:-translate-x-[105%] phone:transition-transform phone:duration-200',
          drawer && 'phone:translate-x-0',
        )}
        aria-label="Your crew"
        inert={phone && !drawer ? true : undefined}
      >
        <div className="brand flex h-10 items-center gap-2 px-2 text-base font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground" aria-hidden>
            <Sparkles className="size-4" />
          </span>
          Spritecrew
          {config && config.mode !== 'sprites' && (
            <Badge variant="outline" className="mode text-muted-foreground">
              {{ docker: 'Docker', local: 'Local' }[config.mode]}
            </Badge>
          )}
          {phone && (
            <Button variant="ghost" size="icon-sm" className="side-close ml-auto" aria-label="Close menu" onClick={() => setDrawer(false)}>
              <Icon name="close" />
            </Button>
          )}
        </div>
        {updated && (
          <div className="updated mx-1 rounded-lg border px-3 py-2 text-sm" role="status">
            Spritecrew was updated.{' '}
            <Button variant="link" className={inlineLink} onClick={() => location.reload()}>
              Reload
            </Button>
          </div>
        )}
        <div className="side-scroll -mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pt-1">
          {bots?.length > 0 && (
            <section className="side-section flex flex-col gap-0.5" aria-label="Groups">
              <div className={sideLabel}>
                <span>Groups</span>
                <Button variant="ghost" size="icon-xs" className="add-btn" aria-label="New group" title="New group" onClick={() => setEditingGroup('new')}>
                  <Icon name="plus" />
                </Button>
              </div>
              {groups.map((g) => {
                const current = view === 'group' && activeGroup === g.id;
                return (
                  <Button
                    key={g.id}
                    variant="ghost"
                    className={cn(sideRow, 'group-btn', current && cn('active bg-sidebar-accent', forcedOn))}
                    aria-current={current ? 'page' : undefined}
                    onClick={() => go('group', g.id)}
                  >
                    <Hash className="hash size-4 text-muted-foreground" aria-hidden />
                    <span className="group-name min-w-0 flex-1 truncate">{g.name}</span>
                    <span className="text-xs text-muted-foreground">{g.everyone ? 'all' : g.members.length}</span>
                  </Button>
                );
              })}
            </section>
          )}
          <nav className="bots side-section flex flex-col gap-0.5" aria-label="Teammates">
            {bots?.length > 0 && (
              <div className={sideLabel}>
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
                <Button
                  key={b.id}
                  variant="ghost"
                  className={cn(
                    'botrow h-auto w-full min-w-0 justify-start gap-3 rounded-lg px-2 py-2 text-left font-normal hover:bg-sidebar-accent',
                    current && cn('active bg-sidebar-accent', forcedOn),
                  )}
                  aria-current={current ? 'page' : undefined}
                  onClick={() => go('thread', b.id)}
                >
                  <span className={avatar({ busy: b.status === 'working' })} style={avatarStyle(b)} aria-hidden>
                    {initial(b.name)}
                  </span>
                  <span className="meta flex min-w-0 flex-1 flex-col">
                    <span className="name truncate text-sm font-medium">{b.name}</span>
                    <span className={statusClass(b.status, 'truncate text-xs')}>
                      {STATUS[b.status] || b.status}
                      {last && b.status === 'idle' ? ` · ${plain(last.text)}` : ''}
                    </span>
                  </span>
                  {pending > 0 && (
                    <Badge className={countBadge} aria-label={`${pending} waiting for approval`}>
                      {pending}
                    </Badge>
                  )}
                </Button>
              );
            })}
            {bots && !bots.length && (
              <Button variant="ghost" className={cn(sideRow, 'new', view === 'new' && cn('active bg-sidebar-accent', forcedOn))} onClick={() => go('new')}>
                <Icon name="plus" size={16} /> New teammate
              </Button>
            )}
          </nav>
        </div>
        <div className="side-foot flex items-center gap-2 border-t pt-3">
          <Button
            variant="outline"
            size="icon"
            className={cn('menu-btn', settings && 'bg-accent')}
            aria-label="Settings"
            title={`Settings (${MOD} ,)${config?.version ? ` · ${versionLabel(config)}` : ''}`}
            onClick={() => setSettings('general')}
          >
            <Icon name="gear" />
          </Button>
          <Connectors config={config} />
        </div>
        <div
          className={cn(
            'resizer absolute top-0 -right-1 z-[25] h-full w-2 cursor-col-resize outline-none phone:hidden',
            'hover:bg-(image:--grip) focus-visible:bg-(image:--grip) in-[.resizing]:bg-(image:--grip)',
            '[--grip:linear-gradient(90deg,transparent_3px,var(--primary)_3px,var(--primary)_5px,transparent_5px)]',
          )}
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
      <main className="main flex min-w-0 flex-col overflow-hidden [&>:last-child]:min-h-0 [&>:last-child]:flex-1" inert={phone && drawer ? true : undefined}>
        {!online && (
          <div
            className="offline-bar flex flex-none items-center justify-center gap-3 border-b px-4 py-2 text-sm phone:pl-16"
            style={{ background: 'color-mix(in oklch, var(--warn) 12%, transparent)' }}
            role="status"
          >
            <span>Can't reach Spritecrew. Trying again…</span>
            <Button variant="outline" size="sm" onClick={() => window.dispatchEvent(new Event('crew:reconnect'))}>
              Retry now
            </Button>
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

// The + beside Teammates: build one from scratch or pick a ready-made one.
function AddMenu({ active, onBuild, onMarket }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" className={cn('add-btn', active && 'bg-sidebar-accent')} aria-label="New teammate" title="New teammate">
          <Icon name="plus" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="New teammate">
        <DropdownMenuItem onSelect={onBuild}>Build from scratch</DropdownMenuItem>
        <DropdownMenuItem onSelect={onMarket}>Pick from the marketplace</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A form field: label above, the control, then an optional hint or error (linked by id from the control).
function Field({ label, children, className }) {
  return (
    <label className={cn('flex flex-col gap-2 text-sm', className)}>
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}

function GroupDialog({ group, bots, onClose, onSaved, onDeleted }) {
  const [name, setName] = useState(group?.name || '');
  const [members, setMembers] = useState(() => new Set(group ? (group.everyone ? bots.map((b) => b.id) : group.members) : []));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const nameRef = useRef(null);
  useEffect(() => {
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
      setTimeout(() => document.querySelector('.member-picks [role="checkbox"]')?.focus(), 0);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const unchanged = group?.everyone && list.length === bots.length;
      const g = group ? await api.updateGroup(group.id, { name, ...(unchanged ? {} : { members: list }) }) : await api.createGroup({ name, members: list });
      onSaved(g);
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
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose} className="sm:max-w-md">
      <Title>{group ? `${group.name} settings` : 'New group'}</Title>
      <form className="flex flex-col gap-4" onSubmit={save} noValidate>
        <Field label="Name">
          <Input
            ref={nameRef}
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Launch team"
            aria-invalid={(err && err !== MEMBER_ERR && /name|called/i.test(err)) || undefined}
            aria-describedby={err && err !== MEMBER_ERR ? 'group-err' : undefined}
          />
        </Field>
        <fieldset className="member-picks flex flex-col gap-1" aria-describedby={err === MEMBER_ERR ? 'group-err' : undefined}>
          <legend className="mb-2 text-sm font-medium">Members</legend>
          {bots.map((b) => (
            <label key={b.id} className="member-pick flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-sm hover:bg-accent/50">
              <Checkbox checked={members.has(b.id)} onCheckedChange={() => toggle(b.id)} />
              <span className={avatar({ size: 'tiny' })} style={avatarStyle(b)} aria-hidden>
                {initial(b.name)}
              </span>
              {b.name}
            </label>
          ))}
          {!bots.length && <div className="text-sm text-muted-foreground">Hire a teammate first.</div>}
          {group?.everyone && (
            <div className="text-sm text-muted-foreground">Includes everyone, and new teammates join it. Unticking anyone turns that off.</div>
          )}
        </fieldset>
        {err && (
          <div className="err text-sm text-destructive" role="alert" id="group-err">
            {err}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={busy}>
            {group ? 'Save' : 'Create group'}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {group && !group.everyone && (
            <ConfirmButton
              className="ml-auto"
              label="Delete group"
              question={`Delete ${group.name} and its messages?`}
              yes="Yes, delete"
              disabled={busy}
              onConfirm={del}
            />
          )}
        </div>
      </form>
    </Modal>
  );
}

const MEMBER_ERR = 'Pick at least one teammate.';
function AuthNeeded() {
  return (
    <main className="center-card grid min-h-dvh place-items-center p-6">
      <Card className="max-w-md">
        <CardHeader>
          <h1 className="text-xl font-semibold">Open Spritecrew from your link</h1>
          <CardDescription>
            Open the link the server printed at startup (it ends in <code>?token=…</code>). This browser remembers it after that.
          </CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}

// Sidebar shows one compact button; the connected list lives in a pop-up above it.
function Connectors({ config }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const toggle = useRef(null);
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
    <section className="connectors min-w-0 flex-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button ref={toggle} variant="outline" className={cn('conn-toggle w-full justify-start gap-2 px-3', open && 'bg-accent')}>
            <span>Connectors</span>
            <span className="truncate text-xs font-normal text-muted-foreground">{summary}</span>
            {unlocked.length > 0 && <span className={dot({ tone: 'warn' })} aria-label={`${unlocked.length} not locked to the desk`} />}
            <ChevronUp className={cn('caret ml-auto transition-transform', open && 'rotate-180')} aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="conn-menu flex w-72 flex-col gap-2 p-2" aria-label="Connectors">
          <div className="px-2 pt-1 text-xs font-medium text-muted-foreground">Connected</div>
          {config.connectors?.error && (
            <div className="err text-sm text-destructive px-2" role="alert">
              {config.connectors.error}
            </div>
          )}
          <ul className="flex flex-col">
            {list.map((c) => {
              const isUnlocked = config.unlocked?.includes(c.provider);
              return (
                <li key={c.id} className="conn flex items-start gap-2.5 rounded-md px-2 py-1.5">
                  <span className={cn(dot({ tone: isUnlocked ? 'warn' : 'ok' }), 'mt-1.5')} aria-hidden />
                  <span className="conn-text flex min-w-0 flex-col">
                    <span className="conn-name truncate text-sm font-medium">{c.name && c.name !== c.provider ? c.name : providerName(c.provider)}</span>
                    {isUnlocked ? (
                      <Button
                        variant="link"
                        className={cn(inlineLink, 'lock-btn text-xs')}
                        onClick={() => lock(c.id)}
                        title="Route it through Spritecrew, so every write asks you first"
                      >
                        Make writes ask me
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">Writes ask you first</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {!list.length && !config.connectors?.error && <div className="px-2 text-sm text-muted-foreground">None yet.</div>}
          {err && (
            <div className="err text-sm text-destructive px-2" role="alert">
              {err}
            </div>
          )}
          {config.mode === 'sprites' && list.length > 0 && (
            <a className="px-2 text-xs" href="https://sprites.dev/account" target="_blank" rel="noreferrer">
              Remove or revoke one in the Sprites dashboard ↗
            </a>
          )}
          <Button
            size="sm"
            className="add-conn"
            onClick={() => {
              setOpen(false);
              setAdding(true);
            }}
          >
            + Add connector
          </Button>
        </PopoverContent>
      </Popover>
      {adding && <AddConnector config={config} returnFocus={() => toggle.current} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddConnector({ config, onClose, returnFocus }) {
  const [catalog, setCatalog] = useState(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [waitingOAuth, setWaitingOAuth] = useState(false);
  const [done, setDone] = useState(false);
  const box = useRef(null);
  useEffect(() => {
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
      setTimeout(() => box.current?.querySelector('[aria-invalid=true]')?.focus(), 0);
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
      <div className="flex flex-col gap-1.5">
        <Field label={label}>
          <Input
            value={form[k] || ''}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            autoComplete="off"
            {...(isUrl ? { type: 'url', inputMode: 'url' } : {})}
            {...props}
            aria-invalid={mine || undefined}
            aria-describedby={mine ? 'conn-err' : undefined}
          />
        </Field>
        {mine && (
          <span className="err text-sm text-destructive field-err" id="conn-err" role="alert">
            {err}
          </span>
        )}
      </div>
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
    <Modal onClose={onClose} returnFocus={returnFocus} className="modal sm:max-w-2xl" ref={box}>
      <Title className="pr-8">{pick ? `Add ${pick.name}` : 'Add a connector'}</Title>
      {!pick && (
        <>
          <p className="text-sm text-muted-foreground">Connectors hold your credentials, so teammates never see them. Every write still needs your OK.</p>
          <Input
            className="conn-search"
            type="search"
            aria-label="Search connectors"
            placeholder={`Search ${providers.length || ''} connectors`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
          {catalog && !catalog.live && config.mode === 'sprites' && (
            <p className="text-warn text-sm">Couldn't reach Sprites. Showing the built-in connectors.</p>
          )}
          {!catalog && !err && <p className="text-sm text-muted-foreground">Loading…</p>}
          <div className="catalog grid gap-2 sm:grid-cols-2">
            {shown.map((c) => (
              <Button
                key={c.provider}
                variant="outline"
                className="catalog-item h-auto flex-col items-start gap-1 rounded-lg bg-card p-3 text-left font-normal whitespace-normal"
                onClick={() => choose(c)}
              >
                <strong className="text-sm font-semibold">{c.name}</strong>
                <span className="text-sm text-muted-foreground">{c.blurb}</span>
                <span className="text-xs">
                  {have.has(c.provider) ? (
                    <span className="text-ok">✓ Connected</span>
                  ) : c.kind === 'oauth' ? (
                    <span className="text-muted-foreground">Signs in with {c.name}</span>
                  ) : c.kind === 'dashboard' ? (
                    <span className="text-muted-foreground">Added in the Sprites dashboard</span>
                  ) : null}
                </span>
              </Button>
            ))}
            {catalog && !shown.length && <p className="text-sm text-muted-foreground">Nothing matches "{q}".</p>}
          </div>
        </>
      )}
      {pick && pick.detail && !done && <p className="text-sm text-muted-foreground">{pick.detail}</p>}
      {pick && done && (
        <div className="flex flex-col items-start gap-3">
          <p>
            ✓ {pick.kind === 'custom' ? form.name?.trim() : pick.name} is connected{config.mode === 'sprites' ? ' and locked to the approval desk' : ' (mock)'}.
          </p>
          <Button onClick={onClose}>Done</Button>
        </div>
      )}
      {pick && !done && pick.kind === 'oauth' && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">Opens {pick.name} in a new tab. Come back here when you're done.</p>
          {!waitingOAuth ? (
            <Button disabled={busy} onClick={submit}>
              {busy ? 'Opening…' : `Connect with ${pick.name}`}
            </Button>
          ) : (
            <>
              <p>Finished on {pick.name}?</p>
              <Button disabled={busy} onClick={checkAgain}>
                {busy ? 'Checking…' : 'Yes, check again'}
              </Button>
            </>
          )}
        </div>
      )}
      {pick && !done && pick.kind === 'api_key' && (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {pick.needsBaseUrl && field('base_api_url', 'REST URL', { placeholder: 'https://…', required: true })}
          {field('api_key', pick.keyLabel, { type: 'password', required: true })}
          {pick.keyUrl && (
            <a className="text-sm" href={pick.keyUrl} target="_blank" rel="noreferrer">
              Get a key ↗
            </a>
          )}
          {config.mode === 'sprites' && <p className="text-sm text-muted-foreground">Stored by Fly, not Spritecrew.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? 'Adding…' : `Add ${pick.name}`}
            </Button>
            {pick.canProvision && (
              <Button type="button" variant="outline" disabled={busy} onClick={(e) => submit(e, { mode: 'managed' })}>
                No key? Let Fly manage it (prepaid credits)
              </Button>
            )}
          </div>
        </form>
      )}
      {pick && !done && pick.kind === 'custom' && (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {field('name', 'Short name (bots call it by this)', { placeholder: 'acme-api', required: true })}
          {field('base_api_url', 'Base URL', { placeholder: 'https://api.acme.com', required: true })}
          {field('access_token', 'API token (sent as a Bearer header)', { type: 'password', required: true })}
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Adding…' : 'Add API'}
            </Button>
          </div>
        </form>
      )}
      {pick && !done && pick.kind === 'dashboard' && (
        <div className="flex flex-col items-start gap-3">
          <p>Add {pick.name} in the Sprites dashboard. It shows up here right after.</p>
          <a className="chip-link" href={catalog?.dashboardUrl} target="_blank" rel="noreferrer">
            Open the Sprites dashboard ↗
          </a>
          <Button variant="outline" disabled={busy} onClick={checkAgain}>
            I've added it, check again
          </Button>
        </div>
      )}
      {err && !claimed && (
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
      {pick && !done && (
        <Button
          variant="ghost"
          className="back w-fit"
          onClick={() => {
            setPick(null);
            setErr('');
          }}
        >
          <ArrowLeft aria-hidden /> All connectors
        </Button>
      )}
    </Modal>
  );
}

function Welcome({ config, bots, onAdded, onBuild }) {
  return (
    <div className="welcome overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10 phone:px-4 phone:pt-16">
        <div className="flex max-w-3xl flex-col gap-3">
          <h1 tabIndex={-1} className="text-3xl leading-tight font-bold tracking-tight phone:text-2xl">
            Hire AI teammates that each get their own computer.
          </h1>
          <p className="lead text-lg text-muted-foreground">
            Each one is a Linux machine{config?.mode === 'sprites' ? ' (a Fly Sprite)' : ''} running the coding agent you already use. Message it like a
            coworker. It asks you before it touches anything outside its machine.
          </p>
        </div>
        <ol className="steps grid gap-3 sm:grid-cols-3">
          {[
            ['Hire', 'Pick one below, or build your own.'],
            ['Chat', 'Message it like a coworker.'],
            ['Approve', 'You OK everything it does outside.'],
          ].map(([t, d], i) => (
            <li key={t} className="flex items-start gap-3 rounded-xl border bg-card p-4">
              <span
                className="flex size-7 flex-none items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
                aria-hidden
              >
                {i + 1}
              </span>
              <span className="flex flex-col">
                <strong className="font-semibold">{t}</strong>
                <span className="text-sm text-muted-foreground">{d}</span>
              </span>
            </li>
          ))}
        </ol>
        <h2 className="section text-lg font-semibold">Start with a ready-made teammate</h2>
        <Marketplace config={config} bots={bots} onAdded={onAdded} embedded />
        <div>
          <Button size="lg" onClick={onBuild}>
            Build your own <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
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
    <div className="overflow-y-auto">
      <form className="newbot mx-auto flex max-w-xl flex-col gap-5 px-6 py-10 phone:px-4 phone:pt-16" onSubmit={submit} noValidate>
        <h1 className="text-2xl font-semibold tracking-tight">New teammate</h1>
        <div className="flex flex-col gap-1.5">
          <Field label="Name">
            <Input
              ref={nameRef}
              value={form.name}
              maxLength={40}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Atlas"
              aria-invalid={nameErr || undefined}
              aria-describedby={nameErr ? 'newbot-err' : undefined}
            />
          </Field>
          {/* Outside the label, so the field's name stays "Name" and the error is read once, as its description. */}
          {err && nameErr && (
            <span className="err text-sm text-destructive field-err" role="alert" id="newbot-err">
              {err}
            </span>
          )}
        </div>
        <fieldset className="color-field flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Color</legend>
          <div className="flex items-start gap-3">
            <span className={cn(avatar(), 'size-12 text-lg')} style={avatarStyle({ color: form.color })} aria-hidden>
              {initial(form.name || '?')}
            </span>
            <Swatches value={form.color} onChange={(color) => setForm({ ...form, color })} />
          </div>
        </fieldset>
        <Field label="Role">
          <Textarea
            rows={6}
            className="min-h-32 font-normal"
            value={form.role}
            maxLength={8000}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
            placeholder="What does it own, and how should it work?"
          />
        </Field>
        <Field label="Agent">
          <NativeSelect className="font-normal" value={agent} onChange={(e) => setForm({ ...form, agent: e.target.value })}>
            {agents.map((a) => (
              <NativeSelectOption key={a.id} value={a.id}>
                {a.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <PickList
          config={config}
          value={form.connectors}
          onChange={(connectors) => setForm({ ...form, connectors })}
          name={form.name.trim() || 'This teammate'}
        />
        <div className="desktop-toggle flex items-center justify-between gap-4 rounded-lg border p-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="newbot-desktop">Give it a desktop</Label>
            <span className="text-sm text-muted-foreground" id="desktop-hint">
              A screen with a browser you can watch, or take control of, in a Desktop tab. It uses a bit more memory.
            </span>
          </div>
          <Switch id="newbot-desktop" checked={form.desktop} onCheckedChange={(desktop) => setForm({ ...form, desktop })} aria-describedby="desktop-hint" />
        </div>
        {err && !nameErr && (
          <div className="err text-sm text-destructive" role="alert">
            {err}
          </div>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Hiring…' : form.name.trim() ? `Hire ${form.name.trim()}` : 'Hire'}
          </Button>
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    </div>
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
    if (tab === 'chat' && matchMedia('(pointer: fine)').matches && !topModal()) input.current?.focus();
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
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.closest?.('.xterm, [role=dialog]')) return;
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
    <div className="thread flex h-full min-h-0 flex-col">
      <header className={threadHeader}>
        <Button
          variant="ghost"
          className={cn(avatar(), 'avatar-btn p-0 transition-[filter] hover:brightness-110')}
          style={avatarStyle(bot)}
          aria-label={`${bot.name}'s profile`}
          title="Profile and color"
          onClick={() => onMate('profile')}
        >
          {initial(bot.name)}
        </Button>
        <div className="title min-w-0 flex-1">
          <h1 className="truncate text-lg leading-tight font-semibold">{bot.name}</h1>
          <div className={statusClass(bot.status, 'truncate text-sm')}>
            {STATUS[bot.status] || bot.status}
            <span className="font-normal text-muted-foreground"> · {AGENT_LABEL[bot.agent] || bot.agent}</span>
          </div>
        </div>
        <Tabs base="view" label="View" className="phone:order-3 phone:w-full" items={tabs} value={tab} onChange={setTab} tabRef={tabBtn} />
        <div className="actions flex items-center gap-1">
          {bot.status === 'working' && (
            <Button variant="outline" size="sm" className="text-destructive" onClick={() => api.stop(bot.id).catch((x) => setErr(x.message))}>
              Stop
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="gear"
            aria-label={`${bot.name} settings`}
            title="Routines, access, memory and profile"
            onClick={() => onMate('profile')}
          >
            <Icon name="gear" />
          </Button>
        </div>
      </header>
      {termOpened && (
        <div className={termPane} hidden={tab !== 'terminal'} role="tabpanel" id={panelId('view', 'terminal')} aria-labelledby={tabId('view', 'terminal')}>
          <Suspense fallback={<div className="empty p-6 text-muted-foreground">Loading terminal…</div>}>
            <Terminal bot={bot} config={config} active={tab === 'terminal'} onLeave={() => tabBtn.current?.focus()} />
          </Suspense>
        </div>
      )}
      {deskOpened && (
        <div className={termPane} hidden={tab !== 'desktop'} role="tabpanel" id={panelId('view', 'desktop')} aria-labelledby={tabId('view', 'desktop')}>
          <Suspense fallback={<div className="empty p-6 text-muted-foreground">Loading desktop…</div>}>
            <Desktop bot={bot} active={tab === 'desktop'} onLeave={() => tabBtn.current?.focus()} />
          </Suspense>
        </div>
      )}
      {tab === 'preview' && (
        <div className="preview-wrap flex min-h-0 flex-1 flex-col" role="tabpanel" id={panelId('view', 'preview')} aria-labelledby={tabId('view', 'preview')}>
          <Preview bot={bot} active />
        </div>
      )}
      <div className={chatPane} hidden={tab !== 'chat'} role="tabpanel" id={panelId('view', 'chat')} aria-labelledby={tabId('view', 'chat')}>
        <div className={messagesClass} role="log" aria-live="polite" aria-label={`Conversation with ${bot.name}`} tabIndex={0}>
          <div className={column}>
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
              <div className={typing} role="status">
                {bot.name} is working…
              </div>
            )}
            <div ref={end} />
          </div>
        </div>
        {showStarters && (
          <div className="starters flex flex-wrap justify-center gap-2 px-5 pb-2" aria-label="Suggestions">
            {starters.map((t) => (
              <Button
                key={t}
                variant="outline"
                size="sm"
                className="h-auto rounded-full py-1.5 whitespace-normal"
                onClick={() => {
                  setText(t);
                  input.current?.focus();
                }}
              >
                {t}
              </Button>
            ))}
          </div>
        )}
        <form className={composer} onSubmit={send}>
          <Textarea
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
            className="max-h-[200px] min-h-10 resize-none"
            rows={1}
            disabled={!ready}
            aria-describedby={err ? 'thread-err' : undefined}
          />
          <Button className="h-10" type="submit" disabled={!ready || sending || !text.trim()} title={text.trim() ? undefined : 'Type a message first'}>
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </form>
        {err && (
          <div className={composerErr} role="alert" id="thread-err">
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
    <Collapsible open={open} onOpenChange={setOpen} className="steps-log max-w-full self-start text-xs text-muted-foreground">
      <CollapsibleTrigger className="steps-toggle flex max-w-full gap-2 border-l-2 px-2 py-0.5 text-left whitespace-nowrap hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
        {open ? (
          <ChevronDown className="caret size-3.5 flex-none self-center" aria-hidden />
        ) : (
          <ChevronRight className="caret size-3.5 flex-none self-center" aria-hidden />
        )}
        {steps.length === 1 ? '1 step' : `${steps.length} steps`}
        {!open && (
          <span className="steps-last min-w-0 truncate font-mono">
            {live ? '· ' : '· last: '}
            {latest.split('\n')[0]}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent asChild>
        <ol className="mt-1 flex flex-col gap-1">
          {steps.map((m) => (
            <li key={m.id} className={toolLine}>
              {m.text}
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Message({ bot, bots = [], onOpenBot, m, onSettings }) {
  if (m.role === 'tool') return <div className={toolLine}>{m.text}</div>;
  if (m.role === 'system' && m.kind === 'needs-key')
    return (
      <div className={cn(systemNote, 'needs-key')}>
        {m.text}{' '}
        {onSettings && (
          <Button variant="link" className={cn(inlineLink, 'text-xs')} onClick={onSettings}>
            Add key
          </Button>
        )}
      </div>
    );
  if (m.role === 'system' && m.kind === 'error')
    return (
      <div className={cn(systemNote, 'error-note rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-left text-destructive')} role="note">
        <span aria-hidden>⚠ </span>
        {m.text}
        {m.detail && (
          <details>
            <summary className="mt-1 cursor-pointer text-xs">Details</summary>
            <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-field p-2 text-xs whitespace-pre-wrap text-muted-foreground">{m.detail}</pre>
          </details>
        )}
      </div>
    );
  if (m.role === 'system') return <div className={systemNote}>{m.text}</div>;
  if (m.role === 'approval') return m.state === 'auto' ? <AutoRead m={m} /> : <Approval bot={bot} bots={bots} onOpenBot={onOpenBot} m={m} />;
  return (
    // A handoff arrives as input to this bot, but another teammate wrote it, so it isn't styled as yours.
    <div className={bubble({ role: m.role, fromMate: m.role === 'user' && !!m.handoff })}>
      {m.role === 'bot' && (
        <div className={who}>
          <span className={whoDot} style={{ background: colorOf(bot) }} aria-hidden />
          {bot.name}
          {m.ts && <Stamp ts={m.ts} />}
        </div>
      )}
      {m.role === 'user' && !m.handoff && (
        <div className={cn(who, 'you')}>
          You
          {m.ts && <Stamp ts={m.ts} />}
        </div>
      )}
      {m.routine && <div className={cn(who, 'routine-tag')}>⏰ Routine: {m.routine.name}</div>}
      {(m.group || m.room) && <div className={cn(who, 'room-tag')}># From {m.group?.name || 'the crew room'}</div>}
      {m.handoff && (
        <div className={cn(who, 'handoff-tag')}>
          {m.handoff.reply ? '↩ Reply from ' : '↪ Handed off by '}
          <Button variant="link" className={cn(inlineLink, 'text-xs text-inherit')} onClick={() => onOpenBot?.(m.handoff.from)}>
            {m.handoff.fromName}
          </Button>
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
    <div className={cn(toolLine, 'read border-l-ok/50')}>
      ↳ read {providerName(r.provider)} <code>{r.path}</code>
      {m.result && <span> · {m.result.error ? 'failed' : `HTTP ${m.result.http_status}`}</span>}
    </div>
  );
}

const termPane = 'term-pane flex min-h-0 flex-1 flex-col [&[hidden]]:hidden';

const approvalTarget = 'target min-w-0 text-sm [overflow-wrap:anywhere]';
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
      className={cn(approvalCard({ state: m.state }), handoffTo && 'handoff')}
      aria-label={
        aria || handoffTo
          ? aria || `${bot.name} ${HEAD[m.state]} hand off to ${target?.name || handoffTo}`
          : `${bot.name} ${HEAD[m.state]} ${VERB[r.method] || r.method} on ${providerName(r.provider)}`
      }
    >
      {pending && (
        <div className="strip text-xs font-bold tracking-wider text-warn uppercase">
          Needs your OK ·{' '}
          {own ? own.title : handoffTo ? `Hand off to ${target?.name || handoffTo}` : `${VERB[r.method] || r.method} on ${providerName(r.provider)}`}
        </div>
      )}
      <div className="head flex min-w-0 flex-col gap-2">
        {handoffTo ? (
          <div className="what flex min-w-0 items-baseline gap-2">
            <span className={approvalMethod({ state: m.state })}>HANDOFF</span>
            <span className={approvalTarget}>
              {bot.name} →{' '}
              {target ? (
                <Button variant="link" className={inlineLink} onClick={() => onOpenBot?.(target.id)}>
                  {target.name}
                </Button>
              ) : (
                <code>{handoffTo}</code>
              )}
            </span>
          </div>
        ) : own ? (
          <div className="what flex min-w-0 items-baseline gap-2">
            <span className={approvalMethod({ state: m.state })}>{own.tag}</span>
            <span className={approvalTarget}>{own.title}</span>
          </div>
        ) : (
          <div className="what flex min-w-0 items-baseline gap-2">
            <span className={approvalMethod({ state: m.state })}>{r.method}</span>
            <code className={approvalTarget}>
              {providerName(r.provider)} {r.path}
            </code>
          </div>
        )}
        {r.why && (
          <div className="why [overflow-wrap:anywhere]">
            <span className="text-sm text-muted-foreground">{bot.name} says:</span> {r.why}
          </div>
        )}
      </div>
      {handoffMsg && <blockquote className={quoteBlock}>{handoffMsg}</blockquote>}
      {own?.detail && <blockquote className={quoteBlock}>{own.detail}</blockquote>}
      {body && !handoffMsg && (
        <>
          <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
            <CollapsibleTrigger asChild>
              <Button variant="link" className={cn(inlineLink, 'w-fit text-sm')}>
                {open ? 'Hide' : 'Show'} request body
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent asChild>
              <pre className="m-0 max-h-60 overflow-auto rounded-lg bg-field p-2 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</pre>
            </CollapsibleContent>
          </Collapsible>
        </>
      )}
      {pending &&
        (handoffTo ? (
          <div className="lock text-sm text-muted-foreground">
            {target?.name || handoffTo} works on it in its own thread. The reply comes back to {bot.name}.
          </div>
        ) : own ? (
          <div className="lock text-sm text-muted-foreground">{own.note}</div>
        ) : null)}
      {m.rule && m.state === 'approved' && (
        <div className="rule-note text-sm text-brand-soft">
          {m.rule.saved ? `✓ You approved this and saved a rule: ${m.rule.label}` : `⚡ Allowed by your rule: ${m.rule.label}`}
        </div>
      )}
      {m.preapproved && m.state === 'approved' && (
        <div className="rule-note text-sm text-brand-soft">⚡ Read from a picked connector ({providerName(r.provider)}), no approval needed</div>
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
        <div className={approvalButtons}>
          <Button className="approve px-6" disabled={sending} onClick={() => decide('approve')}>
            Approve
          </Button>
          {!own?.noRule && (
            <Button ref={allowBtn} variant="outline" disabled={sending} onClick={() => setAllowing(true)}>
              Always allow…
            </Button>
          )}
          <label className="note flex min-w-44 flex-1 flex-col gap-1 text-left text-sm">
            <span className="text-xs text-muted-foreground">Reason if you deny (optional)</span>
            <Input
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
          <Button variant="outline" disabled={sending} onClick={() => decide('deny')}>
            Deny
          </Button>
        </div>
      )}
      {pending && <AlertsOffer />}
      {err && (
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
      {m.state === 'approved' && <Outcome m={m} own={own} handoff={handoffTo ? target?.name || handoffTo : null} />}
      {m.state === 'denied' && <div className={cn(outcome(), 'text-muted-foreground')}>🚫 You denied this{m.note ? `: ${m.note}` : '.'}</div>}
      {m.state === 'expired' && <div className={cn(outcome(), 'text-muted-foreground')}>⌛ Expired{m.note ? `. ${m.note}` : ''}</div>}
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
    <div className="alerts-offer text-sm text-muted-foreground">
      Want a desktop alert when a teammate needs your OK and this tab is in the background?{' '}
      <Button
        variant="link"
        className={inlineLink}
        onClick={() =>
          Notification.requestPermission()
            .catch(() => {})
            .finally(() => setState('hidden'))
        }
      >
        Turn on alerts
      </Button>{' '}
      <Button
        variant="link"
        className={inlineLink}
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
      </Button>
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
  if (!m.result) return <div className={cn(outcome(), 'text-muted-foreground')}>Running…</div>;
  if (m.result.error) return <div className={outcome({ ok: false })}>Failed: {m.result.error}</div>;
  const ok = m.result.http_status >= 200 && m.result.http_status < 300;
  if (own) {
    let why = '';
    try {
      why = JSON.parse(m.result.preview).error || '';
    } catch {
      /* none */
    }
    return <div className={outcome({ ok })}>{ok ? '✓ Done' : `✗ Didn't work${why ? `: ${why}` : ''}`}</div>;
  }
  if (handoff) {
    let why = '';
    try {
      why = JSON.parse(m.result.preview).error || '';
    } catch {
      /* none */
    }
    return <div className={outcome({ ok })}>{ok ? `✓ Handed to ${handoff}` : `✗ Couldn't hand off${why ? `: ${why}` : ''}`}</div>;
  }
  const url = safeUrl((m.result.preview || '').match(/"html_url"\s*:\s*"([^"]+)"/)?.[1]);
  return (
    <div className={outcome({ ok })}>
      {ok ? '✓ Done' : '✗ Failed'} <span className="text-muted-foreground">· HTTP {m.result.http_status}</span>
      {url && (
        <a
          className="chip-link rounded-full border border-ok/40 px-2.5 py-0.5 text-sm font-semibold text-ok no-underline hover:no-underline"
          href={url}
          target="_blank"
          rel="noreferrer"
        >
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
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
      {!items && !err && <div className="text-muted-foreground">Loading…</div>}
      <div className="cards grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(items || []).map((t) => (
          // shadcn's Card, as an <article> so each template is its own landmark-free, named region.
          <article
            key={t.source + t.id}
            aria-label={t.name}
            data-slot="card"
            className="card flex flex-col gap-4 rounded-xl border bg-card py-5 text-card-foreground shadow-sm"
          >
            <CardHeader className="card-head flex items-center gap-3 px-5">
              <span className={cn(avatar(), 'size-10')} style={avatarStyle({ id: t.id, color: t.color })} aria-hidden>
                {initial(t.name)}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                {embedded ? <h3 className="font-semibold">{t.name}</h3> : <h2 className="card-title font-semibold">{t.name}</h2>}
                <CardDescription className="truncate text-xs">
                  {/* Where it came from first: a registry's own author line could claim anything. */}
                  {t.source !== 'built-in' ? `From ${t.source}` : t.author ? `by ${t.author}` : ''}
                  {t.source !== 'built-in' && t.author ? ` · says it's by ${t.author}` : ''}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-3 px-5">
              <p className="text-sm">{t.tagline}</p>
              <div className="chips flex flex-wrap gap-1.5">
                {config?.mode === 'sprites' && (
                  <Badge variant="secondary" className="chip">
                    {AGENT_LABEL[t.agent] || t.agent}
                  </Badge>
                )}
                {t.desktop && (
                  <Badge variant="secondary" className="chip" title="Gets a screen with a browser when hired">
                    Desktop
                  </Badge>
                )}
                {(t.connectors || []).map((c) => (
                  <Badge
                    key={c}
                    variant="outline"
                    className={`chip ${have.has(c) ? 'ok text-ok' : 'missing text-warn'}`}
                    style={{ borderColor: `color-mix(in oklch, var(${have.has(c) ? '--ok' : '--warn'}) 40%, transparent)` }}
                  >
                    {have.has(c) ? `✓ ${providerName(c)}` : `Needs ${providerName(c)}`}
                  </Badge>
                ))}
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">
                  What {t.name} is told{t.setup ? ' and installs' : ''}
                </summary>
                <pre className="mt-2 max-h-52 overflow-auto rounded-md bg-field p-2 text-xs whitespace-pre-wrap">{t.role}</pre>
                {t.setup && (
                  <div className="setup mt-2 flex flex-col gap-1 text-xs">
                    <span className="text-muted-foreground">Runs once when hired:</span>
                    <code className="rounded-md bg-field p-2 break-all">$ {t.setup}</code>
                  </div>
                )}
              </details>
            </CardContent>
            <CardFooter className="px-5">
              <Button variant="secondary" className="w-full" disabled={!!busy} onClick={() => add(t)}>
                {busy === t.id ? 'Hiring…' : hired.has(t.id) ? 'Hire another' : `Hire ${t.name}`}
              </Button>
            </CardFooter>
          </article>
        ))}
        {!embedded && items && (
          <Card className="card publish gap-3 border-dashed bg-transparent px-5 py-5 shadow-none">
            <h2 className="card-title font-semibold">Publish yours</h2>
            <p className="text-sm text-muted-foreground">
              Export a teammate from its settings (Profile › Export template) and share the file. Or host a list of them, and anyone can add it as a registry.
            </p>
            {onRegistries && (
              <Button variant="outline" className="w-fit" onClick={onRegistries}>
                Add a registry
              </Button>
            )}
          </Card>
        )}
      </div>
    </>
  );
  if (embedded) return grid;
  return (
    <div className="market overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 phone:px-4 phone:pt-16">
        <div className="flex flex-col gap-1">
          <h1 tabIndex={-1} className="text-2xl font-semibold tracking-tight">
            Marketplace
          </h1>
          <p className="text-muted-foreground">Ready-made teammates. Templates carry no keys, and every write still waits for your OK.</p>
        </div>
        {grid}
      </div>
    </div>
  );
}

// Ctrl/Cmd+K: type a few letters of a teammate or group and press Enter. Waiting approvals sort first.
function Switcher({ bots, groups, pendingIn, onClose, onGo }) {
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(0);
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
    onClose();
    onGo(x.view, x.id);
  };
  // shadcn's Command look: a search field on top, then the matches.
  return (
    <Modal onClose={onClose} showClose={false} className="switcher top-[20%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
      <Title className="sr-only">Go to</Title>
      <div className="flex items-center border-b px-3">
        <input
          autoFocus
          className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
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
      </div>
      <ul id="switch-list" role="listbox" aria-label="Matches" className="switch-list max-h-80 overflow-y-auto p-1">
        {shown.map((x, i) => (
          <li
            key={x.key}
            id={`switch-${i}`}
            role="option"
            aria-selected={i === pick}
            className={cn(
              'flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-2 text-sm',
              i === pick ? cn('on bg-accent', forcedOn) : 'hover:bg-accent/50',
            )}
            onClick={() => go(x)}
          >
            {x.bot ? (
              <span className={avatar({ size: 'tiny' })} style={avatarStyle(x.bot)} aria-hidden>
                {initial(x.bot.name)}
              </span>
            ) : (
              <span className={cn(avatar({ size: 'tiny' }), 'hash-av bg-secondary text-muted-foreground')} aria-hidden>
                #
              </span>
            )}
            <span className="switch-name min-w-0 flex-1 truncate">{x.name}</span>
            <span className={cn('text-xs', x.waiting ? 'text-warn' : 'text-muted-foreground')}>{x.note}</span>
          </li>
        ))}
      </ul>
      <p className="switch-status px-4 pb-3 text-sm text-muted-foreground empty:hidden" role="status">
        {!shown.length ? `Nothing matches “${q}”.` : q.trim() ? `${shown.length} ${shown.length === 1 ? 'match' : 'matches'}` : ''}
      </p>
    </Modal>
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
  return (
    <Modal onClose={onClose} className="sm:max-w-md">
      <Title>Keyboard shortcuts</Title>
      <dl className="facts keys flex flex-col">
        {SHORTCUTS.filter(([k]) => singleKeysOn() || (k !== '/' && k !== '?')).map(([k, what]) => (
          <div key={k} className="key-row flex flex-row-reverse items-center justify-between gap-4 border-b py-2 last:border-0">
            <dt>
              <Kbd className="h-6 px-1.5">{k}</Kbd>
            </dt>
            <dd className="text-sm">{what}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
