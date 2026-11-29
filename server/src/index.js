import express from 'express';
import compression from 'compression';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { store, DATA_DIR, ROOM } from './store.js';
import { Crew } from './crew.js';
import { AGENTS } from './agents.js';
import { secrets } from './secrets.js';
import { listTemplates, registries, registryStatus, parseRegistryUrl, fetchRegistry, MAX_REGISTRIES } from './marketplace.js';
import { buildCatalog, parseAddRequest, FALLBACK_PROVIDERS, DASHBOARD_URL } from './connectors.js';
import { attachTerminals } from './terminal.js';
import { Routines, validTz } from './routines.js';
import { summary } from './activity.js';
import { VERSION, changelog } from './version.js';
import { localBackend } from './backends/local.js';
import { spritesBackend } from './backends/sprites.js';
import { dockerBackend } from './backends/docker.js';

// CREW_MODE: sprites (default when SPRITES_TOKEN is set) | docker | local
const mode = process.env.CREW_MODE || (process.env.SPRITES_TOKEN ? 'sprites' : 'local');
const backend = mode === 'sprites' ? spritesBackend(process.env.SPRITES_TOKEN) : mode === 'docker' ? dockerBackend() : localBackend();
const crew = new Crew(backend);
await backend.init();

// Bots left mid-turn by a restart go back to idle.
for (const b of store.bots()) {
  if (['working', 'waiting', 'provisioning'].includes(b.status)) store.updateBot(b.id, { status: b.spriteName ? 'idle' : 'error' });
  if (['installing', 'removing'].includes(b.desktop?.state))
    store.updateBot(b.id, { desktop: { ...b.desktop, state: 'error', error: 'Spritecrew restarted while this was in progress. Try again.' } });
  for (const m of store.messages(b.id))
    if (m.role === 'approval' && m.state === 'pending')
      store.updateMessage(b.id, m.id, { state: 'expired', note: 'Spritecrew restarted before you answered. Ask again if you still want it done.' });
}

const app = express();
app.disable('x-powered-by');
// Gzip everything except the event stream, which has to reach the browser as each event happens.
app.use(compression({ filter: (req, res) => req.path !== '/api/events' && compression.filter(req, res) }));
app.use(express.json({ limit: '256kb' }));

// Every /api call needs the crew token: in X-Crew-Token (or a Bearer header), or ?token= for EventSource.
// The web app uses X-Crew-Token because the Sprites URL proxy owns the Authorization header.
// Bots must never be able to approve their own requests, and on a public URL nobody else should either.
// Persisted so `--watch` restarts keep your open tab working. Local mode is not a sandbox (use docker mode for that).
const tokenFile = join(DATA_DIR, '.token');
const TOKEN =
  process.env.CREW_AUTH_TOKEN ||
  (existsSync(tokenFile)
    ? readFileSync(tokenFile, 'utf8').trim()
    : (() => {
        const t = randomBytes(18).toString('base64url');
        writeFileSync(tokenFile, t, { mode: 0o600 });
        return t;
      })());
const sameToken = (t) => typeof t === 'string' && t.length === TOKEN.length && timingSafeEqual(Buffer.from(t), Buffer.from(TOKEN));
// Same-origin only (plus the Vite dev server). Requests without an Origin header (curl, tests) are fine: they still need the token.
const allowedOrigin = (origin, host) => {
  if (!origin) return true;
  try {
    return new URL(origin).host === host || /^https?:\/\/localhost:5173$/.test(origin);
  } catch {
    return false;
  }
};
app.use('/api', (req, res, next) => {
  const header = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (!sameToken(req.get('x-crew-token')) && !sameToken(header) && !sameToken(req.query.token))
    return res.status(401).json({ error: 'Missing or wrong crew token. Open the link the server printed.' });
  if (req.method !== 'GET' && !allowedOrigin(req.get('origin'), req.get('host'))) {
    return res.status(403).json({ error: 'Cross-origin request refused' });
  }
  next();
});
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));

