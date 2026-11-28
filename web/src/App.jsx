import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';

const STATUS = { provisioning: 'Setting up Sprite', idle: 'Idle', working: 'Working', waiting: 'Needs your OK', error: 'Error' };
const PRESETS = [
  { name: 'Octo', role: 'You are the team\'s GitHub triager. You read issues and PRs, reproduce bugs in ~/work, and file clear, well-labeled issues.' },
  { name: 'Herald', role: 'You keep the team informed on Slack. You write short, friendly status updates and summaries.' },
  { name: 'Patch', role: 'You are a careful engineer. You clone the repo, fix the bug, run the tests, and open a pull request.' },
];

export default function App() {
  const [config, setConfig] = useState(null);
  const [bots, setBots] = useState([]);
  const [active, setActive] = useState(null);
  const [threads, setThreads] = useState({});
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState('thread'); // thread | market

  useEffect(() => {
    api.config().then(setConfig);
    api.bots().then((b) => { setBots(b); if (b[0]) setActive((a) => a || b[0].id); if (!b.length) setCreating(true); });
    return api.events((e) => {
      if (e.type === 'bot') setBots((bs) => (bs.some((b) => b.id === e.bot.id) ? bs.map((b) => (b.id === e.bot.id ? e.bot : b)) : [...bs, e.bot]));
      if (e.type === 'bot_removed') setBots((bs) => bs.filter((b) => b.id !== e.botId));
      if (e.type === 'message') setThreads((t) => {
        const list = t[e.botId] || [];
        const i = list.findIndex((m) => m.id === e.message.id);
        return { ...t, [e.botId]: i < 0 ? [...list, e.message] : list.map((m, k) => (k === i ? e.message : m)) };
      });
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    api.messages(active).then((loaded) => setThreads((t) => {
      // Merge: keep any live events that arrived while loading.
      const byId = new Map(loaded.map((m) => [m.id, m]));
      for (const m of t[active] || []) byId.set(m.id, m);
      return { ...t, [active]: [...byId.values()].sort((a, b) => a.ts.localeCompare(b.ts)) };
    }));
  }, [active]);

  const bot = bots.find((b) => b.id === active);
  const pendingFor = (id) => (threads[id] || []).filter((m) => m.role === 'approval' && m.state === 'pending').length;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">✦</span> Spritecrew
          {config && <span className={`mode ${config.mode}`}>{{ sprites: 'Fly Sprites', docker: 'Docker', local: 'local mock' }[config.mode]}</span>}
        </div>
        <div className="tagline">Your crew of always-on agents. Each one lives on its own Sprite.</div>
        <div className="bots">
          {bots.map((b) => (
            <button key={b.id} className={`botrow ${b.id === active && !creating && view === 'thread' ? 'active' : ''}`} onClick={() => { setActive(b.id); setCreating(false); setView('thread'); }}>
              <span className="avatar">{b.name[0]}</span>
              <span className="meta">
                <span className="name">{b.name}</span>
                <span className={`status s-${b.status}`}>{STATUS[b.status] || b.status}</span>
              </span>
              {(b.status === 'waiting' || pendingFor(b.id) > 0) && <span className="badge">!</span>}
            </button>
          ))}
        </div>
        <button className="new" onClick={() => { setCreating(true); setView('thread'); }}>+ New teammate</button>
        <button className={`market-btn ${view === 'market' ? 'active' : ''}`} onClick={() => setView('market')}>🛍 Marketplace</button>
        <Connectors config={config} />
      </aside>
      <main className="main">
        {view === 'market'
          ? <Marketplace config={config} onAdded={(b) => { setActive(b.id); setCreating(false); setView('thread'); }} />
          : creating || !bot
          ? <NewBot config={config} onCreated={(b) => { setActive(b.id); setCreating(false); }} />
          : <Thread bot={bot} messages={threads[bot.id] || []} />}
      </main>
    </div>
  );
}

function Connectors({ config }) {
  if (!config) return null;
  const list = Array.isArray(config.connectors) ? config.connectors : [];
  return (
    <div className="connectors">
      <div className="label">Connectors</div>
      {config.connectors?.error && <div className="err">{config.connectors.error}</div>}
      {list.map((c) => <div key={c.id} className="conn">🔌 {c.name} <code>{c.provider}</code></div>)}
      {!list.length && !config.connectors?.error && <div className="muted">None yet. Add GitHub or Slack in the Sprites dashboard.</div>}
      <div className="muted small">Bots never hold these keys. The Connector adds them on the way out.</div>
    </div>
  );
}

function NewBot({ config, onCreated }) {
  const agents = config?.agents || [];
  const [form, setForm] = useState({ name: '', role: '', agent: '' });
  const [err, setErr] = useState('');
  const agent = form.agent || (config?.mode === 'sprites' ? 'claude' : 'mock');
  const submit = async (e) => {
    e.preventDefault();
    try { onCreated(await api.createBot({ ...form, agent })); } catch (x) { setErr(x.message); }
  };
  return (
    <form className="newbot" onSubmit={submit}>
      <h2>Hire a teammate</h2>
      <p className="muted">This creates a new Fly.io Sprite with its own disk, a role, and a coding agent that runs every time you message it.</p>
      <div className="presets">
        {PRESETS.map((p) => <button type="button" key={p.name} onClick={() => setForm({ ...form, ...p })}>{p.name}</button>)}
      </div>
      <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Octo" required /></label>
      <label>Role<textarea rows={5} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="What is this teammate responsible for?" /></label>
      <label>Brain
        <select value={agent} onChange={(e) => setForm({ ...form, agent: e.target.value })}>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>
      {err && <div className="err">{err}</div>}
      <button className="primary" type="submit">Create Sprite</button>
    </form>
  );
}

function Thread({ bot, messages }) {
  const [text, setText] = useState('');
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);
  const busy = bot.status === 'working' || bot.status === 'waiting';
  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    api.send(bot.id, text.trim());
    setText('');
  };
  const grouped = useMemo(() => messages, [messages]);
  return (
    <div className="thread">
      <header>
        <div>
          <h2>{bot.name}</h2>
          <div className="muted small">{bot.spriteName || 'no Sprite yet'} · {bot.agent}</div>
        </div>
        <div className="actions">
          {busy && <button onClick={() => api.stop(bot.id)}>Stop</button>}
          <button onClick={() => download(bot)}>Share</button>
          <button className="danger" onClick={() => confirm(`Delete ${bot.name} and its Sprite?`) && api.deleteBot(bot.id)}>Delete</button>
        </div>
      </header>
      <div className="messages">
        {grouped.map((m) => <Message key={m.id} bot={bot} m={m} />)}
        {!grouped.some((m) => m.role === 'user') && bot.starters?.length > 0 && (
          <div className="starters">{bot.starters.map((t) => <button key={t} onClick={() => setText(t)}>{t}</button>)}</div>
        )}
        {busy && <div className="typing">{bot.name} is {bot.status === 'waiting' ? 'waiting for your OK' : 'working'}…</div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }}
          placeholder={`Message ${bot.name}`}
          rows={2}
          disabled={bot.status === 'provisioning'}
        />
        <button className="primary" type="submit">Send</button>
      </form>
    </div>
  );
}

