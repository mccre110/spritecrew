// Starts the real server (local mode), turns a bot's desktop on and off, and speaks RFB to the stand-in desktop.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { until } from './helpers.js';
import { fakeDesktop, START_SCRIPT, SERVICES } from '../src/desktop.js';

const PORT = 8783,
  TOKEN = 'desk-token-12345678901234';
const base = `http://127.0.0.1:${PORT}`;
const auth = { 'X-Crew-Token': TOKEN, 'Content-Type': 'application/json' };
const data = mkdtempSync(join(tmpdir(), 'crew-desktop-'));
let proc;
const bot = async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'painter');
const setDesktop = (enabled) => fetch(base + '/api/bots/painter/desktop', { method: 'POST', headers: auth, body: JSON.stringify({ enabled }) });

before(async () => {
  proc = spawn('node', [join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.js')], {
    env: { ...process.env, CREW_MODE: 'local', CREW_DATA: data, PORT: String(PORT), CREW_AUTH_TOKEN: TOKEN },
    stdio: 'ignore',
  });
  await until(() =>
    fetch(base + '/api/config').then(
      () => true,
      () => false,
    ),
  );
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Painter', agent: 'mock' }) });
  await until(async () => (await bot())?.status === 'idle');
});
after(() => proc?.kill());

const url = (q = '') => `ws://127.0.0.1:${PORT}/api/bots/painter/desktop?${q}`;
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

// Reads exactly n bytes from a WebSocket carrying a byte stream.
function reader(ws) {
  let buf = Buffer.alloc(0);
  let wake = () => {};
  ws.on('message', (d) => {
    buf = Buffer.concat([buf, d]);
    wake();
  });
  return async (n) => {
    while (buf.length < n) await new Promise((r) => (wake = r));
    const out = buf.subarray(0, n);
    buf = buf.subarray(n);
    return out;
  };
}

test('desktop is off by default and the socket refuses until it is on', async () => {
  assert.equal((await bot()).desktop ?? null, null);
  assert.equal(await refused(url(`token=${TOKEN}`)), 409);
});

test('turning it on sets it up, tells the bot it has a screen, and opens the socket', async () => {
  const r = await setDesktop(true);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).desktop.state, 'installing');
  await until(async () => (await bot()).desktop?.state === 'ready');

  assert.equal(await refused(url('')), 401);
  assert.equal(await refused(url(`token=${TOKEN}`), { origin: 'https://evil.example' }), 403);

  // RFB handshake with the stand-in desktop, through the server's WebSocket bridge.
  const ws = new WebSocket(url(`token=${TOKEN}`), ['binary']);
  const read = reader(ws);
  await new Promise((r) => ws.on('open', r));
  assert.equal(ws.protocol, 'binary');
  assert.equal(String(await read(12)), 'RFB 003.008\n');
  ws.send(Buffer.from('RFB 003.008\n'));
  assert.deepEqual([...(await read(2))], [1, 1]); // one security type: None
  ws.send(Buffer.from([1]));
  assert.equal((await read(4)).readUInt32BE(0), 0);
  ws.send(Buffer.from([1])); // shared
  const init = await read(24);
  const [w, h] = [init.readUInt16BE(0), init.readUInt16BE(2)];
  assert.ok(w > 0 && h > 0);
  await read(init.readUInt32BE(20)); // desktop name
  // A full update request gets one raw rectangle of the whole screen (32 bpp).
  ws.send(Buffer.from([3, 0, 0, 0, 0, 0, w >> 8, w & 255, h >> 8, h & 255]));
  const head = await read(16);
  assert.equal(head[0], 0);
  assert.equal(head.readUInt16BE(2), 1);
  assert.equal(head.readInt32BE(12), 0);
  await read(w * h * 4);
  // A click (pointer down, then up) reaches the machine.
  ws.send(Buffer.from([5, 1, 0, 20, 0, 30]));
  ws.send(Buffer.from([5, 0, 0, 20, 0, 30]));
  const log = join(data, 'local', 'painter', '.crew', 'desktop-input.log');
  await until(() => existsSync(log) && readFileSync(log, 'utf8').includes('click 20 30'));
  ws.close();

  // The next turn's role doc describes the screen.
  await fetch(base + '/api/bots/painter/messages', { method: 'POST', headers: auth, body: JSON.stringify({ text: 'hi' }) });
  await until(async () => (await bot()).status === 'idle' && (await bot()).turns > 0);
  assert.match(readFileSync(join(data, 'local', 'painter', 'work', 'CLAUDE.md'), 'utf8'), /## Your screen[\s\S]*DISPLAY=:1/);
});

test('turning it off removes it and the bot loses the screen', async () => {
  assert.equal((await setDesktop(false)).status, 200);
  await until(async () => (await bot()).desktop == null);
  assert.equal(await refused(url(`token=${TOKEN}`)), 409);
  await fetch(base + '/api/bots/painter/messages', { method: 'POST', headers: auth, body: JSON.stringify({ text: 'again' }) });
  await until(async () => (await bot()).status === 'idle' && (await bot()).turns > 1);
  assert.doesNotMatch(readFileSync(join(data, 'local', 'painter', 'work', 'CLAUDE.md'), 'utf8'), /Your screen/);
});

test('hiring with desktop on sets it up after the bot is ready', async () => {
  await fetch(base + '/api/bots', { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Viewer', agent: 'mock', desktop: true }) });
  await until(async () => (await (await fetch(base + '/api/bots', { headers: auth })).json()).find((b) => b.id === 'viewer')?.desktop?.state === 'ready');
});

test('stand-in desktop honours the pixel format the client asks for', async () => {
  const d = fakeDesktop();
  const chunks = [];
  d.onData((b) => chunks.push(b));
  const tick = () => new Promise((r) => setImmediate(r));
  await tick();
  d.write(Buffer.from('RFB 003.008\n'));
  d.write(Buffer.from([1]));
  d.write(Buffer.from([1]));
  await tick();
  // SetPixelFormat to 16 bpp, then a full update: 2 bytes a pixel.
  d.write(Buffer.from([0, 0, 0, 0, 16, 16, 0, 1, 0, 31, 0, 63, 0, 31, 11, 5, 0, 0, 0, 0]));
  d.write(Buffer.from([3, 0, 0, 0, 0, 0, 0, 10, 0, 10]));
  await tick();
  const all = Buffer.concat(chunks);
  const init = all.subarray(12 + 2 + 4);
  const w = init.readUInt16BE(0),
    h = init.readUInt16BE(2);
  const update = all.subarray(12 + 2 + 4 + 24 + init.readUInt32BE(20));
  assert.equal(update.length, 16 + w * h * 2);
  // Unknown messages close the stream instead of desyncing it.
  let closed = false;
  d.onClose(() => (closed = true));
  d.write(Buffer.from([99]));
  assert.ok(closed);
});

test('the Docker start script only starts what is not running', () => {
  for (const [name, , match] of SERVICES) assert.match(START_SCRIPT, new RegExp(`pgrep -f '${match}' >/dev/null \\|\\| .*${name}\\.log`));
});
