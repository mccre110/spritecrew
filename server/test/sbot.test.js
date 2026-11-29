import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { until } from './helpers.js';

const SBOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bot', 'sbot');

function run(args, answer) {
  const dir = mkdtempSync(join(tmpdir(), 'sbot-'));
  const p = spawn('python3', [SBOT, ...args], { env: { ...process.env, CREW_DIR: dir, SBOT_TIMEOUT: '5' } });
  let out = '',
    err = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (err += d));
  const done = new Promise((r) => p.on('close', (code) => r({ code, out, err })));
  return {
    dir,
    done,
    async respond() {
      const f = await until(() => existsSync(join(dir, 'outbox')) && readdirSync(join(dir, 'outbox')).find((x) => x.endsWith('.json')));
      const req = JSON.parse(readFileSync(join(dir, 'outbox', f), 'utf8'));
      writeFileSync(join(dir, 'inbox', req.id + '.json'), JSON.stringify(answer));
      return req;
    },
  };
}

test('approved write: request recorded, response printed, exit 0', async () => {
  const r = run(['github', 'post', 'repos/a/b/issues', '{"title":"x"}', '--why', 'File it'], { status: 'done', http_status: 201, response: '{"number":7}' });
  const req = await r.respond();
  assert.equal(req.method, 'POST');
  assert.equal(req.path, '/repos/a/b/issues');
  assert.equal(req.why, 'File it');
  assert.equal(req.body, '{"title":"x"}');
  const { code, out } = await r.done;
  assert.equal(code, 0);
  assert.match(out, /"number":7/);
});

test('denied: exit 3 with the human note', async () => {
  const r = run(['slack_bot', 'POST', '/chat.postMessage', '{}'], { status: 'denied', note: 'wrong channel' });
  await r.respond();
  const { code, out } = await r.done;
  assert.equal(code, 3);
  assert.match(out, /DENIED.*wrong channel/);
});

test('provider 4xx: exit 1', async () => {
  const r = run(['github', 'GET', '/nope'], { status: 'done', http_status: 404, response: 'Not Found' });
  await r.respond();
  assert.equal((await r.done).code, 1);
});

test('invalid JSON body is rejected before anything is queued', async () => {
  const r = run(['github', 'POST', '/x', '{nope'], {});
  const { code, err } = await r.done;
  assert.equal(code, 2);
  assert.match(err, /not valid JSON/);
  assert.ok(!existsSync(join(r.dir, 'outbox')) || readdirSync(join(r.dir, 'outbox')).length === 0);
});
