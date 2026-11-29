// Starts the real server in local mode and checks the HTTP surface: auth, binding, 404s.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { until } from './helpers.js';

const PORT = 8781,
  TOKEN = 'test-token-123456789012';
const base = `http://127.0.0.1:${PORT}`;
let proc;
before(async () => {
  proc = spawn('node', [join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.js')], {
    env: { ...process.env, CREW_MODE: 'local', CREW_DATA: mkdtempSync(join(tmpdir(), 'crew-api-')), PORT: String(PORT), CREW_AUTH_TOKEN: TOKEN, HOST: '' },
    stdio: 'ignore',
  });
  await until(() =>
    fetch(base + '/api/config').then(
      () => true,
      () => false,
    ),
  );
});
after(() => proc?.kill());

const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

test('every API route needs the token', async () => {
  for (const [method, path] of [
    ['GET', '/api/bots'],
    ['POST', '/api/bots'],
    ['POST', '/api/bots/x/approvals/y'],
    ['GET', '/api/events'],
    ['DELETE', '/api/bots/x'],
  ]) {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
    assert.equal(r.status, 401, `${method} ${path}`);
  }
  assert.equal((await fetch(base + '/api/bots', { headers: { Authorization: 'Bearer wrong-token-xxxxxxxxxxx' } })).status, 401);
  assert.equal((await fetch(base + '/api/bots', { headers: auth })).status, 200);
  // The web app sends X-Crew-Token, since the Sprites URL proxy owns Authorization.
  assert.equal((await fetch(base + '/api/bots', { headers: { 'X-Crew-Token': TOKEN } })).status, 200);
  assert.equal((await fetch(base + '/api/bots', { headers: { 'X-Crew-Token': 'wrong-token-xxxxxxxxxxx' } })).status, 401);
  assert.equal((await fetch(base + `/api/config?token=${TOKEN}`)).status, 200);
});

test('settings report which agent keys are set, never their values', async () => {
  assert.equal((await fetch(base + '/api/settings')).status, 401);
  let r = await (await fetch(base + '/api/settings', { headers: auth })).json();
  assert.ok(r.keys.every((k) => k.set === false));
  r = await fetch(base + '/api/settings', { method: 'PUT', headers: auth, body: JSON.stringify({ keys: { ANTHROPIC_API_KEY: 'sk-ant-api03-secret' } }) });
  assert.equal(r.status, 200);
  const body = await r.text();
  assert.ok(!body.includes('secret'));
  assert.equal(JSON.parse(body).keys.find((k) => k.key === 'ANTHROPIC_API_KEY').set, true);
  r = await fetch(base + '/api/settings', { method: 'PUT', headers: auth, body: JSON.stringify({ keys: { PATH: '/evil' } }) });
  assert.equal(r.status, 400);
  r = await fetch(base + '/api/settings', { method: 'PUT', headers: auth, body: JSON.stringify({ keys: { ANTHROPIC_API_KEY: '' } }) });
  assert.equal((await r.json()).keys.find((k) => k.key === 'ANTHROPIC_API_KEY').set, false);
});

test('cross-origin writes are refused even with a token', async () => {
  const r = await fetch(base + '/api/bots', { method: 'POST', headers: { ...auth, Origin: 'https://evil.example' }, body: '{"name":"x"}' });
  assert.equal(r.status, 403);
});

test('unknown bot ids 404 instead of reading files', async () => {
  assert.equal((await fetch(base + '/api/bots/..%2Fcrew/messages', { headers: auth })).status, 404);
  assert.equal((await fetch(base + '/api/bots/nope/messages', { headers: auth })).status, 404);
});

test('creating a bot validates input', async () => {
  const bad = await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: '  ', agent: 'mock' }) });
  assert.equal(bad.status, 400);
  const good = await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Api Bot', agent: 'mock' }) });
  assert.equal((await good.json()).id, 'api-bot');
});

test('routines API: create, validate, run now, delete', async () => {
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Routine Bot', agent: 'mock' }) });
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'routine-bot')?.status === 'idle');
  const url = base + '/api/bots/routine-bot/routines';
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(base + '/api/bots/nope/routines', { headers: auth })).status, 404);
  const bad = await fetch(url, { method: 'POST', headers: auth, body: JSON.stringify({ prompt: 'hi', schedule: { kind: 'daily', time: 'noon' } }) });
  assert.equal(bad.status, 400);
  const r = await (
    await fetch(url, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ prompt: 'say hello', schedule: { kind: 'weekdays', time: '09:00', tz: 'America/Los_Angeles' } }),
    })
  ).json();
  assert.ok(r.id && r.nextRun > Date.now());
  const off = await (await fetch(`${url}/${r.id}`, { method: 'PATCH', headers: auth, body: JSON.stringify({ enabled: false }) })).json();
  assert.equal(off.enabled, false);
  assert.equal((await fetch(`${url}/${r.id}/run`, { method: 'POST', headers: auth })).status, 200);
  const msgs = await (await fetch(base + '/api/bots/routine-bot/messages', { headers: auth })).json();
  assert.equal(msgs.find((m) => m.role === 'user').routine.name, 'say hello');
  assert.equal((await fetch(`${url}/${r.id}`, { method: 'DELETE', headers: auth })).status, 200);
  assert.deepEqual(await (await fetch(url, { headers: auth })).json(), []);
});