function Message({ bot, m }) {
  if (m.role === 'tool') return <div className="tool">{m.text}</div>;
  if (m.role === 'system') return <div className="system">{m.text}</div>;
  if (m.role === 'approval') return <Approval bot={bot} m={m} />;
  return (
    <div className={`bubble ${m.role}`}>
      {m.role === 'bot' && <div className="who">{bot.name}</div>}
      <div className="text">{m.text}</div>
    </div>
  );
}

function Approval({ bot, m }) {
  const r = m.request;
  const [open, setOpen] = useState(m.state === 'pending');
  const [note, setNote] = useState('');
  let body = r.body;
  try { body = body && JSON.stringify(JSON.parse(body), null, 2); } catch { /* keep raw */ }
  if (m.state === 'auto') {
    return <div className="tool read">↳ read {r.provider} {r.path} {m.result && <span className="muted">· HTTP {m.result.http_status ?? 'err'}</span>}</div>;
  }
  return (
    <div className={`approval ${m.state}`}>
      <div className="head" onClick={() => setOpen(!open)}>
        <span className="icon">{{ pending: '✋', approved: '✅', denied: '🚫', expired: '⌛' }[m.state]}</span>
        <span>
          <strong>{bot.name} wants to:</strong> {m.text}
          <div className="muted small"><code>{r.method} {r.provider}{r.path}</code></div>
        </span>
      </div>
      {open && body && <pre>{body}</pre>}
      {m.state === 'pending' && (
        <div className="buttons">
          <button className="primary" onClick={() => api.decide(bot.id, m.id, 'approve')}>Approve</button>
          <button onClick={() => api.decide(bot.id, m.id, 'deny', note)}>Deny</button>
          <input className="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason, if you deny (optional)" />
        </div>
      )}
      {m.state === 'expired' && <div className="muted small">Expired: the app restarted before you answered. Ask the bot again.</div>}
      {m.state === 'denied' && <div className="muted small">Denied{m.note ? `: ${m.note}` : ''}</div>}
      {m.result && (
        <div className="result small">
          {m.result.error ? <span className="err">{m.result.error}</span> : <>HTTP {m.result.http_status} <Link preview={m.result.preview} /></>}
        </div>
      )}
    </div>
  );
}