app.get(
  '/api/config',
  wrap(async (_req, res) => {
    const connectors = await backend.connectors().catch((e) => ({ error: e.message }));
    const unlocked =
      backend.mode === 'sprites' && Array.isArray(connectors)
        ? connectors.filter((c) => !(c.policy?.sprite_labels || []).includes('crew-desk') || c.policy?.allow_all).map((c) => c.provider)
        : [];
    res.json({
      mode: backend.mode,
      ...VERSION,
      previewPort: !!backend.setPreviewPort,
      unlocked,
      agents: Object.entries(AGENTS)
        .filter(([k]) => backend.mode !== 'sprites' || k !== 'mock')
        .map(([id, a]) => ({ id, label: a.label })),
      connectors,
    });
  }),
);
// Live provider list from Sprites, cached for 10 minutes; falls back to a built-in list if Sprites can't be reached.
let catalogCache = { at: 0, list: null, live: false };
async function catalog() {
  if (catalogCache.list && Date.now() - catalogCache.at < 600_000) return catalogCache;
  try {
    const list = buildCatalog(await backend.providerCatalog());
    if (!list.length) throw new Error('empty catalog');
    catalogCache = { at: Date.now(), list, live: backend.mode === 'sprites' };
  } catch (e) {
    console.warn(`connector catalog: ${e.message}; using the built-in list`);
    catalogCache = { at: Date.now() - 540_000, list: buildCatalog(FALLBACK_PROVIDERS), live: false };
  }
  return catalogCache;
}
app.get(
  '/api/connectors/catalog',
  wrap(async (_req, res) => {
    const c = await catalog();
    res.json({ providers: c.list, live: c.live, dashboardUrl: DASHBOARD_URL });
  }),
);
app.post(
  '/api/connectors',
  wrap(async (req, res) => {
    const r = await backend.addConnector(parseAddRequest(req.body, (await catalog()).list));
    crew.emit('event', { type: 'connectors' });
    res.json(r);
  }),
);
// Called after an OAuth sign-in: re-read connections and lock the new one to the desk.
app.post(
  '/api/connectors/refresh',
  wrap(async (req, res) => {
    backend.refreshConnectors();
    const provider = String(req.body?.provider || '');
    if (provider && (await catalog()).list.some((c) => c.provider === provider)) await backend.lockNew(provider);
    crew.emit('event', { type: 'connectors' });
    res.json({ ok: true });
  }),
);
app.post(
  '/api/connectors/:id/lock',
  wrap(async (req, res) => {
    await backend.lockConnector(req.params.id);
    crew.emit('event', { type: 'connectors' });
    res.json({ ok: true });
  }),
);
app.get('/api/changelog', (_req, res) => res.json(changelog()));
app.get('/api/settings', (_req, res) => res.json({ keys: secrets.status() }));
app.put(
  '/api/settings',
  wrap(async (req, res) => {
    secrets.update(req.body?.keys);
    res.json({ keys: secrets.status() });
  }),
);
app.get(
  '/api/marketplace',
  wrap(async (_req, res) => res.json(await listTemplates(store.prefs().registries))),
);
// Extra registries added in Settings › Marketplace, on top of CREW_REGISTRY_URLS. Saved only once they load.
const saved = () => store.prefs().registries || [];
app.get(
  '/api/registries',
  wrap(async (_req, res) => res.json(await registryStatus(saved()))),
);
app.post(
  '/api/registries',
  wrap(async (req, res) => {
    const url = parseRegistryUrl(req.body?.url);
    if (registries(saved()).some((r) => r.url === url)) throw new Error('That registry is already listed');
    if (saved().length >= MAX_REGISTRIES) throw new Error(`You can add up to ${MAX_REGISTRIES} registries`);
    let count;
    try {
      count = (await fetchRegistry(url)).length;
    } catch (e) {
      throw new Error(`Couldn't load it: ${e.message}`);
    }
    if (!count) throw new Error('No teammates found there. A registry is a JSON array of templates.');
    store.setPref('registries', [...saved(), url]);
    res.json(await registryStatus(saved()));
  }),
);
app.delete(
  '/api/registries',
  wrap(async (req, res) => {
    const url = String(req.body?.url || '');
    if (!saved().includes(url))
      throw new Error(registries(saved()).some((r) => r.url === url) ? 'That one is set on the server in CREW_REGISTRY_URLS' : 'No such registry');
    store.setPref(
      'registries',
      saved().filter((u) => u !== url),
    );
    res.json(await registryStatus(saved()));
  }),
);
app.get('/api/bots/:id/export', (req, res) => {
  const b = store.bot(req.params.id);
  if (!b) return res.status(404).json({ error: 'No such bot' });
  res.json({
    id: b.id,
    name: b.name,
    tagline: '',
    author: '',
    agent: b.agent,
    color: b.color,
    desktop: b.desktop?.on || undefined,
    connectors: [],
    role: b.role,
    setup: b.setup,
    starters: b.starters,
  });
});
app.get('/api/bots', (_req, res) => res.json(store.bots()));
app.post(
  '/api/bots',
  wrap(async (req, res) => res.json(await crew.createBot(req.body))),
);
app.patch(
  '/api/bots/:id',
  wrap(async (req, res) => res.json(crew.updateProfile(req.params.id, req.body || {}))),
);
app.delete(
  '/api/bots/:id',
  wrap(async (req, res) => {
    await crew.deleteBot(req.params.id);
    res.json({ ok: true });
  }),
);
app.get('/api/bots/:id/messages', (req, res) =>
  store.bot(req.params.id) ? res.json(store.messages(req.params.id)) : res.status(404).json({ error: 'No such bot' }),
);
// The browser reports its time zone with each message, so bots can schedule routines in your local time.
// Once you pick one in Settings it's pinned, and browsers (a laptop in another zone, a test runner) no longer change it.
const notePrefs = (body) => {
  if (!store.prefs().tzPinned && typeof body?.tz === 'string' && validTz(body.tz)) store.setPref('tz', body.tz);
};
const showPrefs = () => ({ tz: store.prefs().tz || null, tzPinned: !!store.prefs().tzPinned });
app.get('/api/prefs', (_req, res) => res.json(showPrefs()));
app.put(
  '/api/prefs',
  wrap(async (req, res) => {
    if ('tz' in (req.body || {})) {
      const tz = req.body.tz;
      if (tz === null) store.setPref('tzPinned', false);
      else if (typeof tz === 'string' && validTz(tz)) {
        store.setPref('tz', tz);
        store.setPref('tzPinned', true);
      } else throw new Error('Unknown time zone');
    }
    res.json(showPrefs());
  }),
);
app.post(
  '/api/bots/:id/messages',
  wrap(async (req, res) => {
    notePrefs(req.body);
    crew.send(req.params.id, String(req.body.text || ''));
    res.json({ ok: true });
  }),
);
app.post(
  '/api/bots/:id/stop',
  wrap(async (req, res) => {
    crew.stop(req.params.id);
    res.json({ ok: true });
  }),
);
app.get('/api/activity', (req, res) => res.json(summary(Math.min(30, Math.max(1, Number(req.query.days) || 14)))));
app.get('/api/room/messages', (_req, res) => res.json(store.messages(ROOM)));
app.post(
  '/api/room/messages',
  wrap(async (req, res) => {
    notePrefs(req.body);
    res.json({ ok: true, mentioned: crew.postToRoom(req.body.text) });
  }),
);
app.get('/api/groups', (_req, res) => res.json(store.groups()));
app.post(
  '/api/groups',
  wrap(async (req, res) => res.json(crew.createGroup(req.body))),
);
app.patch(
  '/api/groups/:id',
  wrap(async (req, res) => res.json(crew.updateGroup(req.params.id, req.body))),
);
app.delete(
  '/api/groups/:id',
  wrap(async (req, res) => {
    crew.deleteGroup(req.params.id);
    res.json({ ok: true });
  }),
);
app.get('/api/groups/:id/messages', (req, res) =>
  store.group(req.params.id) ? res.json(store.messages(req.params.id)) : res.status(404).json({ error: 'No such group' }),
);
app.post(
  '/api/groups/:id/messages',
  wrap(async (req, res) => {
    notePrefs(req.body);
    res.json({ ok: true, mentioned: crew.postToGroup(req.params.id, req.body.text) });
  }),
);
app.put(
  '/api/bots/:id/connectors',
  wrap(async (req, res) => res.json({ connectors: crew.setConnectors(req.params.id, req.body.connectors) })),
);
app.post(
  '/api/bots/:id/rules',
  wrap(async (req, res) => res.json(await crew.addRule(req.params.id, req.body))),
);
app.delete(
  '/api/bots/:id/rules/:rid',
  wrap(async (req, res) => {
    crew.removeRule(req.params.id, req.params.rid);
    res.json({ ok: true });
  }),
);
app.get(
  '/api/bots/:id/preview',
  wrap(async (req, res) => res.json(await crew.preview(req.params.id))),
);
app.post(
  '/api/bots/:id/preview',
  wrap(async (req, res) => res.json(await crew.setPreviewPublic(req.params.id, req.body.public === true))),
);
app.put(
  '/api/bots/:id/preview-port',
  wrap(async (req, res) => res.json(await crew.setPreviewPort(req.params.id, req.body?.port ?? null))),
);
app.post(
  '/api/bots/:id/desktop',
  wrap(async (req, res) => res.json(await crew.setDesktop(req.params.id, req.body?.enabled === true))),
);
app.get(
  '/api/bots/:id/memory',
  wrap(async (req, res) => res.json({ text: await crew.getMemory(req.params.id) })),
);
app.put(
  '/api/bots/:id/memory',
  wrap(async (req, res) => {
    await crew.setMemory(req.params.id, req.body.text);
    res.json({ ok: true });
  }),
);
app.get(
  '/api/bots/:id/checkpoints',
  wrap(async (req, res) => res.json(await crew.checkpoints(req.params.id))),
);
app.post(
  '/api/bots/:id/checkpoints',
  wrap(async (req, res) => res.json(await crew.checkpoint(req.params.id, req.body.comment))),
);
app.post(
  '/api/bots/:id/checkpoints/:cid/restore',
  wrap(async (req, res) => {
    await crew.restore(req.params.id, req.params.cid);
    res.json({ ok: true });
  }),
);
app.get('/api/bots/:id/routines', (req, res) =>
  store.bot(req.params.id) ? res.json(routines.list(req.params.id)) : res.status(404).json({ error: 'No such bot' }),
);
app.post(
  '/api/bots/:id/routines',
  wrap(async (req, res) => res.json(routines.create(req.params.id, req.body))),
);
app.patch(
  '/api/bots/:id/routines/:rid',
  wrap(async (req, res) => res.json(routines.update(req.params.id, req.params.rid, req.body))),
);
app.delete(
  '/api/bots/:id/routines/:rid',
  wrap(async (req, res) => {
    routines.remove(req.params.id, req.params.rid);
    res.json({ ok: true });
  }),
);
app.post(
  '/api/bots/:id/routines/:rid/run',
  wrap(async (req, res) => {
    routines.run(req.params.id, req.params.rid, 'manual');
    res.json({ ok: true });
  }),
);
app.post(
  '/api/bots/:id/approvals/:mid',
  wrap(async (req, res) => {
    await crew.decide(req.params.id, req.params.mid, req.body.decision, req.body.note);
    res.json({ ok: true });
  }),
);