test('memory and checkpoints: edit, snapshot, roll back, undo', async () => {
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Mem Bot', agent: 'mock' }) });
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'mem-bot')?.status === 'idle');
  const mem = base + '/api/bots/mem-bot/memory',
    cps = base + '/api/bots/mem-bot/checkpoints';
  assert.equal((await fetch(mem)).status, 401);
  assert.match((await (await fetch(mem, { headers: auth })).json()).text, /^# Memory/);
  // The agent writes memory itself during a turn.
  await fetch(base + '/api/bots/mem-bot/messages', { method: 'POST', headers: auth, body: JSON.stringify({ text: 'remember the standup is at 9' }) });
  await until(async () => (await (await fetch(mem, { headers: auth })).json()).text.includes('the standup is at 9'));
  // The memory lands mid-turn; a checkpoint waits for the turn to end.
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'mem-bot')?.status === 'idle');
  assert.equal((await fetch(cps, { method: 'POST', headers: auth, body: JSON.stringify({ comment: 'good state' }) })).status, 200);
  assert.equal((await fetch(mem, { method: 'PUT', headers: auth, body: JSON.stringify({ text: 'oops' }) })).status, 200);
  assert.equal((await (await fetch(mem, { headers: auth })).json()).text, 'oops');
  assert.equal((await fetch(mem, { method: 'PUT', headers: auth, body: JSON.stringify({ text: 'x'.repeat(40000) }) })).status, 400);
  const list = await (await fetch(cps, { headers: auth })).json();
  assert.deepEqual(
    list.map((c) => [c.id, c.comment]),
    [['v1', 'good state']],
  );
  assert.equal((await fetch(`${cps}/..%2F..%2Fx/restore`, { method: 'POST', headers: auth })).status, 400);
  assert.equal((await fetch(`${cps}/v1/restore`, { method: 'POST', headers: auth })).status, 200);
  assert.match((await (await fetch(mem, { headers: auth })).json()).text, /the standup is at 9/);
  const after = await (await fetch(cps, { headers: auth })).json();
  assert.equal(after[0].comment, 'Before rolling back to v1'); // the roll back can be undone
  const msgs = await (await fetch(base + '/api/bots/mem-bot/messages', { headers: auth })).json();
  assert.ok(msgs.some((m) => m.role === 'system' && /Rolled Mem Bot back to checkpoint v1/.test(m.text)));
});

test('preview: nothing served at first, then the bot serves a page on its port', async () => {
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Prev Bot', agent: 'mock' }) });
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'prev-bot')?.status === 'idle');
  const url = base + '/api/bots/prev-bot/preview';
  assert.equal((await fetch(url)).status, 401);
  let p = await (await fetch(url, { headers: auth })).json();
  assert.match(p.url, /^http:\/\/localhost:\d+\/$/);
  assert.equal(p.canShare, false);
  await fetch(base + '/api/bots/prev-bot/messages', { method: 'POST', headers: auth, body: JSON.stringify({ text: 'serve a page' }) });
  await until(async () => (p = await (await fetch(url, { headers: auth })).json()).listening);
  assert.match(await (await fetch(p.url)).text(), /Hello from the mock agent/);
  const share = await fetch(url, { method: 'POST', headers: auth, body: JSON.stringify({ public: true }) });
  assert.equal(share.status, 400); // public links are a Sprites feature
});

test('preview port: set one, the bot serves there, bad ports are refused, empty goes back to the default', async () => {
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Port Bot', agent: 'mock' }) });
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'port-bot')?.status === 'idle');
  assert.equal((await (await fetch(base + '/api/config', { headers: auth })).json()).previewPort, true);
  const url = base + '/api/bots/port-bot/preview';
  const set = (port) => fetch(base + '/api/bots/port-bot/preview-port', { method: 'PUT', headers: auth, body: JSON.stringify({ port }) });
  const before = (await (await fetch(url, { headers: auth })).json()).port;
  for (const bad of [80, 70000, 'abc', 5900, 1.5]) assert.equal((await set(bad)).status, 400, String(bad));
  const p = await (await set(9955)).json();
  assert.equal(p.port, 9955);
  assert.equal(p.url, 'http://localhost:9955/');
  await fetch(base + '/api/bots/port-bot/messages', { method: 'POST', headers: auth, body: JSON.stringify({ text: 'serve a page' }) });
  await until(async () => (await (await fetch(url, { headers: auth })).json()).listening);
  assert.match(await (await fetch('http://localhost:9955/')).text(), /Hello from the mock agent/);
  const msgs = await (await fetch(base + '/api/bots/port-bot/messages', { headers: auth })).json();
  assert.ok(msgs.some((m) => m.role === 'system' && /Preview now shows port 9955/.test(m.text)));
  assert.equal((await (await set(null)).json()).port, before);
});