function Link({ preview }) {
  const url = (preview || '').match(/"html_url"\s*:\s*"([^"]+)"/)?.[1];
  return url ? <a href={url} target="_blank" rel="noreferrer">{url}</a> : null;
}

async function download(bot) {
  const t = await fetch(`/api/bots/${bot.id}/export`).then((r) => r.json());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2) + '\n'], { type: 'application/json' }));
  a.download = `${bot.id}.json`;
  a.click();
}

function Marketplace({ config, onAdded }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { api.marketplace().then(setItems).catch((e) => setErr(e.message)); }, []);
  const have = new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider));
  const add = async (t) => {
    setBusy(t.id);
    try {
      onAdded(await api.createBot({ name: t.name, role: t.role, setup: t.setup, starters: t.starters, template: t.id, agent: config?.mode === 'sprites' ? t.agent : 'mock' }));
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  return (
    <div className="market">
      <h2>Marketplace</h2>
      <p className="muted">Teammates other people have already defined. Adding one spins up a fresh Sprite with its role and setup. Templates carry no keys: they can only ask for Connectors, and every write still waits for your OK.</p>
      {err && <div className="err">{err}</div>}
      <div className="cards">
        {(items || []).map((t) => (
          <div className="card" key={t.source + t.id}>
            <div className="card-head"><span className="avatar">{t.name[0]}</span><div><strong>{t.name}</strong><div className="muted small">by {t.author || 'unknown'} · {t.source}</div></div></div>
            <div>{t.tagline}</div>
            <div className="chips">
              <span className="chip">{t.agent}</span>
              {(t.connectors || []).map((c) => <span key={c} className={`chip ${have.has(c) ? 'ok' : 'missing'}`} title={have.has(c) ? 'Connected' : 'Not connected yet'}>🔌 {c}</span>)}
            </div>
            <details><summary className="small muted">Role{t.setup ? ' and setup script' : ''}</summary><pre>{t.role}{t.setup ? `\n\n$ ${t.setup}` : ''}</pre></details>
            <button className="primary" disabled={!!busy} onClick={() => add(t)}>{busy === t.id ? 'Creating Sprite…' : 'Add to crew'}</button>
          </div>
        ))}
      </div>
      <p className="muted small">Publish your own: click Share on any teammate, then open a PR adding the JSON to <code>marketplace/</code>, or host a registry and set <code>CREW_REGISTRY_URLS</code>.</p>
    </div>
  );
}
