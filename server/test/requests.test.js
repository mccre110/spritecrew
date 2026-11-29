import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRequest, isSafeRead, gatewayUrl, checkPath } from '../src/requests.js';

const ok = { provider: 'github', method: 'post', path: '/repos/a/b/issues', body: '{"title":"x"}', why: 'File it' };

test('valid request is normalised; id comes from the filename, not the body', () => {
  const r = validateRequest({ ...ok, id: '../../crew' }, '20261128-abc123.json');
  assert.equal(r.id, '20261128-abc123');
  assert.equal(r.method, 'POST');
});

test('rejects traversal ids, bad providers and methods', () => {
  assert.throws(() => validateRequest(ok, '..%2Fx.json'), /bad request id/);
  assert.throws(() => validateRequest(ok, 'a.b.json'), /bad request id/);
  assert.throws(() => validateRequest({ ...ok, provider: 'github/../slack_bot' }, 'a.json'), /bad provider/);
  assert.throws(() => validateRequest({ ...ok, method: 'TRACE' }, 'a.json'), /not allowed/);
  assert.throws(() => validateRequest({ ...ok, body: '{nope' }, 'a.json'));
});

test('rejects path tricks', () => {
  for (const p of [
    '/../../slack_bot/c/chat.postMessage',
    '/a/./b',
    '/a/%2e%2e/b',
    '/a%2fb',
    '//evil.com/x',
    'relative',
    '/a b',
    '/a\nb',
    '/x@evil',
    '/a\\b',
    '/repos/o/r/issues/[1-200]',
    '/x/{a,b}',
    '/a/..?x=1',
  ]) {
    assert.throws(() => checkPath(p), undefined, p);
  }
  assert.equal(checkPath('/repos/o/r/issues?state=open&labels=bug'), '/repos/o/r/issues?state=open&labels=bug');
});

test('only allow-listed GETs skip approval', () => {
  assert.equal(isSafeRead({ provider: 'github', method: 'GET', path: '/repos/o/r/issues' }), true);
  assert.equal(isSafeRead({ provider: 'github', method: 'POST', path: '/repos/o/r/issues' }), false);
  // Slack accepts GET for writes: these must still ask.
  assert.equal(isSafeRead({ provider: 'slack_bot', method: 'GET', path: '/chat.postMessage?channel=C1&text=hi' }), false);
  assert.equal(isSafeRead({ provider: 'slack_bot', method: 'GET', path: '/conversations.invite?users=U1' }), false);
  assert.equal(isSafeRead({ provider: 'slack_bot', method: 'GET', path: '/conversations.history?channel=C1' }), true);
  // Sprites Kagi Connector: POST /search and POST /extract are reads.
  assert.equal(isSafeRead({ provider: 'kagi', method: 'POST', path: '/search' }), true);
  assert.equal(isSafeRead({ provider: 'kagi', method: 'POST', path: '/extract' }), true);
  assert.equal(isSafeRead({ provider: 'kagi', method: 'POST', path: '/v0/fastgpt' }), false);
  assert.equal(isSafeRead({ provider: 'kagi', method: 'DELETE', path: '/search' }), false);
  assert.equal(isSafeRead({ provider: 'github', method: 'POST', path: '/search' }), false);
  assert.equal(isSafeRead({ provider: 'openrouter', method: 'GET', path: '/models' }), false);
});

test('gateway URL stays under its prefix', () => {
  assert.equal(gatewayUrl('https://api.sprites.dev', 'github', 'conn_1', '/repos/o/r?x=1'), 'https://api.sprites.dev/v1/gateway/github/conn_1/repos/o/r?x=1');
  assert.throws(() => gatewayUrl('https://api.sprites.dev', 'github', 'conn/../x', '/a'));
  assert.throws(() => gatewayUrl('https://api.sprites.dev', 'github', 'conn_1', '/../../x'));
});
