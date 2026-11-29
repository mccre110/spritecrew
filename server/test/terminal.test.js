// Starts the real server (local mode) and drives a bot terminal over the WebSocket.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { until } from './helpers.js';

const PORT = 8782,
  TOKEN = 'term-token-12345678901234';
const base = `http://127.0.0.1:${PORT}`;
const auth = { 'X-Crew-Token': TOKEN, 'Content-Type': 'application/json' };
let proc;

before(async () => {
  proc = spawn('node', [join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.js')], {
    env: { ...process.env, CREW_MODE: 'local', CREW_DATA: mkdtempSync(join(tmpdir(), 'crew-term-')), PORT: String(PORT), CREW_AUTH_TOKEN: TOKEN },
    stdio: 'ignore',
  });
  await until(() =>
    fetch(base + '/api/config').then(
      () => true,
      () => false,
    ),
  );
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Shell', agent: 'mock' }) });
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json())[0]?.status === 'idle');
});
after(() => proc?.kill());

const url = (q = '') => `ws://127.0.0.1:${PORT}/api/bots/shell/terminal?${q}`;
const refused = (u, opts) =>
  new Promise((res) => {
    const ws = new WebSocket(u, opts);
    ws.on('unexpected-response', (_req, r) => res(r.statusCode));
    ws.on('open', () => {
      ws.close();
      res('opened');
    });
    ws.on('error', () => {});
  });

test('terminal upgrade needs the token, same origin, and a ready bot', async () => {
  assert.equal(await refused(url('cols=80&rows=24')), 401);
  assert.equal(await refused(url('token=nope-nope-nope-nope-nope')), 401);
  assert.equal(await refused(url(`token=${TOKEN}`), { origin: 'https://evil.example' }), 403);
  assert.equal(await refused(`ws://127.0.0.1:${PORT}/api/bots/nobody/terminal?token=${TOKEN}`), 409);
  assert.equal(await refused(`ws://127.0.0.1:${PORT}/api/bots/../terminal?token=${TOKEN}`), 404);
});

test('runs commands in the bot home and honours resize', async () => {
  const ws = new WebSocket(url(`token=${TOKEN}&cols=90&rows=20`));
  let out = '';
  ws.on('message', (d) => {
    out += d.toString();
  });
  await new Promise((r) => ws.on('open', r));
  const type = (d) => ws.send(JSON.stringify({ t: 'i', d }));
  type('echo answer-$((40+2)); pwd\r');
  await until(() => out.includes('answer-42'));
  assert.match(out, /local\/shell\/work/);
  ws.send(JSON.stringify({ t: 'r', c: 101, r: 33 }));
  await new Promise((r) => setTimeout(r, 200));
  type('stty size\r');
  await until(() => out.includes('33 101'));
  type('env | grep -c CREW_AUTH_TOKEN\r');
  // the server's token never reaches the shell
  // Some shells (GitHub's runners, for one) wrap each command in OSC escape sequences, so drop those before matching.
  const plain = () => out.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '');
  await until(() => /grep -c CREW_AUTH_TOKEN[\s\S]*[\r\n]0\r\n/.test(plain())).catch((e) => {
    throw new Error(`${e.message}; terminal output ends with ${JSON.stringify(out.slice(-400))}`);
  });
  const closed = new Promise((r) => ws.on('close', (code, reason) => r(String(reason))));
  type('exit 0\r');
  assert.match(await closed, /exit 0/);
});

test('opening a terminal is noted in the bot thread', async () => {
  const msgs = await (await fetch(base + '/api/bots/shell/messages', { headers: auth })).json();
  assert.ok(msgs.some((m) => m.role === 'system' && /opened a terminal/.test(m.text)));
});