app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write(': connected\n\n'); // lets EventSource fire onopen right away
  const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  crew.on('event', send);
  req.on('close', () => {
    clearInterval(ping);
    crew.off('event', send);
  });
});

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');
if (existsSync(web)) {
  // Vite names built assets by their content hash, so the browser can keep them forever; index.html is always revalidated.
  app.use(
    express.static(web, {
      setHeaders: (res, path) => res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    }),
  );
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(web, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
const routines = new Routines({ crew, store });
crew.routines = routines; // bots can ask (with your OK) to add or change their own routines
routines.start();

const httpServer = app.listen(port, host, () => {
  console.log(`Spritecrew (${backend.mode} mode) listening on ${host}:${port}`);
  console.log(`Open: http://localhost:${process.env.VITE_PORT || port}/?token=${TOKEN}`);
});

// A note in the chat once per stretch of use: not again until someone has said something since.
const noteOnce = (bot, text) => {
  for (const m of [...store.messages(bot.id)].reverse()) {
    if (m.role === 'user' || m.role === 'bot') break;
    if (m.text === text) return;
  }
  crew.say(bot.id, { role: 'system', text });
};
attachTerminals(httpServer, {
  backend,
  store,
  onDesktop: (bot) => noteOnce(bot, `You opened ${bot.name}'s desktop.`),
  sameToken,
  allowedOrigin,
  // Noted once per stretch of terminal use, not every time the tab is reopened.
  onOpen: (bot) => noteOnce(bot, `You opened a terminal on ${bot.name}'s computer.`),
});
