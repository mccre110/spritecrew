// Starts the real server in local mode and checks the HTTP surface: auth, binding, 404s.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { until } from './helpers.js';

const PORT = 8781, TOKEN = 'test-token-123456789012';
const base = `http://127.0.0.1:${PORT}`;
let proc;
before(async () => {
  proc = spawn('node', [join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.js')], {
    env: { ...process.env, CREW_MODE: 'local', CREW_DATA: mkdtempSync(join(tmpdir(), 'crew-api-')), PORT: String(PORT), CREW_AUTH_TOKEN: TOKEN, HOST: '' },
    stdio: 'ignore',
  });
  await until(() => fetch(base + '/api/config').then(() => true, () => false));
});
after(() => proc?.kill());

const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

test('every API route needs the token', async () => {
  for (const [method, path] of [['GET', '/api/bots'], ['POST', '/api/bots'], ['POST', '/api/bots/x/approvals/y'], ['GET', '/api/events'], ['DELETE', '/api/bots/x']]) {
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
