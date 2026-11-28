import express from 'express';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { store } from './store.js';
import { Crew } from './crew.js';
import { AGENTS } from './agents.js';
import { listTemplates } from './marketplace.js';
import { localBackend } from './backends/local.js';
import { spritesBackend } from './backends/sprites.js';
import { dockerBackend } from './backends/docker.js';

// CREW_MODE: sprites (default when SPRITES_TOKEN is set) | docker | local
const mode = process.env.CREW_MODE || (process.env.SPRITES_TOKEN ? 'sprites' : 'local');
const backend = mode === 'sprites' ? spritesBackend(process.env.SPRITES_TOKEN)
  : mode === 'docker' ? dockerBackend()
  : localBackend();
const crew = new Crew(backend);
await backend.init();

// Bots left mid-turn by a restart go back to idle.
for (const b of store.bots()) {
  if (['working', 'waiting', 'provisioning'].includes(b.status)) store.updateBot(b.id, { status: b.spriteName ? 'idle' : 'error' });
  for (const m of store.messages(b.id)) if (m.role === 'approval' && m.state === 'pending') store.updateMessage(b.id, m.id, { state: 'expired' });
}

const app = express();
app.use(express.json());
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));

app.get('/api/config', wrap(async (_req, res) => {
  const connectors = await backend.connectors().catch((e) => ({ error: e.message }));
  res.json({
    mode: backend.mode,
    agents: Object.entries(AGENTS).filter(([k]) => backend.mode !== 'sprites' || k !== 'mock').map(([id, a]) => ({ id, label: a.label })),
    connectors,
  });
}));
app.get('/api/marketplace', wrap(async (_req, res) => res.json(await listTemplates())));
app.get('/api/bots/:id/export', (req, res) => {
  const b = store.bot(req.params.id);
  if (!b) return res.status(404).json({ error: 'No such bot' });
  res.json({ id: b.id, name: b.name, tagline: '', author: '', agent: b.agent, connectors: [], role: b.role, setup: b.setup, starters: b.starters });
});
app.get('/api/bots', (_req, res) => res.json(store.bots()));
app.post('/api/bots', wrap(async (req, res) => res.json(await crew.createBot(req.body))));
app.delete('/api/bots/:id', wrap(async (req, res) => { await crew.deleteBot(req.params.id); res.json({ ok: true }); }));
app.get('/api/bots/:id/messages', (req, res) => res.json(store.messages(req.params.id)));
app.post('/api/bots/:id/messages', wrap(async (req, res) => { crew.send(req.params.id, String(req.body.text || '')); res.json({ ok: true }); }));
app.post('/api/bots/:id/stop', wrap(async (req, res) => { crew.stop(req.params.id); res.json({ ok: true }); }));
app.post('/api/bots/:id/approvals/:mid', wrap(async (req, res) => {
  await crew.decide(req.params.id, req.params.mid, req.body.decision, req.body.note);
  res.json({ ok: true });
}));

app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  crew.on('event', send);
  req.on('close', () => { clearInterval(ping); crew.off('event', send); });
});

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');
if (existsSync(web)) {
  app.use(express.static(web));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(web, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`Spritecrew (${backend.mode} mode) on http://localhost:${port}`));