test('time zone: browsers report it until you pick one, then it stays pinned', async () => {
  const put = (body) => fetch(base + '/api/prefs', { method: 'PUT', headers: auth, body: JSON.stringify(body) }).then((r) => r.json());
  const prefs = () => fetch(base + '/api/prefs', { headers: auth }).then((r) => r.json());
  const bot = await (await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Tz', agent: 'mock' }) })).json();
  const say = (tz) => fetch(base + `/api/bots/${bot.id}/messages`, { method: 'POST', headers: auth, body: JSON.stringify({ text: 'hi', tz }) });
  await say('America/Denver');
  assert.deepEqual(await prefs(), { tz: 'America/Denver', tzPinned: false });
  assert.deepEqual(await put({ tz: 'America/Los_Angeles' }), { tz: 'America/Los_Angeles', tzPinned: true });
  await say('America/Denver');
  assert.equal((await prefs()).tz, 'America/Los_Angeles');
  assert.equal((await fetch(base + '/api/prefs', { method: 'PUT', headers: auth, body: JSON.stringify({ tz: 'Mars/Base' }) })).status, 400);
  assert.deepEqual(await put({ tz: null }), { tz: 'America/Los_Angeles', tzPinned: false });
  await say('Europe/Paris');
  assert.equal((await prefs()).tz, 'Europe/Paris');
});

test('PATCH a teammate renames it, edits its role and color, and rejects bad values', async () => {
  const bot = await (await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Before', agent: 'mock' }) })).json();
  const patch = (b) => fetch(base + `/api/bots/${bot.id}`, { method: 'PATCH', headers: auth, body: JSON.stringify(b) });
  const r = await (await patch({ name: '  After  ', role: 'New role', color: '#ABCDEF' })).json();
  assert.equal(r.name, 'After');
  assert.equal(r.role, 'New role');
  assert.equal(r.color, '#abcdef');
  assert.equal(r.id, bot.id);
  assert.equal((await patch({ name: '   ' })).status, 400);
  assert.equal((await patch({ color: 'red' })).status, 400);
  const msgs = await (await fetch(base + `/api/bots/${bot.id}/messages`, { headers: auth })).json();
  assert.ok(msgs.some((m) => m.role === 'system' && m.text.includes('Renamed from Before to After')));
});

test('registries: add one from Settings, it shows in the marketplace, remove it', async (t) => {
  const { createServer } = await import('node:http');
  const routes = {
    '/crew.json': [{ id: 'reg-mate', name: 'Reg Mate', tagline: 't', role: 'r', agent: 'claude', connectors: [] }],
    '/empty.json': [{ name: 'no id' }],
  };
  const srv = createServer((req, res) => {
    const body = routes[req.url];
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(body || {}));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  const at = (p) => `http://127.0.0.1:${srv.address().port}${p}`;
  const send = (method, url) => fetch(base + '/api/registries', { method, headers: auth, body: JSON.stringify({ url }) });
  const error = async (r) => (assert.equal(r.status, 400), (await r.json()).error);

  assert.deepEqual(await (await fetch(base + '/api/registries', { headers: auth })).json(), []);
  assert.match(await error(await send('POST', 'ftp://x.example/a.json')), /https/);
  assert.match(await error(await send('POST', 'not a url')), /isn't a URL/);
  assert.match(await error(await send('POST', at('/missing.json'))), /Couldn't load it: nothing is at that address/);
  assert.match(await error(await send('POST', at('/empty.json'))), /No teammates found/);

  const added = await (await send('POST', at('/crew.json'))).json();
  assert.deepEqual(added, [{ url: at('/crew.json'), from: 'settings', count: 1 }]);
  assert.match(await error(await send('POST', at('/crew.json'))), /already listed/);
  const market = await (await fetch(base + '/api/marketplace', { headers: auth })).json();
  assert.equal(market.find((m) => m.id === 'reg-mate')?.source, `127.0.0.1:${srv.address().port}`);

  delete routes['/crew.json'];
  assert.match((await (await fetch(base + '/api/registries', { headers: auth })).json())[0].error, /nothing is at that address/);

  assert.deepEqual(await (await send('DELETE', at('/crew.json'))).json(), []);
  assert.match(await error(await send('DELETE', at('/crew.json'))), /No such registry/);
});

test('a registry URL with a trailing slash or #fragment is the same registry', async () => {
  const { parseRegistryUrl } = await import('../src/marketplace.js');
  assert.equal(parseRegistryUrl('https://example.com/crew.json/'), 'https://example.com/crew.json');
  assert.equal(parseRegistryUrl('https://example.com/crew.json#top'), 'https://example.com/crew.json');
  assert.equal(parseRegistryUrl('https://example.com/'), 'https://example.com/');
});
